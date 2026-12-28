/**
 * The edit history's two lists: the steps done (oldest first) and the steps undone (the last one undone last). Plain
 * functions, so the editor (use-film) and its tests move steps the same way.
 */
export type Steps<S> = { done: S[]; undone: S[] };

/** How many steps are kept: the oldest go first. */
const KEPT = 100;

/** A new step: it goes on the done list, and what was undone cannot be made again. */
export function pushStep<S>(s: Steps<S>, one: S): Steps<S> {
  return { done: [...s.done.slice(-(KEPT - 1)), one], undone: [] };
}

/**
 * `one` undone or made again: it moves to the other list. Only that step moves, so a list changed meanwhile (a step
 * left out) never moves another one, and never one that is not there.
 */
export function moveStep<S>(s: Steps<S>, one: S, kind: 'undo' | 'redo'): Steps<S> {
  const [from, to] = kind === 'undo' ? [s.done, s.undone] : [s.undone, s.done];
  if (!from.includes(one)) return s;
  const left = from.filter((x) => x !== one);
  const moved = [...to, one];
  return kind === 'undo' ? { done: left, undone: moved } : { done: moved, undone: left };
}

/** `one` cannot be undone or made again (what it was about changed since, elsewhere): it leaves both lists. */
export function dropStep<S>(s: Steps<S>, one: S): Steps<S> {
  return { done: s.done.filter((x) => x !== one), undone: s.undone.filter((x) => x !== one) };
}

/** The step the next undo or redo takes, or null at the end of the history (nothing is done then). */
export function nextStep<S>(s: Steps<S>, kind: 'undo' | 'redo'): S | null {
  const list = kind === 'undo' ? s.done : s.undone;
  return list.length ? list[list.length - 1] : null;
}

/**
 * Tasks taken one at a time, each once the one before it is done (failed: done too): undo, redo and the history's
 * jumps, so a step whose writes wait (another file first) is taken before the next one is looked for.
 */
export function inTurn(): <T>(task: () => T | Promise<T>) => Promise<T> {
  let last: Promise<unknown> = Promise.resolve();
  return (task) => {
    const run = last.then(task);
    last = run.catch(() => {});
    return run;
  };
}

export type BrokenFilmRefusal = { rev: string; missing: boolean; detail?: string };

/** Non-null localized refusal reason returned by `useFilm().edit()` when `film.html` is broken or missing. */
export function brokenEditReason(broken: BrokenFilmRefusal | null, t: (key: string) => string): string | null {
  if (!broken) return null;
  if (broken.missing) return t('project.filmMissing');
  return broken.detail || t('project.filmUnreadable');
}

/** Outcome of a failed write after attempting recovery: never reports null (success) on rollback. */
export function editRollbackResult(why: string, recovered: string, t: (key: string) => string): { error: string; setBannerError: boolean } {
  return { error: why || t('project.editSaveFailed'), setBannerError: recovered !== 'broken' };
}

/**
 * Dispatch decision for an undo/redo step. Pure outside-file steps (such as caption edits with no film ops)
 * remain undoable/redoable even when `film.html` is temporarily broken or missing; steps touching `film.html`
 * are blocked while broken so history is never dropped.
 */
export function stepAction(
  hasOutside: boolean,
  opsCount: number,
  isFilmBroken: boolean,
): 'outside-only' | 'blocked' | 'outside-and-film' | 'noop' | 'film-only' {
  if (hasOutside && opsCount === 0) return 'outside-only';
  if (isFilmBroken) return 'blocked';
  if (hasOutside) return 'outside-and-film';
  if (opsCount === 0) return 'noop';
  return 'film-only';
}
