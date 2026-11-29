import assert from 'node:assert/strict';
import test from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import { getProposals, previewSelection } from '../../../../packages/advisor-core/src/index.ts';
import {
  catchUp, createSession, fastForward, MONTH_MS, ratify, resolveEvent, resumeCrisis, type Session,
} from './session.ts';
import { StaleRevision, transact } from './storage.ts';

const START = 100_000;
const seed = 912;
const day = 24 * 3_600_000;

function vote(session: Session, now: number): Session {
  const ids = session.decisions.length === 0 ? [getProposals(session.game)[0]!.id] : [];
  return ratify(session, ids, now);
}

test('a vote is applied once and its quarter stops at month three for every clock path', () => {
  const opening = createSession(seed);
  assert.deepEqual(catchUp(opening, START + 400 * day), opening);
  const running = vote(opening, START);
  assert.equal(running.pendingActions.length, 1);
  assert.equal(catchUp(running, START + MONTH_MS - 1), running);
  const month1 = catchUp(running, START + MONTH_MS);
  assert.equal(month1.game.month, 1);
  assert.equal(month1.pendingActions.length, 0);
  const now = START + 3 * MONTH_MS;
  const timed = catchUp(month1, now);
  const offline = catchUp(JSON.parse(JSON.stringify(running)), START + day);
  assert.deepEqual(timed, offline);
  assert.deepEqual(fastForward(running, now), offline);
  assert.equal(timed.phase, 'council');
  assert.equal(timed.game.month, 3);
  assert.deepEqual(timed.history.map(m => m.state.month), [1, 2, 3]);
  assert.equal(timed.decisions.length, 1);
  assert.equal(timed.game.actions.length, 1);
  assert.equal(timed.nextTickAt, null);
});

test('48 months, sixteen votes, event stops and save/reload agree between all three delivery modes', () => {
  const modes = ['fast', 'real', 'offline'] as const;
  const finals = modes.map(mode => {
    let s = createSession(seed);
    let now = START;
    for (let steps = 0; s.phase !== 'completed' && steps < 200; steps++) {
      if (s.phase === 'council') s = vote(s, now);
      else if (s.phase === 'event') {
        assert.strictEqual(catchUp(s, now + day), s);
        assert.strictEqual(fastForward(s, now + day), s);
        assert.throws(() => resolveEvent(s, 'unknown', now));
        s = resolveEvent(s, s.notice!.choices[1]!.id, now);
      } else if (s.phase === 'crisis') {
        assert.strictEqual(catchUp(s, now + day), s);
        s = resumeCrisis(s, now);
      } else {
        now += mode === 'real' ? MONTH_MS : day;
        s = mode === 'fast' ? fastForward(s, now) : catchUp(s, now);
      }
      if (mode === 'offline') s = JSON.parse(JSON.stringify(s)) as Session;
    }
    assert.equal(s.phase, 'completed');
    assert.equal(s.game.month, 48);
    assert.equal(s.decisions.length, 16);
    assert.equal(s.history.length, 48);
    assert.equal(s.notices.filter(e => e.choice !== '進行を再開').length, 4);
    assert.equal(s.nextTickAt, null);
    return s;
  });
  assert.deepEqual(finals[0], finals[1]);
  assert.deepEqual(finals[0], finals[2]);
});

test('an event on a council boundary pauses before voting and the next forecast includes the chosen response', () => {
  let s = createSession(3);
  for (let quarter = 0; quarter < 3; quarter++) {
    s = fastForward(ratify(s, [], START), START);
  }
  assert.equal(s.game.month, 9);
  assert.equal(s.phase, 'event');
  s = resolveEvent(s, 'conserve', START);
  assert.equal(s.phase, 'council');
  assert.ok(s.pendingShock);
  const offers = getProposals(s.game);
  const ids = [offers[0]!.id];
  const forecast = previewSelection(s.game, offers, ids, s.pendingShock);
  s = fastForward(ratify(s, ids, START), START);
  assert.equal(s.game.month, 12);
  assert.equal(s.pendingShock, null);
  assert.equal(s.game.inflation, forecast[0]!.projected.inflation);
  assert.equal(s.game.gdp, forecast[0]!.projected.gdp);
  assert.equal(s.game.shocks.length, 1);
});

test('a critical reserve position stops immediately and needs explicit acknowledgement', () => {
  const original = createSession(seed);
  const s = ratify({ ...original, game: { ...original.game, reserves: 1.2 } }, [], START);
  const halted = fastForward(s, START);
  assert.equal(halted.phase, 'crisis');
  assert.equal(halted.game.month, 1);
  assert.equal(catchUp(halted, START + day), halted);
  const resumed = resumeCrisis(halted, START + day);
  assert.equal(resumed.phase, 'running');
  assert.equal(resumed.nextTickAt, START + day + MONTH_MS);
  const council = fastForward(resumed, START + day);
  assert.equal(council.phase, 'council');
  assert.equal(council.game.month, 3);
});

test('concurrent writers can adopt only once; simultaneous clock updates cannot advance twice', async () => {
  const factory = new IDBFactory();
  const initial = await transact(() => createSession(seed), undefined, factory);
  const adopt = () => transact(s => vote(s!, START), initial.revision, factory);
  const attempts = await Promise.allSettled([adopt(), adopt()]);
  assert.equal(attempts.filter(r => r.status === 'fulfilled').length, 1);
  const conflict = attempts.find(r => r.status === 'rejected');
  assert.ok(conflict?.reason instanceof StaleRevision);
  const clock = () => transact(s => catchUp(s!, START + MONTH_MS), undefined, factory);
  const [first, second] = await Promise.all([clock(), clock()]);
  assert.deepEqual(first, second);
  assert.equal(first.game.month, 1);
  assert.equal(first.decisions.length, 1);
  assert.equal(first.game.actions.length, 1);
  await assert.rejects(transact(() => { throw new Error('interrupted'); }, first.revision, factory), /interrupted/);
  const reloaded = await transact(s => s!, undefined, factory);
  assert.deepEqual(reloaded, first);
});
