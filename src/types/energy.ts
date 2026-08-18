export type LoadFeatures = {
  hour: number;
  dayOfWeek: number;
  isWeekend: boolean;
  isHoliday: boolean;
  dayType: string;
  lag1: number | null;
  lag24: number | null;
  lag168: number | null;
  temperatureC: number | null;
};

export type ForecastPoint = {
  time: string;
  actual: number | null;
  predicted: number;
  temperatureC?: number | null;
};

export type Anomaly = {
  id: string;
  time: string;
  zone: string;
  severity: 'High' | 'Medium' | 'Low';
  detail: string;
  delta: string;
};

export type Insight = {
  id: string;
  icon: 'peak' | 'usage' | 'action' | 'savings';
  label: string;
  value: string;
  detail: string;
};

export type AgentSource = 'llm' | 'local';

export type ToolTraceEvent = {
  type: 'tool_call' | 'tool_result' | 'assistant' | 'model' | 'note' | 'error' | 'done';
  name?: string;
  arguments?: Record<string, unknown>;
  result?: unknown;
  text?: string;
  summary?: string;
  actions?: RecommendAction[];
  toolTrace?: ToolTraceEvent[];
  source?: AgentSource;
  sourceNote?: string | null;
};

export type ChatMessage = {
  id: string;
  role: 'user' | 'agent';
  text: string;
  source?: AgentSource;
  sourceNote?: string | null;
  toolTrace?: ToolTraceEvent[];
};

export type LiveHorizonPoint = {
  timestamp: string;
  hour: number;
  predicted_mw: number;
  actual_mw: number | null;
};

export type LiveLookbackPoint = {
  timestamp: string;
  actual_mw: number;
};

export type LiveForecast = {
  as_of: string;
  next_hour: LiveHorizonPoint;
  peak: LiveHorizonPoint;
  horizon_hours: number;
  horizon: LiveHorizonPoint[];
  lookback?: LiveLookbackPoint[];
  backend?: string;
  valid_mae_mw?: number | null;
};

export type SuspectZone = {
  zone: string;
  mw: number;
  vs_last_week_pct: number;
};

export type AnomalyFlag = {
  timestamp: string;
  mw: number;
  typical_mw: number;
  zscore: number;
  day_type: string;
  hour: number;
  direction: 'high' | 'low';
  suspect_zones?: SuspectZone[];
};

export type LiveAnomaly = {
  as_of: string;
  window_hours: number;
  z_thresh: number;
  count: number;
  latest: AnomalyFlag | null;
  flags: AnomalyFlag[];
};

export type RecommendAction = {
  rank: number;
  action: string;
  title: string;
  detail: string;
  action_item: string;
  estimated_energy_saved: string;
  estimated_cost_savings: string;
  priority: 'High' | 'Medium' | 'Low';
  trigger: string;
  mw_impact: number;
  estimated_savings_inr: number;
  zone?: string;
};

export type LiveRecommend = {
  as_of: string;
  actions: RecommendAction[];
  total_estimated_savings_inr: number;
  forecast_peak?: LiveHorizonPoint;
  anomaly_count?: number;
};

export type LiveChartPoint = {
  timestamp: string;
  time: string;
  actual: number | null;
  predicted: number | null;
  anomalyMw: number | null;
};

export type AgentApiResult = {
  summary: string;
  actions: RecommendAction[];
  toolTrace: ToolTraceEvent[];
  source: AgentSource;
  sourceNote?: string | null;
};

export type DayType = 'weekday' | 'weekend' | 'holiday';

export type LoadUnit = 'MW' | 'kWh';

export type BuildingContext = {
  campus: string;
  asOf: string;
  source: string;
  unit: LoadUnit;
  zonesMonitored: number;
  now: string;
  temperatureC: number | null;
  dayType: DayType;
  priorPeriodUsage: number;
  lastWeekSameHour: number;
  priorOffPeakShare: number;
  peakWindowStart: string;
  peakWindowEnd: string;
  tariffThreshold: number;
  peakTariffInrPerMwh: number;
  offPeakTariffInrPerMwh: number;
  demandChargeInrPerMwMonth: number;
  billingDays: number;
  gridKgCo2ePerKwh: number;
  isHoliday: boolean;
  features: LoadFeatures | null;
};

export type EnergySnapshot = {
  currentUsage: number;
  peakTime: string;
  peakTimeLabel: string;
  peakPredicted: number;
  percentageIncrease: number;
  vsYesterdayPct: number;
  anomalyDetected: boolean;
  anomalyStatus: string;
  temperatureC: number | null;
  timeOfDay: string;
  timeOfDayLabel: string;
  dayType: DayType;
  forecast: ForecastPoint[];
  anomalies: Anomaly[];
  campus: string;
  zonesMonitored: number;
  unit: LoadUnit;
  asOf: string;
  source: string;
  isHoliday: boolean;
  features: LoadFeatures | null;
};

export type EnergyAnalysis = {
  snapshot: EnergySnapshot;
  minutesToPeak: number;
  peakVsNowPct: number;
  aboveThresholdPct: number;
  tariffThreshold: number;
  offPeakSharePct: number;
  offPeakShareDeltaPct: number;
  dailyEnergy: number;
  energySavingsPct: number;
  costSavingsInrPerDay: number;
  costSavingsInrMtd: number;
  carbonTonnesMtd: number;
  wasteCutPct: number;
  avoidedPeakKwh: number;
  shiftedKwh: number;
  insights: Insight[];
  recommendations: string[];
  issue: string;
  insightNarrative: string;
  impact: string;
  headline: string;
  peakWindowLabel: string;
  facts: Record<string, string | number | boolean>;
};
