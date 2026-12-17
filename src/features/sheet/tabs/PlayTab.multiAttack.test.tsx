// @vitest-environment jsdom
// Spells and features of several attack rolls, through the real sheet and the
// roll toast: the first roll pays (a slot, a cantrip's cast, Ki and the bonus
// action) and each result offers the next ("Next ray · 2 of 3"), which spends
// nothing. A leveled spell's rolls in flight stay on its row ("2 of 3 · +6"
// beside End) until the last; a cantrip's never do; Flurry of Blows' strikes
// stay on its action row the same way.
import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CharacterDoc, DataEntity } from '@/engine/types';
import { setQuickRoll } from '@/lib/quickRoll';
import { attackVolleyStore } from '@/stores/attackVolley';
import { characterSessionStore } from '@/stores/characterSession';
import { rollLogStore } from '@/stores/rollLog';
import { RollToast } from '@/ui/RollToast';
import {
  classEntry,
  left,
  renderSheet,
  resetSheetHarness,
  sorcerer,
  testCharacter,
} from '../../../../tests-fixtures/sheetHarness';
import { makeTestContext } from '../../../../tests-fixtures/testWorld';

vi.mock('@/data5e/loader', () =>
  import('../../../../tests-fixtures/sheetHarnessMocks').then((m) => m.loaderStub),
);
vi.mock('@/app/AppShell', () =>
  import('../../../../tests-fixtures/sheetHarnessMocks').then((m) => m.appShellStub),
);

beforeEach(() => {
  localStorage.clear();
  rollLogStore.getState().clear();
});
afterEach(async () => {
  vi.restoreAllMocks();
  setQuickRoll(false);
  await resetSheetHarness();
  attackVolleyStore.setState({ volleys: {} });
});

/** The faces the next dice show, in order (the roller draws from crypto). */
function nextFaces(...faces: number[]) {
  const queue = [...faces];
  vi.spyOn(crypto, 'getRandomValues').mockImplementation((buf) => {
    const face = queue.shift();
    if (face === undefined) throw new Error('rolled more dice than the test set up');
    if (buf instanceof Uint32Array) buf[0] = face - 1;
    return buf;
  });
}

const rolls = () => rollLogStore.getState().rolls;
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const noButton = (name: string | RegExp) =>
  expect(screen.queryByRole('button', { name })).toBeNull();
/** The prompt waiting, by what its label starts with. */
const prompt = (label: RegExp) => screen.getByRole('group', { name: label });
const promptOpen = () => screen.queryByRole('group', { name: /, choose and / }) !== null;
const press = (el: HTMLElement, name: string | RegExp) =>
  fireEvent.click(within(el).getByRole('button', { name }));
/** The offer of the next roll on the toast ("Next ray · 2 of 3"), by its text. */
const nextOffer = () => screen.queryByRole('button', { name: /^Next (ray|beam|target|strike)/ });
const play = () => characterSessionStore.getState().doc?.play;

const scorchingRay: DataEntity = {
  name: 'Scorching Ray',
  source: 'TST',
  level: 2,
  school: 'V',
  time: [{ number: 1, unit: 'action' }],
  spellAttack: ['R'],
  entries: [
    'You create three rays of fire and hurl them at targets within range. You can hurl them at one target or several.',
    'Make a ranged spell attack for each ray. On a hit, the target takes {@damage 2d6} fire damage.',
  ],
  entriesHigherLevel: [
    {
      type: 'entries',
      name: 'At Higher Levels',
      entries: [
        'When you cast this spell using a spell slot of 3rd level or higher, you create one additional ray for each slot level above 2nd.',
      ],
    },
  ],
};

const steelWind: DataEntity = {
  name: 'Steel Wind Strike',
  source: 'TST',
  level: 5,
  school: 'C',
  time: [{ number: 1, unit: 'action' }],
  spellAttack: ['M'],
  entries: [
    'You flourish the weapon used in the casting and then vanish to strike like the wind. Choose up to five creatures you can see within range. Make a melee spell attack against each target. On a hit, a target takes {@damage 6d10} force damage.',
  ],
};

