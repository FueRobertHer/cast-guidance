// @vitest-environment jsdom
// GAME-005: an option flagged with an unmet prerequisite shows an accessible,
// color-independent advisory cue but stays selectable (guidance, not gatekeeping).
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChoicePrompt } from '@/engine/types';
import { ChoicePromptRenderer, stagedApply, stagedBase } from './ChoicePromptRenderer';

afterEach(cleanup);

const prompt: ChoicePrompt = {
  id: 'class:warrior|tst:asi:4:feat',
  origin: { label: 'Warrior', uid: 'class|warrior', type: 'class' },
  kind: 'feat',
  label: 'Level 4: choose a feat',
  count: 1,
  options: [
    {
      id: 'elemental adept|tst',
      label: 'Elemental Adept (TST)',
      description: 'Prereq: spellcasting. Ignore resistance.',
      advisory: 'You may not meet this prerequisite.',
    },
    { id: 'tough|phb', label: 'Tough (PHB)', description: '+2 hp per level.' },
    {
      id: 'blocked|tst',
      label: 'Blocked (TST)',
      description: 'Already have it.',
      disabled: { reason: 'Already taken (not repeatable)' },
    },
  ],
};

describe('ChoicePromptRenderer advisory cue', () => {
  it('renders an accessible advisory but keeps the option selectable', () => {
    const onChange = vi.fn();
    render(<ChoicePromptRenderer prompt={prompt} value={undefined} onChange={onChange} />);

    // The cue is visible text (color-independent — the ⚠ glyph + words carry it).
    expect(screen.getByText(/You may not meet this prerequisite/)).toBeTruthy();

    // The advisory option is NOT disabled and selecting it reaches the doc
    // once confirmed.
    const advisoryBtn = screen.getByRole('button', { name: /Elemental Adept/ });
    expect(advisoryBtn.hasAttribute('disabled')).toBe(false);
    fireEvent.click(advisoryBtn);
    fireEvent.click(screen.getByRole('button', { name: /^Confirm/ }));
    expect(onChange).toHaveBeenCalledWith(['elemental adept|tst']);
  });

  it('still disables a truly blocked option', () => {
    const onChange = vi.fn();
    render(<ChoicePromptRenderer prompt={prompt} value={undefined} onChange={onChange} />);
    const blocked = screen.getByRole('button', { name: /Blocked/ });
    expect(blocked.hasAttribute('disabled')).toBe(true);
    fireEvent.click(blocked);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('says why a chip is closed when the pick must differ, since a title never shows on a phone', () => {
    const reason = 'You already have this elsewhere.';
    const chips = (distinct: boolean): ChoicePrompt => ({
      ...prompt,
      kind: 'damageType',
      ...(distinct ? { distinct } : {}),
      options: [
        { id: 'one', label: 'One' },
        { id: 'two', label: 'Two', disabled: { reason } },
      ],
    });
    const onChange = vi.fn();
    const { rerender } = render(
      <ChoicePromptRenderer prompt={chips(true)} value={undefined} onChange={onChange} />,
    );
    expect(screen.getByText(reason)).toBeTruthy();
    rerender(<ChoicePromptRenderer prompt={chips(false)} value={undefined} onChange={onChange} />);
    expect(screen.queryByText(reason)).toBeNull();
  });

  it('lets an unconfirmed tap lapse when another pick closes that option, but keeps a saved one', () => {
    const closing = (closed: boolean): ChoicePrompt => ({
      ...prompt,
      kind: 'damageType',
      options: [
        { id: 'one', label: 'One', ...(closed ? { disabled: { reason: 'Taken.' } } : {}) },
        { id: 'two', label: 'Two' },
      ],
    });
    const onChange = vi.fn();
    const { rerender } = render(
      <ChoicePromptRenderer prompt={closing(false)} value={undefined} onChange={onChange} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'One' }));
    rerender(<ChoicePromptRenderer prompt={closing(true)} value={undefined} onChange={onChange} />);
    const confirm = screen.getByRole('button', { name: /^Confirm/ });
    expect(confirm.hasAttribute('disabled')).toBe(true);
    fireEvent.click(confirm);
    expect(onChange).not.toHaveBeenCalled();

    cleanup();
    render(<ChoicePromptRenderer prompt={closing(true)} value={['one']} onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'One' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('shows no advisory on options without one', () => {
    render(<ChoicePromptRenderer prompt={prompt} value={undefined} onChange={vi.fn()} />);
    const tough = screen.getByRole('button', { name: /Tough/ });
    expect(tough.textContent).not.toMatch(/may not meet/i);
  });
});

const skills: ChoicePrompt = {
  id: 'background:sage|phb:skill:0',
  origin: { label: 'Sage', uid: 'background|sage', type: 'background' },
  kind: 'skill',
  label: 'Skill proficiencies',
  count: 2,
  options: [
    { id: 'Arcana', label: 'Arcana' },
    { id: 'History', label: 'History' },
    { id: 'Insight', label: 'Insight' },
  ],
};

const confirmBtn = () => screen.getByRole('button', { name: /^Confirm/ });

describe('ChoicePromptRenderer confirm gate', () => {
  it('stages taps locally and only commits on Confirm', () => {
    const onChange = vi.fn();
    render(<ChoicePromptRenderer prompt={skills} value={undefined} onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: 'Arcana' }));
    expect(onChange).not.toHaveBeenCalled();
    // One short of the count, so there is nothing to confirm yet.
    expect(confirmBtn().hasAttribute('disabled')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'History' }));
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.click(confirmBtn());
    expect(onChange).toHaveBeenCalledExactlyOnceWith(['Arcana', 'History']);
  });

  it('lets a mis-tap be undone before it reaches the character', () => {
    const onChange = vi.fn();
    render(<ChoicePromptRenderer prompt={skills} value={undefined} onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: 'Arcana' }));
    fireEvent.click(screen.getByRole('button', { name: 'Arcana' }));
    fireEvent.click(screen.getByRole('button', { name: 'History' }));
    fireEvent.click(screen.getByRole('button', { name: 'Insight' }));
    fireEvent.click(confirmBtn());

    expect(onChange).toHaveBeenCalledExactlyOnceWith(['History', 'Insight']);
  });

  it('re-opens an existing pick with its options still selected', () => {
    const onChange = vi.fn();
    render(
      <ChoicePromptRenderer prompt={skills} value={['Arcana', 'History']} onChange={onChange} />,
    );

    // Already complete, so Confirm is live and swapping is deselect-then-pick
    // rather than starting from an empty slate.
    expect(confirmBtn().hasAttribute('disabled')).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Insight' }));
    // Both slots are still full, so the stray tap is ignored.
    fireEvent.click(confirmBtn());
    expect(onChange).toHaveBeenCalledExactlyOnceWith(['Arcana', 'History']);
    onChange.mockClear();

    fireEvent.click(screen.getByRole('button', { name: 'History' }));
    expect(confirmBtn().hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Insight' }));
    fireEvent.click(confirmBtn());
    expect(onChange).toHaveBeenCalledExactlyOnceWith(['Arcana', 'Insight']);
  });

  it('offers Cancel only when the caller can back out', () => {
    const onCancel = vi.fn();
    const { unmount } = render(
      <ChoicePromptRenderer prompt={skills} value={undefined} onChange={vi.fn()} />,
    );
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    unmount();

    render(
      <ChoicePromptRenderer
        prompt={skills}
        value={['Arcana', 'History']}
        onChange={vi.fn()}
        onCancel={onCancel}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('marks staged options with aria-pressed, not colour alone', () => {
    render(<ChoicePromptRenderer prompt={skills} value={undefined} onChange={vi.fn()} />);
    const pressed = () =>
      screen.getByRole('button', { name: 'Arcana' }).getAttribute('aria-pressed');
    expect(pressed()).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Arcana' }));
    expect(pressed()).toBe('true');
  });

  it('confirms at the attainable count when options are disabled below it', () => {
    // A pick-2 language prompt where only one option is still selectable (the
    // rest are already known). Gating on count would strand it forever.
    const onChange = vi.fn();
    const scarce: ChoicePrompt = {
      ...skills,
      kind: 'language',
      count: 2,
      options: [
        { id: 'Common', label: 'Common', disabled: { reason: 'You already speak Common' } },
        { id: 'Elvish', label: 'Elvish', disabled: { reason: 'You already speak Elvish' } },
        { id: 'Orc', label: 'Orc' },
      ],
    };
    render(<ChoicePromptRenderer prompt={scarce} value={undefined} onChange={onChange} />);

    expect(confirmBtn().hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('1 more to pick')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Orc' }));
    expect(confirmBtn().hasAttribute('disabled')).toBe(false);
    expect(screen.getByText('Only 1 of 2 still available.')).toBeTruthy();

    fireEvent.click(confirmBtn());
    expect(onChange).toHaveBeenCalledExactlyOnceWith(['Orc']);
  });

  it('never confirms a prompt with nothing selectable at all', () => {
    const onChange = vi.fn();
    const none: ChoicePrompt = {
      ...skills,
      count: 1,
      options: [{ id: 'Common', label: 'Common', disabled: { reason: 'Already known' } }],
    };
    render(<ChoicePromptRenderer prompt={none} value={undefined} onChange={onChange} />);
    expect(confirmBtn().hasAttribute('disabled')).toBe(true);
    fireEvent.click(confirmBtn());
    expect(onChange).not.toHaveBeenCalled();
  });

  it('stores a single asiOrFeat pick as a bare string', () => {
    const onChange = vi.fn();
    const asi: ChoicePrompt = {
      id: 'class:warrior|tst:asi:4',
      origin: { label: 'Warrior', uid: 'class|warrior', type: 'class' },
      kind: 'asiOrFeat',
      label: 'Level 4: ASI or feat',
      count: 1,
      options: [
        { id: 'asi', label: 'Ability Score Improvement' },
        { id: 'feat', label: 'Take a feat' },
      ],
    };
    render(<ChoicePromptRenderer prompt={asi} value={undefined} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Take a feat' }));
    fireEvent.click(confirmBtn());
    expect(onChange).toHaveBeenCalledExactlyOnceWith('feat');
  });
});

describe('ChoicePromptRenderer stepper targets (A11Y-002)', () => {
  it('gives each ability stepper a 44px target in a cell that can stack', () => {
    // Class level only; the E2E target-size check measures the boxes. The
    // container query is what keeps + off the next cell's - at 320px.
    const asi: ChoicePrompt = {
      id: 'class:warrior|tst:asi:4:abilities',
      origin: { label: 'Warrior', uid: 'class|warrior', type: 'class' },
      kind: 'ability',
      label: 'Level 4: +1 to two abilities',
      count: 2,
      allowRepeat: true,
      options: [
        { id: 'str', label: 'STR' },
        { id: 'dex', label: 'DEX' },
      ],
    };
    render(<ChoicePromptRenderer prompt={asi} value={undefined} onChange={vi.fn()} />);
    const steppers = screen.getAllByRole('button', { name: /^(Decrease|Increase) [A-Z]{3}$/ });
    expect(steppers).toHaveLength(4);
    for (const b of steppers) {
      expect(b.className.split(' ')).toContain('tap');
      expect(b.parentElement?.parentElement?.className.split(' ')).toContain('@container');
    }
  });
});

// Review top 3 follow-up: taps held above a card are saved by Next, so what
// they save is worked out against the prompt as it stands then, not as it was
// when they were tapped.
describe('stagedApply', () => {
  const languages: ChoicePrompt = {
    id: 'background:scholar|tst:lang:0',
    origin: { label: 'Scholar', uid: 'scholar|tst', type: 'background' },
    kind: 'language',
    label: 'Languages',
    count: 2,
    options: [
      { id: 'Elvish', label: 'Elvish' },
      { id: 'Dwarvish', label: 'Dwarvish' },
      { id: 'Giant', label: 'Giant' },
    ],
  };
  const held = { draft: ['Elvish', 'Dwarvish'], base: stagedBase(undefined) };

  it('saves full taps over the value they were made on', () => {
    expect(stagedApply(languages, undefined, held)).toEqual(['Elvish', 'Dwarvish']);
  });

  it('saves nothing once another pick has closed one of the taps', () => {
    const closed: ChoicePrompt = {
      ...languages,
      options: languages.options.map((o) =>
        o.id === 'Elvish' ? { ...o, disabled: { reason: 'Already known' } } : o,
      ),
    };
    expect(stagedApply(closed, undefined, held)).toBeUndefined();
  });

  it('saves nothing over a value that has changed since', () => {
    expect(stagedApply(languages, ['Giant'], held)).toBeUndefined();
  });

  it('saves nothing short of the count, or the same picks again', () => {
    expect(stagedApply(languages, undefined, { ...held, draft: ['Elvish'] })).toBeUndefined();
    expect(
      stagedApply(languages, ['Elvish', 'Dwarvish'], {
        draft: ['Elvish', 'Dwarvish'],
        base: stagedBase(['Elvish', 'Dwarvish']),
      }),
    ).toBeUndefined();
  });

  it("saves an ASI's single answer as the bare string it is stored as", () => {
    const asi: ChoicePrompt = {
      ...languages,
      id: 'class:warrior|tst:asi:4',
      kind: 'asiOrFeat',
      count: 1,
      options: [
        { id: 'asi', label: 'Ability Score Improvement' },
        { id: 'feat', label: 'Feat' },
      ],
    };
    expect(stagedApply(asi, 'asi', { draft: ['feat'], base: stagedBase('asi') })).toBe('feat');
  });
});

describe('a weighted ability prompt', () => {
  const weighted = (weights: number[]): ChoicePrompt => ({
    id: 'background:sage|xphb:w0',
    origin: { label: 'Sage', uid: 'background|sage', type: 'background' },
    kind: 'abilityWeighted',
    label: `Ability bonuses (${weights.map((w) => `+${w}`).join(', ')})`,
    count: weights.length,
    weights,
    options: ['con', 'int', 'wis'].map((a) => ({ id: a, label: a.toUpperCase() })),
  });

  it('says which pick gets which bonus, up front and on each picked chip', () => {
    render(<ChoicePromptRenderer prompt={weighted([2, 1])} value={undefined} onChange={vi.fn()} />);
    expect(screen.getByText('In the order you pick them: +2, then +1.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'WIS' }));
    fireEvent.click(screen.getByRole('button', { name: 'INT' }));
    expect(screen.getByRole('button', { name: 'WIS +2' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(screen.getByRole('button', { name: 'INT +1' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    // Unpicking the first moves the +2 to what is now first.
    fireEvent.click(screen.getByRole('button', { name: 'WIS +2' }));
    expect(screen.getByRole('button', { name: 'INT +2' })).toBeTruthy();
  });

  it('takes the same two in the other order as a change, saved in tap order', () => {
    const onChange = vi.fn();
    render(
      <ChoicePromptRenderer prompt={weighted([2, 1])} value={['wis', 'int']} onChange={onChange} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'WIS +2' }));
    fireEvent.click(screen.getByRole('button', { name: 'INT +2' }));
    fireEvent.click(screen.getByRole('button', { name: 'INT' }));
    fireEvent.click(screen.getByRole('button', { name: 'WIS' }));
    fireEvent.click(screen.getByRole('button', { name: /^Confirm/ }));
    expect(onChange).toHaveBeenCalledWith(['int', 'wis']);
  });

  it('says nothing extra when every pick gets the same bonus', () => {
    render(
      <ChoicePromptRenderer prompt={weighted([1, 1, 1])} value={undefined} onChange={vi.fn()} />,
    );
    expect(screen.queryByText(/In the order you pick/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'CON' }));
    expect(screen.getByRole('button', { name: 'CON' }).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('ChoicePromptRenderer group name', () => {
  // A hidden legend repeated the visible label, so screen readers said it twice.
  it('names the group by its visible label once, with the origin as its description', () => {
    render(<ChoicePromptRenderer prompt={prompt} value={undefined} onChange={vi.fn()} />);
    const group = screen.getByRole('group', { name: 'Level 4: choose a feat' });
    expect(group.getAttribute('aria-describedby')).not.toBeNull();
    expect(document.getElementById(group.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Warrior · pick 1',
    );
    expect(screen.getAllByText('Level 4: choose a feat')).toHaveLength(1);
    expect(group.querySelector('legend')).toBeNull();
  });

  it('renders an optional inline badge beside detailed options', () => {
    render(
      <ChoicePromptRenderer
        prompt={prompt}
        value={undefined}
        onChange={vi.fn()}
        renderOptionBadge={(o) => (o.id === 'tough|phb' ? <span>Already known</span> : null)}
      />,
    );
    const toughBtn = screen.getByRole('button', { name: /Tough/ });
    expect(toughBtn.textContent).toContain('Already known');
    const adeptBtn = screen.getByRole('button', { name: /Elemental Adept/ });
    expect(adeptBtn.textContent).not.toContain('Already known');
  });
});

// An ASI, a species' or a background's bonus said only "STR +1": what the
// score becomes is what the choice turns on (an odd score's +1 lifts its mod).
describe('a pick that raises ability scores', () => {
  const asi: ChoicePrompt = {
    id: 'class:warrior|tst:asi:4:abilities',
    origin: { label: 'Warrior', uid: 'class|warrior', type: 'class' },
    kind: 'ability',
    label: 'Level 4: +1 to two abilities',
    count: 2,
    allowRepeat: true,
    raise: {
      amounts: [1, 1],
      scores: {
        str: [15, 16, 17],
        dex: [14, 15, 16],
        con: [19, 20, 20],
        int: [10, 11, 12],
        wis: [12, 13, 14],
        cha: [8, 9, 10],
      },
    },
    options: ['str', 'dex', 'con'].map((a) => ({ id: a, label: a.toUpperCase() })),
  };

  it('shows each score before a pick lands on it, and what the taps take it to', () => {
    render(<ChoicePromptRenderer prompt={asi} value={undefined} onChange={vi.fn()} />);
    expect(screen.getByText('15 (+2)')).toBeTruthy();
    expect(screen.getByText('19 (+4)')).toBeTruthy();
    const up = screen.getByRole('button', {
      name: 'Increase STR',
      description: 'Score 15, modifier +2',
    });
    fireEvent.click(up);
    expect(up).toBe(
      screen.getByRole('button', {
        name: 'Increase STR',
        description: 'Score 15 becomes 16, modifier +3',
      }),
    );
    fireEvent.click(up);
    expect(screen.getByText(/→ 17 \(\+3\)/)).toBeTruthy();
    expect(
      screen.getByRole('button', {
        name: 'Decrease STR',
        description: 'Score 15 becomes 17, modifier +3',
      }),
    ).toBeTruthy();
  });

  it('says when a pick would add nothing, rather than "20 → 20"', () => {
    const scores = asi.raise?.scores;
    if (scores === undefined) throw new Error('fixture');
    const atCap: ChoicePrompt = {
      ...asi,
      raise: { amounts: [1, 1], scores: { ...scores, con: [20, 20, 20] } },
    };
    render(<ChoicePromptRenderer prompt={atCap} value={undefined} onChange={vi.fn()} />);
    expect(screen.getByText('20 (+5)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Increase CON' }));
    expect(screen.getByText('stays 20')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Increase CON', description: 'Score stays 20' }),
    ).toBeTruthy();
  });

  it('counts only what the taps add: half a cap still shows', () => {
    render(<ChoicePromptRenderer prompt={asi} value={['con', 'con']} onChange={vi.fn()} />);
    expect(
      screen.getByRole('button', {
        name: 'Increase CON',
        description: 'Score 19 becomes 20, modifier +5',
      }),
    ).toBeTruthy();
  });

  it('keeps a chip named by its ability, with the score as its description', () => {
    const weighted: ChoicePrompt = {
      id: 'background:sage|xphb:w0',
      origin: { label: 'Sage', uid: 'background|sage', type: 'background' },
      kind: 'abilityWeighted',
      label: 'Ability bonuses (+2, +1)',
      count: 2,
      weights: [2, 1],
      raise: {
        amounts: [2, 1],
        scores: {
          str: [8, 9, 10],
          dex: [8, 9, 10],
          con: [13, 14, 15],
          int: [15, 16, 17],
          wis: [12, 13, 14],
          cha: [8, 9, 10],
        },
      },
      options: ['con', 'int', 'wis'].map((a) => ({ id: a, label: a.toUpperCase() })),
    };
    render(<ChoicePromptRenderer prompt={weighted} value={undefined} onChange={vi.fn()} />);
    fireEvent.click(
      screen.getByRole('button', { name: 'INT', description: 'Score 15, modifier +2' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'WIS' }));
    expect(
      screen.getByRole('button', {
        name: 'INT +2',
        description: 'Score 15 becomes 17, modifier +3',
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', {
        name: 'WIS +1',
        description: 'Score 12 becomes 13, modifier +1',
      }),
    ).toBeTruthy();
  });

  it('shows nothing extra for an ability pick that raises no score', () => {
    const casting: ChoicePrompt = {
      id: 'feat:x|tst:ability',
      origin: { label: 'X', uid: 'feat|x', type: 'feat' },
      kind: 'ability',
      label: 'X: spellcasting ability',
      count: 1,
      options: ['int', 'wis'].map((a) => ({ id: a, label: a.toUpperCase() })),
    };
    render(<ChoicePromptRenderer prompt={casting} value={undefined} onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'INT' }).textContent).toBe('INT');
  });
});
