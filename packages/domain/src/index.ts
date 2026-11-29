export type PolicyKind = 'rate' | 'tax' | 'investment' | 'tariff' | 'fx'

/** Rates change by percentage points. Investment and FX operations use percent of annual GDP. */
export interface PolicyAction {
  kind: PolicyKind
  amount: number
}

export interface AdoptedPolicy extends PolicyAction {
  month: number
  efficiency: number
}

export const metricKeys = ['gdp', 'inflation', 'unemployment', 'fx', 'debt', 'reserves', 'trust'] as const
export type MetricKey = typeof metricKeys[number]
export interface Cause {
  metric: MetricKey
  label: string
  /** Index points, percentage points, import months or trust points, as appropriate. */
  delta: number
}

export interface ExternalShock {
  label: string
  growth?: number
  inflation?: number
  fx?: number
}

export type Channels = Record<string, number>

export interface EconomyState {
  month: number
  seed: number
  rng: number
  gdp: number
  potentialGdp: number
  inflation: number
  unemployment: number
  fx: number
  debt: number
  reserves: number
  trust: number
  politicalCapital: number
  capacity: number
  rate: number
  tax: number
  tariff: number
  cpi: number
  importPrice: number
  /** Foreign goods and competing domestic output indexes, at constant prices. */
  importVolume: number
  domesticOutput: number
  actions: AdoptedPolicy[]
  shocks: ActiveShock[]
  trendGdp: number
  demandChannels: Channels
  fxChannels: Channels
  fxPriceLevel: number
  demandPriceLevel: number
  /** Rolling twelve monthly contributions in log-price points, oldest first. */
  priceHistory: Channels[]
  /** Output gaps in percentage points, oldest first. */
  gapHistory: number[]
  foreignDemand: number
  foreignExchange: number
  resourcePrices: number
  effectiveDebtRate: number
}

export interface MonthResult {
  state: EconomyState
  causes: Cause[]
}

/** Only event inputs that can still affect future ticks are retained. */
export type ActiveShock = ExternalShock & { month: number }
