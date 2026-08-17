import { anomalies, buildingContext, forecast } from '../data/energy';
import { formatInr, formatLoad } from './format';
import type {
  Anomaly,
  BuildingContext,
  EnergyAnalysis,
  EnergySnapshot,
  ForecastPoint,
  Insight
} from '../types/energy';

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function inPeakWindow(time: string, ctx: BuildingContext): boolean {
  const t = parseMinutes(time);
  return t >= parseMinutes(ctx.peakWindowStart) && t <= parseMinutes(ctx.peakWindowEnd);
}

export function formatClock(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 || 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function timeOfDayLabel(hhmm: string): string {
  const h = Number(hhmm.split(':')[0]);
  if (h < 6) return 'Night';
  if (h < 12) return 'Morning';
  if (h < 17) return 'Afternoon';
  if (h < 21) return 'Evening';
  return 'Night';
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round0(n: number): number {
  return Math.round(n);
}

export function latestActual(points: ForecastPoint[]): { time: string; load: number } | null {
  for (let i = points.length - 1; i >= 0; i -= 1) {
    const point = points[i];
    if (point.actual != null) return { time: point.time, load: point.actual };
  }
  return null;
}

/** Peak = highest predicted load still ahead of (or at) now. */
export function detectPeak(
  points: ForecastPoint[],
  now: string
): { time: string; load: number } {
  const upcoming = points.filter((p) => parseMinutes(p.time) >= parseMinutes(now));
  const pool = upcoming.length > 0 ? upcoming : points;
  return pool.reduce(
    (best, p) => (p.predicted > best.load ? { time: p.time, load: p.predicted } : best),
    { time: pool[0].time, load: pool[0].predicted }
  );
}

export function detectCampusDeviations(
  points: ForecastPoint[],
  thresholdPct = 10
): { time: string; actual: number; predicted: number; pct: number }[] {
  return points
    .filter((p): p is ForecastPoint & { actual: number } => p.actual != null)
    .map((p) => ({
      time: p.time,
      actual: p.actual,
      predicted: p.predicted,
      pct: round1(((p.actual - p.predicted) / p.predicted) * 100)
    }))
    .filter((d) => Math.abs(d.pct) >= thresholdPct);
}

function dailyEnergy(points: ForecastPoint[]): number {
  return points.reduce((sum, p) => sum + (p.actual ?? p.predicted), 0);
}

function offPeakShare(points: ForecastPoint[], ctx: BuildingContext): number {
  let off = 0;
  let total = 0;
  for (const p of points) {
    const load = p.actual ?? p.predicted;
    total += load;
    if (!inPeakWindow(p.time, ctx)) off += load;
  }
  return total === 0 ? 0 : off / total;
}

export function buildSnapshot(
  points: ForecastPoint[] = forecast,
  zoneAnomalies: Anomaly[] = anomalies,
  ctx: BuildingContext = buildingContext
): EnergySnapshot {
  const current = latestActual(points);
  const currentUsage = current?.load ?? 0;
  const peak = detectPeak(points, ctx.now);
  const percentageIncrease = round1(
    ((currentUsage - ctx.lastWeekSameHour) / ctx.lastWeekSameHour) * 100
  );
  const vsYesterdayPct = round1(
    ((currentUsage - ctx.priorPeriodUsage) / ctx.priorPeriodUsage) * 100
  );

  const high = zoneAnomalies.find((a) => a.severity === 'High');
  const campusDevs = detectCampusDeviations(points);
  const anomalyDetected = Boolean(high) || campusDevs.length > 0;
  const anomalyStatus = high
    ? `Yes — ${high.zone} (${high.delta} vs last week)`
    : campusDevs[0]
      ? `Yes — system load ${campusDevs[0].pct > 0 ? '+' : ''}${campusDevs[0].pct}% at ${formatClock(campusDevs[0].time)}`
      : 'No';

  return {
    currentUsage,
    peakTime: peak.time,
    peakTimeLabel: formatClock(peak.time),
    peakPredicted: peak.load,
    percentageIncrease,
    vsYesterdayPct,
    anomalyDetected,
    anomalyStatus,
    temperatureC: ctx.temperatureC,
    timeOfDay: ctx.now,
    timeOfDayLabel: timeOfDayLabel(ctx.now),
    dayType: ctx.dayType,
    forecast: points,
    anomalies: zoneAnomalies,
    campus: ctx.campus,
    zonesMonitored: ctx.zonesMonitored,
    unit: ctx.unit,
    asOf: ctx.asOf,
    source: ctx.source,
    isHoliday: ctx.isHoliday,
    features: ctx.features
  };
}

function hvacSharePct(tempC: number | null): number {
  if (tempC == null) return 4;
  if (tempC >= 32) return 5;
  if (tempC <= 10) return 4;
  return 3;
}

function estimateSavings(
  snapshot: EnergySnapshot,
  ctx: BuildingContext,
  daily: number,
  offPeakSharePct: number,
  offPeakShareDeltaPct: number
) {
  const high = snapshot.anomalies.find((a) => a.severity === 'High');
  const medium = snapshot.anomalies.find((a) => a.severity === 'Medium');
  const low = snapshot.anomalies.find((a) => a.severity === 'Low');

  const loadShiftPct = high ? 8 : 5;
  const hvacPct = hvacSharePct(snapshot.temperatureC);
  const equipmentPct = (medium ? 2 : 0) + (low ? 1.5 : 0) + (offPeakShareDeltaPct < 0 ? 1 : 0);
  const overlap = 0.85;
  const energySavingsPct = round1((loadShiftPct + hvacPct + equipmentPct) * overlap);

  const avoidedPeak = round1(snapshot.peakPredicted * (hvacPct / 100));
  const shifted = round1(snapshot.peakPredicted * (loadShiftPct / 100));
  const trueAvoided = round1(daily * ((hvacPct + equipmentPct) / 100) * overlap);

  const blendedRate =
    (offPeakSharePct / 100) * ctx.offPeakTariffInrPerMwh +
    (1 - offPeakSharePct / 100) * ctx.peakTariffInrPerMwh;

  const energyCost =
    trueAvoided * blendedRate +
    shifted * (ctx.peakTariffInrPerMwh - ctx.offPeakTariffInrPerMwh);

  const mwReduced = Math.max(0, snapshot.peakPredicted - ctx.tariffThreshold);
  const demandCost = (mwReduced * ctx.demandChargeInrPerMwMonth) / ctx.billingDays;

  const costSavingsInrPerDay = round0(energyCost + demandCost);
  const dayOfMonth = new Date().getDate();
  const costSavingsInrMtd = costSavingsInrPerDay * dayOfMonth;
  const carbonTonnesMtd = round1(
    ((daily * energySavingsPct) / 100) * dayOfMonth * ctx.gridKgCo2ePerKwh
  );

  return {
    energySavingsPct,
    costSavingsInrPerDay,
    costSavingsInrMtd,
    carbonTonnesMtd,
    avoidedPeakKwh: avoidedPeak,
    shiftedKwh: shifted,
    wasteCutPct: round0(energySavingsPct)
  };
}

export function analyzeEnergy(
  points: ForecastPoint[] = forecast,
  zoneAnomalies: Anomaly[] = anomalies,
  ctx: BuildingContext = buildingContext
): EnergyAnalysis {
  const snapshot = buildSnapshot(points, zoneAnomalies, ctx);
  const unit = ctx.unit;
  const peak = { time: snapshot.peakTime, load: snapshot.peakPredicted };
  const minutesToPeak = parseMinutes(peak.time) - parseMinutes(ctx.now);
  const peakVsNowPct = snapshot.currentUsage
    ? round1(((peak.load - snapshot.currentUsage) / snapshot.currentUsage) * 100)
    : 0;
  const aboveThresholdPct = round1(
    ((peak.load - ctx.tariffThreshold) / ctx.tariffThreshold) * 100
  );
  const daily = round1(dailyEnergy(points));
  const offShare = offPeakShare(points, ctx);
  const offPeakSharePct = round1(offShare * 100);
  const offPeakShareDeltaPct = round1((offShare - ctx.priorOffPeakShare) * 100);

  const savings = estimateSavings(
    snapshot,
    ctx,
    daily,
    offPeakSharePct,
    offPeakShareDeltaPct
  );

  const high = zoneAnomalies.find((a) => a.severity === 'High');
  const second = zoneAnomalies.filter((a) => a.zone !== high?.zone)[0];
  const issue = high
    ? `Peak-tariff risk at ${snapshot.peakTimeLabel}: ${high.zone} is ${high.delta} vs last week`
    : snapshot.anomalyDetected
      ? `Abnormal system load vs last week before the ${snapshot.peakTimeLabel} peak`
      : `Peak load of ${formatLoad(peak.load, unit)} expected at ${snapshot.peakTimeLabel}`;

  const tempBit =
    ctx.temperatureC == null
      ? 'No temperature series is in this feed; 1 January 2018 is a winter New Year’s Day replay on PJM.'
      : `Outdoor temperature (Philadelphia / Open-Meteo) is ${ctx.temperatureC}°C.`;
  const holidayBit = ctx.isHoliday
    ? ' Calendar features mark this as a US federal holiday, so lag t-168 is last week’s weekday, not a holiday-to-holiday pair.'
    : '';

  const insightNarrative = [
    `Current PJME load is ${formatLoad(snapshot.currentUsage, unit)} at ${formatClock(ctx.now)} on ${ctx.asOf.slice(0, 10)}.`,
    `The hour-of-week model (last week × today’s observed bias) peaks at ${formatLoad(peak.load, unit)} at ${snapshot.peakTimeLabel} — ${aboveThresholdPct}% above the ${formatLoad(ctx.tariffThreshold, unit)} 14-day 90th-percentile threshold.`,
    `Load is ${snapshot.percentageIncrease > 0 ? '+' : ''}${snapshot.percentageIncrease}% vs last week and ${snapshot.vsYesterdayPct > 0 ? '+' : ''}${snapshot.vsYesterdayPct}% vs yesterday.`,
    `${tempBit}${holidayBit}`,
    `Off-peak share is ${offPeakSharePct}% (${offPeakShareDeltaPct > 0 ? '+' : ''}${offPeakShareDeltaPct} pp vs last week).`,
    high ? `${high.zone}: ${high.detail}` : 'No high-severity zone anomaly is open.'
  ].join(' ');

  const recommendations = [
    `Load shift: move interruptible industrial load in ${high?.zone ?? snapshot.campus} out of ${formatClock(ctx.peakWindowStart)}–${formatClock(ctx.peakWindowEnd)}.`,
    snapshot.temperatureC != null && snapshot.temperatureC >= 26
      ? `HVAC: pre-cool 2h before ${snapshot.peakTimeLabel} across ${second?.zone ?? 'the PJM footprint'} (outdoor ${snapshot.temperatureC}°C).`
      : `HVAC: pre-heat 2h before peak and trim electric heating 1–2°C across ${second?.zone ?? 'the PJM footprint'} until ${formatClock(ctx.peakWindowEnd)} (winter peak, not cooling).`,
    `Equipment: defer non-critical process load in the next-highest zones (${zoneAnomalies
      .slice(1, 3)
      .map((z) => z.zone)
      .join(', ') || 'PJMW / AEP'}) into the overnight off-peak window.`
  ];

  const impact = `Avoiding the ${snapshot.peakTimeLabel} peak cuts demand and about ${savings.carbonTonnesMtd.toLocaleString('en-US')} tCO₂e at the ${ctx.gridKgCo2ePerKwh} kg/kWh grid factor, month to date.`;

  const insights: Insight[] = [
    {
      id: 'i1',
      icon: 'peak',
      label: 'Peak expected',
      value: snapshot.peakTimeLabel,
      detail: `Forecast ${formatLoad(peak.load, unit)} — ${aboveThresholdPct}% above the 14-day 90th percentile.`
    },
    {
      id: 'i2',
      icon: 'usage',
      label: 'Vs. last week',
      value: `${snapshot.percentageIncrease > 0 ? '+' : ''}${snapshot.percentageIncrease}%`,
      detail: `Same hour last week was ${formatLoad(ctx.lastWeekSameHour, unit)}. Yesterday: ${snapshot.vsYesterdayPct > 0 ? '+' : ''}${snapshot.vsYesterdayPct}%.`
    },
    {
      id: 'i3',
      icon: 'action',
      label: 'Recommendation',
      value: 'Shift heavy load',
      detail: recommendations[0]
    },
    {
      id: 'i4',
      icon: 'savings',
      label: 'Projected savings',
      value: `${formatInr(savings.costSavingsInrPerDay)}/day`,
      detail: `If load shift and heating trim run on all ${ctx.dayType}s this month.`
    }
  ];

  const headline = high
    ? `${high.zone} is ${high.delta.replace('+', '')} above last week. Acting before ${snapshot.peakTimeLabel} avoids a peak-tariff breach.`
    : `Peak of ${formatLoad(peak.load, unit)} is expected at ${snapshot.peakTimeLabel}.`;

  return {
    snapshot,
    minutesToPeak,
    peakVsNowPct,
    aboveThresholdPct,
    tariffThreshold: ctx.tariffThreshold,
    offPeakSharePct,
    offPeakShareDeltaPct,
    dailyEnergy: daily,
    ...savings,
    insights,
    recommendations,
    issue,
    insightNarrative,
    impact,
    headline,
    peakWindowLabel: `${formatClock(ctx.peakWindowStart)} – ${formatClock(ctx.peakWindowEnd)}`,
    facts: {
      currentUsage: snapshot.currentUsage,
      unit,
      asOf: ctx.asOf,
      source: ctx.source,
      peakTimeLabel: snapshot.peakTimeLabel,
      peakPredicted: peak.load,
      percentageIncrease: snapshot.percentageIncrease,
      vsYesterdayPct: snapshot.vsYesterdayPct,
      anomalyStatus: snapshot.anomalyStatus,
      temperatureC: ctx.temperatureC ?? 'not in feed',
      isHoliday: ctx.isHoliday,
      hour: ctx.features?.hour ?? Number(ctx.now.slice(0, 2)),
      lag1: ctx.features?.lag1 ?? 'not in feed',
      lag24: ctx.features?.lag24 ?? 'not in feed',
      lag168: ctx.features?.lag168 ?? 'not in feed',
      timeOfDay: `${snapshot.timeOfDayLabel} (${ctx.now})`,
      dayType: ctx.dayType,
      aboveThresholdPct,
      energySavingsPct: savings.energySavingsPct,
      costSavingsInrPerDay: savings.costSavingsInrPerDay,
      shiftedMw: savings.shiftedKwh,
      dailyEnergyMwh: daily
    }
  };
}

export function formatAgentReport(analysis: EnergyAnalysis): string {
  const [r1, r2, r3] = analysis.recommendations;
  return `⚠️ Issue:
${analysis.issue}

📊 Insight:
${analysis.insightNarrative}

💡 Recommendations:
1. ${r1}
2. ${r2}
3. ${r3}

💰 Estimated Savings:
- Energy: ${analysis.energySavingsPct}%
- Cost: ${formatInr(analysis.costSavingsInrPerDay)}/day

🌱 Impact:
${analysis.impact}`;
}

export function answerWithLocalModels(question: string, analysis: EnergyAnalysis): string {
  const q = question.trim().toLowerCase();
  const report = formatAgentReport(analysis);
  const { snapshot } = analysis;
  const unit = snapshot.unit;

  if (!q || /analy[sz]e|full report|optimize|right now/.test(q)) {
    return report;
  }

  if (/spike|why|anomaly|dominion|ekpc|last week|2\s*pm|14:00/.test(q)) {
    const high = snapshot.anomalies[0];
    const predictedNow = snapshot.forecast.find((p) => p.time === snapshot.timeOfDay)?.predicted;
    return `⚠️ Issue:
${high ? `${high.zone} is ${high.delta} vs last week at ${high.time}` : analysis.issue}

📊 Insight:
Measured ${snapshot.campus} load at ${formatClock(snapshot.timeOfDay)} is ${formatLoad(snapshot.currentUsage, unit)} versus a last-week baseline of ${predictedNow != null ? formatLoad(predictedNow, unit) : '—'}. ${high ? high.detail : ''} ${snapshot.temperatureC == null ? 'This is a winter New Year’s Day replay from the PJM hourly dataset — not a cooling-driven campus spike.' : `Outdoor temperature is ${snapshot.temperatureC}°C.`}

💡 Recommendations:
1. ${analysis.recommendations[0]}
2. ${analysis.recommendations[1]}
3. ${analysis.recommendations[2]}

💰 Estimated Savings:
- Energy: ${analysis.energySavingsPct}%
- Cost: ${formatInr(analysis.costSavingsInrPerDay)}/day

🌱 Impact:
${analysis.impact}`;
  }

  if (/save|saving|where|recommend|action/.test(q)) {
    return report;
  }

  if (/tomorrow|evening|forecast/.test(q)) {
    const evening = snapshot.forecast.filter((p) => Number(p.time.split(':')[0]) >= 17);
    const eveningPeak = evening.reduce(
      (best, p) => (p.predicted > best.predicted ? p : best),
      evening[0]
    );
    return `⚠️ Issue:
Evening peak is still ahead at ${formatClock(eveningPeak.time)} unless load is shifted out of ${analysis.peakWindowLabel}.

📊 Insight:
Remaining predicted load: ${snapshot.forecast
      .filter((p) => p.actual == null)
      .map((p) => `${formatClock(p.time)} ${formatLoad(p.predicted, unit)}`)
      .join(', ')}. Evening peak is ${formatLoad(eveningPeak.predicted, unit)} at ${formatClock(eveningPeak.time)} vs a ${formatLoad(analysis.tariffThreshold, unit)} threshold.

💡 Recommendations:
1. ${analysis.recommendations[0]}
2. Hold interruptible load through ${formatClock(eveningPeak.time)}.
3. Recheck the highest-delta zones before tomorrow’s morning ramp.

💰 Estimated Savings:
- Energy: ${analysis.energySavingsPct}%
- Cost: ${formatInr(analysis.costSavingsInrPerDay)}/day

🌱 Impact:
${analysis.impact}`;
  }

  return report;
}

export function miniTrendFromForecast(points: ForecastPoint[] = forecast): number[] {
  return points.filter((p) => p.actual != null).map((p) => p.actual as number);
}
