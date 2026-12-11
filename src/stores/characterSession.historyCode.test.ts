// The diff that names a history entry loads only when a save is recorded
// (ARCH-16). Where its code cannot load (offline on a first visit, before the
// service worker has it), the save has landed all the same: it must not turn
// into a failed save, and it is still kept in history, under a plain label.
import { describe, expect, it, vi } from 'vitest';
import { type CharacterDoc, newCharacterDoc } from '@/engine/types';
import { unchecked } from '../../tests-fixtures/sessionCharacters';
import { createCharacterSessionStore } from './characterSession';

/** Whether loading the history labels' code fails. */
const code = vi.hoisted(() => ({ fails: true }));

vi.mock('@/lib/historyLabel', async (importOriginal) => {
  if (code.fails) throw new Error('Failed to fetch dynamically imported module');
  return importOriginal();
});

describe('history, its code not loading', () => {
  it('saves the edit, keeps it under a plain label, and names the next once the code loads', async () => {
    const stored = new Map<string, CharacterDoc>([['a', newCharacterDoc('a', 'Wren', 't')]]);
    const put = vi.fn(async (doc: CharacterDoc) => {
      stored.set(doc.id, structuredClone(doc));
    });
    const record = vi.fn(
      async (_doc: CharacterDoc, _label: string, _opts?: { replaceId: string }) => 'row',
    );
    const session = createCharacterSessionStore({
      characters: unchecked({ get: async (id) => structuredClone(stored.get(id)), put }),
      history: { record },
      debounceMs: 10_000,
    });
    await session.getState().load('a');

    session.getState().update((doc) => {
      doc.play.currentHp = 5;
    });
    await session.getState().flush();
    expect(stored.get('a')?.play.currentHp).toBe(5);
    expect(session.getState()).toMatchObject({ saveStatus: 'saved', saveErrors: {} });
    // A row of its own: nothing is folded into it, so nothing needs the diff.
    expect(record).toHaveBeenLastCalledWith(
      expect.objectContaining({ play: expect.objectContaining({ currentHp: 5 }) }),
      'Edited',
    );

    // A named action never needed the diff.
    session.getState().update((doc) => {
      doc.play.tempHp = 3;
    }, 'Long rest');
    await session.getState().flush();
    expect(record).toHaveBeenLastCalledWith(expect.anything(), 'Long rest', undefined);

    // The next save tries the code again, and names the edit from the saved copy.
    code.fails = false;
    session.getState().update((doc) => {
      doc.play.currentHp = 7;
    });
    await session.getState().flush();
    expect(record).toHaveBeenLastCalledWith(expect.anything(), 'HP 5→7', undefined);
    expect(record).toHaveBeenCalledTimes(3);
    expect(put).toHaveBeenCalledTimes(3);
  });
});