const eldritchBlast: DataEntity = {
  name: 'Eldritch Blast',
  source: 'TST',
  level: 0,
  school: 'V',
  time: [{ number: 1, unit: 'action' }],
  spellAttack: ['R'],
  entries: [
    'A beam of crackling energy streaks toward a creature within range. Make a ranged spell attack against the target. On a hit, the target takes {@damage 1d10} force damage.',
    'The spell creates more than one beam when you reach higher levels: two beams at 5th level, three beams at 11th level, and four beams at 17th level. You can direct the beams at the same target or at different ones. Make a separate attack roll for each beam.',
  ],
};

const world = { extra: { spell: [scorchingRay, steelWind, eldritchBlast] } };

/** The harness's sorcerer of `level` knowing `spells`. */
function caster(spells: string[], level = 5) {
  const doc = sorcerer(level);
  const refs = spells.map((name) => ({ name, source: 'TST' }));
  doc.spellcasting = { 'sorcerer|tst': { known: refs, prepared: refs } };
  return doc;
}

const chip = (spell: string) => screen.getByTitle(`${spell} spell attack`);

describe('a leveled spell of several attack rolls (Scorching Ray)', () => {
  it('spends one slot for all three rays, offering each ray after a miss or the damage', async () => {
    await renderSheet(caster(['Scorching Ray']), world);
    render(<RollToast />);
    expect(left('Level 2 slot')).toBe(3);

    nextFaces();
    fireEvent.click(chip('Scorching Ray'));
    const first = prompt(/^Scorching Ray spell attack, choose and roll$/);
    expect(within(first).getByRole('button', { name: 'Roll 1 of 3' })).toBeTruthy();
    expect(first.textContent).toContain('Pays once for all 3 rays.');
    expect(first.textContent).toContain('3 rays, 2d6 each');

    // Ray 1 misses: the slot is spent, and ray 2 is offered.
    nextFaces(2);
    press(first, 'Roll 1 of 3');
    expect(left('Level 2 slot')).toBe(2);
    expect(nextOffer()?.textContent).toBe('Next ray· 2 of 3');

    // Ray 2 opens with nothing to cast, and hits.
    nextFaces();
    fireEvent.click(button(/^Next ray/));
    const second = prompt(/^Scorching Ray spell attack, choose and roll$/);
    expect(within(second).getByRole('button', { name: 'Roll' })).toBeTruthy();
    expect(second.textContent).not.toContain('slot');
    nextFaces(18);
    press(second, 'Roll');
    expect(left('Level 2 slot')).toBe(2);

    // Its damage is the spell's, and ray 3 follows it.
    nextFaces();
    fireEvent.click(button('Damage · 2d6'));
    const damage = prompt(/^Scorching Ray fire damage, choose and roll$/);
    nextFaces(3, 4);
    press(damage, 'Roll');
    expect(rolls()[0]?.total).toBe(7);
    expect(nextOffer()?.textContent).toBe('Next ray· 3 of 3');
    expect(left('Level 2 slot')).toBe(2);

    // The last ray: nothing more is offered, and the slot count stands.
    nextFaces();
    fireEvent.click(button(/^Next ray/));
    nextFaces(1);
    press(prompt(/^Scorching Ray spell attack, choose and roll$/), 'Roll');
    expect(nextOffer()).toBeNull();
    expect(left('Level 2 slot')).toBe(2);
    expect(attackVolleyStore.getState().volleys).toEqual({});
  });

  it('casts four rays from a 3rd-level slot, and says so as the tile changes', async () => {
    await renderSheet(caster(['Scorching Ray']), world);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(chip('Scorching Ray'));
    const first = prompt(/^Scorching Ray spell attack, choose and roll$/);
    press(first, '3rd level slot, 2 left');
    expect(within(first).getByRole('button', { name: 'Roll 1 of 4' })).toBeTruthy();
    expect(first.textContent).toContain('Pays once for all 4 rays.');
    expect(first.textContent).toContain('4 rays, 2d6 each');
    nextFaces(2);
    press(first, 'Roll 1 of 4');
    expect(left('Level 3 slot')).toBe(1);
    expect(left('Level 2 slot')).toBe(3);
    expect(nextOffer()?.textContent).toBe('Next ray· 2 of 4');
  });

  it('keeps the rays left on the row, rolled from there for nothing, until End', async () => {
    await renderSheet(caster(['Scorching Ray']), world);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(chip('Scorching Ray'));
    nextFaces(2);
    press(prompt(/^Scorching Ray spell attack/), 'Roll 1 of 3');
    // The toast let go: the row says which ray is next, beside End.
    act(() => {
      rollLogStore.getState().clear();
    });
    // Once the total it showed has gone.
    await waitFor(() => expect(chip('Scorching Ray').textContent).toMatch(/^2 of 3 · /), {
      timeout: 3000,
    });
    expect(chip('Scorching Ray').textContent).not.toContain('Cast');
    expect(button('End Scorching Ray')).toBeTruthy();

    // Its tap rolls ray 2 with no cast, and the row moves on.
    nextFaces();
    fireEvent.click(chip('Scorching Ray'));
    const second = prompt(/^Scorching Ray spell attack, choose and roll$/);
    expect(within(second).getByRole('button', { name: 'Roll' })).toBeTruthy();
    nextFaces(3);
    press(second, 'Roll');
    expect(left('Level 2 slot')).toBe(2);
    await waitFor(() => expect(chip('Scorching Ray').textContent).toMatch(/^3 of 3 · /), {
      timeout: 3000,
    });

    // End lets the last ray go: the row casts again.
    fireEvent.click(button('End Scorching Ray'));
    noButton('End Scorching Ray');
    await waitFor(() => expect(chip('Scorching Ray').textContent).toMatch(/^Cast · /), {
      timeout: 3000,
    });
    expect(left('Level 2 slot')).toBe(2);
  });

  it('lets a new turn end the rays left', async () => {
    await renderSheet(caster(['Scorching Ray']), world);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(chip('Scorching Ray'));
    nextFaces(2);
    press(prompt(/^Scorching Ray spell attack/), 'Roll 1 of 3');
    expect(button('End Scorching Ray')).toBeTruthy();
    fireEvent.click(button(/^New turn/));
    noButton('End Scorching Ray');
    expect(chip('Scorching Ray').textContent).toMatch(/^Cast · /);
  });
});

