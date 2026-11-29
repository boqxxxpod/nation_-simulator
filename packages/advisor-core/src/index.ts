import type { Cause, EconomyState, ExternalShock, MetricKey } from '../../domain/src/index.ts'
import { advanceMonth } from '../../simulation-engine/src/index.ts'
import { getSelectedActions, validateSelection, type Proposal } from './proposals.ts'

export * from './proposals.ts'

export const METRICS = {
  gdp: { label: '実質GDP', unit: '指数', changeScale: 0.5 },
  inflation: { label: 'インフレ率', unit: '%', changeScale: 0.25 },
  unemployment: { label: '失業率', unit: '%', changeScale: 0.15 },
  fx: { label: '為替', unit: '指数', changeScale: 0.8 },
  debt: { label: '政府債務比率', unit: '%', changeScale: 0.5 },
  reserves: { label: '外貨準備', unit: 'か月分', changeScale: 0.15 },
  trust: { label: '政策信頼度', unit: '点', changeScale: 1.2 },
} satisfies Record<MetricKey, { label: string; unit: string; changeScale: number }>

const metricKeys = Object.keys(METRICS) as MetricKey[]
type Indicators = Record<MetricKey, number>

function indicators(s: EconomyState): Indicators {
  return {
    gdp: s.gdp, inflation: s.inflation, unemployment: s.unemployment, fx: s.fx,
    debt: s.debt, reserves: s.reserves, trust: s.trust,
  }
}

export interface ForecastPoint {
  months: 3 | 6 | 12
  baseline: Indicators
  projected: Indicators
}

export function previewSelection(
  state: EconomyState,
  proposals: readonly Proposal[],
  ids: readonly string[],
  pendingShock?: ExternalShock,
): ForecastPoint[] {
  const problem = validateSelection(state, proposals, ids)
  if (problem) throw new RangeError(problem)
  const actions = getSelectedActions(proposals, ids)
  let baseline = state
  let projected = state
  const points: ForecastPoint[] = []
  for (let month = 1; month <= 12; month++) {
    const shock = month === 1 ? pendingShock : undefined
    baseline = advanceMonth(baseline, [], shock).state
    projected = actions.length === 0 ? baseline : advanceMonth(projected, month === 1 ? actions : [], shock).state
    if (month === 3 || month === 6 || month === 12) {
      points.push({ months: month, baseline: indicators(baseline), projected: indicators(projected) })
    }
  }
  return points
}

export interface ReviewedChange {
  metric: MetricKey
  label: string
  delta: number
  reason: string
}

export interface QuarterReview {
  aims: string[]
  changes: ReviewedChange[]
  pending: string[]
}

export function reviewQuarter(
  startState: EconomyState,
  endState: EconomyState,
  adopted: readonly Proposal[],
  causes: readonly Cause[],
): QuarterReview {
  const byMetric = new Map<MetricKey, Map<string, number>>()
  for (const cause of causes) {
    const bySource = byMetric.get(cause.metric) ?? new Map<string, number>()
    bySource.set(cause.label, (bySource.get(cause.label) ?? 0) + cause.delta)
    byMetric.set(cause.metric, bySource)
  }
  const changes = metricKeys.map(metric => {
    const delta = endState[metric] - startState[metric]
    const contributions = [...(byMetric.get(metric) ?? [])]
      .filter(([, amount]) => Math.abs(amount) > 1e-9)
      .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    const driver = contributions.find(([, n]) => Math.sign(n) === Math.sign(delta))
    const counter = contributions.find(([, n]) => Math.sign(n) !== Math.sign(delta))
    let reason = 'この期間には目立った変化がありません。'
    if (driver) {
      reason = `「${driver[0]}」が${delta > 0 ? '上昇' : '低下'}の主因です。`
      if (counter && Math.abs(counter[1]) >= Math.abs(driver[1]) * 0.2) {
        reason += `「${counter[0]}」が変化を一部打ち消しました。`
      }
    }
    return { metric, label: METRICS[metric].label, delta, reason }
  })
  // Dividing by each indicator's ordinary movement keeps a percentage-point
  // change in unemployment comparable to a change measured in index points.
  const relativeSize = (c: ReviewedChange) => Math.abs(c.delta) / METRICS[c.metric].changeScale
  changes.sort((a, b) => relativeSize(b) - relativeSize(a))
  const monthsSinceVote = endState.month - startState.month
  const pending = adopted.filter(p => monthsSinceVote < effectHorizon[p.action.kind])
    .map(proposal => {
      if (proposal.action.kind !== 'investment' && proposal.action.kind !== 'rate') {
        return `${proposal.title}：${proposal.lag}`
      }
      // Replay the same realised shocks without this vote. This isolates its
      // marginal employment effect even when the cabinet adopted other proposals.
      let without = startState
      const otherActions = adopted.filter(p => p.id !== proposal.id).map(p => p.action)
      for (let month = startState.month + 1; month <= endState.month; month++) {
        const shock = endState.shocks.find(s => s.month === month)
        without = advanceMonth(without, month === startState.month + 1 ? otherActions : [], shock).state
      }
      const effect = endState.unemployment - without.unemployment
      const observed = endState.unemployment - startState.unemployment
      const explanation = Math.abs(effect) < 0.005
        ? 'この案による失業率の変化はまだ0.01ポイント未満です。'
        : `この案は失業率を${Math.abs(effect).toFixed(2)}ポイント${effect < 0 ? '下げる' : '上げる'}方向に作用しました。`
      const offset = Math.abs(effect) >= 0.005 && Math.sign(effect) !== Math.sign(observed)
        ? '同じ期間の別の要因がその影響を打ち消しました。' : ''
      return `${proposal.title}：${explanation}${offset}${proposal.lag}`
    })
  return {
    aims: adopted.length ? adopted.map(p => p.summary) : ['新たな政策の採用を見送り、既存政策の推移を観察しました。'],
    changes: changes.slice(0, 3), pending,
  }
}

