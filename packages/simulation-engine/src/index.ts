import { model, policyRules, scenario } from '../../model-config/src/index.ts'
import type { AdoptedPolicy, Cause, Channels, EconomyState, ExternalShock, MetricKey, MonthResult, PolicyAction } from '../../domain/src/index.ts'
export * from '../../domain/src/index.ts'

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max))
const ramp = (age: number, start: number, end: number) => clamp((age - start) / (end - start), 0, 1)
const sum = (channels: Channels) => Object.values(channels).reduce((total, value) => total + value, 0)
const add = (channels: Channels, key: string, value: number) => { channels[key] = (channels[key] ?? 0) + value }
const baseMonthlyPrice = Math.log1p(model.inflationTarget / 100) / 12

function hump(age: number, start: number, peak: number, end: number) {
  return ramp(age, start, peak) - ramp(age, peak, end)
}

function initialPrices(): Channels {
  return {
    '基調物価': baseMonthlyPrice,
    '就任時の物価圧力': Math.log1p(scenario.inflation / 100) / 12 - baseMonthlyPrice,
  }
}

export function createInitialState(seed: number): EconomyState {
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) throw new RangeError('シードは符号なし32ビット整数で指定してください。')
  const trendGdp = scenario.gdp / (1 + scenario.outputGap / 100)
  return {
    month: 0, seed, rng: seed, gdp: scenario.gdp, potentialGdp: trendGdp,
    inflation: scenario.inflation, unemployment: scenario.unemployment, fx: 100,
    debt: scenario.debt, reserves: scenario.reserves, trust: scenario.trust,
    politicalCapital: scenario.politicalCapital, capacity: scenario.capacity,
    rate: scenario.rate, tax: scenario.tax, tariff: scenario.tariff, cpi: 100,
    importPrice: 100, importVolume: 100, domesticOutput: 100,
    actions: [], shocks: [], trendGdp, demandChannels: { '就任時の需要不足': scenario.outputGap },
    fxChannels: {}, fxPriceLevel: 0, demandPriceLevel: 0, priceHistory: Array.from({length: 12}, initialPrices),
    gapHistory: Array<number>(9).fill(scenario.outputGap),
    foreignDemand: 0, foreignExchange: 0, resourcePrices: 0, effectiveDebtRate: scenario.effectiveDebtRate,
  }
}

/** Draws use fixed channel salts. Policy choices and event branching never consume extra draws. */
function innovation(clock: number, salt: number) {
  let bits = clock ^ salt
  bits = Math.imul(bits ^ (bits >>> 16), 0x21f0aaad)
  bits = Math.imul(bits ^ (bits >>> 15), 0x735a2d97)
  return ((bits ^ (bits >>> 15)) >>> 0) / 0x100000000 * 2 - 1
}

export function policyCost(action: PolicyAction): number {
  const rule = policyRules[action.kind]
  return Math.ceil(rule.cost * Math.abs(action.amount) / rule.unit)
}

function reserveCost(amount: number) {
  return (amount / 100) * 12 / model.shares.imports
}

export function getPolicyConstraint(state: EconomyState, actions: readonly PolicyAction[]): string | null {
  const kinds = new Set<string>()
  let totalCost = 0
  for (const action of actions) {
    const {kind, amount} = action
    if (!Object.hasOwn(policyRules, kind)) return '政策の種類を確認してください。'
    const rule = policyRules[kind]
    if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > rule.limit) return '政策の変更幅が上限を超えています。'
    if (kinds.has(kind)) return '同じ分野の政策は一度に一件までです。'
    kinds.add(kind)
    if (kind === 'rate' && (state.rate + amount < -2 || state.rate + amount > 30)) return '政策金利が設定範囲を超えます。'
    if (kind === 'tax' && (state.tax + amount < 0 || state.tax + amount > 40)) return '消費税率が設定範囲を超えます。'
    if (kind === 'tariff' && (state.tariff + amount < 0 || state.tariff + amount > 100)) return '関税率が設定範囲を超えます。'
    if (kind === 'fx' && reserveCost(amount) > state.reserves) return '外貨準備が不足しています。'
    if (kind === 'investment' && (amount < 0 || model.publicInvestment.capacityCost * amount > state.capacity)) return '公共投資に必要な実施能力が不足しています。'
    totalCost += policyCost(action)
  }
  return totalCost > state.politicalCapital ? '採択に必要な政治資本が不足しています。' : null
}

