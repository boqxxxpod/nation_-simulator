import assert from 'node:assert/strict'
import test from 'node:test'
import type { Cause, EconomyState } from '../../domain/src/index.ts'
import { advanceMonth, createInitialState } from '../../simulation-engine/src/index.ts'
import {
  evaluateTerm, getProposals, getSelectedActions, METRICS, previewSelection,
  reviewQuarter, validateSelection, type Proposal,
} from './index.ts'

const initial = createInitialState(42)
const first = getProposals(initial)
const ids = (proposals: Proposal[]) => proposals.map(p => p.id)
const kinds = (state: EconomyState) => getProposals(state).map(p => p.action.kind)

test('a fresh meeting opens with a rate rise and infrastructure investment; later proposals follow the state', () => {
  assert.equal(first.length, 4)
  assert.deepEqual(first.slice(0, 2).map(p => p.action.kind), ['rate', 'investment'])
  assert.deepEqual(first, getProposals(initial))
  assert.ok(kinds({ ...initial, fx: 108 }).includes('fx'))
  assert.ok(kinds({ ...initial, debt: 110 }).includes('tax'))
  assert.ok(kinds(initial).includes('tariff'))
  const next = { ...initial, month: 3, actions: [{ kind: 'investment' as const, amount: 1, month: 1, efficiency: 1 }] }
  assert.notEqual(getProposals(next)[1].id, first[1].id)
  assert.ok(getProposals(next).findIndex(p => p.action.kind === 'investment') > 1)
})

test('vote allows standing pat and up to 3 different affordable instruments; suggestions explain each rejection', () => {
  const currentIds = ids(first)
  for (let n = 0; n <= 3; n++) assert.equal(validateSelection(initial, first, currentIds.slice(0, n)), null)
  assert.match(validateSelection(initial, first, currentIds)!, /3案/)
  assert.match(validateSelection(initial, first, ['expired'])!, /選び直/)
  assert.match(validateSelection({ ...initial, politicalCapital: 1 }, first, [first[0].id])!, /政治資本/)
  const highDebt = { ...initial, debt: 110 }
  const opposed = getProposals(highDebt)
  const taxIds = ids(opposed.filter(p => p.action.kind === 'tax'))
  assert.equal(taxIds.length, 2)
  assert.match(validateSelection(highDebt, opposed, taxIds)!, /競合/)
})

test('preview replays selected actions jointly and includes an already resolved external event in both paths', () => {
  const copy = structuredClone(initial)
  const selected = ids(first.slice(0, 2))
  const shock = { label: '既知の燃料高', inflation: 0.6 }
  const points = previewSelection(initial, first, selected, shock)
  const noVote = previewSelection(initial, first, [], shock)
  assert.deepEqual(points.map(p => p.months), [3, 6, 12])
  assert.deepEqual(points, previewSelection(initial, first, [...selected].reverse(), shock))
  assert.deepEqual(initial, copy)
  let projected = initial, unchanged = initial
  for (let m = 1; m <= 12; m++) {
    const actions = m === 1 ? getSelectedActions(first, selected) : []
    projected = advanceMonth(projected, actions, m === 1 ? shock : undefined).state
    unchanged = advanceMonth(unchanged, [], m === 1 ? shock : undefined).state
    const point = points.find(p => p.months === m)
    if (point) {
      for (const key of Object.keys(METRICS) as (keyof typeof METRICS)[]) {
        assert.equal(point.projected[key], projected[key])
        assert.equal(point.baseline[key], unchanged[key])
      }
      assert.deepEqual(noVote.find(p => p.months === m)!.projected, point.baseline)
    }
  }
  assert.ok(points[0].projected.debt > points[0].baseline.debt)
  assert.ok(points[0].projected.fx < points[0].baseline.fx)
})

test('quarter review reconciles observed movements, ranks actual contributors, and recalls delayed effects', () => {
  const picked = first.slice(0, 2)
  let state = initial
  const causes: Cause[] = []
  for (let i = 0; i < 3; i++) {
    const month = advanceMonth(state, i === 0 ? picked.map(p => p.action) : [])
    causes.push(...month.causes)
    state = month.state
  }
  const review = reviewQuarter(initial, state, picked, causes)
  assert.deepEqual(review.aims, picked.map(p => p.summary))
  assert.equal(review.changes.length, 3)
  for (const change of review.changes) {
    assert.equal(change.delta, state[change.metric] - initial[change.metric])
    assert.ok(causes.some(c => c.metric === change.metric && change.reason.includes(c.label)))
  }
  assert.ok(review.pending.some(p => p.includes('雇用')))
  assert.ok(review.pending.every(note => note.includes('この案による失業率の変化はまだ0.01ポイント未満')))
})

test('term scoring reports five accountable axes and respects the weakest-axis cap', () => {
  let state = initial
  for (let i = 0; i < 48; i++) state = advanceMonth(state).state
  const result = evaluateTerm(initial, state)
  assert.equal(result.axes.length, 5)
  assert.match(result.summary, /48か月/)
  const floor = Math.min(...result.axes.map(a => a.score))
  assert.ok(result.score <= Math.round(60 + floor * 0.40))
  assert.deepEqual(result, evaluateTerm(initial, state))
})
