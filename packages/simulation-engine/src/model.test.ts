import assert from 'node:assert/strict'
import test from 'node:test'
import {advanceMonth, createInitialState, getPolicyConstraint, metricKeys, policyCost} from './index.ts'
import type {EconomyState, PolicyAction} from './index.ts'

function compare(action: PolicyAction, initial = createInitialState(137), months = 48) {
  let policy = initial, baseline = initial
  return Array.from({length: months}, (_, i) => {
    baseline = advanceMonth(baseline).state
    policy = advanceMonth(policy, i === 0 ? [action] : []).state
    return {
      month: i + 1, policy, baseline,
      output: 100 * (policy.gdp / baseline.gdp - 1),
      prices: 100 * (policy.cpi / baseline.cpi - 1),
      jobs: policy.unemployment - baseline.unemployment,
    }
  })
}

function within(value: number, lo: number, hi: number) {
  assert.ok(value >= lo && value <= hi, 'expected ' + value + ' in [' + lo + ', ' + hi + ']')
}

test('a 100bp tightening appreciates FX first; output, employment and prices peak with distinct lags', () => {
  const months = compare({kind: 'rate', amount: 1})
  assert.equal(months[0].output, 0)
  within(months[2].policy.fx - months[2].baseline.fx, -1.5, -0.3)
  const trough = months.reduce((a, b) => b.output < a.output ? b : a)
  within(trough.month, 18, 24)
  within(trough.output, -1.3, -0.4)
  const jobs = months.reduce((a, b) => b.jobs > a.jobs ? b : a)
  within(jobs.jobs, 0.15, 0.50)
  within(jobs.month, 15, 24)
  const prices = months.reduce((a, b) => b.prices < a.prices ? b : a)
  within(prices.month, 18, 36)
  within(prices.prices, -1.0, -0.2)
})

test('public projects buy demand during construction and productive capacity after a year', () => {
  const months = compare({kind:'investment',amount:1})
  within(months[11].output, 0.2, 0.7)
  assert.equal(months[11].policy.potentialGdp, months[11].baseline.potentialGdp)
  assert.ok(months[0].policy.debt > months[0].baseline.debt)
  within(100 * (months[47].policy.potentialGdp / months[47].baseline.potentialGdp - 1), 0.5, 1.5)
  const constrained = compare({kind:'investment',amount:1},{...createInitialState(137),capacity:24})
  assert.ok(constrained[0].policy.debt > months[0].policy.debt)
  assert.ok(constrained[47].policy.potentialGdp < months[47].policy.potentialGdp)
})

test('VAT and tariff transmit to different prices, demand, public finances and trade', () => {
  const vat = compare({kind:'tax',amount:1})
  assert.ok(vat[2].prices > 0 && vat[11].output < 0 && vat[11].policy.debt < vat[11].baseline.debt)
  const tariff = compare({kind:'tariff',amount:10})
  assert.ok(tariff[0].policy.importPrice > tariff[0].baseline.importPrice)
  assert.ok(tariff[8].policy.importVolume < tariff[8].baseline.importVolume)
  assert.ok(tariff[17].policy.domesticOutput > tariff[17].baseline.domesticOutput)
  const causes = advanceMonth(createInitialState(137), [{kind:'tariff',amount:10}]).causes
  assert.ok(causes.some(c => c.label === '川下産業の投入費用' && c.delta < 0))
})

test('intervention consumes reserves; a low-reserve intervention is weaker and the effect fades', () => {
  const full = compare({kind:'fx',amount:1})
  const low = compare({kind:'fx',amount:1},{...createInitialState(137),reserves:2})
  const impact = (m: typeof full[number]) => m.baseline.fx - m.policy.fx
  assert.ok(impact(full[1]) > impact(low[1]) && impact(low[1]) > 0)
  assert.ok(impact(full[2]) > impact(full[8]))
  assert.ok(full[0].policy.reserves < full[0].baseline.reserves)
  let repeat = full[2].policy
  let once = full[2].baseline
  const marginalRepeat = advanceMonth(repeat, [{kind:'fx',amount:1}]).state.fx - advanceMonth(repeat).state.fx
  const marginalOnce = advanceMonth(once, [{kind:'fx',amount:1}]).state.fx - advanceMonth(once).state.fx
  assert.ok(Math.abs(marginalRepeat) < Math.abs(marginalOnce))
})

test('resources, concurrent duplicates, unknown actions and safety limits fail before adoption', () => {
  const state = createInitialState(0)
  for (const invalid of [
    [{kind:'rate',amount:3}], [{kind:'tax',amount:NaN}], [{kind:'investment',amount:-1}],
    [{kind:'fx',amount:0}], [{kind:'tariff',amount:-10}], [{kind:'rate',amount:0.5},{kind:'rate',amount:-1}],
  ] as PolicyAction[][]) {
    assert.ok(getPolicyConstraint(state, invalid))
    assert.throws(() => advanceMonth(state, invalid))
  }
  assert.ok(getPolicyConstraint({...state,politicalCapital:0}, [{kind:'rate',amount:0.5}]))
  assert.ok(getPolicyConstraint({...state,reserves:0.1}, [{kind:'fx',amount:0.5}]))
  assert.equal(getPolicyConstraint(state, [{kind:'tax',amount:1},{kind:'rate',amount:-1}]), null)
  assert.equal(policyCost({kind:'tax',amount:1}), 5)
})

test('seeded monthly replay survives JSON, matches a continuous run and reconciles every displayed metric', () => {
  const initial = createInitialState(23)
  const snapshot = JSON.stringify(initial)
  let continuous = initial, resumed = initial
  for (let month = 1; month <= 96; month++) {
    const actions: PolicyAction[] = month === 3 ? [{kind:'rate',amount:-0.5},{kind:'investment',amount:1}] : []
    const shock = month === 20 ? {label:'資源価格ショック',growth:-0.4,inflation:0.5,fx:2} : undefined
    const {state, causes} = advanceMonth(continuous, actions, shock)
    for (const key of metricKeys) {
      const total = causes.filter(c => c.metric === key).reduce((n,c) => n + c.delta, 0)
      assert.ok(Math.abs(total - (state[key] - continuous[key])) < 1e-10, 'cause reconciliation: ' + key)
    }
    continuous = state
    if (month === 48) resumed = JSON.parse(JSON.stringify(resumed)) as EconomyState
    resumed = advanceMonth(resumed, actions, shock).state
  }
  assert.deepEqual(resumed, continuous)
  assert.equal(JSON.stringify(initial), snapshot)
  assert.notDeepEqual(advanceMonth(createInitialState(23)), advanceMonth(createInitialState(24)))
})

test('1,000 seeded SCN-01 baselines reach month 48 and month 96 with finite and bounded metrics', () => {
  for (let seed = 0; seed < 1000; seed++) {
    let state = createInitialState(seed)
    for (let month = 1; month <= 96; month++) {
      state = advanceMonth(state).state
      for (const key of metricKeys) assert.ok(Number.isFinite(state[key]))
      assert.ok(state.cpi > 0 && state.gdp > 0 && state.potentialGdp > 0)
      within(state.unemployment, 2, 30)
      within(state.fx, 20, 500)
      if (month === 48 || month === 96) assert.equal(state.month, month)
    }
  }
})