function efficiency(state: EconomyState, action: PolicyAction, month: number) {
  if (action.kind === 'investment') return clamp(state.capacity / 70, 0.45, 1)
  if (action.kind !== 'fx') return 1
  const reserveFactor = state.reserves < 3 ? 0.35 : state.reserves <= 6 ? 0.70 : 1
  const recent = state.actions.filter(a => a.kind === 'fx' && month - a.month <= 12).length
  return reserveFactor * Math.max(0.50, 1 - model.intervention.repeatPenalty * recent)
}

function policyChannels(actions: AdoptedPolicy[], month: number) {
  const demand: Channels = {}
  const exchange: Channels = {}
  const prices: Channels = {}
  let potential = 0
  let tariffPrice = 0
  let importVolume = 100
  let domesticOutput = 100
  for (const {kind, amount, month: adopted, efficiency: eff} of actions) {
    const age = month - adopted + 1
    switch (kind) {
      case 'rate': {
        const m = model.monetary
        const financing = amount * m.passThrough * hump(age, m.demandStart, m.demandPeak, m.demandEnd)
        add(demand, '金利と家計消費', -financing * m.consumptionSensitivity * model.shares.consumption)
        add(demand, '金利と設備投資', -financing * m.investmentSensitivity * model.shares.investment)
        add(exchange, '内外金利差', -amount * m.fxSensitivity * hump(age, 0, m.fxPeak, m.fxEnd))
        break
      }
      case 'tax': {
        add(demand, '消費税と家計需要', -amount * model.fiscal.vatBaseShare * 0.4 * ramp(age, 0, 9))
        if (age <= 3) add(prices, '消費税の価格転嫁', Math.log1p(amount / 100 * model.prices.vatPass * model.prices.taxableShare) / 3)
        break
      }
      case 'investment': {
        const m = model.publicInvestment
        const capacityGain = amount * eff * m.supplyEffect * ramp(age, m.supplyStart, m.supplyFull)
        potential += capacityGain
        add(demand, '公共事業の発注', amount * eff * m.demandEffect * hump(age, 0, m.constructionPeak, m.constructionEnd))
        add(demand, 'インフラの供給効果', capacityGain)
        if (age <= 12) add(prices, '公共事業の資材需要', amount * (1 - eff) * 0.002 / 12)
        break
      }
      case 'tariff': {
        const t = model.tariff
        const landedPrice = amount * t.pricePass
        tariffPrice += landedPrice
        const volumeDelta = landedPrice * t.volumeElasticity * ramp(age, 0, 9)
        const substituted = -landedPrice * t.volumeElasticity * t.substitution * ramp(age, 0, 18)
        importVolume += volumeDelta
        domesticOutput += substituted
        add(demand, '輸入代替による国内生産', substituted * t.targetedShare)
        add(demand, '川下産業の投入費用', -landedPrice * t.downstreamCost * t.targetedShare * ramp(age, 0, 8))
        if (age <= 6) add(prices, '関税の仕入れ価格転嫁', landedPrice / 100 * t.targetedShare * model.prices.upstreamCpiWeight / 6)
        break
      }
      case 'fx': {
        const intervention = model.intervention
        const build = intervention.immediateShare + (1 - intervention.immediateShare) * ramp(age, 1, 2)
        const fade = 0.5 ** (Math.max(0, age - 2) / intervention.halfLife)
        add(exchange, '外国為替介入', -amount * intervention.fxEffect * eff * build * fade)
        break
      }
    }
  }
  return {demand, exchange, prices, potential, tariffPrice, importVolume, domesticOutput}
}

function difference(now: Channels, previous: Channels, multiplier = 1): Channels {
  const delta = { ...now }
  for (const [key, value] of Object.entries(previous)) add(delta, key, -value)
  for (const key of Object.keys(delta)) delta[key] *= multiplier
  return delta
}

