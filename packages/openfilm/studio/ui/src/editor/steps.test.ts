import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, EditError } from '../../../server/ops.mjs';
import type { Film, Op } from '../api';
import { en } from '../i18n/en.ts';
import { zhCN } from '../i18n/zh-CN.ts';
import { brokenEditReason, dropStep, editRollbackResult, inTurn, moveStep, nextStep, pushStep, stepAction, type Steps } from './steps.ts';
import { inverse } from './undo.ts';

/* The edit history as the editor keeps it (use-film): ⌘Z pressed again and again goes back step by step and stops at
   the oldest, even when the agent removed what a step was about meanwhile. */

type Step = { undo: Op[]; redo: Op[]; label: string };
const empty = (): Steps<Step> => ({ done: [], undone: [] });
const film = (...tracks: object[][]): Film => ({ stage: { w: 1920, h: 1080 }, tracks: tracks.map((clips) => ({ clips })) as Film['tracks'] });
const ids = (f: Film) => f.tracks.map((t) => t.clips.map((c) => c.id));

/** An editor in short: edits and undos applied as use-film applies them, a refused one leaving the history. */
function editor(start: Film) {
  let value = start;
  let steps = empty();
  return {
    get film() { return value; },
    get steps() { return steps; },
    edit(ops: Op[], label: string) {
      const after = applyOps(structuredClone(value), ops) as Film;
      steps = pushStep(steps, { undo: inverse(value, after, ops), redo: ops, label });
      value = after;
    },
    /** what the agent wrote: the film is the folder's, the history stays */
    outside(next: Film) { value = next; },
    /** ⌘Z: null when it did something, else why not (nothing left, or the step could not be undone) */
    undo(): string | null {
      const one = nextStep(steps, 'undo');
      if (!one) return 'nothing to undo';
      try {
        value = applyOps(structuredClone(value), one.undo) as Film;
        steps = moveStep(steps, one, 'undo');
        return null;
      } catch (e) {
        assert.ok(e instanceof EditError, String(e));
        steps = dropStep(steps, one);
        return e.message;
      }
    },
  };
}

test('undo pressed past the start of the history stops at the oldest film and stays there', () => {
  const start = film([{ src: 'a.html', id: 'a' }, { src: 'b.html', id: 'b', at: 3 }], [{ src: 'c.html', id: 'c' }]);
  const ed = editor(start);
  ed.edit([{ op: 'remove', clip: 'a' }], 'remove a');
  ed.edit([{ op: 'props', edits: [{ clip: 'c', prop: 'at', value: 2 }] }], 'move c');
  for (let i = 0; i < 2; i++) assert.equal(ed.undo(), null);
  assert.deepEqual(ed.film, start);
  for (let i = 0; i < 6; i++) assert.equal(ed.undo(), 'nothing to undo');
  assert.deepEqual(ed.film, start);
  assert.deepEqual(ed.steps.done, []);
  assert.deepEqual(ed.steps.undone.map((s) => s.label), ['move c', 'remove a']);
});

test('a step whose clip the agent removed leaves the history, and the next undo takes the one before it', () => {
  const ed = editor(film([{ src: 'a.html', id: 'a' }], [{ src: 'b.html', id: 'b' }]));
  ed.edit([{ op: 'props', edits: [{ clip: 'a', prop: 'at', value: 1 }] }], 'move a');
  ed.edit([{ op: 'props', edits: [{ clip: 'b', prop: 'at', value: 2 }] }], 'move b');
  /* the agent writes the film again without b */
  ed.outside(film([{ src: 'a.html', id: 'a', at: 1 }]));
  const why = ed.undo();
  assert.match(why ?? '', /b/, 'says why it could not be undone');
  assert.deepEqual(ed.steps.done.map((s) => s.label), ['move a'], 'the refused step is gone, not tried again');
  assert.deepEqual(ed.steps.undone, []);
  assert.equal(ed.undo(), null);
  assert.deepEqual(ids(ed.film), [['a']]);
  assert.equal(ed.film.tracks[0].clips[0].at ?? 0, 0);
  /* and then it stops */
  for (let i = 0; i < 4; i++) assert.equal(ed.undo(), 'nothing to undo');
});

