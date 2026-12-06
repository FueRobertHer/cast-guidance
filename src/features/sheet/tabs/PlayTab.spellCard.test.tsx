// @vitest-environment jsdom
// Play's one spell card (DS-001 SpellRow, "On Play"; plan PR 9b): every
// casting class's spells in one card under one slot grid. A spell two classes
// both cast is one row where one class's cast covers the other's (the owner's
// rule, 2026-12-05), and one tagged row per class where it does not, each
// casting with its own class's numbers. Past six spells, a search and filter
// chips; while concentrating, the row tints and its Cast becomes End.
import 'fake-indexeddb/auto';
import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DataEntity } from '@/engine/types';
import { heldRollStore } from '@/stores/heldRoll';
import {
  castHeld,
  castTiles,
  classEntry,
  concentratingOn,
  HARNESS_TIMEOUT,
  playSpellRows,
  renderSheet,
  resetSheetHarness,
  testCharacter,
} from '../../../../tests-fixtures/sheetHarness';

vi.mock('@/data5e/loader', () =>
  import('../../../../tests-fixtures/sheetHarnessMocks').then((m) => m.loaderStub),
);
vi.mock('@/app/AppShell', () =>
  import('../../../../tests-fixtures/sheetHarnessMocks').then((m) => m.appShellStub),
);

vi.setConfig({ testTimeout: HARNESS_TIMEOUT });

afterEach(resetSheetHarness);

const ref = (name: string) => ({ name, source: 'TST' });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

/** A spell attack, so each class's row shows its own attack bonus. */
const fireLance: DataEntity = {
  name: 'Fire Lance',
  source: 'TST',
  level: 1,
  school: 'V',
  time: [{ number: 1, unit: 'action' }],
  spellAttack: ['R'],
  entries: ['A lance of fire deals {@damage 1d10} fire damage.'],
};

/** Dice-free and concentrating, so it casts from its Cast button. */
const steadyMind: DataEntity = {
  name: 'Steady Mind',
  source: 'TST',
  level: 1,
  school: 'E',
  time: [{ number: 1, unit: 'action' }],
  duration: [{ type: 'timed', duration: { type: 'minute', amount: 1 }, concentration: true }],
  entries: ['Your mind holds.'],
};

const world = { spell: [fireLance, steadyMind] } satisfies Record<string, DataEntity[]>;

/** The card: its heading names the class, or "Spellcasting" for several. */
const card = (title: string) => {
  const section = screen.getByText(title, { selector: 'span' }).closest('section');
  if (section === null) throw new Error(`no card headed ${title}`);
  return section;
};

/** The card's heading line, its title and each badge and caption, joined by " · ". */
const heading = (title: string) => {
  const line = card(title).firstElementChild;
  const leaves = [...(line?.querySelectorAll('span') ?? [])].filter(
    (el) => el.querySelector('span') === null && !el.classList.contains('sr-only'),
  );
  return leaves.map((el) => el.textContent?.trim()).join(' · ');
};

