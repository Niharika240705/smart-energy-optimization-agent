import feed from './pjmFeed.json';
import type { Anomaly, BuildingContext, ForecastPoint, LoadFeatures } from '../types/energy';

const rawFeatures = (feed as { features?: Record<string, unknown> }).features;

const loadFeatures: LoadFeatures | null = rawFeatures
  ? {
      hour: Number(rawFeatures.hour ?? 0),
      dayOfWeek: Number(rawFeatures.day_of_week ?? 0),
      isWeekend: Boolean(rawFeatures.is_weekend),
      isHoliday: Boolean(rawFeatures.is_holiday),
      dayType: String(rawFeatures.day_type ?? 'weekday'),
      lag1: rawFeatures.lag_1 == null ? null : Number(rawFeatures.lag_1),
      lag24: rawFeatures.lag_24 == null ? null : Number(rawFeatures.lag_24),
      lag168: rawFeatures.lag_168 == null ? null : Number(rawFeatures.lag_168),
      temperatureC:
        rawFeatures.temperature_c == null ? feed.temperatureC : Number(rawFeatures.temperature_c)
    }
  : null;

export const forecast: ForecastPoint[] = feed.forecast.map((point) => ({
  time: point.time,
  actual: point.actual,
  predicted: point.predicted,
  temperatureC: (point as { temperatureC?: number | null }).temperatureC ?? null
}));

export const anomalies: Anomaly[] = feed.anomalies.map((row) => ({
  id: row.id,
  time: row.time,
  zone: row.zone,
  severity: row.severity as Anomaly['severity'],
  detail: row.detail,
  delta: row.delta
}));

export const buildingContext: BuildingContext = {
  campus: feed.campus,
  asOf: feed.asOf,
  source: feed.source,
  unit: 'MW',
  zonesMonitored: feed.zonesMonitored,
  now: feed.now,
  temperatureC: feed.temperatureC,
  dayType: (loadFeatures?.dayType === 'holiday' || loadFeatures?.dayType === 'weekend'
    ? loadFeatures.dayType
    : (feed.dayType as BuildingContext['dayType'])),
  priorPeriodUsage: feed.priorPeriodUsage,
  lastWeekSameHour: feed.lastWeekSameHour,
  priorOffPeakShare: feed.priorOffPeakShare,
  peakWindowStart: feed.peakWindowStart,
  peakWindowEnd: feed.peakWindowEnd,
  tariffThreshold: feed.tariffThreshold,
  peakTariffInrPerMwh: feed.peakTariffInrPerMwh,
  offPeakTariffInrPerMwh: feed.offPeakTariffInrPerMwh,
  demandChargeInrPerMwMonth: feed.demandChargeInrPerMwMonth,
  billingDays: feed.billingDays,
  gridKgCo2ePerKwh: feed.gridKgCo2ePerKwh,
  isHoliday: Boolean(loadFeatures?.isHoliday),
  features: loadFeatures
};

const top = anomalies[0];

export const chatSuggestions = [
  top ? `Why is ${top.zone} ${top.delta} vs last week?` : 'Why did usage spike?',
  'Where can I save the most today?',
  'Forecast for this evening'
];