const effectHorizon = { rate: 12, investment: 48, tax: 6, tariff: 6, fx: 3 } as const

interface EvaluationAxis {
  label: string
  score: number
  verdict: string
  detail: string
}

export interface TermEvaluation {
  title: string
  summary: string
  rank: 'S' | 'A' | 'B' | 'C' | 'D'
  score: number
  axes: EvaluationAxis[]
}

function axis(label: string, value: number, detail: string): EvaluationAxis {
  const score = Math.max(0, Math.min(100, Math.round(value)))
  const verdict = score >= 75 ? '良好' : score >= 55 ? '堅調' : score >= 40 ? '要注視' : '要改善'
  return { label, score, verdict, detail }
}

function fiscalYearGrowth(first: number, last: number, months: number): number {
  return (Math.pow(last / first, 12 / Math.max(1, months)) - 1) * 100
}

export function evaluateTerm(start: EconomyState, end: EconomyState): TermEvaluation {
  const months = end.month - start.month
  const growth = fiscalYearGrowth(start.gdp, end.gdp, months)
  const potential = fiscalYearGrowth(start.potentialGdp, end.potentialGdp, months)
  const priceGap = Math.abs(end.inflation - 2)
  const axes = [
    axis('暮らし', 78 - 7 * (end.unemployment - 4) - 4 * priceGap,
      `失業率 ${end.unemployment.toFixed(1)}%・インフレ率 ${end.inflation.toFixed(1)}%`),
    axis('成長', 55 + 9 * growth + 3 * potential,
      `実質GDPの年平均成長率 ${growth.toFixed(1)}%・潜在GDPの年平均成長率 ${potential.toFixed(1)}%`),
    axis('安定', 88 - 9 * priceGap - 0.65 * Math.abs(end.fx - start.fx),
      `物価目標2%との乖離 ${priceGap.toFixed(1)}ポイント・為替指数 ${end.fx.toFixed(1)}`),
    axis('持続性', 65 - (end.debt - start.debt) + 3 * (end.reserves - 4),
      `政府債務はGDP比 ${end.debt.toFixed(1)}%・外貨準備は輸入 ${end.reserves.toFixed(1)}か月分`),
    axis('信頼', end.trust, `政策信頼度 ${start.trust.toFixed(0)} → ${end.trust.toFixed(0)} 点`),
  ]
  const weights = [0.30, 0.25, 0.20, 0.15, 0.10]
  const average = axes.reduce((total, item, i) => total + weights[i] * item.score, 0)
  const ordered = [...axes].sort((a, b) => b.score - a.score)
  const lowest = ordered[ordered.length - 1]
  const score = Math.round(Math.min(average, 60 + lowest.score * 0.4))
  const rank = score >= 85 ? 'S' : score >= 75 ? 'A' : score >= 60 ? 'B' : score >= 45 ? 'C' : 'D'
  return {
    title: 'アステリア共和国 任期評価',
    summary: `${months}か月の統治で最も高い評価は「${ordered[0].label}」、今後の課題は「${lowest.label}」です。`,
    score, rank, axes,
  }
}
