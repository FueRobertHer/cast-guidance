// @vitest-environment jsdom
// The rest sheet on its own: a short rest's hit points, hit dice picked to
// spend as it ends and what it gives back, the effects list only with effects
// in play, and a long rest's sheet as it was.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ActiveEffect } from '@/engine/types';
import { NO_SHORT_PICKS, RestSheet, type ShortRestView } from './RestSheet';

afterEach(cleanup);

/** One minute, so a short rest ends it. */
const bless: ActiveEffect = {
  id: 'bless',
  name: 'Bless',
  parts: [],
  lasts: { concentration: true, minutes: 1 },
};

const view = (over: Partial<ShortRestView> = {}): ShortRestView => ({
  hp: { current: 12, max: 27, temp: 0 },
  hitDice: [
    { die: 'd10', left: 0, total: 2 },
    { die: 'd8', left: 3, total: 3 },
  ],
  restores: ['Ki', 'pact slots'],
  ...over,
});

function shortSheet(short: ShortRestView, effects: readonly ActiveEffect[] = []) {
  const onRest = vi.fn();
  const utils = render(
    <RestSheet
      rest="short"
      open
      effects={effects}
      short={short}
      onOpenChange={() => undefined}
      onRest={onRest}
    />,
  );
  const sheet = within(screen.getByRole('dialog', { name: 'Short rest' }));
  return { ...utils, sheet, onRest };
}

