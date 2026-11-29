import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  evaluateTerm, getProposals, previewSelection, reviewQuarter, validateSelection,
} from '../../../../packages/advisor-core/src/index.ts';
import {
  catchUp, createSession, fastForward, ratify, resolveEvent, resumeCrisis, type Session,
} from './session.ts';
import { StaleRevision, transact } from './storage.ts';

function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}

export type SaveStatus = 'loading' | 'saving' | 'saved' | 'error';
type Update = (state: Session, now: number) => Session;

export function useGame() {
  const [session, setSession] = useState<Session | null>(null);
  const [draft, setDraft] = useState<{ revision: number; ids: string[] }>({ revision: -1, ids: [] });
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef<Session | null>(null);
  const mounted = useRef(false);
  const acting = useRef(false);
  const channel = useRef<BroadcastChannel | null>(null);
  const syncQueued = useRef(false);

  const accept = useCallback((value: Session) => {
    if (!mounted.current || (latest.current && value.revision < latest.current.revision)) return;
    latest.current = value;
    setSession(prev => prev?.revision === value.revision ? prev : value);
    setSaveStatus('saved');
  }, []);

  const sync = useCallback(async () => {
    if (acting.current) {
      syncQueued.current = true;
      return;
    }
    try {
      let changed = false;
      const value = await transact(current => {
        const next = current ? catchUp(current, Date.now()) : createSession(randomSeed());
        changed = next !== current;
        return next;
      });
      accept(value);
      if (changed) channel.current?.postMessage(value.revision);
    } catch (e) {
      if (!mounted.current) return;
      setError(e instanceof Error ? e.message : '保存データを読み込めませんでした。');
      setSaveStatus('error');
    }
  }, [accept]);

  useEffect(() => {
    mounted.current = true;
    if (typeof BroadcastChannel !== 'undefined') {
      channel.current = new BroadcastChannel('macro-nation-session');
      channel.current.onmessage = event => {
        if (typeof event.data === 'number' && event.data > (latest.current?.revision ?? -1)) void sync();
      };
    }
    const onVisible = () => { if (!document.hidden) void sync(); };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    void sync();
    return () => {
      mounted.current = false;
      channel.current?.close();
      channel.current = null;
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [sync]);

  useEffect(() => {
    if (session?.phase !== 'running' || session.nextTickAt === null || saveStatus === 'error') return;
    const id = window.setTimeout(() => void sync(), Math.max(0, session.nextTickAt - Date.now()));
    return () => window.clearTimeout(id);
  }, [session, saveStatus, sync]);

  const act = useCallback(async (update: Update, revision: number) => {
    if (acting.current) return;
    acting.current = true;
    setBusy(true);
    setError(null);
    setSaveStatus('saving');
    try {
      const value = await transact(current => {
        if (!current) throw new Error('保存データを開き直してください。');
        const now = Date.now();
        // Process already-due ticks before input. A boundary reached while a tab slept
        // requires a fresh user decision and must never auto-confirm the new screen.
        const settled = catchUp(current, now);
        return settled.phase !== current.phase ? settled : update(settled, now);
      }, revision);
      accept(value);
      channel.current?.postMessage(value.revision);
    } catch (e) {
      if (!mounted.current) return;
      if (e instanceof StaleRevision) accept(e.latest);
      else setSaveStatus('error');
      setError(e instanceof Error ? e.message : '保存に失敗しました。');
    } finally {
      acting.current = false;
      if (mounted.current) {
        setBusy(false);
        if (syncQueued.current) {
          syncQueued.current = false;
          void sync();
        }
      }
    }
  }, [accept, sync]);

  const revision = session?.revision ?? -1;
  const selectedIds = useMemo(() => draft.revision === revision ? draft.ids : [], [draft, revision]);
  const proposals = useMemo(() => session?.phase === 'council' ? getProposals(session.game) : [], [session]);
  const validation = useMemo(() => session?.phase === 'council'
    ? validateSelection(session.game, proposals, selectedIds) : null, [session, proposals, selectedIds]);
  const preview = useMemo(() => session?.phase === 'council' && !validation
    ? previewSelection(session.game, proposals, selectedIds, session.pendingShock ?? undefined) : [], [session, validation, proposals, selectedIds]);
  const latestReview = useMemo(() => {
    if (!session) return null;
    const ended = session.decisions.filter(d => d.month + 3 <= session.game.month).at(-1);
    if (!ended) return null;
    const months = session.history.slice(ended.month, ended.month + 3);
    return reviewQuarter(ended.before, months[2]!.state, ended.proposals, months.flatMap(m => m.causes));
  }, [session]);
  const evaluation = useMemo(() => session?.phase === 'completed'
    ? evaluateTerm(session.initial, session.game) : null, [session]);

  return {
    session, selectedIds, proposals, validation, preview, latestReview, evaluation, busy, saveStatus, error,
    toggleProposal(id: string) {
      if (busy || !proposals.some(p => p.id === id)) return;
      setDraft(prev => {
        const ids = prev.revision === revision ? prev.ids : [];
        return { revision, ids: ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id] };
      });
    },
    clearSelection() { setDraft({ revision, ids: [] }); },
    ratify() { if (session?.phase === 'council' && !validation) return act((s, t) => ratify(s, selectedIds, t), revision); },
    fastForward() { if (session?.phase === 'running') return act(fastForward, revision); },
    resolveEvent(id: string) { if (session?.phase === 'event') return act((s, t) => resolveEvent(s, id, t), revision); },
    resumeCrisis() { if (session?.phase === 'crisis') return act(resumeCrisis, revision); },
    newGame(seed?: number) { if (session) return act(() => createSession(seed ?? randomSeed()), revision); },
    retry() { setError(null); return sync(); },
  };
}

export type GameController = ReturnType<typeof useGame>;
export type { Session, Decision, GameNotice } from './session.ts';
