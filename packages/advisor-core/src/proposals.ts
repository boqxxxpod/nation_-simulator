import type { EconomyState, PolicyAction } from '../../domain/src/index.ts'
import { getPolicyConstraint, policyCost } from '../../simulation-engine/src/index.ts'

export interface Proposal {
  id: string
  title: string
  minister: string
  portfolio: string
  summary: string
  benefit: string
  tradeoff: string
  lag: string
  action: PolicyAction
  cost: number
}

interface CabinetBrief extends Omit<Proposal, 'id' | 'cost'> {
  key: string
  priority: (state: EconomyState) => number
}

// Priorities determine what the cabinet discusses. They never change the model.
const briefs: CabinetBrief[] = [
  {
    key: 'price-stability', minister: '金融担当相', portfolio: '金融政策',
    title: '政策金利を引き上げる', action: { kind: 'rate', amount: 0.5 },
    summary: '物価高を鎮めるため、政策金利を0.5ポイント引き上げます。',
    benefit: '自国通貨を支え、需要と輸入物価を通じてインフレを抑えます。',
    tradeoff: '借入費用が上がり、設備投資と雇用の回復が遅れます。',
    lag: '為替が先に反応し、需要や物価には数か月かけて波及します。',
    priority: s => 42 + (s.inflation - 2) * 12,
  },
  {
    key: 'infrastructure', minister: '産業担当相', portfolio: '公共事業',
    title: 'インフラ投資を拡大する', action: { kind: 'investment', amount: 1 },
    summary: '雇用を支えるため、年間GDPの1%をインフラ整備に投じます。',
    benefit: '工事の発注が需要を支え、整備後には国の生産能力も高まります。',
    tradeoff: '公債残高が増えます。工事の集中は資材価格を押し上げます。',
    lag: '政府支出が先行し、雇用と供給力の改善は後から現れます。',
    priority: s => 52 + (s.unemployment - 5) * 8 + (s.capacity - 70) * 0.15,
  },
  {
    key: 'household-relief', minister: '生活担当相', portfolio: '税制',
    title: '消費税を引き下げる', action: { kind: 'tax', amount: -1 },
    summary: '家計の負担を軽くするため、消費税を1ポイント引き下げます。',
    benefit: '買い物の負担が下がり、家計の消費を後押しします。',
    tradeoff: '税収が減るため、景気を支えるほど財政に余裕がなくなります。',
    lag: '価格に先に反映され、消費と税収には順次表れます。',
    priority: s => 48 + (s.inflation - 2) * 1.5 + (s.unemployment - 5) * 3,
  },
  {
    key: 'revenue', minister: '財務相', portfolio: '財政再建',
    title: '歳入の基盤を強化する', action: { kind: 'tax', amount: 1 },
    summary: '債務の増加に備え、消費税を1ポイント引き上げます。',
    benefit: '税収を確保し、将来の政策に使える財政余力を守ります。',
    tradeoff: '店頭価格が上がり、家計の消費が弱まります。',
    lag: '価格と税収に先に効き、需要の減速は後から表れます。',
    priority: s => 30 + (s.debt - 75) * 1.8,
  },
  {
    key: 'industrial-tariff', minister: '通商担当相', portfolio: '通商政策',
    title: '輸入品の関税を引き上げる', action: { kind: 'tariff', amount: 5 },
    summary: '国内の生産者を支えるため、輸入品の関税を5ポイント引き上げます。',
    benefit: '輸入品に対する国内産業の競争条件が改善します。',
    tradeoff: '輸入資材に頼る企業では原価が上がり、家計にも価格上昇が及びます。',
    lag: '輸入価格に先に効き、産業の生産調整には時間がかかります。',
    priority: s => 41 + (s.unemployment - 5) * 3 - (s.inflation - 3) * 2,
  },
  {
    key: 'currency-support', minister: '国際金融担当相', portfolio: '為替政策',
    title: '自国通貨買いで相場を支える', action: { kind: 'fx', amount: 0.5 },
    summary: '通貨安による輸入負担を抑えるため、年間GDPの0.5%相当の外貨を売ります。',
    benefit: '通貨を買い支え、輸入価格の上昇を和らげます。',
    tradeoff: '外貨準備を消費します。介入の効果は時間とともに薄れます。',
    lag: '為替は実施月から動き、輸入物価を通じて家計に波及します。',
    priority: s => 37 + (s.fx - 100) * 5 + (s.inflation - 3) * 2,
  },
  {
    key: 'credit-relief', minister: '雇用担当相', portfolio: '雇用対策',
    title: '利下げで投資を支える', action: { kind: 'rate', amount: -0.5 },
    summary: '企業の借入負担を軽くするため、政策金利を0.5ポイント引き下げます。',
    benefit: '企業が投資しやすくなり、遅れて雇用の改善につながります。',
    tradeoff: '通貨安と輸入価格の上昇で、インフレが強まる可能性があります。',
    lag: '資金調達環境が先に変わり、雇用への効果には時間差があります。',
    priority: s => 34 + (s.unemployment - 5) * 9 + (s.rate - 2.5) * 5,
  },
]

export function getProposals(state: EconomyState): Proposal[] {
  const scored = briefs.map(brief => {
    const recent = state.actions.filter(a =>
      a.kind === brief.action.kind && Math.sign(a.amount) === Math.sign(brief.action.amount)
      && state.month - a.month < 6)
    return { brief, score: brief.priority(state) - 12 * recent.length }
  })
  scored.sort((a, b) => b.score - a.score)
  return scored.slice(0, 4).map(({ brief }) => {
    const { key, priority: _priority, ...details } = brief
    return { ...details, action: { ...brief.action }, id: `q${Math.floor(state.month / 3) + 1}-${key}`, cost: policyCost(brief.action) }
  })
}

export function getSelectedActions(proposals: readonly Proposal[], ids: readonly string[]): PolicyAction[] {
  const selected = new Set(ids)
  return proposals.filter(p => selected.has(p.id)).map(p => ({ ...p.action }))
}

export function validateSelection(state: EconomyState, proposals: readonly Proposal[], ids: readonly string[]): string | null {
  if (ids.length > 3) return '採決できるのは3案までです。選択中の案を一つ外してください。'
  if (new Set(ids).size !== ids.length) return '同じ提案を重ねて採用することはできません。'
  const selected = proposals.filter(p => ids.includes(p.id))
  if (selected.length !== ids.length) return 'この政策会議の提案を選び直してください。'
  const kinds = new Set<PolicyAction['kind']>()
  for (const proposal of selected) {
    if (kinds.has(proposal.action.kind)) {
      return `同じ政策手段への指示が競合します。「${proposal.title}」との同時採用はできません。`
    }
    kinds.add(proposal.action.kind)
  }
  return getPolicyConstraint(state, selected.map(p => p.action))
}