function report(causes: Cause[], metric: MetricKey, changes: Channels) {
  for (const [label, delta] of Object.entries(changes)) if (delta !== 0) causes.push({metric, label, delta})
}

/** Decomposes a bounded change including any adjustment at a physical limit. */
function bounded(causes: Cause[], metric: MetricKey, old: number, changes: Channels, lo: number, hi: number) {
  const raw = old + sum(changes)
  const value = clamp(raw, lo, hi)
  if (value !== raw) add(changes, '指標の上下限', value - raw)
  report(causes, metric, changes)
  return value
}

export function advanceMonth(state: EconomyState, actions: readonly PolicyAction[] = [], shock?: ExternalShock): MonthResult {
  const constraint = getPolicyConstraint(state, actions)
  if (constraint) throw new RangeError(constraint)
  if (shock && ![shock.growth ?? 0, shock.inflation ?? 0, shock.fx ?? 0].every(Number.isFinite)) {
    throw new RangeError('外部ショックの大きさを確認してください。')
  }
  const month = state.month + 1
  const causes: Cause[] = []
  const adopted = actions.map(a => ({...a, month, efficiency: efficiency(state, a, month)}))
  const policies = [...state.actions, ...adopted]
  const changes = {rate: 0, tax: 0, tariff: 0, investment: 0, fx: 0}
  for (const {kind, amount} of adopted) changes[kind] += amount
  const rate = state.rate + changes.rate, tax = state.tax + changes.tax, tariff = state.tariff + changes.tariff
  const effects = policyChannels(policies, month)
  const rng = (state.rng + 0x9e3779b9) >>> 0
  const ext = model.external
  const foreignDemand = state.foreignDemand * ext.demandPersistence + innovation(rng, 0xac32) * ext.demandVolatility
  const foreignExchange = state.foreignExchange * ext.exchangePersistence + innovation(rng, 0xfac1) * ext.exchangeVolatility
  const resourcePrices = state.resourcePrices * ext.resourcePersistence + innovation(rng, 0x3a79) * ext.resourceVolatility

  const trendGdp = state.trendGdp * (1 + model.potentialGrowth / 100) ** (1 / 12)
  const potentialGdp = trendGdp * (1 + effects.potential / 100)
  const demandChannels: Channels = {
    '就任時の需要不足': scenario.outputGap * Math.exp(-month / 20),
    '海外の輸出需要': foreignDemand * model.shares.exports, ...effects.demand,
  }
  const fxChannels: Channels = {'海外の為替市場': foreignExchange, ...effects.exchange}
  const shocks = state.shocks.filter(s => month - s.month < 12)
  if (shock) shocks.push({...shock, month})
  for (const event of shocks) {
    const age = month - event.month
    const weight = 1 - age / 12
    add(demandChannels, event.label, (event.growth ?? 0) * weight)
    add(fxChannels, event.label, (event.fx ?? 0) * weight)
    add(effects.prices, event.label, (event.inflation ?? 0) / 100 / 12 * weight)
  }

  const demandDelta = difference(demandChannels, state.demandChannels, trendGdp / 100)
  add(demandDelta, '基調成長', (trendGdp / state.trendGdp - 1) * state.gdp)
  const gdp = bounded(causes, 'gdp', state.gdp, demandDelta, 0.1, Infinity)
  const gap = clamp((gdp / potentialGdp - 1) * 100, -15, 12)
  // FX is indexed to 100: a positive delta represents depreciation.
  const fxDelta = difference(fxChannels, state.fxChannels)
  const fx = bounded(causes, 'fx', state.fx, fxDelta, 20, 500)

  const laggedGap = model.labor.delayWeights.reduce((total, weight, index) =>
    total + weight * state.gapHistory[index] / 16, 0)
  const unemployment = bounded(causes, 'unemployment', state.unemployment, {
    '雇用の平常水準への調整': (model.naturalUnemployment - state.unemployment) * model.labor.adjustment,
    '過去の需給ギャップ': -laggedGap * model.labor.okun * model.labor.adjustment,
  }, 2, 30)
  const gapHistory = [...state.gapHistory.slice(1), gap]

  // Half a year of gradual price transmission. The FX level gap drives a
  // target log-price level; its outstanding balance is carried into next month.
  const fxPriceTarget = Math.log(fx / 100) * model.prices.fxCpiPass
  const fxPriceLevel = state.fxPriceLevel + (fxPriceTarget - state.fxPriceLevel) / model.prices.fxLagMonths
  const demandPriceLevel = state.demandPriceLevel * model.prices.demandPricePersistence + gap * model.prices.demandSensitivity / 100 / 12
  const price: Channels = {
    '基調物価': baseMonthlyPrice,
    '就任時の物価圧力': (initialPrices()['就任時の物価圧力'] ?? 0) * Math.exp(-month / 20),
    '国内の需給圧力': demandPriceLevel - state.demandPriceLevel,
    '資源価格': resourcePrices / 100 / 12,
    '為替から輸入物価への波及': fxPriceLevel - state.fxPriceLevel,
    ...effects.prices,
  }
  const priceHistory = [...state.priceHistory.slice(1), price]
  const cpi = state.cpi * Math.exp(sum(price))
  const inflation = 100 * Math.expm1(priceHistory.reduce((total, p) => total + sum(p), 0))
  const logChanges = difference(price, state.priceHistory[0]!)
  // Scale each log-point contribution by the exact log-to-YoY conversion.
  const logChange = sum(logChanges)
  const conversion = (100 + state.inflation) * (logChange === 0 ? 1 : Math.expm1(logChange) / logChange)
  for (const key of Object.keys(logChanges)) logChanges[key] *= conversion
  report(causes, 'inflation', logChanges)

  const reserves = bounded(causes, 'reserves', state.reserves, {'介入の外貨決済': -reserveCost(changes.fx)}, 0, Infinity)
  const m = model.fiscal
  const effectiveDebtRate = state.effectiveDebtRate + m.debtRepricing * (rate - state.effectiveDebtRate)
  const nominalFactor = (gdp / state.gdp) * (cpi / state.cpi)
  const project = adopted.find(a => a.kind === 'investment')
  const debt = bounded(causes, 'debt', state.debt, {
    '名目GDPの変化': state.debt * (1 / nominalFactor - 1),
    '基礎的財政収支': m.primaryDeficit / 12,
    '消費税収': -(tax - scenario.tax) * m.vatBaseShare / 12,
    '関税収入': -(tariff - scenario.tariff) * model.shares.imports * model.tariff.targetedShare * effects.importVolume / 100 / 12,
    '国債利払い': state.debt / nominalFactor * effectiveDebtRate / 100 / 12,
    '公共事業費': project ? project.amount * (1 + (1 - project.efficiency) * (model.publicInvestment.overrunCost - 1)) : 0,
  }, 0, Infinity)
  const trust = bounded(causes, 'trust', state.trust, {
    '物価安定への評価': 0.15 - 0.10 * Math.abs(inflation - model.inflationTarget),
    '雇用への評価': -0.10 * (unemployment - model.naturalUnemployment),
  }, 0, 100)
  const politicalCapital = clamp(state.politicalCapital - actions.reduce((n,a) => n + policyCost(a), 0) + model.resources.monthlyCapital, 0, 100)
  const capacity = clamp(state.capacity - changes.investment * model.publicInvestment.capacityCost + model.resources.monthlyCapacity, 0, 100)
  const next: EconomyState = {
    month, seed: state.seed, rng, gdp, potentialGdp, inflation, unemployment, fx, debt,
    reserves, trust, politicalCapital, capacity, rate, tax, tariff, cpi,
    importPrice: Math.max(0.1, 100 * (fx / 100) ** model.prices.fxImportPass + effects.tariffPrice),
    importVolume: effects.importVolume, domesticOutput: effects.domesticOutput,
    actions: policies, shocks, trendGdp, demandChannels, fxChannels, gapHistory, priceHistory, fxPriceLevel, demandPriceLevel,
    foreignDemand, foreignExchange, resourcePrices, effectiveDebtRate,
  }
  return {state: next, causes}
}