describe('two classes sharing a spell on Play', () => {
  it('is one row for two Charisma casters, cast as the one with the pact slot', async () => {
    // Sorcerer 1 / Pactcaster 3, both on Charisma: the same DC and attack. The
    // Sorcerer comes first, so the row is the Pactcaster's only by the rule.
    const doc = testCharacter('Hex', [classEntry('Sorcerer', 1), classEntry('Pactcaster', 3)], {
      cha: 16,
    });
    doc.spellcasting = {
      'sorcerer|tst': { known: [ref('Steady Mind')], prepared: [] },
      'pactcaster|tst': { known: [ref('Steady Mind')], prepared: [] },
    };
    await renderSheet(doc, { extra: world });

    // One DC and attack for both (proficiency +2, CHA +3).
    expect(heading('Spellcasting')).toBe('Spellcasting · Save DC 13 · Attack +5');
    const [row, ...more] = playSpellRows('Steady Mind');
    expect(more).toEqual([]);
    expect(within(row as HTMLElement).queryByText(/^(Pactcaster|Sorcerer)$/)).toBeNull();

    // Cast as the Pactcaster: its pact slot is a way to pay, beside the leveled one.
    press('Cast Steady Mind');
    expect(castTiles()).toEqual(['Level 1 slot, 2 left', 'Pact slot · level 2, 2 left']);
  });

  it('is a row per class, each with its own numbers, for Intelligence and Charisma', async () => {
    // Mage 3 / Sorcerer 2 (proficiency +3): INT 16 makes the Mage's attack
    // +6, CHA 12 the Sorcerer's +4.
    const doc = testCharacter('Twin', [classEntry('Mage', 3), classEntry('Sorcerer', 2)], {
      int: 16,
      cha: 12,
    });
    doc.spellcasting = {
      'mage|tst': { known: [ref('Fire Lance')], prepared: [ref('Fire Lance')] },
      'sorcerer|tst': { known: [ref('Fire Lance'), ref('Steady Mind')], prepared: [] },
    };
    await renderSheet(doc, { extra: world });

    // A DC and attack per class, each named.
    expect(heading('Spellcasting')).toBe(
      'Spellcasting · Mage · DC 14 · Atk +6 · Sorcerer · DC 12 · Atk +4',
    );

    const rows = playSpellRows('Fire Lance');
    expect(rows).toHaveLength(2);
    const [mage, sorcerer] = rows as [HTMLElement, HTMLElement];
    expect(within(mage).getByText('Mage')).toBeTruthy();
    expect(within(mage).getByRole('button', { name: 'Atk +6' })).toBeTruthy();
    expect(within(sorcerer).getByText('Sorcerer')).toBeTruthy();
    expect(within(sorcerer).getByRole('button', { name: 'Atk +4' })).toBeTruthy();

    // A spell one class alone casts has one untagged row.
    const [steady, ...moreSteady] = playSpellRows('Steady Mind');
    expect(moreSteady).toEqual([]);
    expect(within(steady as HTMLElement).queryByText('Sorcerer')).toBeNull();
  });

  it('names Cast by class on a spell with a row per class', async () => {
    const doc = testCharacter('Twin', [classEntry('Mage', 3), classEntry('Sorcerer', 2)], {
      int: 16,
      cha: 12,
    });
    doc.spellcasting = {
      'mage|tst': { known: [ref('Steady Mind')], prepared: [ref('Steady Mind')] },
      'sorcerer|tst': { known: [ref('Steady Mind')], prepared: [] },
    };
    await renderSheet(doc, { extra: world });

    expect(screen.queryByRole('button', { name: 'Cast Steady Mind' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Cast Steady Mind as Mage' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cast Steady Mind as Sorcerer' })).toBeTruthy();
  });

  it('casts each tagged row as its own class: the pact slot only as the Pactcaster', async () => {
    // Mage 3 on INT 16, Pactcaster 3 on CHA 12: other numbers, so a row each.
    const doc = testCharacter('Twin', [classEntry('Mage', 3), classEntry('Pactcaster', 3)], {
      int: 16,
      cha: 12,
    });
    doc.spellcasting = {
      'mage|tst': { known: [ref('Steady Mind')], prepared: [ref('Steady Mind')] },
      'pactcaster|tst': { known: [ref('Steady Mind')], prepared: [] },
    };
    await renderSheet(doc, { extra: world });
    const pact = () => castTiles().filter((t) => t.startsWith('Pact slot'));

    press('Cast Steady Mind as Mage');
    expect(castTiles().length).toBeGreaterThan(0);
    expect(pact()).toEqual([]);
    heldRollStore.setState({ held: null });

    press('Cast Steady Mind as Pactcaster');
    expect(pact()).toEqual(['Pact slot · level 2, 2 left']);
  });
});