describe('the short rest sheet', () => {
  it('shows hit points, each size of hit die with a stepper to spend, and what comes back', () => {
    const { sheet, onRest } = shortSheet(view());
    expect(sheet.getByRole('heading', { name: 'Hit Dice' })).toBeTruthy();
    expect(sheet.getByText('HP 12 of 27')).toBeTruthy();
    expect(sheet.getByText('Gives back Ki and pact slots.')).toBeTruthy();
    expect(sheet.getByText('Pick the dice to spend: they roll as the rest ends.')).toBeTruthy();

    const more = sheet.getByRole('button', { name: 'One more d8 to spend, 3 left' });
    fireEvent.click(more);
    // Its name counts what is left to pick.
    expect(more.getAttribute('aria-label')).toBe('One more d8 to spend, 2 left');
    for (let i = 0; i < 3; i++) fireEvent.click(more);
    // Up to what is left, and nothing rolled or spent yet.
    expect((more as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(sheet.getByRole('button', { name: 'One fewer d8 to spend' }));
    expect(
      sheet.getByText('Rolls 2d8 as the rest ends, your Constitution modifier on each die.'),
    ).toBeTruthy();
    // A size with none left stays listed, its stepper off.
    const d10 = sheet.getByRole('button', { name: 'One more d10 to spend, 0 left' });
    expect((d10 as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(sheet.getByRole('button', { name: 'Take the short rest' }));
    expect(onRest).toHaveBeenCalledWith('short', new Set(), new Map(), {
      hitDice: { d8: 2 },
      extras: [],
    });
  });

  it('follows the hit points and dice left, keeping what comes back as it opened', () => {
    const { sheet, rerender } = shortSheet(view());
    rerender(
      <RestSheet
        rest="short"
        open
        effects={[]}
        short={view({
          hp: { current: 18, max: 27, temp: 3 },
          hitDice: [
            { die: 'd10', left: 0, total: 2 },
            { die: 'd8', left: 2, total: 3 },
          ],
          restores: [],
        })}
        onOpenChange={() => undefined}
        onRest={() => undefined}
      />,
    );
    expect(sheet.getByText('HP 18 of 27, plus 3 temporary')).toBeTruthy();
    expect(sheet.getByRole('button', { name: 'One more d8 to spend, 2 left' })).toBeTruthy();
    expect(sheet.getByText('Gives back Ki and pact slots.')).toBeTruthy();
  });

  it('says when no hit dice are left, and when nothing spent comes back', () => {
    const { sheet } = shortSheet(
      view({
        hitDice: [{ die: 'd8', left: 0, total: 3 }],
        restores: [],
      }),
    );
    expect(sheet.getByText('No Hit Dice left to spend. A long rest gives some back.')).toBeTruthy();
    expect(sheet.queryByRole('button', { name: /to spend/ })).toBeNull();
    expect(sheet.getByText('Nothing spent comes back on a short rest.')).toBeTruthy();
  });

  it('says so when the character has no hit dice at all', () => {
    const { sheet } = shortSheet(view({ hitDice: [] }));
    expect(sheet.getByText('No Hit Dice to spend.')).toBeTruthy();
    expect(sheet.queryByText(/A long rest gives some back/)).toBeNull();
  });

  it('works out what comes back afresh at each opening', async () => {
    const props = {
      rest: 'short' as const,
      effects: [],
      onOpenChange: () => undefined,
      onRest: () => undefined,
    };
    const { rerender } = render(<RestSheet {...props} open short={view()} />);
    expect(screen.getByText('Gives back Ki and pact slots.')).toBeTruthy();
    rerender(<RestSheet {...props} open={false} short={view({ restores: [] })} />);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    rerender(<RestSheet {...props} open short={view({ restores: ['Second Wind'] })} />);
    const sheet = within(await screen.findByRole('dialog', { name: 'Short rest' }));
    expect(sheet.getByText('Gives back Second Wind.')).toBeTruthy();
  });

  it('lists the effects in play only when there are some, and rests with those ticked', () => {
    const none = shortSheet(view());
    expect(none.sheet.queryByRole('group', { name: 'Ends, by what each one lasts' })).toBeNull();
    expect(none.sheet.queryByText('Untick what your table says stays.')).toBeNull();
    fireEvent.click(none.sheet.getByRole('button', { name: 'Take the short rest' }));
    expect(none.onRest).toHaveBeenCalledWith('short', new Set(), new Map(), NO_SHORT_PICKS);
    cleanup();

    const some = shortSheet(view(), [bless]);
    const list = some.sheet.getByRole('group', { name: 'Ends, by what each one lasts' });
    expect(within(list).getByRole('checkbox', { name: /Bless/ })).toBeTruthy();
    fireEvent.click(some.sheet.getByRole('button', { name: 'Take the short rest' }));
    expect(some.onRest).toHaveBeenCalledWith(
      'short',
      new Set(['bless']),
      new Map(),
      NO_SHORT_PICKS,
    );
  });
});

describe('slots back as the short rest ends', () => {
  const arcane = { key: 'arcane-recovery', label: 'Arcane Recovery', levels: 3, below: 6 };
  const spent = [
    { level: 1, spent: 2 },
    { level: 2, spent: 1 },
    { level: 6, spent: 1 },
  ];
  const more = (scope: ReturnType<typeof within>, level: string, pool = 'Arcane Recovery') =>
    scope.getByRole('button', {
      name: `One more ${level}-level slot back, ${pool}`,
    }) as HTMLButtonElement;

  it('steps each spent level under the cap within the level budget, and rests with the picks', () => {
    const { sheet, onRest } = shortSheet(view({ recoveries: [arcane], spentSlots: spent }));
    const pool = within(sheet.getByRole('region', { name: 'Arcane Recovery' }));
    expect(pool.getByText(/up to 3 levels in all, none 6th level or higher/)).toBeTruthy();
    // The 6th-level slot is over the cap: no row for it.
    expect(pool.queryByText(/6th-level slots/)).toBeNull();
    expect(pool.getByText('3 of 3 levels left')).toBeTruthy();

    fireEvent.click(more(pool, '2nd'));
    expect(pool.getByText('1 of 3 levels left')).toBeTruthy();
    // Only one 2nd-level slot is spent, and a second would pass the budget anyway.
    expect(more(pool, '2nd').disabled).toBe(true);
    fireEvent.click(more(pool, '1st'));
    expect(pool.getByText('0 of 3 levels left')).toBeTruthy();
    expect(more(pool, '1st').disabled).toBe(true);
    fireEvent.click(
      pool.getByRole('button', { name: 'One fewer 1st-level slot back, Arcane Recovery' }),
    );
    expect(more(pool, '1st').disabled).toBe(false);
    fireEvent.click(more(pool, '1st'));

    fireEvent.click(sheet.getByRole('button', { name: 'Take the short rest' }));
    expect(onRest).toHaveBeenCalledWith(
      'short',
      new Set(),
      new Map([['arcane-recovery', { 1: 1, 2: 1 }]]),
      NO_SHORT_PICKS,
    );
  });

  it('drops "nothing comes back" when a recovery pool can give slots back', () => {
    const offered = shortSheet(
      view({ restores: [], recoveries: [arcane], spentSlots: [{ level: 1, spent: 1 }] }),
    ).sheet;
    expect(offered.queryByText('Nothing spent comes back on a short rest.')).toBeNull();
    cleanup();
    const none = shortSheet(view({ restores: [] })).sheet;
    expect(none.getByText('Nothing spent comes back on a short rest.')).toBeTruthy();
  });

  it('shares the spent slots between two pools, and says when none can come back', () => {
    const land = { key: 'natural-recovery', label: 'Natural Recovery', levels: 2, below: 6 };
    const { sheet } = shortSheet(
      view({ recoveries: [arcane, land], spentSlots: [{ level: 1, spent: 1 }] }),
    );
    const a = within(sheet.getByRole('region', { name: 'Arcane Recovery' }));
    const b = within(sheet.getByRole('region', { name: 'Natural Recovery' }));
    fireEvent.click(more(a, '1st'));
    expect(more(b, '1st', 'Natural Recovery').disabled).toBe(true);
    cleanup();

    const none = shortSheet(view({ recoveries: [arcane], spentSlots: [{ level: 6, spent: 1 }] }));
    const pool = within(none.sheet.getByRole('region', { name: 'Arcane Recovery' }));
    expect(pool.getByText('No spent slots it can give back.')).toBeTruthy();
  });
});

describe('the long rest sheet', () => {
  it('says what the rest does and lists the effects, with no hit dice to spend', () => {
    render(
      <RestSheet
        rest="long"
        open
        effects={[bless]}
        hpOnLongRest="half"
        onOpenChange={() => undefined}
        onRest={() => undefined}
      />,
    );
    const sheet = within(screen.getByRole('dialog', { name: 'Long rest' }));
    expect(
      sheet.getByText(
        'Half your maximum HP back, all spell slots and resources restored; regain half your hit dice.',
      ),
    ).toBeTruthy();
    expect(sheet.getByRole('group', { name: 'Ends, by what each one lasts' })).toBeTruthy();
    expect(sheet.queryByRole('heading', { name: 'Hit Dice' })).toBeNull();
    expect(sheet.queryByText(/comes back|Gives back/)).toBeNull();
    expect(sheet.getByRole('button', { name: 'Take the long rest' })).toBeTruthy();
  });
});

describe('the rules a rest follows', () => {
  /** An hour: a standard short rest ends it, a heroic one (5 minutes) does not. */
  const hour: ActiveEffect = { id: 'hour', name: 'Hour Ward', parts: [], lasts: { minutes: 60 } };

  it('shows a short rest its length, and a long rest its length and what it heals', () => {
    const onRule = vi.fn();
    const props = { effects: [], onOpenChange: () => undefined, onRest: () => undefined };
    const { rerender } = render(
      <RestSheet {...props} rest="short" open length="gritty" onRule={onRule} short={view()} />,
    );
    const short = within(screen.getByRole('dialog', { name: 'Short rest' }));
    expect(short.getAllByRole('button', { name: /· Change$/ }).map((b) => b.textContent)).toEqual([
      'Short 8 hours, long 7 days· Change',
    ]);
    fireEvent.click(short.getByRole('button', { name: /^Short 8 hours, long 7 days/ }));
    expect(onRule).toHaveBeenLastCalledWith('restLength', expect.any(HTMLButtonElement));

    rerender(
      <RestSheet
        {...props}
        rest="long"
        open
        length="gritty"
        hpOnLongRest="hitDice"
        onRule={onRule}
      />,
    );
    const long = within(screen.getByRole('dialog', { name: 'Long rest' }));
    expect(long.getAllByRole('button', { name: /· Change$/ }).map((b) => b.textContent)).toEqual([
      'Short 8 hours, long 7 days· Change',
      'Long rest HP: none: spend hit dice to heal· Change',
    ]);
    fireEvent.click(long.getByRole('button', { name: /^Long rest HP/ }));
    expect(onRule).toHaveBeenLastCalledWith('hpOnLongRest', expect.any(HTMLButtonElement));
  });

  it('shows no rules without a way to open them', () => {
    shortSheet(view());
    expect(screen.queryByRole('button', { name: /· Change$/ })).toBeNull();
  });

  it('ticks afresh by a rest length changed while it is open, keeping what was picked', () => {
    const onRest = vi.fn();
    const props = {
      rest: 'short' as const,
      open: true,
      effects: [hour, bless],
      short: view(),
      onOpenChange: () => undefined,
      onRest,
    };
    const { rerender } = render(
      <RestSheet {...props} length="standard" onRule={() => undefined} />,
    );
    const sheet = within(screen.getByRole('dialog', { name: 'Short rest' }));
    const row = (name: string) => sheet.getByRole('checkbox', { name: new RegExp(`^${name}`) });
    expect((row('Hour Ward') as HTMLInputElement).checked).toBe(true);
    // A die picked to spend, and Bless kept by the player's own untick.
    fireEvent.click(sheet.getByRole('button', { name: 'One more d8 to spend, 3 left' }));
    fireEvent.click(row('Bless'));

    rerender(<RestSheet {...props} length="heroic" onRule={() => undefined} />);
    // Its heading's aside says the new length too.
    expect(sheet.getByRole('heading', { name: 'Short rest' }).nextElementSibling?.textContent).toBe(
      '5 minutes',
    );
    expect((row('Hour Ward') as HTMLInputElement).checked).toBe(false);
    expect((row('Bless') as HTMLInputElement).checked).toBe(false);
    expect(sheet.getByRole('button', { name: 'One more d8 to spend, 2 left' })).toBeTruthy();

    fireEvent.click(sheet.getByRole('button', { name: 'Take the short rest' }));
    const [, ends, , picks] = onRest.mock.lastCall ?? [];
    expect([...(ends as Set<string>)]).toEqual([]);
    expect(picks).toEqual({ hitDice: { d8: 1 }, extras: [] });
  });
});

describe('what heals as the short rest ends', () => {
  const song = {
    id: 'own:0',
    source: 'Song of Rest (d8)',
    group: 'song of rest',
    dice: '1d8',
    ticked: true,
  };
  const chef = {
    id: 'own:1',
    source: 'Chef',
    group: 'chef',
    dice: '1d8',
    when: 'You cooked the food and ate it',
    ticked: false,
  };
  const bard = {
    id: 'ally:song of rest',
    source: "A bard's Song of Rest",
    group: 'song of rest',
    dice: '1d6',
    when: 'A bard performed',
    ticked: false,
    ally: { dice: ['1d6', '1d8', '1d10', '1d12'] },
  };
  const take = (sheet: ReturnType<typeof shortSheet>['sheet']) =>
    fireEvent.click(sheet.getByRole('button', { name: 'Take the short rest' }));
  const oneD8 = (sheet: ReturnType<typeof shortSheet>['sheet']) =>
    fireEvent.click(sheet.getByRole('button', { name: 'One more d8 to spend, 3 left' }));

  it('checks a bard’s own song while a Hit Die is picked, as the rules give it', () => {
    const { sheet, onRest } = shortSheet(view({ extras: [song] }));
    expect(sheet.getByRole('heading', { name: 'As the rest ends' })).toBeTruthy();
    const own = () => sheet.getByRole('checkbox', { name: /^Song of Rest/ }) as HTMLInputElement;
    expect(own().checked).toBe(false);
    oneD8(sheet);
    expect(own().checked).toBe(true);
    fireEvent.click(sheet.getByRole('button', { name: 'One fewer d8 to spend' }));
    expect(own().checked).toBe(false);
    take(sheet);
    expect(onRest).toHaveBeenCalledWith('short', new Set(), new Map(), NO_SHORT_PICKS);
  });

  it('heals by one checked with no Hit Die picked, and says the rule', () => {
    const { sheet, onRest } = shortSheet(view({ extras: [song] }));
    const rule = /^No Hit Die is picked here: by the rules these heal only/;
    expect(sheet.queryByText(rule)).toBeNull();
    fireEvent.click(sheet.getByRole('checkbox', { name: /^Song of Rest/ }));
    expect(sheet.getByText(rule)).toBeTruthy();
    // The player's tick stands once given, whatever the dice do after.
    oneD8(sheet);
    fireEvent.click(sheet.getByRole('button', { name: 'One fewer d8 to spend' }));
    take(sheet);
    expect(onRest).toHaveBeenCalledWith('short', new Set(), new Map(), {
      hitDice: {},
      extras: [{ source: 'Song of Rest (d8)', dice: '1d8' }],
    });
  });

  it('heals by one with a condition only once ticked', () => {
    const { sheet, onRest } = shortSheet(view({ extras: [song, chef] }));
    const cooked = sheet.getByRole('checkbox', { name: /^Chef/ }) as HTMLInputElement;
    oneD8(sheet);
    expect(cooked.checked).toBe(false);
    fireEvent.click(cooked);
    take(sheet);
    expect(onRest).toHaveBeenCalledWith('short', new Set(), new Map(), {
      hitDice: { d8: 1 },
      extras: [
        { source: 'Song of Rest (d8)', dice: '1d8' },
        { source: 'Chef', dice: '1d8' },
      ],
    });
  });

  it('keeps an ally’s behind one closed line, with the die picked, ticked by the player', () => {
    const { sheet, onRest } = shortSheet(view({ extras: [bard] }));
    expect(sheet.queryByRole('heading', { name: 'As the rest ends' })).toBeNull();
    fireEvent.click(sheet.getByText('Healing from an ally'));
    const performed = sheet.getByRole('checkbox', {
      name: /^A bard's Song of Rest/,
    }) as HTMLInputElement;
    fireEvent.click(performed);
    fireEvent.change(sheet.getByRole('combobox', { name: "A bard's Song of Rest: die" }), {
      target: { value: '1d10' },
    });
    expect(performed.labels?.[0]?.textContent).toContain('heals 1d10');
    oneD8(sheet);
    take(sheet);
    expect(onRest).toHaveBeenCalledWith('short', new Set(), new Map(), {
      hitDice: { d8: 1 },
      extras: [{ source: "A bard's Song of Rest", dice: '1d10' }],
    });
  });

  it('offers another bard’s song beside a bard’s own, says the rule, and heals by both', () => {
    const another = { ...bard, source: "Another bard's Song of Rest", beside: 'Song of Rest (d8)' };
    const { sheet, onRest } = shortSheet(view({ extras: [song, another] }));
    fireEvent.click(sheet.getByText('From an ally'));
    expect(
      sheet.getByText(/^By the rules only the better of this and your Song of Rest \(d8\) heals/),
    ).toBeTruthy();
    fireEvent.click(sheet.getByRole('checkbox', { name: /^Another bard's Song of Rest/ }));
    fireEvent.change(sheet.getByRole('combobox', { name: "Another bard's Song of Rest: die" }), {
      target: { value: '1d6' },
    });
    oneD8(sheet);
    take(sheet);
    expect(onRest).toHaveBeenCalledWith('short', new Set(), new Map(), {
      hitDice: { d8: 1 },
      extras: [
        { source: 'Song of Rest (d8)', dice: '1d8' },
        { source: "Another bard's Song of Rest", dice: '1d6' },
      ],
    });
  });

  it('shows nothing of them with none to offer', () => {
    const { sheet } = shortSheet(view());
    expect(sheet.queryByRole('heading', { name: 'As the rest ends' })).toBeNull();
    expect(sheet.queryByText('Healing from an ally')).toBeNull();
  });
});