test('moving or dropping a step touches that step only', () => {
  const [a, b, c] = ['a', 'b', 'c'].map((label) => ({ undo: [], redo: [], label }));
  const s = pushStep(pushStep(pushStep(empty(), a), b), c);
  assert.equal(nextStep(s, 'undo'), c);
  assert.equal(nextStep(empty(), 'undo'), null);
  assert.equal(nextStep(empty(), 'redo'), null);
  /* one not on the list it would leave (dropped meanwhile) is not moved, and nothing else is in its place */
  const gone = dropStep(s, c);
  assert.equal(moveStep(gone, c, 'undo'), gone);
  assert.equal(moveStep(s, a, 'redo'), s);
  const undone = moveStep(s, c, 'undo');
  assert.deepEqual(undone, { done: [a, b], undone: [c] });
  assert.deepEqual(moveStep(undone, c, 'redo'), s);
  assert.deepEqual(dropStep(undone, c), { done: [a, b], undone: [] });
  /* a new edit ends what could be made again; the history keeps the last hundred */
  assert.deepEqual(pushStep(undone, a).undone, []);
  let long = empty();
  for (let i = 0; i < 120; i++) long = pushStep(long, { undo: [], redo: [], label: String(i) });
  assert.equal(long.done.length, 100);
  assert.equal(long.done[0].label, '20');
});

test('two undos pressed at once: the second looks for its step once the first is taken, its writes done', async () => {
  /* a move (film.html alone), then a paste (its page written first, its film.html part after) */
  let s: Steps<string> = { done: ['move', 'paste'], undone: [] };
  const turn = inTurn();
  const written: string[] = [];
  const undo = () => turn(async () => {
    const one = nextStep(s, 'undo');
    if (!one) return;
    s = moveStep(s, one, 'undo');
    if (one === 'paste') { await new Promise((done) => setTimeout(done, 20)); written.push('paste: page'); }
    written.push(`${one}: film`);
  });
  await Promise.all([undo(), undo()]);
  assert.deepEqual(written, ['paste: page', 'paste: film', 'move: film']);
  assert.deepEqual(s, { done: [], undone: ['paste', 'move'] });
  /* one that fails is done too: the next one is taken */
  const order: string[] = [];
  await Promise.all([turn(() => { throw new Error('refused'); }).catch(() => order.push('failed')), turn(() => { order.push('next'); })]);
  assert.deepEqual(order, ['failed', 'next']);
});

test('use-film refusal and rollback helpers localize messages and never return null on failure', () => {
  const lookupFrom = (dict: typeof en) => (key: string) => {
    const [section, field] = key.split('.') as ['project', keyof typeof en.project];
    return dict[section]?.[field] ?? key;
  };
  const tEn = lookupFrom(en);
  const tZh = lookupFrom(zhCN);

  assert.equal(brokenEditReason(null, tEn), null);
  assert.equal(brokenEditReason({ rev: 'missing', missing: true }, tEn), en.project.filmMissing);
  assert.equal(brokenEditReason({ rev: 'missing', missing: true }, tZh), zhCN.project.filmMissing);
  assert.equal(brokenEditReason({ rev: 'rev-broken', missing: false, detail: 'parse error line 4' }, tEn), 'parse error line 4');
  assert.equal(brokenEditReason({ rev: 'rev-broken', missing: false }, tEn), en.project.filmUnreadable);
  assert.equal(brokenEditReason({ rev: 'rev-broken', missing: false }, tZh), zhCN.project.filmUnreadable);

  // When a write fails and recovery sees a broken film, callers still get a non-null error string
  // while banner error duplication is suppressed.
  assert.deepEqual(editRollbackResult('disk write refused', 'broken', tEn), {
    error: 'disk write refused',
    setBannerError: false,
  });
  assert.deepEqual(editRollbackResult('', 'broken', tEn), {
    error: en.project.editSaveFailed,
    setBannerError: false,
  });
  assert.deepEqual(editRollbackResult('', 'broken', tZh), {
    error: zhCN.project.editSaveFailed,
    setBannerError: false,
  });
  assert.deepEqual(editRollbackResult('conflict', 'current', tEn), {
    error: 'conflict',
    setBannerError: true,
  });
});

test('stepAction allows pure outside-file undo/redo while film.html is broken and blocks film-touching steps', () => {
  // Pure outside-file step (e.g. caption/subtitle file edit with no film.html ops) stays undoable/redoable.
  assert.equal(stepAction(true, 0, true), 'outside-only');
  assert.equal(stepAction(true, 0, false), 'outside-only');

  // Any step that touches film.html is blocked while film.html is broken/missing.
  assert.equal(stepAction(true, 1, true), 'blocked');
  assert.equal(stepAction(false, 2, true), 'blocked');
  assert.equal(stepAction(false, 0, true), 'blocked');

  // Healthy film dispatches combined, film-only, and noop steps normally.
  assert.equal(stepAction(true, 1, false), 'outside-and-film');
  assert.equal(stepAction(false, 1, false), 'film-only');
  assert.equal(stepAction(false, 0, false), 'noop');
});