describe("a cast's once-per-cast damage bonus (Empowered Evocation)", () => {
  const evoker = {
    extra: {
      spell: [scorchingRay],
      subclass: [
        {
          name: 'Evoker',
          shortName: 'Evoker',
          source: 'TST',
          className: 'Sorcerer',
          classSource: 'TST',
          subclassFeatures: ['Empowered Evocation|Sorcerer|TST|Evoker|TST|3'],
        },
      ],
      subclassFeature: [
        {
          name: 'Empowered Evocation',
          source: 'TST',
          className: 'Sorcerer',
          classSource: 'TST',
          subclassShortName: 'Evoker',
          subclassSource: 'TST',
          level: 3,
          entries: [
            'You add your Intelligence modifier to one damage roll of any evocation spell.',
          ],
        },
      ],
    },
  };
  /** A level 5 sorcerer of the Evoker with INT 16 (+3), knowing Scorching Ray. */
  const evokerDoc = () => {
    const doc = caster(['Scorching Ray']);
    doc.abilities.base.int = 16;
    const [entry] = doc.classes;
    if (entry !== undefined) entry.subclass = { name: 'Evoker', source: 'TST' };
    return doc;
  };
  const bonus = (group: HTMLElement) =>
    within(group).getByRole('button', { name: /Empowered Evocation/ });
  /** Rolls the ray waiting as a hit, then opens its damage prompt. */
  const hitThenDamage = () => {
    nextFaces(18);
    press(prompt(/^Scorching Ray spell attack, choose and roll$/), /^Roll( 1 of 3)?$/);
    nextFaces();
    fireEvent.click(button('Damage · 2d6'));
    return prompt(/^Scorching Ray fire damage, choose and roll$/);
  };

  it('starts on for the first hit alone, even on the last ray', async () => {
    await renderSheet(evokerDoc(), evoker);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(chip('Scorching Ray'));

    const first = hitThenDamage();
    expect(bonus(first).getAttribute('aria-pressed')).toBe('true');
    nextFaces(1, 1);
    press(first, 'Roll');
    expect(rolls()[0]?.total).toBe(1 + 1 + 3);

    nextFaces();
    fireEvent.click(button(/^Next ray/));
    const second = hitThenDamage();
    expect(bonus(second).getAttribute('aria-pressed')).toBe('false');
    nextFaces(1, 1);
    press(second, 'Roll');
    expect(rolls()[0]?.total).toBe(2);

    // The last ray's hit ends the volley before its damage asks: still used.
    nextFaces();
    fireEvent.click(button(/^Next ray/));
    const third = hitThenDamage();
    expect(attackVolleyStore.getState().volleys).toEqual({});
    expect(bonus(third).getAttribute('aria-pressed')).toBe('false');
  });
});