describe('one class on Play', () => {
  it('heads the card with its class', async () => {
    const doc = testCharacter('Sparks', [classEntry('Sorcerer', 3)], { cha: 16 });
    doc.spellcasting = { 'sorcerer|tst': { known: [ref('Steady Mind')], prepared: [] } };
    await renderSheet(doc, { extra: world });
    expect(card('Sorcerer spellcasting')).toBeTruthy();
    expect(screen.queryByText('Spellcasting', { selector: 'span' })).toBeNull();
  });

  it('tints the row it concentrates on, fills its Brain, and offers End for Cast', async () => {
    const doc = testCharacter('Sparks', [classEntry('Sorcerer', 3)], { cha: 16 });
    doc.spellcasting = { 'sorcerer|tst': { known: [ref('Steady Mind')], prepared: [] } };
    await renderSheet(doc, { extra: world });
    const row = () => playSpellRows('Steady Mind')[0] as HTMLElement;
    const mark = () => within(row()).getByText('Concentration').parentElement as HTMLElement;
    expect(row().className).not.toContain('bg-arcane-soft');
    expect(mark().querySelector('svg.lucide-brain')).not.toBeNull();
    expect(mark().className).not.toContain('bg-arcane');

    press('Cast Steady Mind');
    castHeld();
    expect(concentratingOn()).toBe('Steady Mind');
    expect(row().className).toContain('bg-arcane-soft');
    expect(mark().className.split(' ')).toContain('bg-arcane');
    expect(within(row()).queryByRole('button', { name: 'Cast Steady Mind' })).toBeNull();

    fireEvent.click(
      within(row()).getByRole('button', { name: 'End concentration on Steady Mind' }),
    );
    expect(concentratingOn()).toBeUndefined();
    expect(row().className).not.toContain('bg-arcane-soft');
    expect(within(row()).getByRole('button', { name: 'Cast Steady Mind' })).toBeTruthy();
  });
});

describe('the filters past six spells', () => {
  const many = ['Guidance', 'Searing Bolt', 'Quick Bolt', 'Daze Mote', 'Aid', 'Fire Lance'];

  it('are not there for six spells', async () => {
    const doc = testCharacter('Sparks', [classEntry('Sorcerer', 9)], { cha: 16 });
    doc.spellcasting = { 'sorcerer|tst': { known: many.map(ref), prepared: [] } };
    await renderSheet(doc, { extra: world });
    expect(screen.queryByRole('searchbox', { name: 'Search spells' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Spells by level' })).toBeNull();
  });

  it('search and narrow the rows past six, and say when none match', async () => {
    const doc = testCharacter('Sparks', [classEntry('Sorcerer', 9)], { cha: 16 });
    doc.spellcasting = {
      'sorcerer|tst': { known: [...many, 'Steady Mind'].map(ref), prepared: [] },
    };
    await renderSheet(doc, { extra: world });
    const names = () =>
      [...document.querySelectorAll('[data-spell-row] button[type="button"]')]
        .map((b) => b.textContent)
        .filter((t) => [...many, 'Steady Mind'].includes(t ?? ''));
    expect(names()).toHaveLength(7);

    const levels = screen.getByRole('group', { name: 'Spells by level' });
    fireEvent.click(within(levels).getByRole('button', { name: 'Level 1' }));
    expect(names()).toEqual([
      'Daze Mote',
      'Fire Lance',
      'Quick Bolt',
      'Searing Bolt',
      'Steady Mind',
    ]);

    const times = screen.getByRole('group', { name: 'Spells by casting time' });
    fireEvent.click(within(times).getByRole('button', { name: 'Bonus' }));
    expect(names()).toEqual(['Quick Bolt']);
    expect(within(times).getByRole('button', { name: 'Bonus' }).getAttribute('aria-pressed')).toBe(
      'true',
    );

    // Chips in one group widen together.
    fireEvent.click(within(times).getByRole('button', { name: 'Action' }));
    expect(names()).toEqual([
      'Daze Mote',
      'Fire Lance',
      'Quick Bolt',
      'Searing Bolt',
      'Steady Mind',
    ]);

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search spells' }), {
      target: { value: 'bolt' },
    });
    expect(names()).toEqual(['Quick Bolt', 'Searing Bolt']);

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search spells' }), {
      target: { value: 'nothing' },
    });
    expect(names()).toEqual([]);
    expect(screen.getByText('No spells match.')).toBeTruthy();
  });
});
