// @vitest-environment jsdom
// UX-004: re-tapping the already-selected card must not re-fire onSelect (which
// for race/class/background re-runs pruneChoicesFor and silently wipes picks).
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Entity } from '@/data5e/copyMod';
import type { SourcePolicy } from '@/data5e/sourceFilter';
import { setHomebrewSourceNames } from '@/data5e/sourceNames';
import { EntityCardList, PickedEntityCard } from './EntityCardList';

// Only the Dexie-backed hook is stubbed; the filtering logic under test is real.
const policyState = vi.hoisted(() => ({
  current: { mode: 'all', except: [] } as SourcePolicy,
}));
vi.mock('@/stores/sourcePolicy', () => ({ useSourcePolicy: () => policyState.current }));

const entities: Entity[] = [
  { name: 'Human', source: 'PHB' },
  { name: 'Elf', source: 'PHB' },
];

afterEach(cleanup);
beforeEach(() => {
  policyState.current = { mode: 'all', except: [] };
});

describe('EntityCardList selection', () => {
  it('selects an unselected card', () => {
    const onSelect = vi.fn();
    render(<EntityCardList entities={entities} onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('button', { name: 'Elf' }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0]?.[0]).toMatchObject({ name: 'Elf' });
  });

  it('deselects (not re-selects) when tapping the current pick with onDeselect', () => {
    const onSelect = vi.fn();
    const onDeselect = vi.fn();
    render(
      <EntityCardList
        entities={entities}
        selectedUid="human|phb"
        onSelect={onSelect}
        onDeselect={onDeselect}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Human' }));
    expect(onDeselect).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
  });

  // A11Y-001: the selected card was shown only by its border and weight.
  it('reports the current pick as pressed', () => {
    render(<EntityCardList entities={entities} selectedUid="human|phb" onSelect={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Human', pressed: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Elf', pressed: false })).toBeTruthy();
  });

  it('is a no-op when re-tapping the current pick with no onDeselect (no silent wipe)', () => {
    const onSelect = vi.fn();
    render(<EntityCardList entities={entities} selectedUid="human|phb" onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('button', { name: 'Human' }));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('keeps the current pick when re-tapped with onReselect, and deselect wins over it', () => {
    const onSelect = vi.fn();
    const onReselect = vi.fn();
    const onDeselect = vi.fn();
    const { rerender } = render(
      <EntityCardList
        entities={entities}
        selectedUid="human|phb"
        onSelect={onSelect}
        onReselect={onReselect}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Human' }));
    expect(onReselect).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();

    rerender(
      <EntityCardList
        entities={entities}
        selectedUid="human|phb"
        onSelect={onSelect}
        onReselect={onReselect}
        onDeselect={onDeselect}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Human' }));
    expect(onDeselect).toHaveBeenCalledTimes(1);
    expect(onReselect).toHaveBeenCalledTimes(1);
  });

  it('still selects a different card while one is selected', () => {
    const onSelect = vi.fn();
    render(<EntityCardList entities={entities} selectedUid="human|phb" onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('button', { name: 'Elf' }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0]?.[0]).toMatchObject({ name: 'Elf' });
  });
});

describe('EntityCardList source filtering', () => {
  // Over ten entries so the text-filter input renders.
  const mixed: Entity[] = [
    { name: 'Human', source: 'PHB' },
    { name: 'Elf', source: 'PHB' },
    ...Array.from({ length: 9 }, (_, i) => ({ name: `Filler ${String(i)}`, source: 'PHB' })),
    // A main book the tests' policy leaves out, so More books plays no part.
    { name: 'Aarakocra', source: 'XGE' },
    { name: 'Elfling', source: 'XGE' },
  ];

  it('hides entities from sources the player turned off', () => {
    policyState.current = { mode: 'only', sources: ['PHB'] };
    render(<EntityCardList entities={mixed} onSelect={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Human' })).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Aarakocra' })).toBeNull();
  });

  it('never hides the current pick, even from a hidden source', () => {
    policyState.current = { mode: 'only', sources: ['PHB'] };
    render(<EntityCardList entities={mixed} selectedUid="aarakocra|xge" onSelect={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Aarakocra' })).not.toBeNull();
  });

  it('offers to reveal hidden entries, and to go back', () => {
    policyState.current = { mode: 'only', sources: ['PHB'] };
    render(<EntityCardList entities={mixed} onSelect={vi.fn()} />);
    fireEvent.click(screen.getByText(/2 hidden by your source settings/));
    expect(screen.queryByRole('button', { name: 'Aarakocra' })).not.toBeNull();
    fireEvent.click(screen.getByText('Back to your chosen sources'));
    expect(screen.queryByRole('button', { name: 'Aarakocra' })).toBeNull();
  });

  it('counts hidden entries against the text filter, not the whole list', () => {
    // Regression: the count was taken before the text filter, so searching
    // "elf" advertised every hidden entry in the list, including the ones that
    // revealing them would not have shown.
    policyState.current = { mode: 'only', sources: ['PHB'] };
    render(<EntityCardList entities={mixed} onSelect={vi.fn()} />);
    fireEvent.change(screen.getByPlaceholderText('Filter…'), { target: { value: 'elf' } });
    expect(screen.queryByText(/2 hidden by your source settings/)).toBeNull();
    expect(screen.queryByText(/1 hidden by your source settings/)).not.toBeNull();
  });

  it('says nothing about hidden sources when the filter matches only visible entries', () => {
    policyState.current = { mode: 'only', sources: ['PHB'] };
    render(<EntityCardList entities={mixed} onSelect={vi.fn()} />);
    fireEvent.change(screen.getByPlaceholderText('Filter…'), { target: { value: 'human' } });
    expect(screen.queryByText(/hidden by your source settings/)).toBeNull();
  });

  it('shows everything when no policy is set', () => {
    render(<EntityCardList entities={mixed} onSelect={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Aarakocra' })).not.toBeNull();
    expect(screen.queryByText(/hidden by your source settings/)).toBeNull();
  });
});

describe("EntityCardList under a character's own sources (GAME-005)", () => {
  const mixed: Entity[] = [
    { name: 'Human', source: 'PHB' },
    { name: 'Elf', source: 'PHB' },
    { name: 'Shadar-kai', source: 'XGE' },
    { name: 'Goblin', source: 'XGE' },
  ];
  const OUTSIDE = "Not in this character's sources";

  it("narrows to the character's list and says whose list it is", () => {
    render(<EntityCardList entities={mixed} sources={['PHB']} onSelect={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Human' })).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Goblin' })).toBeNull();
    expect(screen.queryByText(/2 outside this character's sources/)).not.toBeNull();
    expect(screen.queryByText(/hidden by your source settings/)).toBeNull();
  });

  it('replaces the device settings rather than narrowing them further', () => {
    // The device hides PHB; the character's table allows it.
    policyState.current = { mode: 'only', sources: ['XPHB'] };
    render(<EntityCardList entities={mixed} sources={['PHB']} onSelect={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Human' })).not.toBeNull();
    cleanup();

    // An empty list restricts nothing, so the device settings stay in charge.
    policyState.current = { mode: 'only', sources: ['PHB'] };
    render(<EntityCardList entities={mixed} sources={[]} onSelect={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Goblin' })).toBeNull();
    expect(screen.queryByText(/2 hidden by your source settings/)).not.toBeNull();
    expect(screen.queryByText(OUTSIDE)).toBeNull();
  });

  it('keeps a current pick from outside the list, labelled in words', () => {
    render(
      <EntityCardList
        entities={mixed}
        sources={['PHB']}
        selectedUid="goblin|xge"
        onSelect={vi.fn()}
      />,
    );
    const goblin = screen.getByRole('button', { name: 'Goblin' });
    // The aria-label hides the cue from the name, so it is the description.
    expect(screen.getByText(OUTSIDE).id).toBe(goblin.getAttribute('aria-describedby'));
    // Picks inside the list carry no such cue.
    expect(screen.getAllByText(OUTSIDE)).toHaveLength(1);
  });

  it('reveals the rest on request, each one labelled', () => {
    render(<EntityCardList entities={mixed} sources={['PHB']} onSelect={vi.fn()} />);
    fireEvent.click(screen.getByText(/outside this character's sources/));
    expect(screen.queryByRole('button', { name: 'Goblin' })).not.toBeNull();
    expect(screen.getAllByText(OUTSIDE)).toHaveLength(2);
    fireEvent.click(screen.getByText("Back to this character's sources"));
    expect(screen.queryByRole('button', { name: 'Goblin' })).toBeNull();
  });
});

describe('EntityCardList printings of one name', () => {
  // Three books' Goblins, each with its own rules, and one name in one book.
  const goblins: Entity[] = [
    { name: 'Goblin', source: 'VGM', blurb: 'VGM rules' },
    { name: 'Goblin', source: 'MPMM', blurb: 'MPMM rules' },
    { name: 'Goblin', source: 'DMG', blurb: 'DMG rules' },
    { name: 'Human', source: 'PHB', blurb: 'PHB rules' },
  ];
  const describe_ = (e: Entity) => String(e.blurb);
  const cardOf = (name: RegExp) => screen.getByRole('button', { name });
  const switchOf = (name: string) => screen.getByRole('group', { name: `${name}, printed in` });

  it("names a homebrew printing by its book's short name", () => {
    setHomebrewSourceNames(
      new Map([['FCValdasSpire', "Valda's Spire of Secrets"]]),
      new Set(['FCValdasSpire']),
      new Map([['FCValdasSpire', 'VSoS']]),
    );
    try {
      render(
        <EntityCardList
          entities={[...goblins, { name: 'Goblin', source: 'FCValdasSpire', blurb: 'VSoS rules' }]}
          describe={describe_}
          onSelect={vi.fn()}
        />,
      );
      const books = [...switchOf('Goblin').querySelectorAll('button')];
      const valda = books.find((b) => b.textContent === 'VSoS');
      expect(valda?.getAttribute('aria-label')).toBe("VSoS, Valda's Spire of Secrets");
      expect(books.some((b) => b.textContent === 'FCValdasSpire')).toBe(false);
    } finally {
      setHomebrewSourceNames(new Map());
    }
  });

  it('gives a name one card, with a switch between its books', () => {
    render(<EntityCardList entities={goblins} describe={describe_} onSelect={vi.fn()} />);
    expect(screen.getAllByRole('button', { name: /^Goblin/ })).toHaveLength(1);
    const books = switchOf('Goblin').querySelectorAll('button');
    // Book order: the core books by rank, so the MPMM printing leads.
    expect([...books].map((b) => b.textContent)).toEqual(['MPMM', 'VGM', 'DMG']);
    // A name in one book keeps its badge and has no switch.
    expect(screen.queryByRole('group', { name: 'Human, printed in' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Human' })).toBeTruthy();
  });

  it('shows the switched-to printing and picks that one', () => {
    const onSelect = vi.fn();
    render(<EntityCardList entities={goblins} describe={describe_} onSelect={onSelect} />);
    // Opens on the first book, its rules and its title in the card's name.
    expect(cardOf(/^Goblin, Mordenkainen Presents/)).toBeTruthy();
    expect(screen.queryByText('MPMM rules')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /^VGM,/ }));
    expect(screen.getByRole('button', { name: /^VGM,/, pressed: true })).toBeTruthy();
    expect(screen.queryByText('MPMM rules')).toBeNull();
    expect(screen.queryByText('VGM rules')).not.toBeNull();
    expect(onSelect).not.toHaveBeenCalled();

    fireEvent.click(cardOf(/^Goblin, Volo's Guide/));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0]?.[0]).toMatchObject({ name: 'Goblin', source: 'VGM' });
  });

  it('opens on the current pick, picked, and shows another book unpicked', () => {
    const onSelect = vi.fn();
    render(
      <EntityCardList
        entities={goblins}
        describe={describe_}
        selectedUid="goblin|dmg"
        onSelect={onSelect}
      />,
    );
    expect(
      screen.getByRole('button', { name: /^Goblin, Dungeon Master/, pressed: true }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^MPMM,/ }));
    // What the card shows is what a tap picks, so it is not the pick.
    const mpmm = screen.getByRole('button', { name: /^Goblin, Mordenkainen/, pressed: false });
    fireEvent.click(mpmm);
    expect(onSelect.mock.calls[0]?.[0]).toMatchObject({ source: 'MPMM' });
  });

  it('switches between the books in the player sources only, keeping the pick', () => {
    policyState.current = { mode: 'all', except: ['VGM', 'DMG'] };
    const { unmount } = render(<EntityCardList entities={goblins} onSelect={vi.fn()} />);
    // One book left, so a plain card with its badge.
    expect(screen.queryByRole('group', { name: 'Goblin, printed in' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Goblin' })).toBeTruthy();
    unmount();

    render(<EntityCardList entities={goblins} selectedUid="goblin|vgm" onSelect={vi.fn()} />);
    const books = switchOf('Goblin').querySelectorAll('button');
    expect([...books].map((b) => b.textContent)).toEqual(['MPMM', 'VGM']);
  });

  it('files a title under its best book in a curated list', () => {
    const list: Entity[] = [
      { name: 'Aarakocra', source: 'AI' },
      { name: 'Goblin', source: 'GGR' },
      { name: 'Goblin', source: 'PHB' },
      { name: 'Human', source: 'PHB' },
    ];
    render(<EntityCardList curated entities={list} onSelect={vi.fn()} />);
    // The cards' own buttons, not the books in a switch.
    const names = screen
      .getAllByRole('button', { pressed: false })
      .filter((b) => b.closest('[role="group"]') === null)
      .map((b) => b.getAttribute('aria-label'));
    expect(names).toEqual(["Goblin, Player's Handbook (2014)", 'Human', 'Aarakocra']);
  });

  it('keeps sidekicks and variants behind the fold in a curated list, and the pick out of it', () => {
    const list: Entity[] = [
      { name: 'Human', source: 'PHB' },
      { name: 'Expert Sidekick', source: 'TCE' },
      { name: 'Elf; Drow Lineage', source: 'XPHB' },
    ];
    render(
      <EntityCardList
        curated
        entities={list}
        selectedUid="elf; drow lineage|xphb"
        onSelect={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Expert Sidekick' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Elf; Drow Lineage' })).not.toBeNull();
    fireEvent.click(screen.getByText('Show 1 more: sidekicks and variants'));
    expect(screen.queryByRole('button', { name: 'Expert Sidekick' })).not.toBeNull();
    fireEvent.click(screen.getByText('Show fewer: hide sidekicks and variants'));
    expect(screen.queryByRole('button', { name: 'Expert Sidekick' })).toBeNull();
  });

  it('names the shown book in the details button', () => {
    render(<EntityCardList entities={goblins} infoType="race" onSelect={vi.fn()} />);
    expect(screen.getByRole('button', { name: /^Goblin, Mordenkainen.* details$/ })).toBeTruthy();
  });
});

describe('EntityCardList info button (A11Y-002)', () => {
  it('gives the details button a 44px target without growing the row', () => {
    render(<EntityCardList entities={entities} onSelect={vi.fn()} infoType="race" />);
    const info = screen.getByRole('button', { name: 'Elf details' });
    expect(info.className.split(' ')).toEqual(expect.arrayContaining(['tap', '-m-2.5']));
    // The gap matches the negative margin, so the target stops at the badge.
    expect(info.closest('div')?.className.split(' ')).toContain('gap-2.5');
  });
});

describe("EntityCardList under a character's collection switches (ADR-002 E2)", () => {
  const mixed: Entity[] = [
    { name: 'Human', source: 'PHB' },
    { name: 'Hearthling', source: 'MyHomebrew' },
    { name: 'Driftfolk', source: 'NewBook' },
  ];

  it('drops a source switched off for this character, keeping books no switch names', () => {
    render(
      <EntityCardList entities={mixed} switches={{ off: ['MyHomebrew'] }} onSelect={vi.fn()} />,
    );
    expect(screen.queryByRole('button', { name: 'Hearthling' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Human' })).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Driftfolk' })).not.toBeNull();
    expect(screen.queryByText(/1 outside this character's sources/)).not.toBeNull();
    cleanup();

    // Another character on the same device, with no switches, sees it.
    render(<EntityCardList entities={mixed} onSelect={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Hearthling' })).not.toBeNull();
  });

  it('names both when the device hides books and a switch hides more (ADR-002 U11)', () => {
    // The device hides NewBook; Hild's switch hides MyHomebrew.
    policyState.current = { mode: 'all', except: ['NewBook'] };
    render(
      <EntityCardList entities={mixed} switches={{ off: ['MyHomebrew'] }} onSelect={vi.fn()} />,
    );
    fireEvent.click(
      screen.getByText(
        "2 hidden by your source settings and this character's switches. Show them anyway",
      ),
    );
    expect(screen.queryByRole('button', { name: 'Driftfolk' })).not.toBeNull();
    // Each one shown from outside her sources says so, as under her own list.
    expect(screen.getAllByText("Not in this character's sources")).toHaveLength(2);
    fireEvent.click(screen.getByText("Back to this character's sources"));
    expect(screen.queryByRole('button', { name: 'Hearthling' })).toBeNull();
  });

  it('shows a source switched on over the device, and over its own list', () => {
    policyState.current = { mode: 'all', except: ['MyHomebrew'] };
    render(
      <EntityCardList entities={mixed} switches={{ on: ['MyHomebrew'] }} onSelect={vi.fn()} />,
    );
    expect(screen.queryByRole('button', { name: 'Hearthling' })).not.toBeNull();
    cleanup();

    render(
      <EntityCardList
        entities={mixed}
        sources={['PHB']}
        switches={{ on: ['MyHomebrew'] }}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Hearthling' })).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Driftfolk' })).toBeNull();
  });
});

describe('EntityCardList mobile card title width and homebrew abbreviations', () => {
  afterEach(() => {
    setHomebrewSourceNames(new Map());
  });

  it('gives option and picked card title columns a minimum basis so CardSide wraps instead of crushing names', () => {
    setHomebrewSourceNames(
      new Map([['FCLaserLlamasAlternatePugilist', "LaserLlama's Alternate Pugilist"]]),
      new Set(['FCLaserLlamasAlternatePugilist']),
      new Map([['FCLaserLlamasAlternatePugilist', 'LLAP']]),
    );
    const pugilist: Entity = { name: 'Pugilist', source: 'FCLaserLlamasAlternatePugilist' };
    render(<EntityCardList entities={[pugilist]} onSelect={vi.fn()} infoType="class" />);
    const optionButton = screen.getByRole('button', { name: 'Pugilist' });
    expect(optionButton.className.split(' ')).toEqual(
      expect.arrayContaining(['@min-[12rem]:min-w-40', '@min-[12rem]:basis-40']),
    );
    expect(screen.getByTitle("LaserLlama's Alternate Pugilist").textContent).toContain('LLAP');
    cleanup();

    render(
      <PickedEntityCard
        entity={pugilist}
        infoType="class"
        changeLabel="Change class"
        onChange={vi.fn()}
      />,
    );
    const headingWrap = screen.getByRole('heading', { name: 'Pugilist' }).parentElement;
    expect(headingWrap?.className.split(' ')).toEqual(
      expect.arrayContaining(['@min-[12rem]:min-w-40', '@min-[12rem]:basis-40']),
    );
    expect(screen.getByTitle("LaserLlama's Alternate Pugilist").textContent).toContain('LLAP');
  });

  it('uses short homebrew abbreviations on PrintingSwitch chips', () => {
    setHomebrewSourceNames(
      new Map([['FCValdasSpireOfSecrets', "Valda's Spire of Secrets"]]),
      new Set(['FCValdasSpireOfSecrets']),
      new Map([['FCValdasSpireOfSecrets', 'VSoS']]),
    );
    const list: Entity[] = [
      { name: 'Elf', source: 'XPHB' },
      { name: 'Elf', source: 'FCValdasSpireOfSecrets' },
    ];
    render(<EntityCardList entities={list} onSelect={vi.fn()} />);
    const group = screen.getByRole('group', { name: 'Elf, printed in' });
    expect([...group.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'XPHB',
      'VSoS',
    ]);
  });
});

describe('EntityCardList More books (W2-E)', () => {
  const moreRow = () => screen.getByRole('button', { name: /^More books/ });
  /** The cards' own names, in order, leaving out the switches and the row. */
  const cardNames = () =>
    screen
      .queryAllByRole('button')
      .filter((b) => b.hasAttribute('aria-pressed') && b.closest('[role="group"]') === null)
      .map((b) => b.getAttribute('aria-label'));

  const oaths: Entity[] = [
    { name: 'Oath of Devotion', source: 'PHB' },
    { name: 'Oath of the Holy', source: 'WoW' },
    { name: 'Oath of the Crown', source: 'SCAG' },
    { name: 'Oath of Vengeance', source: 'PHB' },
  ];

  it('files the other books under a folded More books row, in any list', () => {
    render(<EntityCardList entities={oaths} onSelect={vi.fn()} />);
    expect(cardNames()).toEqual(['Oath of Devotion', 'Oath of Vengeance']);
    expect(moreRow().getAttribute('aria-expanded')).toBe('false');
    expect(moreRow().textContent).toContain('2');
    fireEvent.click(moreRow());
    expect(moreRow().getAttribute('aria-expanded')).toBe('true');
    expect(cardNames()).toEqual([
      'Oath of Devotion',
      'Oath of Vengeance',
      'Oath of the Crown',
      'Oath of the Holy',
    ]);
    fireEvent.click(moreRow());
    expect(screen.queryByRole('button', { name: 'Oath of the Holy' })).toBeNull();
  });

  it('says what the row holds', () => {
    render(<EntityCardList entities={oaths} onSelect={vi.fn()} />);
    const detail = document.getElementById(moreRow().getAttribute('aria-describedby') ?? '');
    expect(detail?.textContent).toMatch(/^Setting, partner, playtest and novelty books/);
  });

  it('opens on a pick from one of those books', () => {
    render(
      <EntityCardList entities={oaths} selectedUid="oath of the holy|wow" onSelect={vi.fn()} />,
    );
    expect(moreRow().getAttribute('aria-expanded')).toBe('true');
    const pick = screen.getByRole('button', { name: 'Oath of the Holy' });
    expect(pick.getAttribute('aria-pressed')).toBe('true');
  });

  it('opens while a search runs, on the matches alone', () => {
    const many: Entity[] = Array.from({ length: 11 }, (_, i) => ({
      name: `Oath ${i}`,
      source: 'PHB',
    }));
    render(<EntityCardList entities={[...many, ...oaths]} onSelect={vi.fn()} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Filter the list' }), {
      target: { value: 'oath of' },
    });
    expect(moreRow().getAttribute('aria-expanded')).toBe('true');
    expect(cardNames()).toEqual([
      'Oath of Devotion',
      'Oath of Vengeance',
      'Oath of the Crown',
      'Oath of the Holy',
    ]);
    // A search with no main match is the list itself.
    fireEvent.change(screen.getByRole('textbox', { name: 'Filter the list' }), {
      target: { value: 'holy' },
    });
    expect(screen.queryByRole('button', { name: /^More books/ })).toBeNull();
    expect(cardNames()).toEqual(['Oath of the Holy']);
  });

  it('keeps a title with a main printing on the main shelf, the other book on its switch', () => {
    const goblins: Entity[] = [
      { name: 'Goblin', source: 'DMG', traitTags: ['NPC Race'] },
      { name: 'Goblin', source: 'MPMM' },
      { name: 'Skeleton', source: 'DMG', traitTags: ['NPC Race'] },
    ];
    render(<EntityCardList entities={goblins} onSelect={vi.fn()} />);
    expect(screen.getByRole('button', { name: /^Goblin, Mordenkainen/ })).toBeTruthy();
    const books = screen
      .getByRole('group', { name: 'Goblin, printed in' })
      .querySelectorAll('button');
    expect([...books].map((b) => b.textContent)).toEqual(['MPMM', 'DMG']);
    // The DMG's monster race alone goes under More books.
    expect(screen.queryByRole('button', { name: 'Skeleton' })).toBeNull();
    fireEvent.click(moreRow());
    expect(screen.getByRole('button', { name: 'Skeleton' })).toBeTruthy();
  });

  it('shows a list with nothing from the main books whole, with no row', () => {
    const wow: Entity[] = [
      { name: 'Oath of the Holy', source: 'WoW' },
      { name: 'Oath of the Ashen Verdict', source: 'WoW' },
    ];
    render(<EntityCardList entities={wow} onSelect={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /^More books/ })).toBeNull();
    expect(cardNames()).toEqual(['Oath of the Ashen Verdict', 'Oath of the Holy']);
  });

  it('opens with the books the settings hide, once the player asks to see them', () => {
    policyState.current = { mode: 'only', sources: ['PHB'] };
    render(<EntityCardList entities={oaths} onSelect={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /^More books/ })).toBeNull();
    fireEvent.click(screen.getByText(/2 hidden by your source settings/));
    expect(moreRow().getAttribute('aria-expanded')).toBe('true');
    expect(cardNames()).toContain('Oath of the Holy');
    fireEvent.click(screen.getByText('Back to your chosen sources'));
    expect(screen.queryByRole('button', { name: 'Oath of the Holy' })).toBeNull();
  });

  it('opens on a search started after the player folded the row', () => {
    // Long enough for the filter box.
    const many: Entity[] = Array.from({ length: 11 }, (_, i) => ({
      name: `Oath ${i}`,
      source: 'PHB',
    }));
    render(<EntityCardList entities={[...many, ...oaths]} onSelect={vi.fn()} />);
    fireEvent.click(moreRow());
    fireEvent.click(moreRow());
    expect(moreRow().getAttribute('aria-expanded')).toBe('false');
    const box = screen.getByRole('textbox', { name: 'Filter the list' });
    fireEvent.change(box, { target: { value: 'oath' } });
    expect(moreRow().getAttribute('aria-expanded')).toBe('true');
    // Folding it again holds while the search goes on.
    fireEvent.click(moreRow());
    fireEvent.change(box, { target: { value: 'oath o' } });
    expect(moreRow().getAttribute('aria-expanded')).toBe('false');
    // Clearing the search goes back to folded.
    fireEvent.click(moreRow());
    fireEvent.change(box, { target: { value: '' } });
    expect(moreRow().getAttribute('aria-expanded')).toBe('false');
  });

  it('opens on a new pick from those books after the player folded the row', () => {
    const { rerender } = render(
      <EntityCardList entities={oaths} selectedUid="oath of the holy|wow" onSelect={vi.fn()} />,
    );
    fireEvent.click(moreRow());
    expect(moreRow().getAttribute('aria-expanded')).toBe('false');
    rerender(
      <EntityCardList entities={oaths} selectedUid="oath of the crown|scag" onSelect={vi.fn()} />,
    );
    expect(moreRow().getAttribute('aria-expanded')).toBe('true');
  });

  it('keeps homebrew with the main books', () => {
    render(
      <EntityCardList
        entities={[
          { name: 'Oath of Brew', source: 'MyBrew' },
          { name: 'Oath of the Holy', source: 'WoW' },
        ]}
        onSelect={vi.fn()}
      />,
    );
    expect(cardNames()).toEqual(['Oath of Brew']);
  });
});
