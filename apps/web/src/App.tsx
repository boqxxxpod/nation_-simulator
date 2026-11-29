import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Activity, ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3, Building2, BookOpen, BookOpenText, CalendarDays, ChevronRight, CircleHelp, Clock3, Coins, Flag, Gavel, History, Landmark, LayoutDashboard, ListChecks, Menu, Minus, Scale, ShieldCheck, SkipForward, UsersRound, Wallet, X } from 'lucide-react'
import { advanceMonth, type MetricKey } from '../../../packages/simulation-engine/src/index'
import type { Proposal } from '../../../packages/advisor-core/src/index'
import { useGame } from './game/useGame'
import { Council, Records, Results } from './ui/Council'
import { EconomyChart } from './ui/EconomyChart'
import './theme.css'

type Game = ReturnType<typeof useGame>
type Page = 'overview' | 'council' | 'records' | 'results' | 'guide'
const pages: Record<Page, string> = { overview: '国家概況', council: '政策会議', records: '政務記録', results: '任期の評価', guide: 'プレイガイド' }
const stateNames = { council: '政策会議中', running: '国家運営中', event: '対応待ち', crisis: '危機対応', completed: '任期満了' }
const money = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 1, minimumFractionDigits: 1 })
function period(month: number) {
  const m = Math.min(month, 47)
  return { year: Math.floor(m / 12) + 1, quarter: Math.floor(m % 12 / 3) + 1, number: Math.floor(m / 3) + 1 }
}