describe('a spell against up to five targets (Steel Wind Strike)', () => {
  it('offers each target in turn, and stops short with End', async () => {
    await renderSheet(caster(['Steel Wind Strike'], 9), world);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(chip('Steel Wind Strike'));
    const first = prompt(/^Steel Wind Strike spell attack, choose and roll$/);
    expect(within(first).getByRole('button', { name: 'Roll 1 of up to 5' })).toBeTruthy();
    expect(first.textContent).toContain('Pays once for up to 5 targets.');
    nextFaces(2);
    press(first, 'Roll 1 of up to 5');
    expect(left('Level 5 slot')).toBe(0);
    expect(nextOffer()?.textContent).toBe('Next target· 2 of up to 5');
    fireEvent.click(button('End Steel Wind Strike'));
    noButton('End Steel Wind Strike');
    expect(attackVolleyStore.getState().volleys).toEqual({});
    expect(chip('Steel Wind Strike').textContent).toMatch(/^Cast · /);
  });
});

describe("a cantrip's several beams (Eldritch Blast)", () => {
  const casts = async (h: Awaited<ReturnType<typeof renderSheet>>) =>
    (await h.history()).filter((l) => l.startsWith('Cast Eldritch Blast')).length;

  it('casts once at level 5 and offers the second beam, never keeping it on the row', async () => {
    const h = await renderSheet(caster(['Eldritch Blast']), world);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(chip('Eldritch Blast'));
    const first = prompt(/^Eldritch Blast spell attack, choose and roll$/);
    nextFaces(2);
    press(first, 'Roll');
    expect(nextOffer()?.textContent).toBe('Next beam· 2 of 2');
    noButton('End Eldritch Blast');
    expect(chip('Eldritch Blast').textContent).not.toMatch(/of 2/);

    nextFaces();
    fireEvent.click(button(/^Next beam/));
    nextFaces(2);
    press(prompt(/^Eldritch Blast spell attack, choose and roll$/), 'Roll');
    expect(nextOffer()).toBeNull();
    expect(await casts(h)).toBe(1);
    expect(attackVolleyStore.getState().volleys).toEqual({});
  });

  it('offers three beams at level 11, each after the last one’s damage', async () => {
    const h = await renderSheet(caster(['Eldritch Blast'], 11), world);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(chip('Eldritch Blast'));
    nextFaces(18);
    press(prompt(/^Eldritch Blast spell attack/), 'Roll');
    expect(nextOffer()?.textContent).toBe('Next beam· 2 of 3');
    nextFaces();
    fireEvent.click(button('Damage · 1d10'));
    nextFaces(6);
    press(prompt(/^Eldritch Blast force damage, choose and roll$/), 'Roll');
    expect(nextOffer()?.textContent).toBe('Next beam· 2 of 3');
    nextFaces();
    fireEvent.click(button(/^Next beam/));
    nextFaces(2);
    press(prompt(/^Eldritch Blast spell attack/), 'Roll');
    expect(nextOffer()?.textContent).toBe('Next beam· 3 of 3');
    expect(await casts(h)).toBe(1);
  });

  it('rolls the first beam at once under Quick Roll, and still offers the next', async () => {
    setQuickRoll(true);
    const h = await renderSheet(caster(['Eldritch Blast']), world);
    render(<RollToast />);
    nextFaces(2);
    fireEvent.click(chip('Eldritch Blast'));
    expect(promptOpen()).toBe(false);
    expect(rolls()).toHaveLength(1);
    expect(nextOffer()?.textContent).toBe('Next beam· 2 of 2');
    nextFaces(3);
    fireEvent.click(button(/^Next beam/));
    expect(rolls()).toHaveLength(2);
    expect(nextOffer()).toBeNull();
    expect(await casts(h)).toBe(1);
  });
});

