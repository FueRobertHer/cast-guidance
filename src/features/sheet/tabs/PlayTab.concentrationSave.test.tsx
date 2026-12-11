// @vitest-environment jsdom
// A hit on a concentrating character asks for the CON save in the roll
// prompt, as every other d20 test does (the owner's decision, 2026-12-10):
// Roll lands it and breaks or holds concentration, Cancel leaves it on, Quick
// Roll rolls it at once inside the hit, and a save that no longer stands as it
// lands decides nothing. Over the real character session, so what reaches
// history is what a player would see.
import 'fake-indexeddb/auto';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bardicEffect } from '@/engine/curated/namedEffects';
import { setQuickRoll } from '@/lib/quickRoll';
import { characterSessionStore } from '@/stores/characterSession';
import { cancelHeld, heldRollStore, nameHeldDie, rollHeld } from '@/stores/heldRoll';
import { rollLogStore } from '@/stores/rollLog';
import {
  classEntry,
  concentratingOn,
  HARNESS_TIMEOUT,
  hp,
  notice,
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

beforeEach(() => {
  localStorage.clear();
  rollLogStore.getState().clear();
});
afterEach(async () => {
  vi.restoreAllMocks();
  setQuickRoll(false);
  await resetSheetHarness();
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

/** A level-3 warrior (CON save +4) at `currentHp`, concentrating on Bless. */
function concentrating(currentHp = 19) {
  const doc = testCharacter('Grog', [classEntry('Warrior', 3)], { con: 14 });
  doc.play.currentHp = currentHp;
  doc.play.hpInitialized = true;
  doc.play.concentratingOn = { label: 'Bless' };
  return doc;
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const held = () => heldRollStore.getState().held;
const saves = () =>
  rollLogStore.getState().rolls.filter((r) => /^Concentration save/.test(r.label ?? ''));

describe('a concentration save after a hit', () => {
  it('asks in the roll prompt once the hit has landed, from the button that dealt it', async () => {
    await renderSheet(concentrating());
    const damage = button('Damage 5 hit points');
    fireEvent.click(damage);
    expect(hp().current).toBe(14);
    const waiting = held();
    expect(waiting?.ask?.label).toBe('Concentration save (DC 10)');
    expect(waiting?.ask?.preset).toBe('normal');
    expect(waiting?.from).toBe(damage);
    // Settled as it lands, so nothing is offered after it; and no control rolls it again.
    expect(waiting?.ask?.settled).toBe(true);
    expect(waiting?.ask?.note).toBe(
      'Cancel to roll your own dice: concentration stays until you end it.',
    );
    // Nothing rolled yet, and concentration as it was.
    expect(saves()).toHaveLength(0);
    expect(concentratingOn()).toBe('Bless');
  });

  it('breaks concentration when Roll lands a failure, logged once, and says so', async () => {
    const harness = await renderSheet(concentrating());
    fireEvent.click(button('Damage 5 hit points'));
    nextFaces(1);
    act(() => rollHeld());
    expect(saves()).toHaveLength(1);
    expect(saves()[0]?.total).toBe(5);
    expect(concentratingOn()).toBeUndefined();
    expect(notice()).toBe('Concentration broken: Bless · rolled 5 vs DC 10');
    // The hit and the break are two steps; rolled at once, they save as one
    // row, which reads as the hit did when the save was rolled inside it.
    expect((await harness.history())[0]).toBe('HP 19→14 · Concentration ended');
    expect((await harness.saved()).play.concentratingOn).toBeUndefined();
  });

  it('ends what the spell held with it, a row of its own once the hit has saved', async () => {
    const doc = concentrating();
    doc.play.activeEffects = [
      {
        id: 'bless',
        name: 'Bless',
        parts: [{ kind: 'rollDie', dice: '1d4', on: { rolls: ['attack', 'save'] } }],
        mine: true,
        lasts: { minutes: 1, concentration: true },
      },
    ];
    const harness = await renderSheet(doc);
    fireEvent.click(button('Damage 5 hit points'));
    // The hit is saved while the prompt waits, as it is for a player who takes a while.
    expect((await harness.history())[0]).toBe('HP 19→14');
    // Bless rolls in, as on any save: d20 1, d4 1.
    nextFaces(1, 1);
    act(() => rollHeld());
    expect(saves()[0]?.total).toBe(6);
    expect(notice()).toBe('Concentration broken: Bless · rolled 6 vs DC 10 · Ended Bless');
    expect((await harness.saved()).play.activeEffects ?? []).toEqual([]);
    expect((await harness.history()).slice(0, 2)).toEqual([
      'Bless ended · Concentration ended',
      'HP 19→14',
    ]);
  });

  it('holds when Roll lands a pass, writing nothing past the hit', async () => {
    const harness = await renderSheet(concentrating());
    fireEvent.click(button('Damage 5 hit points'));
    nextFaces(20);
    act(() => rollHeld());
    expect(saves()).toHaveLength(1);
    expect(concentratingOn()).toBe('Bless');
    expect(notice()).toBe('Concentration held: Bless · rolled 24 vs DC 10');
    expect((await harness.history())[0]).toBe('HP 19→14');
  });

  it('leaves concentration on when the prompt is cancelled, rolling nothing', async () => {
    const harness = await renderSheet(concentrating());
    fireEvent.click(button('Damage 5 hit points'));
    act(() => cancelHeld());
    expect(saves()).toHaveLength(0);
    expect(concentratingOn()).toBe('Bless');
    expect(notice()).toBeUndefined();
    expect((await harness.saved()).play.concentratingOn).toEqual({ label: 'Bless' });
  });

  it('rolls at once under Quick Roll, inside the hit, as before', async () => {
    setQuickRoll(true);
    const harness = await renderSheet(concentrating());
    nextFaces(1);
    fireEvent.click(button('Damage 5 hit points'));
    expect(held()).toBeNull();
    expect(saves()).toHaveLength(1);
    expect(concentratingOn()).toBeUndefined();
    expect(notice()).toBe('Concentration broken: Bless · rolled 5 vs DC 10');
    // One step: the save was rolled inside the hit.
    expect((await harness.history())[0]).toBe('HP 19→14 · Concentration ended');
  });

  it('asks nothing when the hit drops the character to 0', async () => {
    await renderSheet(concentrating(3));
    fireEvent.click(button('Damage 5 hit points'));
    expect(hp().current).toBe(0);
    expect(held()).toBeNull();
    expect(saves()).toHaveLength(0);
    expect(concentratingOn()).toBeUndefined();
  });

  it('does not break again a spell ended before the save lands', async () => {
    const harness = await renderSheet(concentrating());
    fireEvent.click(button('Damage 5 hit points'));
    // Ended by hand while the prompt waits (the player rolled real dice, say).
    fireEvent.click(button('Concentrating on Bless'));
    expect(concentratingOn()).toBeUndefined();
    const before = await harness.history();
    nextFaces(1);
    act(() => rollHeld());
    // Logged, as every roll that lands is, and nothing else.
    expect(saves()).toHaveLength(1);
    expect(notice()).toBeUndefined();
    expect(await harness.history()).toEqual(before);
  });

  it('says nothing when the spell was ended off Play while the save waited', async () => {
    const harness = await renderSheet(concentrating());
    fireEvent.click(button('Damage 5 hit points'));
    expect(held()?.ask?.label).toBe('Concentration save (DC 10)');
    // The prompt outlives Play; the spell ends elsewhere (Spells' End).
    await harness.tab('Stats');
    expect(held()?.ask?.label).toBe('Concentration save (DC 10)');
    act(() =>
      characterSessionStore.getState().update((d) => {
        d.play.concentratingOn = undefined;
      }),
    );
    nextFaces(20);
    act(() => rollHeld());
    expect(saves()).toHaveLength(1);
    expect(notice()).toBeUndefined();
  });

  it('rolls a waiting save as it stands before the next hit, then asks that hit’s own', async () => {
    await renderSheet(concentrating());
    fireEvent.click(button('Damage 5 hit points'));
    nextFaces(20);
    fireEvent.click(button('Damage 1 hit point'));
    expect(saves()).toHaveLength(1);
    expect(notice()).toBe('Concentration held: Bless · rolled 24 vs DC 10');
    expect(hp().current).toBe(13);
    await waitFor(() => expect(held()?.ask?.label).toBe('Concentration save (DC 10)'));
    nextFaces(1);
    act(() => rollHeld());
    expect(saves()).toHaveLength(2);
    expect(concentratingOn()).toBeUndefined();
  });

  it.each([
    ['the same button', 'Damage 1 hit point', 'DC 10'],
    ['another button', 'Damage 5 hit points', 'DC 10'],
  ])(
    'owes every hit its save when a third lands before the second’s is asked (%s)',
    async (_, third, dc) => {
      await renderSheet(concentrating());
      const one = button('Damage 1 hit point');
      const last = button(third);
      // The first two saves roll as the next hit lands; the third waits.
      nextFaces(20, 20);
      fireEvent.click(one);
      fireEvent.click(one);
      fireEvent.click(last);
      expect(saves()).toHaveLength(2);
      await waitFor(() => expect(held()?.ask?.label).toBe(`Concentration save (${dc})`));
      // Nothing asked a tick late takes its place.
      await act(() => new Promise((r) => setTimeout(r, 20)));
      expect(saves()).toHaveLength(2);
      expect(held()?.from).toBe(last);
    },
  );

  it('does not offer the next hit’s save a die the waiting one spent', async () => {
    const doc = concentrating();
    doc.oneUseDice = 'before';
    doc.play.activeEffects = [bardicEffect('b1', '2014', 'd8')];
    await renderSheet(doc);
    fireEvent.click(button('Damage 5 hit points'));
    expect(held()?.ask?.once.map((o) => o.source)).toEqual(['Bardic Inspiration']);
    act(() => nameHeldDie(0));
    nextFaces(20, 3);
    fireEvent.click(button('Damage 1 hit point'));
    expect(saves()[0]?.meta?.from?.map((f) => f.source)).toEqual(['Bardic Inspiration']);
    await waitFor(() => expect(held()?.ask?.label).toBe('Concentration save (DC 10)'));
    expect(held()?.ask?.once).toEqual([]);
  });

  it('asks once Relentless Endurance’s question has gone, at 1 HP', async () => {
    const doc = concentrating(3);
    doc.race = { name: 'Testfolk', source: 'TST' };
    await renderSheet(doc);
    fireEvent.click(button('Damage 5 hit points'));
    const relentless = await screen.findByRole('dialog', { name: 'Relentless Endurance' });
    // That the prompt opens after the question's sheet has gone, so focus
    // lands on Roll, is a browser's ordering: here act takes the sheet down
    // before the answer resumes the hit.
    fireEvent.click(within(relentless).getByRole('button', { name: 'Stay at 1 HP' }));
    await waitFor(() => expect(held()?.ask?.label).toBe('Concentration save (DC 10)'));
    expect(hp().current).toBe(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
