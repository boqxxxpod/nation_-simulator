import {
  getProposals,
  getSelectedActions,
  validateSelection,
  type Proposal,
} from '../../../../packages/advisor-core/src/index.ts';
import {
  advanceMonth,
  createInitialState,
  type EconomyState,
  type MonthResult,
  type PolicyAction,
} from '../../../../packages/simulation-engine/src/index.ts';

export const MONTH_MS = 5 * 60_000;
export const TERM_MONTHS = 48;
export type Phase = 'council' | 'running' | 'event' | 'crisis' | 'completed';
type Shock = NonNullable<Parameters<typeof advanceMonth>[2]>;

export interface Decision {
  /** Elapsed months before the first tick implementing this vote. */
  month: number;
  proposals: Proposal[];
  before: EconomyState;
}

export interface GameNotice {
  title: string;
  description: string;
  choices: { id: string; label: string; description: string; shock?: Shock }[];
}

export interface Session {
  version: 1;
  revision: number;
  phase: Phase;
  initial: EconomyState;
  game: EconomyState;
  history: MonthResult[];
  decisions: Decision[];
  notices: { month: number; title: string; choice: string }[];
  notice: GameNotice | null;
  nextTickAt: number | null;
  pendingActions: PolicyAction[];
  pendingShock: Shock | null;
  crisisAnnounced: boolean;
}

export function createSession(seed: number): Session {
  const initial = createInitialState(seed >>> 0);
  return {
    version: 1, revision: 0, phase: 'council', initial, game: initial,
    history: [], decisions: [], notices: [], notice: null, nextTickAt: null,
    pendingActions: [], pendingShock: null, crisisAnnounced: false,
  };
}

export function ratify(session: Session, ids: readonly string[], now: number): Session {
  if (session.phase !== 'council') throw new Error('この会議はすでに終了しました。');
  const proposals = getProposals(session.game);
  const invalid = validateSelection(session.game, proposals, [...ids]);
  if (invalid) throw new Error(invalid);
  const decision = {
    month: session.game.month,
    proposals: proposals.filter(proposal => ids.includes(proposal.id)),
    before: session.game,
  };
  return {
    ...session,
    phase: 'running',
    nextTickAt: now + MONTH_MS,
    decisions: [...session.decisions, decision],
    pendingActions: getSelectedActions(proposals, [...ids]),
  };
}

const ENERGY_NOTICE: GameNotice = {
  title: '輸入燃料の価格が上昇',
  description: 'エネルギー輸入業者から価格改定の通知が届きました。政府の対応を選んでください。',
  choices: [
    { id: 'pass-through', label: '価格改定を受け入れる', description: '供給を維持しますが、燃料費が物価を押し上げます。',
      shock: { inflation: 0.35, label: '輸入燃料の値上がり' } },
    { id: 'conserve', label: '節電・節燃を要請する', description: '価格上昇を和らげますが、産業の稼働が一時的に落ちます。',
      shock: { growth: -0.18, inflation: 0.10, label: '燃料高への節約要請' } },
  ],
};

const TRADE_NOTICE: GameNotice = {
  title: '近隣国からの大型受注',
  description: '企業に輸出の打診が届きました。供給力には限りがあり、国内向けの納品にも影響します。',
  choices: [
    { id: 'export', label: '輸出を後押しする', description: '生産を押し上げ、国内の品薄による物価上昇も招きます。',
      shock: { growth: 0.25, inflation: 0.18, label: '追加輸出の受注' } },
    { id: 'domestic', label: '国内供給を優先する', description: '追加需要の一部だけを引き受け、国内の価格変動を抑えます。',
      shock: { growth: 0.06, label: '国内向け供給の維持' } },
  ],
};

function eventForMonth(game: EconomyState): GameNotice | null {
  // Each window has its own deterministic schedule independent of the economic RNG.
  const year = Math.floor((game.month - 1) / 12);
  const offset = (Math.imul(game.seed ^ year, 2654435761) >>> 0) % 3;
  if (game.month !== year * 12 + 7 + offset) return null;
  return year % 2 === 0 ? ENERGY_NOTICE : TRADE_NOTICE;
}

function crisisForState(game: EconomyState): GameNotice | null {
  const issue = game.inflation >= 8 ? '消費者物価の前年比上昇率が8%に達しました。'
    : game.unemployment >= 10 ? '失業率が10%に達しました。'
    : game.reserves <= 2 ? '外貨準備が輸入2か月分以下に落ち込みました。'
    : null;
  return issue ? { title: '緊急経済報告', description: issue + '指標を確認してから進行を再開してください。', choices: [] } : null;
}

function continueFromMonth(session: Session, now: number): Session {
  if (session.game.month >= TERM_MONTHS)
    return { ...session, phase: 'completed', notice: null, nextTickAt: null };
  const crisis = crisisForState(session.game);
  if (crisis && !session.crisisAnnounced)
    return { ...session, phase: 'crisis', notice: crisis, nextTickAt: null, crisisAnnounced: true };
  const council = session.game.month % 3 === 0;
  return {
    ...session, phase: council ? 'council' : 'running', notice: null,
    nextTickAt: council ? null : now + MONTH_MS,
    crisisAnnounced: Boolean(crisis),
  };
}

function tick(session: Session, at: number): Session {
  const result = advanceMonth(session.game, session.pendingActions, session.pendingShock ?? undefined);
  const next: Session = {
    ...session, game: result.state, history: [...session.history, result],
    pendingActions: [], pendingShock: null,
  };
  const notice = eventForMonth(next.game);
  if (next.game.month < TERM_MONTHS && notice)
    return { ...next, phase: 'event', notice, nextTickAt: null };
  return continueFromMonth(next, at);
}

export function catchUp(session: Session, now: number): Session {
  let next = session;
  while (next.phase === 'running' && next.nextTickAt !== null && next.nextTickAt <= now)
    next = tick(next, next.nextTickAt);
  return next;
}

export function fastForward(session: Session, now: number): Session {
  let next = session;
  while (next.phase === 'running') next = tick(next, now);
  return next;
}

export function resolveEvent(session: Session, id: string, now: number): Session {
  if (session.phase !== 'event' || !session.notice) throw new Error('現在、回答待ちのイベントはありません。');
  const choice = session.notice.choices.find(item => item.id === id);
  if (!choice) throw new Error('表示された対応から選んでください。');
  return continueFromMonth({
    ...session, pendingShock: choice.shock ?? null,
    notices: [...session.notices, { month: session.game.month, title: session.notice.title, choice: choice.label }],
  }, now);
}

export function resumeCrisis(session: Session, now: number): Session {
  if (session.phase !== 'crisis' || !session.notice) throw new Error('現在、危機による停止はありません。');
  return continueFromMonth({
    ...session,
    notices: [...session.notices, { month: session.game.month, title: session.notice.title, choice: '進行を再開' }],
  }, now);
}
