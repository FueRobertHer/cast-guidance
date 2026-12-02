import { afterEach, describe, expect, it, vi } from 'vitest';
import { type CharacterDoc, newCharacterDoc } from '@/engine/types';

const { repo } = vi.hoisted(() => ({
  repo: {
    save: vi.fn(async () => ({ status: 'saved' as const, revision: 'rev-1' })),
    delete: vi.fn(async () => undefined),
  },
}));

vi.mock('@/db/characterRepo', () => ({ characterRepo: repo }));
vi.mock('@/db/homebrewRepo', () => ({ homebrewRepo: { enabledSafe: vi.fn() } }));
vi.mock('@/stores/characterSession', () => ({
  characterSessionStore: { getState: () => ({ forget: vi.fn(async () => undefined) }) },
}));
vi.mock('@/ui/dialogs', () => ({ askConfirm: vi.fn() }));

import { duplicateCharacter } from './characterActions';

afterEach(() => {
  repo.save.mockClear();
  repo.save.mockResolvedValue({ status: 'saved', revision: 'rev-1' });
  vi.restoreAllMocks();
});

describe('duplicateCharacter', () => {
  it('deep-clones the character with a fresh id, timestamps, and "(copy)" name and saves it', async () => {
    const doc = newCharacterDoc('orig-1', '  Aria  ', 't');
    doc.createdAt = '2025-01-01T00:00:00.000Z';
    doc.updatedAt = '2025-01-02T00:00:00.000Z';
    doc.avatar = 'data:image/png;base64,abc';
    doc.classes = [{ ref: { name: 'Fighter', source: 'PHB' }, levels: 4, hp: ['avg'] }];

    const copy = await duplicateCharacter(doc);

    expect(copy.id).not.toBe(doc.id);
    expect(copy.id.length).toBeGreaterThan(0);
    expect(copy.name).toBe('Aria (copy)');
    expect(copy.createdAt).not.toBe(doc.createdAt);
    expect(copy.updatedAt).toBe(copy.createdAt);
    expect(copy.avatar).toBe(doc.avatar);
    expect(copy.classes).toEqual(doc.classes);
    // Deep clone: mutating the copy must not affect the original.
    copy.classes[0] = { ref: { name: 'Wizard', source: 'PHB' }, levels: 1, hp: ['avg'] };
    expect(doc.classes[0]?.ref.name).toBe('Fighter');

    expect(repo.save).toHaveBeenCalledOnce();
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ id: copy.id, name: 'Aria (copy)' }),
      { kind: 'absent' },
    );
  });

  it('uses "Unnamed character (copy)" when the original name is blank', async () => {
    const doc: CharacterDoc = newCharacterDoc('orig-2', '   ', 't');
    const copy = await duplicateCharacter(doc);
    expect(copy.name).toBe('Unnamed character (copy)');
  });

  it('throws if characterRepo.save does not report saved', async () => {
    repo.save.mockResolvedValueOnce({ status: 'conflict' } as never);
    const doc = newCharacterDoc('orig-3', 'Bram', 't');
    await expect(duplicateCharacter(doc)).rejects.toThrow(/Could not save character copy/);
  });
});
