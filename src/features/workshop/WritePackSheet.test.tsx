// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/db/db';
import { homebrewRepo } from '@/db/homebrewRepo';
import { resetAnnouncer } from '@/stores/announcer';
import { setAppTableRule } from '@/stores/tableRules';
import WritePackSheet from './WritePackSheet';

vi.mock('@/data5e/registry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/data5e/registry')>();
  const { EntityRegistry } = await import('@/data5e/normalize');
  return {
    ...actual,
    invalidateRegistry: vi.fn(),
    getRegistry: async () => new EntityRegistry(),
  };
});

beforeAll(() => {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      onchange: null,
      dispatchEvent: () => false,
    }) as MediaQueryList;
});

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  resetAnnouncer();
  setAppTableRule('critDamage', 'doubleTotal');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setAppTableRule('critDamage', undefined);
});

const WAIT = 5000;

function packFile(name: string) {
  return {
    _meta: {
      sources: [{ json: name.replaceAll(/\s+/g, ''), full: name }],
      castGuidance: { v: 1, tableRules: { critDamage: 'doubleTotal' } },
    },
  };
}

async function openStepTwo() {
  const onSaved = vi.fn();
  const onClose = vi.fn();
  render(<WritePackSheet onClose={onClose} onSaved={onSaved} />);
  const dialog = await screen.findByRole(
    'dialog',
    { name: 'Write a rule pack' },
    { timeout: WAIT },
  );
  await within(dialog).findByRole('checkbox', { name: /^Critical hits/ }, { timeout: WAIT });
  fireEvent.click(within(dialog).getByRole('button', { name: /^Next: name it/ }));
  const nameInput = within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Name' });
  return { dialog, nameInput, onSaved, onClose };
}

describe('WritePackSheet duplicate prevention', () => {
  it('writes only one rule pack when Save rule pack is double-clicked synchronously', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const realCommit = homebrewRepo.commit.bind(homebrewRepo);
    const commitSpy = vi.spyOn(homebrewRepo, 'commit').mockImplementation(async (...args) => {
      await gate;
      return realCommit(...args);
    });

    const { dialog, onSaved } = await openStepTwo();
    const saveBtn = within(dialog).getByRole('button', { name: 'Save rule pack' });
    // Two synchronous clicks before React re-renders with busy=true.
    fireEvent.click(saveBtn);
    fireEvent.click(saveBtn);

    await waitFor(() => expect(commitSpy).toHaveBeenCalledTimes(1), { timeout: WAIT });
    release();

    await screen.findByRole('dialog', { name: 'My table rules' }, { timeout: WAIT });
    expect(commitSpy).toHaveBeenCalledTimes(1);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(await db.homebrewFiles.count()).toBe(1);
  });

  it('warns inline and blocks saving when another rule pack already has the same name (case-insensitive)', async () => {
    await homebrewRepo.importJson(packFile('My table rules'), 'my-table-rules.json');

    const { dialog, nameInput } = await openStepTwo();
    // Default name collides with the existing rule pack.
    await waitFor(
      () =>
        expect(
          within(dialog).getByText(
            'A rule pack named "My table rules" already exists. Choose a different name.',
          ),
        ).toBeTruthy(),
      { timeout: WAIT },
    );
    expect(nameInput.getAttribute('aria-invalid')).toBe('true');
    const saveBtn = within(dialog).getByRole('button', { name: 'Save rule pack' });
    expect(saveBtn.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(saveBtn);
    expect(await db.homebrewFiles.count()).toBe(1);

    // Case-insensitive + extra whitespace still collides.
    fireEvent.change(nameInput, { target: { value: '  MY TABLE RULES  ' } });
    expect(
      within(dialog).getByText(
        'A rule pack named "MY TABLE RULES" already exists. Choose a different name.',
      ),
    ).toBeTruthy();
    expect(saveBtn.getAttribute('aria-disabled')).toBe('true');

    // Renaming clears the error and allows saving.
    fireEvent.change(nameInput, { target: { value: 'Gritty campaign rules' } });
    expect(nameInput.getAttribute('aria-invalid')).toBeNull();
    expect(saveBtn.getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(saveBtn);

    await screen.findByRole('dialog', { name: 'Gritty campaign rules' }, { timeout: WAIT });
    expect(await db.homebrewFiles.count()).toBe(2);
  });

  it('catches a same-name rule pack saved concurrently while Save is in flight', async () => {
    const { dialog } = await openStepTwo();
    // Simulate another tab saving a same-name pack right after Save is clicked
    // (after the live check passed, before save() writes the pack).
    const realOwned = homebrewRepo.ownedSafe.bind(homebrewRepo);
    vi.spyOn(homebrewRepo, 'ownedSafe').mockImplementationOnce(async () => {
      await homebrewRepo.importJson(packFile('My table rules'), 'my-table-rules.json');
      return realOwned();
    });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Save rule pack' }));
    const alert = await within(dialog).findByRole('alert', {}, { timeout: WAIT });
    expect(alert.textContent).toBe(
      'A rule pack named "My table rules" already exists. Choose a different name.',
    );
    expect(await db.homebrewFiles.count()).toBe(1);
  });

  it('does not block a rule pack when a plain homebrew collection has the same title', async () => {
    await homebrewRepo.importJson(
      {
        _meta: { sources: [{ json: 'MTR', full: 'My table rules' }] },
        spell: [{ name: 'Ember Spark', source: 'MTR', level: 1, entries: ['Spark.'] }],
      },
      'ember.json',
    );

    const { dialog, nameInput } = await openStepTwo();
    expect(nameInput.getAttribute('aria-invalid')).toBeNull();
    const saveBtn = within(dialog).getByRole('button', { name: 'Save rule pack' });
    expect(saveBtn.getAttribute('aria-disabled')).toBeNull();

    fireEvent.click(saveBtn);
    await screen.findByRole('dialog', { name: 'My table rules' }, { timeout: WAIT });
    expect(await db.homebrewFiles.count()).toBe(2);
  });
});