const metrics: { key: MetricKey; label: string; unit: string; icon: LucideIcon; theme: string }[] = [
  { key: 'gdp', label: '実質GDP指数', unit: '', icon: BarChart3, theme: 'green' },
  { key: 'inflation', label: '物価上昇率', unit: '%', icon: Coins, theme: 'amber' },
  { key: 'unemployment', label: '失業率', unit: '%', icon: UsersRound, theme: 'blue' },
  { key: 'trust', label: '政策信頼度', unit: 'pt', icon: ShieldCheck, theme: 'plum' },
]
function MetricCards({ session }: { session: NonNullable<Game['session']> }) {
  const state = session.game
  const outlook = useMemo(() => {
    const states = [state]
    for (let i = 0; i < 6; i++) states.push(advanceMonth(states[i], i === 0 ? session.pendingActions : [], i === 0 ? session.pendingShock ?? undefined : undefined).state)
    return states
  }, [state, session.pendingActions, session.pendingShock])
  return <div className="metrics">{metrics.map(({ key, label, unit, icon: Icon, theme }) => {
    const values = outlook.map(point => point[key])
    const delta = values[6] - values[0], min = Math.min(...values), range = Math.max(...values) - min
    const ys = values.map(v => range < .005 ? 21 : 34 - 27 * (v - min) / range)
    const stroke = ys.map((y, i) => (i ? 'L' : 'M') + (2 + i * 11.7) + ' ' + y).join(' ')
    const Change = delta >= .05 ? ArrowUpRight : delta <= -.05 ? ArrowDownRight : Minus
    return <article className={'metric ' + theme} key={key}>
      <div className="metric-title"><span className="metric-icon"><Icon size={17} /></span>{label}</div>
      <div className="metric-value">{money.format(state[key])}<small>{unit}</small></div>
      <div className="metric-foot"><Change size={13} /><span>{delta > .049 ? '+' : ''}{money.format(Math.abs(delta) < .05 ? 0 : delta)}</span><span className="metric-caption">6か月予測</span></div>
      <svg className="spark" viewBox="0 0 75 44" role="img" aria-label={label + 'の現状維持時の6か月予測'}>
        <path d={stroke + ' L72.2 42 L2 42Z'} fill="currentColor" opacity=".08" />
        <path d={stroke} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </article>
  })}</div>
}
const familyIcons: Record<Proposal['action']['kind'], LucideIcon> = { rate: Landmark, tax: Wallet, investment: Building2, tariff: Scale, fx: Coins }
function Overview({ game, goto }: { game: Game; goto: (p: Page) => void }) {
  const s = game.session!
  const { year, quarter, number } = period(s.game.month)
  const btn = s.phase === 'council' ? '政策会議を開く' : s.phase === 'running' ? '次の会議まで進める' : s.phase === 'completed' ? '任期の評価を見る' : '対応を確認する'
  const ButtonIcon = s.phase === 'running' ? SkipForward : s.phase === 'council' ? Gavel : BookOpenText
  function heroAction() {
    if (s.phase === 'running') game.fastForward()
    else if (s.phase === 'completed') goto('results')
    else if (s.phase === 'council') goto('council')
    else document.getElementById('notice')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
  const currentDecision = s.decisions.at(-1)
  const proposed = s.phase === 'council'
  const agenda = proposed ? game.proposals : currentDecision?.proposals ?? []
  const history = useMemo(() => [s.initial, ...s.history.map(entry => entry.state)], [s.initial, s.history])
  return <>
    <div className="page-heading"><h1>国家概況</h1><span className="period"><CalendarDays size={16}/>就任{year}年目<span className="period-rule"/>第{quarter}四半期</span></div>
    <section className="hero">
      <div className="hero-info"><div className="scenario"><Flag size={13} fill="currentColor" /> SCN-01 <span/> 物価高と成長鈍化</div>
      <h2>アステリア共和国</h2><p>{s.phase === 'completed' ? '4年間の任期が終了しました。政策の成果を振り返りましょう。' : s.game.month === 0 ? '物価が上がり、成長が鈍るなか、あなたの政権が発足します。' : '経済の動きを読み、次の四半期の方針を定めましょう。'}</p>
      <button className="hero-cta" disabled={game.busy} onClick={heroAction}><ButtonIcon size={15}/>{btn}<ArrowRight size={16}/></button></div>
    </section>
    {(s.phase === 'event' || s.phase === 'crisis') && <GameAlert game={game}/>}
    <section className="economy-section"><div className="section-heading"><h2><Activity/>主要経済指標</h2><span>就任から {s.game.month} か月</span></div><MetricCards session={s} /></section>
    <div className="overview-lower">
      <EconomyChart history={history}/>
      <section className="agenda panel"><div className="agenda-header"><h2>{proposed ? '閣僚からの提案' : '直近の採決'}</h2><span className="tag">第{number}回会議</span></div>
      <div className="agenda-list">{agenda.slice(0,3).map(p => { const Icon = familyIcons[p.action.kind];return <button key={p.id} onClick={() => goto(proposed ? 'council' : 'records')} className="agenda-item"><span className={'agenda-icon agenda-' + p.action.kind}><Icon size={17}/></span><span><small>{p.minister}</small><b>{p.title}</b></span><ChevronRight size={15}/></button>})}
      {!agenda.length && <p className="muted">今期は新たな政策の採用を見送りました。</p>}</div>
      <button className="text-link" onClick={() => goto(proposed ? 'council' : 'records')}>{proposed ? 'すべての提案を見る' : '政務記録を見る'}<ArrowRight size={14}/></button></section>
    </div>
  </>
}
function GameAlert({ game }: { game: Game }) {
  const session = game.session
  if (!session?.notice) return null
  return <section id="notice" className="notice panel" aria-live="polite"><div className="minor-label"><Flag size={14}/> {stateNames[session.phase]}</div><h2>{session.notice.title}</h2><p>{session.notice.description}</p>
    {session.notice.choices.map(c => <button className="notice-choice" key={c.id} disabled={game.busy} onClick={() => game.resolveEvent(c.id)}><strong>{c.label}</strong><span>{c.description}</span></button>)}
    {session.phase === 'crisis' && <button className="solid-btn" disabled={game.busy} onClick={game.resumeCrisis}>状況を確認し、進行を再開</button>}</section>
}
function Guide() {
  return <><div className="page-heading"><h1>プレイガイド</h1></div><section className="guide panel"><h2>アステリア共和国での4年間</h2><p>任期は48か月。3か月ごとの政策会議で、何を優先し、どの負担を引き受けるかを決めます。</p>
  {[
    [Landmark, '国家の現在地を読む', '国家概況には実質GDP、物価、失業率、政策信頼度が表示されます。指標カードの予測は、今から新しい政策を入れずに6か月進めた場合の変化です。'],
    [ListChecks, '閣僚案を比べて採決する', '各案の狙いと副作用を読み、最大3案を組み合わせます。採決前に3・6・12か月先の見通しを確認できます。すべて見送ることもできます。'],
    [Clock3, '政策が効く時間を待つ', '採決後は実時間5分で1か月進みます。「次の会議まで進める」で早送りできます。対応が必要なイベントや危機が起きた月には、時計が止まります。'],
    [History, '結果から次の方針を考える', '次の会議と政務記録では、前回の政策と指標が変わった理由を確認できます。同じ端末・ブラウザで再度開くと、自動保存した続きから再開します。']
  ].map(([IconValue, title, body]) => {const Icon = IconValue as LucideIcon;return <article key={String(title)}><Icon size={21}/><div><h3>{String(title)}</h3><p>{String(body)}</p></div></article>})}</section></>
}
function App() {
  const game = useGame()
  const [page, setPage] = useState<Page>('overview')
  const [menu, setMenu] = useState(false)
  const closeBtn = useRef<HTMLButtonElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const [resetOpen, setResetOpen] = useState(false)
  const resetDialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (resetOpen && !resetDialog.current?.open) resetDialog.current?.showModal()
    else if (!resetOpen) resetDialog.current?.close()
  }, [resetOpen])
  useEffect(() => {
    if (!menu) return
    closeBtn.current?.focus()
    const escape = (e: KeyboardEvent) => {if (e.key === 'Escape') { setMenu(false); menuButton.current?.focus() }}
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [menu])
  const s = game.session
  function go(next: Page) { setPage(next); setMenu(false); window.scrollTo(0, 0) }
  const nav = (key: Page, Icon: LucideIcon) => <button key={key} className={'nav-item' + (page === key ? ' active' : '')} aria-current={page === key ? 'page' : undefined} onClick={() => go(key)}><Icon size={18}/><span>{pages[key]}</span>{key === 'council' && s?.phase === 'council' && <i className="nav-dot"/>}</button>
  return <div className="layout">
    {menu && <button className="nav-scrim" aria-label="メニューを閉じる" onClick={() => setMenu(false)}/>}
    <aside className={'sidebar' + (menu ? ' open' : '')} aria-label="メインメニュー">
      <button className="brand" aria-label="Macro Nation 国家概況" onClick={() => go('overview')}><img src={import.meta.env.BASE_URL + 'icon.svg'} alt=""/><span>Macro Nation<small>国家運営シミュレーション</small></span></button>
      <button ref={closeBtn} className="close-menu" onClick={() => setMenu(false)} aria-label="閉じる"><X size={20}/></button>
      <div className="side-rule"/><p className="nav-label">政務メニュー</p>
      <nav>{nav('overview', LayoutDashboard)}{nav('council', Landmark)}{nav('records', BookOpenText)}{s?.phase === 'completed' && nav('results', Flag)}</nav>
      <div className="side-rule small"/>{nav('guide', BookOpen)}
      <div className="side-bottom"><div className="term-label"><Flag size={15}/> 政権の任期 <span>{s?.game.month ?? 0} / 48か月</span></div><div className="term-progress"><i style={{width: ((s?.game.month ?? 0) / 48 * 100) + '%'}}/></div>
      <div className="office"><span className="office-icon"><Landmark size={21}/></span><span><strong>大統領府</strong><small>アステリア共和国</small></span></div></div>
    </aside>
    <div className="workspace"><header className="topbar"><div className="breadcrumb"><button ref={menuButton} className="mobile-menu" aria-label="メニューを開く" aria-expanded={menu} onClick={() => setMenu(true)}><Menu size={21}/></button><Landmark size={17}/><span>大統領府</span><ChevronRight size={12}/><strong>{pages[page]}</strong></div>
      <div className="tools"><span className={'save-status status-' + game.saveStatus}><i/>{game.saveStatus === 'saved' ? '自動保存済み' : game.saveStatus === 'error' ? '保存エラー' : game.saveStatus === 'loading' ? '読込中' : '保存中'}</span><span className="top-rule"/><button aria-label="プレイガイドを開く" title="プレイガイド" onClick={() => go('guide')}><CircleHelp size={19}/></button></div></header>
    <main className="main" id="main">
    {game.error && <div className="error" role="alert">{game.error} <button onClick={game.retry}>再読み込み</button></div>}
    {!s ? <p role="status">国家の記録を読み込んでいます…</p> : page === 'overview' ? <Overview game={game} goto={go}/> : page === 'council' ? <><GameAlert game={game}/><Council game={game} onOverview={() => go('overview')}/></> : page === 'records' ? <Records game={game} onOverview={() => go('overview')}/> : page === 'results' ? <Results game={game} onOverview={() => go('overview')}/> : <Guide/>}
    {page === 'guide' && s && <button className="reset-link" onClick={() => setResetOpen(true)}>新しい任期を始める</button>}
    </main></div>
    <dialog ref={resetDialog} aria-labelledby={titleId} onClose={() => setResetOpen(false)}><h2 id={titleId}>新しい任期を始めますか？</h2><p>この端末の現在の政務記録は、新しい任期で上書きされます。</p><div className="dialog-actions"><button onClick={() => setResetOpen(false)}>戻る</button><button className="solid-btn" onClick={() => {game.newGame();setResetOpen(false);go('overview')}}>新しい任期を始める</button></div></dialog>
  </div>
}
export default App