describe('Flurry of Blows', () => {
  const monk = makeTestContext().get('class', 'Monk', 'TST') as DataEntity & {
    classFeatures: string[];
  };
  // The 2014 feature's own source, so the rules pack prices it in Ki.
  const flurry: DataEntity = {
    name: 'Flurry of Blows',
    source: 'PHB',
    className: 'Monk',
    classSource: 'TST',
    level: 2,
    entries: [
      'Immediately after you take the Attack action on your turn, you can spend 1 ki point to make two unarmed strikes as a bonus action.',
    ],
  };
  const monkWorld = {
    extra: {
      class: [
        { ...monk, classFeatures: [...monk.classFeatures, 'Flurry of Blows|Monk|TST|2|PHB'] },
      ],
      classFeature: [flurry],
    },
  };
  const monkDoc = (level: number, rules: CharacterDoc['rulesVersion']) => {
    const doc = testCharacter('Kai', [classEntry('Monk', level)], { dex: 16, wis: 14 });
    doc.rulesVersion = rules;
    doc.play.hpInitialized = true;
    doc.play.currentHp = 20;
    return doc;
  };
  const kiUsed = () => play()?.resources.find((r) => r.key === 'ki')?.used ?? 0;
  const strikePrompt = (n: number, of: number) =>
    prompt(new RegExp(`^Unarmed Strike attack, Flurry of Blows ${n} of ${of}, choose and roll$`));

  it('spends nothing when its first strike is cancelled', async () => {
    await renderSheet(monkDoc(5, '2014'), monkWorld);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(button('Use Flurry of Blows'));
    const first = strikePrompt(1, 2);
    expect(first.textContent).toContain('bonus action');
    expect(within(first).queryByRole('button', { name: /Opportunity attack/ })).toBeNull();
    press(first, 'Cancel this roll');
    expect(promptOpen()).toBe(false);
    expect(kiUsed()).toBe(0);
    expect(play()?.turn?.bonus ?? false).toBe(false);
  });

  it('pays with its first strike, never the Attack action, and offers the second', async () => {
    await renderSheet(monkDoc(5, '2014'), monkWorld);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(button('Use Flurry of Blows'));
    nextFaces(2);
    press(strikePrompt(1, 2), 'Roll');
    expect(kiUsed()).toBe(1);
    expect(play()?.turn?.bonus).toBe(true);
    expect(play()?.turn?.action ?? false).toBe(false);
    expect(play()?.turn?.attacks).toBeUndefined();
    expect(nextOffer()?.textContent).toBe('Next strike· 2 of 2');

    // The toast let go: the row offers the second strike, beside End.
    act(() => {
      rollLogStore.getState().clear();
    });
    noButton('Use Flurry of Blows');
    expect(button('Strike 2 of 2')).toBeTruthy();
    expect(button('End Flurry of Blows')).toBeTruthy();
    nextFaces();
    fireEvent.click(button('Strike 2 of 2'));
    nextFaces(2);
    press(strikePrompt(2, 2), 'Roll');
    expect(kiUsed()).toBe(1);
    expect(play()?.turn?.attacks).toBeUndefined();
    expect(button('Use Flurry of Blows')).toBeTruthy();
    noButton('End Flurry of Blows');
  });

  it('makes three strikes for a 2024 Monk of 10th level', async () => {
    await renderSheet(monkDoc(10, '2024'), monkWorld);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(button('Use Flurry of Blows'));
    nextFaces(2);
    press(strikePrompt(1, 3), 'Roll');
    expect(nextOffer()?.textContent).toBe('Next strike· 2 of 3');
    nextFaces();
    fireEvent.click(button(/^Next strike/));
    nextFaces(2);
    press(strikePrompt(2, 3), 'Roll');
    expect(nextOffer()?.textContent).toBe('Next strike· 3 of 3');
  });
});
