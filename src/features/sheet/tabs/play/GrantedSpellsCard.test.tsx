// @vitest-environment jsdom
// The Innate & granted spells card's rail reads as a spell row's
// (`spellRows.ts`, #568): a spell cast only as a ritual takes 10 minutes
// longer, so it takes no slice of the turn and its rail stays empty, whatever
// its own casting time. A grant's row is drawn here on its own, from a sheet
// derived with the test world and the Play tab's own lookups and casts. No
// grant casts only as a ritual yet (`grantSpellCast` offers a ritual beside
// its slots), so the second test makes its cast one that does.
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { EntityRegistry } from '@/data5e/normalize';
import { deriveSheet } from '@/engine/derive';
import { type DataEntity, type EngineContext, newCharacterDoc } from '@/engine/types';
import type { RitualWay } from '@/features/sheet/castResources';
import { conditionLimits } from '@/features/sheet/conditionEffects';
import { hpLimits } from '@/features/sheet/effectsInPlay';
import { NOT_WORN } from '@/ui/ChipFace';
import { makeTestContext } from '../../../../../tests-fixtures/testWorld';
import { casting } from './casting';
import { GrantedSpellsCard } from './GrantedSpellsCard';
import { spellLookups } from './spellLookups';

afterEach(cleanup);

/** A ritual cast in an action, so its rail would show the action were it cast with a slot. */
const senseMagic: DataEntity = {
  name: 'Sense Magic',
  source: 'TST',
  level: 1,
  school: 'D',
  time: [{ number: 1, unit: 'action' }],
  duration: [{ type: 'timed', duration: { type: 'minute', amount: 10 }, concentration: true }],
  meta: { ritual: true },
  entries: ['You sense magic nearby.'],
};

/** A worn circlet that keeps Sense Magic prepared, cast with the Sorcerer's slots. */
const circlet: DataEntity = {
  name: 'Seer Circlet',
  source: 'TST',
  type: 'OTH',
  rarity: 'rare',
  additionalSpells: [{ ability: 'cha', prepared: { '1': ['sense magic|tst'] } }],
  entries: ['A circlet that keeps a rite in mind.'],
};

/** The test world, with the spell and the circlet in it. */
function world(): EngineContext {
  const base = makeTestContext();
  const extra: Record<string, DataEntity[]> = { spell: [senseMagic], item: [circlet] };
  return {
    get: (type, name, source) =>
      extra[type]?.find(
        (e) =>
          String(e.name).toLowerCase() === name.toLowerCase() &&
          (source === undefined || String(e.source).toLowerCase() === source.toLowerCase()),
      ) ?? base.get(type, name, source),
    byType: (type) => [...base.byType(type), ...(extra[type] ?? [])],
  };
}

/**
 * A level 3 Sorcerer wearing the circlet, under the 2024 rules (any caster
 * casts a prepared ritual as one), with the grant's row drawn as the Play tab
 * draws it; its ritual made `ritual` where given.
 */
function renderGrant(ritual?: RitualWay): HTMLElement {
  const doc = newCharacterDoc('lyra', 'Lyra', 'test');
  doc.rulesVersion = '2024';
  doc.abilities.base = { str: 10, dex: 12, con: 12, int: 10, wis: 10, cha: 16 };
  doc.classes = [
    { ref: { name: 'Sorcerer', source: 'TST' }, levels: 3, hp: ['avg', 'avg', 'avg'] },
  ];
  doc.equipment = [
    {
      id: 'c1',
      ref: { name: 'Seer Circlet', source: 'TST' },
      qty: 1,
      equipped: true,
      attuned: false,
    },
  ];
  const ctx = world();
  const sheet = deriveSheet(doc, ctx);
  const registry = new EntityRegistry();
  registry.addAll('spell', [senseMagic]);
  const lookups = spellLookups({ registry, doc });
  const update = () => {};
  const usedOf = () => 0;
  const { grantSpellCast } = casting({
    sheet,
    doc,
    update,
    entities: ctx,
    hpNow: hpLimits(sheet, doc.rulesVersion),
    usedOf,
    ...lookups,
  });
  render(
    <GrantedSpellsCard
      sheet={sheet}
      doc={doc}
      play={doc.play}
      update={update}
      spellsSettling={false}
      {...lookups}
      limits={conditionLimits([], doc.rulesVersion)}
      attackChipWear={NOT_WORN}
      castWear={NOT_WORN}
      rollAttack={() => () => {
        throw new Error('Sense Magic makes no spell attack');
      }}
      attackCue={() => {
        throw new Error('no grant here makes a spell attack');
      }}
      grantSpellCast={(g) => {
        const way = grantSpellCast(g);
        return ritual === undefined ? way : { ...way, cast: { ...way.cast, ritual } };
      }}
      usedOf={usedOf}
      setUsed={() => {}}
    />,
  );
  const row = screen
    .getByRole('button', { name: /^sense magic$/i })
    .closest<HTMLElement>('[data-grant-row]');
  if (row === null) throw new Error('no granted row for Sense Magic');
  return row;
}

const railOf = (row: HTMLElement) => {
  const rail = row.querySelector<HTMLElement>('[data-mark-rail]');
  if (rail === null) throw new Error('no rail');
  return rail;
};

describe('a granted spell’s rail', () => {
  it('shows the action of an always-prepared ritual, which casts with slots too', () => {
    const row = renderGrant();
    expect(within(row).getByRole('img', { name: 'Ritual' })).toBeTruthy();
    expect(within(railOf(row)).getByRole('img', { name: 'Action' })).toBeTruthy();
  });

  it('stays empty for a spell cast only as a ritual, as a spell row’s does', () => {
    const row = renderGrant('only');
    expect(within(row).getByRole('img', { name: 'Ritual only' })).toBeTruthy();
    expect(railOf(row).childElementCount).toBe(0);
  });
});
