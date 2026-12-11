// @vitest-environment jsdom
// UX-003: each creator step is its own history entry, and creating used to
// replace only the last one. Back from the new sheet then landed in the
// creator with its draft already spent, one tap from a second, empty
// character. The creator also had no way out while game data loaded, and its
// way out elsewhere was an icon with no name.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type CharacterDoc, newCharacterDoc } from '@/engine/types';
import { namelessControls, spokenText } from '../../../tests-fixtures/a11y';
import { makeTestContext } from '../../../tests-fixtures/testWorld';

const { registry, create, dialogs } = vi.hoisted(() => ({
  /**
   * What `useRegistryState` returns: `loading` stands for game data still on
   * its way, `error` for game data that could not be had.
   */
  registry: {
    current: undefined as unknown,
    loading: false,
    error: null as string | null,
    retry: vi.fn(),
    /** What `useTypePacks('class')` reports. */
    classPacks: { status: 'ready', error: null, offline: false } as {
      status: 'loading' | 'ready' | 'error';
      error: string | null;
      offline: boolean;
    },
    classRetry: vi.fn(),
  },
  /** `characterRepo.create`, which resolves with the character as stored. */
  create: vi.fn<(doc: CharacterDoc) => Promise<CharacterDoc>>(),
  dialogs: {
    askConfirm: vi.fn<(req: { title: string; detail?: string }) => Promise<boolean>>(),
  },
}));

vi.mock('@/data5e/hooks', () => ({
  useRegistryRefreshing: () => false,
  // The Spells step's list reads the registry through this one.
  useRegistry: () => (registry.loading || registry.error !== null ? null : registry.current),
  useTypePacks: (type: string) => ({
    ...(type === 'class' ? registry.classPacks : { status: 'ready', error: null, offline: false }),
    retry: registry.classRetry,
    repair: () => undefined,
  }),
  useRegistryState: () => ({
    registry: registry.loading || registry.error !== null ? null : registry.current,
    status: registry.error !== null ? 'error' : registry.loading ? 'loading' : 'ready',
    error: registry.error,
    retry: registry.retry,
  }),
}));
vi.mock('@/data5e/loader', () => ({ ensureTypePacks: () => Promise.resolve() }));
vi.mock('@/db/characterRepo', () => ({ characterRepo: { create } }));
vi.mock('@/ui/dialogs', () => ({
  askConfirm: dialogs.askConfirm,
  askText: () => Promise.resolve(null),
  askChoice: () => Promise.resolve(null),
}));

import { dataStatusStore } from '@/stores/dataStatus';
import { noticeStore } from '@/stores/notices';
import { Component as CreatorPage } from './CreatorPage';
import { LEGACY_DRAFT_KEY, RESUME_STATE, readDraft, readStaged, writeDraft } from './draft';
import { STEP_LABELS, wizardState } from './steps';

registry.current = makeTestContext();

// jsdom lays nothing out and has no scrollIntoView, which a pick calls to
// bring itself into view once its list folds away.
Element.prototype.scrollIntoView = () => undefined;

/** Store `doc` as the draft the creator opens on. */
function seedDoc(doc: CharacterDoc) {
  writeDraft({ doc, bundleChoices: {}, slotPicks: {} });
}

/** The draft as the wizard last saved it. */
function saved(): CharacterDoc {
  const stored = readDraft();
  if (stored === null) throw new Error('no draft stored');
  return stored.doc;
}

afterEach(() => {
  dataStatusStore.setState({ phase: 'idle', error: undefined });
  cleanup();
  sessionStorage.clear();
  registry.loading = false;
  registry.error = null;
  registry.retry.mockReset();
  registry.classPacks = { status: 'ready', error: null, offline: false };
  registry.classRetry.mockReset();
  create.mockReset();
  dialogs.askConfirm.mockReset();
  registry.current = makeTestContext();
  noticeStore.setState({ notice: null, seq: 0 });
  document.title = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The panel a line of text sits in (a failure panel is a visual offline, not an alert). */
function panelOf(text: string): HTMLElement {
  const panel = screen.getByText(text).parentElement;
  if (panel === null) throw new Error(`no panel around ${text}`);
  return panel;
}

type Entry = string | { pathname: string; search?: string; state?: unknown };

function renderCreator(entries: Entry[], index = entries.length - 1) {
  // A data router: only its navigate reports when a pop has landed.
  const router = createMemoryRouter(
    [
      { path: '/', element: <p>Roster</p> },
      { path: '/create', element: <CreatorPage /> },
      { path: '/c/:id', element: <p>Sheet</p> },
    ],
    { initialEntries: entries, initialIndex: index },
  );
  render(<RouterProvider router={router} />);
  return router;
}

/** Entered from the roster and walked to Review, the way a player gets there. */
const walkedToReview: Entry[] = [
  '/',
  '/create',
  { pathname: '/create', search: '?step=class', state: wizardState(1) },
  { pathname: '/create', search: '?step=review', state: wizardState(2) },
];

function seedDraft() {
  seedDoc(newCharacterDoc('hero-1', 'Aria', 't'));
}

describe('stepping through the creator', () => {
  it('records how deep into the wizard each step push is', async () => {
    const router = renderCreator(['/', '/create']);
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    await waitFor(() => expect(router.state.location.search).toBe('?step=class'));
    expect(router.state.location.state).toEqual(wizardState(1));

    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    await waitFor(() => expect(router.state.location.search).toBe('?step=species'));
    expect(router.state.location.state).toEqual(wizardState(2));
  });

  it('pushes once for a double tap that lands before the first push commits', async () => {
    const router = renderCreator(['/', '/create']);
    const next = screen.getByRole('button', { name: /Next/ });
    act(() => {
      next.click();
      next.click();
    });
    await waitFor(() => expect(router.state.location.search).toBe('?step=class'));
    await act(() => router.navigate(-1));
    // One entry above the one the wizard was entered on, not two.
    expect(router.state.location.search).toBe('');
  });

  it('lets the steps move again after a Back that beat the push', async () => {
    let now = 1_000_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const router = renderCreator(['/', '/create']);
    await act(async () => {
      screen.getByRole('button', { name: /Next/ }).click();
      await router.navigate(-1);
    });
    // Back on the entry the push left from, under its old key. A guard that
    // waited for a new entry would hold Next here for good.
    now += 1000;
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    await waitFor(() => expect(router.state.location.search).toBe('?step=class'));
  });

  // Review item 4: Review said "High", the subrace alone.
  it('names the species on Review as a player says it', () => {
    const doc = newCharacterDoc('hero-1', 'Aria', 't');
    doc.race = { name: 'Elf', source: 'TST' };
    doc.subrace = { name: 'High', source: 'TST' };
    seedDoc(doc);
    renderCreator(walkedToReview);
    expect(screen.getByText(/^High Elf ·/)).toBeTruthy();
  });

  // Review item 5: focus starts at the new step's top, not on the Next button.
  it('moves focus to the new step heading on Next and on Back, but not on opening', async () => {
    const router = renderCreator(['/', '/create']);
    expect(document.activeElement).not.toBe(screen.getByRole('heading', { level: 1 }));
    fireEvent.click(screen.getByRole('button', { name: 'Next: Class' }));
    await waitFor(() => expect(router.state.location.search).toBe('?step=class'));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Class' })),
    );
    fireEvent.click(screen.getByRole('button', { name: /Back$/ }));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('heading', { level: 1, name: STEP_LABELS.basics }),
      ),
    );
  });

  it('names the step in the document title', () => {
    renderCreator(walkedToReview);
    expect(document.title).toBe('Review · Step 9 of 9 · New character · Cast Guidance');
  });

  it('says which step this is and names the one Next goes to', async () => {
    const router = renderCreator(['/', '/create']);
    expect(screen.getByText('Step 1 of 9')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next: Class' }));
    await waitFor(() => expect(router.state.location.search).toBe('?step=class'));
    expect(screen.getByText('Step 2 of 9')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next: Species / Race' })).toBeTruthy();
    cleanup();

    // The last step has nowhere further to go.
    renderCreator(walkedToReview);
    expect(screen.getByText('Step 9 of 9')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Next/ })).toBeNull();
  });

  // Review item 2: 2024 ability bonuses come from the background, which used
  // to come after the scores were set.
  it('walks a 2024 character through Background before Abilities', async () => {
    const at = (step: string, rulesVersion: '2014' | '2024') => {
      const doc = newCharacterDoc('hero-1', 'Aria', 't');
      doc.rulesVersion = rulesVersion;
      seedDoc(doc);
      return renderCreator(['/', { pathname: '/create', search: `?step=${step}` }]);
    };
    at('species', '2024');
    expect(screen.getByRole('button', { name: 'Next: Background' })).toBeTruthy();
    cleanup();
    const router = at('background', '2024');
    expect(screen.getByText('Step 4 of 9')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next: Abilities' }));
    await waitFor(() => expect(router.state.location.search).toBe('?step=abilities'));
    expect(screen.getByRole('button', { name: 'Next: Equipment' })).toBeTruthy();
    cleanup();
    at('species', '2014');
    expect(screen.getByRole('button', { name: 'Next: Abilities' })).toBeTruthy();
  });
});

describe('creating a character', () => {
  it("opens the character under the id it was stored with, not the draft's", async () => {
    // Another tab (a duplicated one carries the draft) created this id first.
    seedDraft();
    create.mockImplementation(async (doc) => ({ ...doc, id: 'hero-1-elsewhere' }));
    const router = renderCreator(walkedToReview);

    fireEvent.click(screen.getByRole('button', { name: /Create character/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/c/hero-1-elsewhere'));
    expect(create.mock.calls[0]?.[0].id).toBe('hero-1');
  });

  it('leaves the wizard behind, so Back from the sheet goes to the roster', async () => {
    seedDraft();
    create.mockImplementation(async (doc) => doc);
    const router = renderCreator(walkedToReview);

    fireEvent.click(screen.getByRole('button', { name: /Create character/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/c/hero-1'));
    expect(create).toHaveBeenCalledOnce();
    expect(readDraft()).toBeNull();

    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe('/');
    expect(screen.getByText('Roster')).toBeTruthy();
  });

  it('creates once and unwinds once, however many times Create is pressed', async () => {
    seedDraft();
    let finish: () => void = () => undefined;
    create.mockImplementation(
      (doc) => new Promise<CharacterDoc>((resolve) => (finish = () => resolve(doc))),
    );
    const router = renderCreator(walkedToReview);

    // Both taps inside one batch, so the second runs before the re-render
    // that takes the button away.
    const button = screen.getByRole('button', { name: /Create character/ });
    act(() => {
      button.click();
      button.click();
    });
    // The wizard is spent the moment Create is pressed: nothing on it can be
    // pressed again, and a save that settles quickly offers no way off it.
    expect(screen.getByRole('status').textContent).toContain('Opening Aria');
    expect(screen.queryByRole('button', { name: /Next|Back|Create/ })).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();

    finish();
    await waitFor(() => expect(router.state.location.pathname).toBe('/c/hero-1'));
    expect(create).toHaveBeenCalledOnce();
    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe('/');
  });

  it('just replaces its own entry when the depth it holds is from before a reload', async () => {
    seedDraft();
    create.mockImplementation(async (doc) => doc);
    // History state outlives a reload; the entries it counted do not.
    const router = renderCreator([
      '/',
      '/create',
      { pathname: '/create', search: '?step=review', state: { creatorDepth: 1, creatorLoad: 'x' } },
    ]);

    fireEvent.click(screen.getByRole('button', { name: /Create character/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/c/hero-1'));
    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe('/create');
  });

  it('offers a way out of a save that looks stuck, and opens nothing after it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    seedDraft();
    let finish: () => void = () => undefined;
    create.mockImplementation(
      (doc) => new Promise<CharacterDoc>((resolve) => (finish = () => resolve(doc))),
    );
    const router = renderCreator(walkedToReview);

    fireEvent.click(screen.getByRole('button', { name: /Create character/ }));
    act(() => vi.advanceTimersByTime(3000));
    fireEvent.click(screen.getByRole('link', { name: /Back to characters/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    await act(async () => finish());
    expect(create).toHaveBeenCalledOnce();
    expect(router.state.location.pathname).toBe('/');
    expect(screen.getByText('Roster')).toBeTruthy();
  });

  it('keeps the wizard and says so when the save is refused', async () => {
    seedDraft();
    create.mockRejectedValue(new Error('QuotaExceededError'));
    const router = renderCreator(walkedToReview);

    fireEvent.click(screen.getByRole('button', { name: /Create character/ }));
    await waitFor(() => expect(noticeStore.getState().notice?.title).toBe('Create failed'));
    expect(router.state.location.search).toBe('?step=review');
    expect(readDraft()).not.toBeNull();
    // And Create can be pressed again.
    expect(screen.getByRole('button', { name: /Create character/ })).toBeTruthy();
  });
});

describe('the way out', () => {
  it('is there, and named, while game data is still loading', () => {
    registry.loading = true;
    renderCreator(['/', '/create']);
    expect(screen.getByText('Loading game data…')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Back to characters/ }).getAttribute('href')).toBe('/');
  });

  it('is there when game data cannot be had, beside the reason and a Retry', () => {
    // The shell's data banner is alerting the stopped download, as it does offline.
    dataStatusStore.setState({ phase: 'error', error: 'Failed to fetch' });
    // PWA-001: a first launch offline never gets the essentials pack, and the
    // creator used to say "Loading game data…" for good.
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    registry.error = 'Failed to fetch';
    renderCreator(['/', '/create']);
    expect(screen.queryByText('Loading game data…')).toBeNull();
    // A visual offline: the shell's data banner is the alert that says it.
    expect(screen.queryByRole('alert')).toBeNull();
    const alert = panelOf("You're offline, and the game data this needs isn't downloaded yet.");
    expect(alert.textContent).toContain('Your draft is kept.');
    expect(alert.textContent).toContain("It downloads by itself once you're back online.");
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(registry.retry).toHaveBeenCalledOnce();
    expect(screen.getByRole('link', { name: /Back to characters/ }).getAttribute('href')).toBe('/');
  });

  it('is named on every step', () => {
    renderCreator(['/', '/create']);
    expect(screen.getByRole('link', { name: /Back to characters/ }).getAttribute('href')).toBe('/');
    expect(screen.getByRole('heading', { name: 'Basics' })).toBeTruthy();
  });
});

// A11Y-001: the point-buy and level steppers were bare "−" and "+" glyphs (the
// level pair sat in a <label> that named the minus "Level" and left the plus
// nameless), and the segmented picks showed their state only by colour.
describe('accessible names and states', () => {
  /** A draft with a class picked and point buy chosen, opened on `step`. */
  function renderStep(step: string) {
    const doc = newCharacterDoc('hero-1', 'Aria', 't');
    doc.classes = [{ ref: { name: 'Warrior', source: 'TST' }, levels: 1, hp: ['avg'] }];
    doc.abilities.method = 'pointbuy';
    doc.abilities.base = { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 };
    seedDoc(doc);
    renderCreator(['/', { pathname: '/create', search: `?step=${step}`, state: wizardState(1) }]);
  }

  it('names the level steppers apart from the label beside them', () => {
    renderStep('class');
    expect(namelessControls()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Increase level' }));
    expect(
      screen.getByText('Level', { selector: '[aria-live] *' }).parentElement?.textContent,
    ).toBe('Level 2');
    expect(screen.getByRole('button', { name: 'Decrease level' })).toBeTruthy();
  });

  it('names the point-buy steppers and says which method is in use', () => {
    renderStep('abilities');
    expect(namelessControls()).toEqual([]);
    expect(screen.getByRole('button', { name: 'Increase STR' })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /^\d+ to choose: go to the Class step$/ }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Point buy', pressed: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Manual', pressed: false })).toBeTruthy();
  });

  it('says which rules version is picked', () => {
    renderStep('basics');
    expect(screen.getByRole('button', { name: /^Classic/, pressed: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Revised/, pressed: false })).toBeTruthy();
  });
});

// The pending count and Review's fix both led to the Choices step, which shows
// only the picks no other step does: a class's skills or a species' language
// waiting sent the player to a page with nothing to pick.
describe('picks still to make', () => {
  /** A Testfolk Warrior, with class and species picks waiting, opened on `step`. */
  function renderPending(step: string) {
    const doc = newCharacterDoc('hero-1', 'Aria', 't');
    doc.classes = [{ ref: { name: 'Warrior', source: 'TST' }, levels: 1, hp: ['avg'] }];
    doc.race = { name: 'Testfolk', source: 'TST' };
    seedDoc(doc);
    renderCreator(['/', { pathname: '/create', search: `?step=${step}`, state: wizardState(1) }]);
  }

  it('leads from a step without any to the first step that has them', async () => {
    renderPending('choices');
    fireEvent.click(screen.getByRole('button', { name: /to choose: go to the Class step$/ }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Class' })).toBeTruthy());
    expect(document.querySelector('[data-pending-choice]')).not.toBeNull();
    expect(
      screen.getByRole('button', { name: /to choose: show the first on this step$/ }),
    ).toBeTruthy();
  });

  it('lists a fix on Review for each step with picks waiting, each leading there', async () => {
    renderPending('review');
    expect(screen.getByRole('button', { name: /^2 choices still pending on Class/ })).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: /^1 choice still pending on Species \/ Race/ }),
    );
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Species / Race' })).toBeTruthy(),
    );
    expect(document.querySelector('[data-pending-choice]')).not.toBeNull();
  });
});

// A pick's own choices (a subclass, skills, a subrace, an origin feat) were
// drawn below the whole list it came from, thousands of pixels down a species
// or background list, and a new player never scrolled that far to find them.
describe('a pick folds its list away', () => {
  function renderStep(step: string, build: (doc: CharacterDoc) => void = () => undefined) {
    const doc = newCharacterDoc('hero-1', 'Aria', 't');
    build(doc);
    seedDoc(doc);
    renderCreator(['/', { pathname: '/create', search: `?step=${step}`, state: wizardState(1) }]);
  }
  const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  const warrior = (d: CharacterDoc) => {
    d.classes = [{ ref: { name: 'Warrior', source: 'TST' }, levels: 1, hp: ['avg'] }];
  };

  it('shows the pick and its choices, with how many wait, in place of the list', () => {
    renderStep('class', warrior);
    expect(screen.queryByRole('button', { name: 'Mage' })).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: 'Warrior' })).toBeTruthy();
    const choices = screen.getByRole('heading', { level: 3, name: 'Warrior choices' });
    expect(choices.parentElement?.textContent).toContain('2 to choose');
    expect(document.querySelector('[data-pending-choice]')).not.toBeNull();
  });

  it('folds on a first pick and moves focus to the pick', () => {
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
    renderStep('species');
    tap('Testfolk');
    expect(screen.queryByRole('button', { name: 'Prosefolk' })).toBeNull();
    const picked = screen.getByRole('heading', { name: 'Testfolk' });
    expect(document.activeElement).toBe(picked);
    expect(scroll.mock.contexts).toContain(picked);
    const choices = screen.getByRole('heading', { name: 'Testfolk choices' });
    expect(choices.parentElement?.textContent).toContain('1 to choose');
  });

  it('says done once nothing on the step waits', () => {
    renderStep('species', (d) => {
      d.race = { name: 'Testfolk', source: 'TST' };
      d.choices = { 'race:testfolk|tst:lang:0': ['elvish'] };
    });
    const choices = screen.getByRole('heading', { name: 'Testfolk choices' });
    expect(choices.parentElement?.textContent).toContain('Done');
  });

  it('opens on the current pick to change it, and keeps it without a change', () => {
    renderStep('class', warrior);
    tap('Change class');
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Warrior', pressed: true }),
    );
    expect(screen.getByRole('button', { name: 'Mage' })).toBeTruthy();

    tap('Keep Warrior');
    expect(screen.queryByRole('button', { name: 'Mage' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Warrior' }));

    // Tapping the picked card in the open list keeps it too.
    tap('Change class');
    tap('Warrior');
    expect(screen.queryByRole('button', { name: 'Mage' })).toBeNull();
    expect(saved().classes[0]?.ref.name).toBe('Warrior');
  });
});

// Review top 3: a pick card held its taps until its own Confirm, and Next was
// never held up, so walking on from a step dropped picks the player had made.
describe('picks tapped but not confirmed', () => {
  const SKILLS = 'class:warrior|tst:skill:0';
  /** A Warrior's draft opened on Class, under StrictMode as the app runs. */
  function renderClass(build: (doc: CharacterDoc) => void = () => undefined) {
    const doc = newCharacterDoc('hero-1', 'Aria', 't');
    doc.classes = [{ ref: { name: 'Warrior', source: 'TST' }, levels: 1, hp: ['avg'] }];
    build(doc);
    seedDoc(doc);
    const router = createMemoryRouter(
      [
        { path: '/', element: <p>Roster</p> },
        { path: '/create', element: <CreatorPage /> },
      ],
      {
        initialEntries: [
          '/',
          { pathname: '/create', search: '?step=class', state: wizardState(1) },
        ],
        initialIndex: 1,
      },
    );
    render(
      <StrictMode>
        <RouterProvider router={router} />
      </StrictMode>,
    );
    return router;
  }
  const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  const next = () => tap(/^Next: Species/);
  const back = () => tap(/^Back$/);
  const onStep = (name: string) =>
    waitFor(() => expect(screen.getByRole('heading', { level: 1, name })).toBeTruthy());

  it('applies a full pick when Next is pressed without Confirm', async () => {
    renderClass();
    tap(/^Athletics/);
    tap(/^Survival/);
    expect(saved().choices[SKILLS]).toBeUndefined();
    next();
    await onStep('Species / Race');
    expect(saved().choices[SKILLS]).toEqual(['Athletics', 'Survival']);
  });

  it('keeps a pick not yet full for when the player comes back', async () => {
    renderClass();
    tap(/^Athletics/);
    next();
    await onStep('Species / Race');
    expect(saved().choices[SKILLS]).toBeUndefined();
    back();
    await onStep('Class');
    const skills = within(screen.getByRole('group', { name: 'Class skill proficiency' }));
    expect(skills.getByRole('button', { name: /^Athletics/ }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(skills.getByText('1 more to pick')).toBeTruthy();
  });

  it('applies a made pick changed but not confirmed', async () => {
    renderClass((d) => {
      d.choices[SKILLS] = ['Athletics', 'Survival'];
    });
    tap('Change Class skill proficiency');
    tap(/^Survival/);
    tap(/^Intimidation/);
    next();
    await onStep('Species / Race');
    expect(saved().choices[SKILLS]).toEqual(['Athletics', 'Intimidation']);
  });

  it('drops taps on a pick whose class has gone', async () => {
    renderClass();
    tap(/^Athletics/);
    tap(/^Survival/);
    tap('Change class');
    tap('Mage');
    next();
    await onStep('Species / Race');
    expect(Object.keys(saved().choices).filter((k) => k.startsWith('class:warrior'))).toEqual([]);
  });

  it('drops them over a reload too, so they never come back with their class', () => {
    renderClass();
    tap(/^Athletics/);
    tap('Change class');
    tap('Mage');
    expect(readStaged('hero-1')).toEqual({});
    cleanup();
    // The Warrior's draft again, as an undo would bring it back: no taps held.
    renderClass();
    expect(screen.getByRole('button', { name: /^Athletics/ }).getAttribute('aria-pressed')).toBe(
      'false',
    );
  });

  it('applies a full pick on the way back to the roster', async () => {
    const router = renderClass();
    tap(/^Athletics/);
    tap(/^Survival/);
    fireEvent.click(screen.getByRole('link', { name: /^Back to characters/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(saved().choices[SKILLS]).toEqual(['Athletics', 'Survival']);
    // Applied, so no longer held: a Resume does not find them waiting.
    expect(readStaged('hero-1')).toEqual({});
  });

  it('keeps taps over a reload', () => {
    renderClass();
    tap(/^Athletics/);
    cleanup();
    renderClass();
    // The seeded draft has the same id, so its held taps come back with it.
    expect(screen.getByRole('button', { name: /^Athletics/ }).getAttribute('aria-pressed')).toBe(
      'true',
    );
  });

  it('applies only the picks on the steps walked past', async () => {
    renderClass();
    tap(/^Athletics/);
    tap(/^Survival/);
    back();
    await onStep('Basics');
    tap('Next: Class');
    await onStep('Class');
    // Basics was walked past, not Class: the taps still wait on their card.
    expect(saved().choices[SKILLS]).toBeUndefined();
    next();
    await onStep('Species / Race');
    expect(saved().choices[SKILLS]).toEqual(['Athletics', 'Survival']);
  });

  it('keeps a made pick open on held taps, even once tapped back to what is saved', async () => {
    renderClass((d) => {
      d.choices[SKILLS] = ['Athletics', 'Survival'];
    });
    tap('Change Class skill proficiency');
    tap(/^Survival/);
    back();
    await onStep('Basics');
    tap('Next: Class');
    await onStep('Class');
    // Opened by the held taps, not by Change.
    tap(/^Survival/);
    expect(screen.getByRole('button', { name: 'Confirm Class skill proficiency' })).toBeTruthy();
  });
});

// UX-004: the wizard's destructive changes. Picking another class used to clear
// every choice in the build (species and background picks too) and leave the
// old class's kit equipped; switching rules version wiped the build on one
// tap; and no overwrite could be taken back.
describe('changes that take something away', () => {
  /**
   * Entities layered over the shared test world for one test: classes and a
   * background that come with starting equipment, the background also granting
   * a feat with picks of its own. Extras win over the base world.
   */
  function withExtras() {
    const base = makeTestContext();
    const warrior = base.get('class', 'Warrior', 'TST') as Record<string, unknown>;
    const kit = (a: unknown[], b: unknown[]) => ({ defaultData: [{ a, b }] });
    const extra: Array<[string, Record<string, unknown>]> = [
      [
        'class',
        {
          ...warrior,
          name: 'Blade',
          startingEquipment: kit(['Longsword|TST'], ['Dagger|TST', { value: 500 }]),
        },
      ],
      [
        'class',
        { ...warrior, name: 'Bowman', startingEquipment: kit(['Shortbow|TST'], ['Dagger|TST']) },
      ],
      [
        'background',
        {
          name: 'Kit Sage',
          source: 'TST',
          feats: [{ 'skilled|tst': true }],
          // As a background prints it: the list of groups, a pouch with coins in it.
          startingEquipment: [{ _: ['Dagger|TST', { item: 'pouch|tst', containsValue: 1000 }] }],
          entries: ['Comes with a feat, a dagger and a pouch with 10 gp.'],
        },
      ],
    ];
    registry.current = {
      get: (type: string, name: string, source?: string) =>
        extra.find(
          ([t, e]) =>
            t === type &&
            String(e.name).toLowerCase() === name.toLowerCase() &&
            (source === undefined || String(e.source).toLowerCase() === source.toLowerCase()),
        )?.[1] ?? base.get(type as never, name, source),
      byType: (type: string) => [
        ...extra.filter(([t]) => t === type).map(([, e]) => e),
        ...base.byType(type as never),
      ],
    };
  }

  /** A draft built by `build`, opened on `step` under StrictMode as the app runs. */
  function renderDraft(step: string, build: (doc: CharacterDoc) => void) {
    const doc = newCharacterDoc('hero-1', 'Aria', 't');
    build(doc);
    seedDoc(doc);
    const router = createMemoryRouter(
      [
        { path: '/', element: <p>Roster</p> },
        { path: '/create', element: <CreatorPage /> },
      ],
      {
        initialEntries: [
          '/',
          { pathname: '/create', search: `?step=${step}`, state: wizardState(1) },
        ],
        initialIndex: 1,
      },
    );
    render(
      <StrictMode>
        <RouterProvider router={router} />
      </StrictMode>,
    );
    /** Go to another step without the step buttons (which can grant a kit). */
    const goto = (to: string) => act(() => router.navigate(`/create?step=${to}`));
    return { goto };
  }

  const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  const pressed = (name: string) =>
    screen.getByRole('button', { name }).getAttribute('aria-pressed');

  // Review item 3: picks the engine does not list still count, and the
  // Choices step says where the waiting ones are rather than "nothing left".
  describe('Review', () => {
    it('shows the finished scores, saves and skills, below the fixes', () => {
      renderDraft('review', (d) => {
        d.race = { name: 'Testfolk', source: 'TST' };
        d.classes = [{ ref: { name: 'Warrior', source: 'TST' }, levels: 1, hp: ['avg'] }];
        d.abilities.base = { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 };
      });
      const items = (name: string) =>
        within(screen.getByRole('region', { name })).getAllByRole('listitem').map(spokenText);
      // Testfolk's +2 Dex and +1 Wis are in the scores.
      expect(items('Abilities')).toEqual([
        'Strength +2 score 15',
        'Dexterity +3 score 16',
        'Constitution +1 score 13',
        'Intelligence +1 score 12',
        'Wisdom +0 score 11',
        'Charisma −1 score 8',
      ]);
      // The Warrior's saves take the proficiency bonus.
      expect(items('Saving throws')).toEqual([
        'proficient Strength +4',
        'not proficient Dexterity +3',
        'proficient Constitution +3',
        'not proficient Intelligence +1',
        'not proficient Wisdom +0',
        'not proficient Charisma −1',
      ]);
      const skills = items('Skills');
      expect(skills).toHaveLength(18);
      // Perception from the species, every other skill on its modifier alone.
      expect(skills).toContain('proficient Perception (Wisdom) +2');
      expect(skills).toContain('not proficient Stealth (Dexterity) +3');
      // The Warrior's skills are still to pick: that fix comes before the numbers.
      const fix = screen.getByRole('button', { name: /still pending on Class/ });
      const abilities = screen.getByRole('heading', { name: 'Abilities' });
      expect(
        fix.compareDocumentPosition(abilities) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });
  });

  describe('what is still to choose', () => {
    it('has Choices name the steps with picks waiting, each a way there', () => {
      renderDraft('choices', (d) => {
        d.classes = [{ ref: { name: 'Warrior', source: 'TST' }, levels: 1, hp: ['avg'] }];
      });
      expect(screen.queryByText(/Nothing else to decide here/)).toBeNull();
      expect(screen.getByText('Nothing to pick on this step. Still to choose:')).toBeTruthy();
      const toClass = screen.getByRole('button', { name: /^Class: \d+$/ });
      fireEvent.click(toClass);
      return waitFor(() =>
        expect(screen.getByRole('heading', { level: 1, name: 'Class' })).toBeTruthy(),
      );
    });

    it('counts spells not yet chosen, and Review says whose and how many', () => {
      renderDraft('review', (d) => {
        d.classes = [{ ref: { name: 'Mage', source: 'TST' }, levels: 1, hp: ['avg'] }];
      });
      expect(screen.getByText(/^Mage: .*still to choose$/)).toBeTruthy();
      // Counted in the header's "to choose" too.
      expect(screen.getByRole('button', { name: /^\d+ to choose: go to the / })).toBeTruthy();
    });

    it('says on Spells what is short, where the to choose count leads', () => {
      renderDraft('spells', (d) => {
        d.classes = [{ ref: { name: 'Mage', source: 'TST' }, levels: 1, hp: ['avg'] }];
      });
      const hint = screen.getByText(/^Mage: .*still to choose$/);
      expect(hint.closest('[data-pending-choice]')).not.toBeNull();
    });

    it('counts a subrace the race needs, and Review names it', () => {
      const toChoose = () =>
        Number(
          /^(\d+) to choose/.exec(
            screen.getByRole('button', { name: /^\d+ to choose: / }).getAttribute('aria-label') ??
              '',
          )?.[1],
        );
      // A race with no picks of its own whose every subrace has a name, as the
      // 2014 Elf.
      const base = makeTestContext();
      const extra: Array<[string, Record<string, unknown>]> = [
        ['race', { name: 'Woodfolk', source: 'TST', size: ['M'], speed: 30 }],
        ['subrace', { name: 'Deep', source: 'TST', raceName: 'Woodfolk', raceSource: 'TST' }],
      ];
      registry.current = {
        get: (type: string, name: string, source?: string) =>
          extra.find(
            ([t, e]) =>
              t === type &&
              String(e.name).toLowerCase() === name.toLowerCase() &&
              (source === undefined || String(e.source).toLowerCase() === source.toLowerCase()),
          )?.[1] ?? base.get(type as never, name, source),
        byType: (type: string) => [
          ...extra.filter(([t]) => t === type).map(([, e]) => e),
          ...base.byType(type as never),
        ],
      };
      // The header's count shows once there is a class; the Warrior's own
      // picks are the same in both drafts.
      const warrior = { ref: { name: 'Warrior', source: 'TST' }, levels: 1, hp: ['avg' as const] };
      renderDraft('review', (d) => {
        d.classes = [warrior];
        d.race = { name: 'Woodfolk', source: 'TST' };
        d.subrace = { name: 'Deep', source: 'TST' };
      });
      const withSubrace = toChoose();
      expect(screen.queryByText(/^No subrace picked/)).toBeNull();
      cleanup();
      renderDraft('review', (d) => {
        d.classes = [warrior];
        d.race = { name: 'Woodfolk', source: 'TST' };
      });
      expect(screen.getByText('No subrace picked for Woodfolk')).toBeTruthy();
      expect(toChoose()).toBe(withSubrace + 1);
    });
  });

  describe('picking another class', () => {
    it("keeps species and background picks and swaps out the old class's", () => {
      renderDraft('class', (d) => {
        d.race = { name: 'Testfolk', source: 'TST' };
        d.background = { name: 'Scholar', source: 'TST' };
        d.classes = [
          {
            ref: { name: 'Warrior', source: 'TST' },
            levels: 4,
            hp: ['avg', 'avg', 'avg', 'avg'],
            subclass: { name: 'Path of Tests', source: 'TST' },
          },
        ];
        d.choices = {
          'race:testfolk|tst:language': ['elvish'],
          'background:scholar|tst:skill:0': ['arcana', 'history'],
          'class:warrior|tst:skill:0': ['athletics', 'survival'],
          'class:warrior|tst:asi:4': ['feat'],
          'class:warrior|tst:asi:4:feat': ['skilled|tst'],
          'feat:skilled|tst:asi4:skill': ['stealth'],
          'subclass:path of tests|tst:pick': ['a'],
        };
        d.spellcasting = {
          'warrior|tst': { known: [{ name: 'Guidance', source: 'TST' }], prepared: [] },
        };
      });
      tap('Change class');
      tap('Mage');

      const after = saved();
      expect(after.classes).toEqual([
        { ref: { name: 'Mage', source: 'TST' }, levels: 4, hp: ['avg', 'avg', 'avg', 'avg'] },
      ]);
      expect(after.choices).toEqual({
        'race:testfolk|tst:language': ['elvish'],
        'background:scholar|tst:skill:0': ['arcana', 'history'],
      });
      expect(after.spellcasting).toEqual({});
    });

    it('can be undone, subclass, picks and spells included, even after moving steps', async () => {
      const { goto } = renderDraft('class', (d) => {
        d.classes = [
          {
            ref: { name: 'Warrior', source: 'TST' },
            levels: 3,
            hp: ['avg', 'avg', 'avg'],
            subclass: { name: 'Path of Tests', source: 'TST' },
          },
        ];
        d.choices = {
          'class:warrior|tst:skill:0': ['athletics', 'survival'],
          'subclass:path of tests|tst:pick': ['a'],
        };
        d.spellcasting = {
          'warrior|tst': { known: [{ name: 'Guidance', source: 'TST' }], prepared: [] },
        };
      });
      const before = saved();
      tap('Change class');
      tap('Mage');
      expect(screen.getByRole('status').textContent).toContain(
        '2 Warrior picks, subclass Path of Tests and its spell list (1 known) cleared',
      );
      await goto('abilities');
      tap('Undo: Class: Warrior → Mage');

      const after = saved();
      expect(after.classes).toEqual(before.classes);
      expect(after.choices).toEqual(before.choices);
      expect(after.spellcasting).toEqual(before.spellcasting);
      expect(screen.getByRole('status').textContent).toContain('Undone: Class: Warrior → Mage');
    });

    it('takes back the granted kit, and undo brings back the kit and the rows picked', async () => {
      withExtras();
      const { goto } = renderDraft('equipment', (d) => {
        d.classes = [{ ref: { name: 'Blade', source: 'TST' }, levels: 1, hp: ['avg'] }];
      });
      tap('(B) Dagger, 5 gp');
      expect(saved().equipment.map((i) => i.ref?.name)).toEqual(['dagger']);
      expect(saved().play.currency.gp).toBe(5);

      await goto('class');
      tap('Change class');
      tap('Bowman');
      expect(saved().equipment).toEqual([]);
      expect(saved().play.currency.gp).toBe(0);
      expect(screen.getByRole('status').textContent).toContain('starting equipment cleared');
      // Bowman's kit starts from its own first row, not the row Blade had picked.
      await goto('equipment');
      expect(pressed('(A) Shortbow')).toBe('true');
      expect(pressed('(B) Dagger')).toBe('false');

      tap('Undo: Class: Blade → Bowman');
      expect(saved().classes[0]?.ref.name).toBe('Blade');
      expect(saved().equipment.map((i) => i.ref?.name)).toEqual(['dagger']);
      expect(saved().play.currency.gp).toBe(5);
      expect(pressed('(B) Dagger, 5 gp')).toBe('true');
    });
  });

  it("drops a background's feat picks and kit when it changes, and undo puts them back", async () => {
    withExtras();
    const { goto } = renderDraft('equipment', (d) => {
      d.classes = [{ ref: { name: 'Blade', source: 'TST' }, levels: 1, hp: ['avg'] }];
      d.background = { name: 'Kit Sage', source: 'TST' };
      d.choices = { 'feat:skilled|tst:kit sage|tst:skill:0': ['stealth', 'arcana', 'history'] };
    });
    tap('(B) Dagger, 5 gp');
    expect(saved().equipment.map((i) => [i.ref?.name, i.qty])).toEqual([
      ['dagger', 2],
      ['pouch', 1],
    ]);
    // The class's 5 gp and the 10 in the pouch.
    expect(saved().play.currency.gp).toBe(15);

    await goto('background');
    tap('Change background');
    tap('Scholar');
    expect(saved().choices).toEqual({});
    expect(saved().equipment).toEqual([]);
    expect(saved().play.currency.gp).toBe(0);
    // The class's row stays picked for the regrant.
    await goto('equipment');
    expect(pressed('(B) Dagger, 5 gp')).toBe('true');

    tap('Undo: Background: Kit Sage → Scholar');
    expect(saved().background?.name).toBe('Kit Sage');
    expect(saved().choices).toEqual({
      'feat:skilled|tst:kit sage|tst:skill:0': ['stealth', 'arcana', 'history'],
    });
    expect(saved().equipment).toHaveLength(2);
    expect(saved().equipment.find((i) => i.ref?.name === 'dagger')?.qty).toBe(2);
    expect(saved().play.currency.gp).toBe(15);
  });

  it('offers nothing for a first pick, which takes nothing away', () => {
    renderDraft('species', () => undefined);
    tap('Testfolk');
    expect(saved().race?.name).toBe('Testfolk');
    expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
  });

  it('keeps the undo offer when stepping back from the equipment step', async () => {
    withExtras();
    const { goto } = renderDraft('background', (d) => {
      d.classes = [{ ref: { name: 'Blade', source: 'TST' }, levels: 1, hp: ['avg'] }];
      d.background = { name: 'Kit Sage', source: 'TST' };
      d.choices = { 'feat:skilled|tst:kit sage|tst:skill:0': ['stealth', 'arcana', 'history'] };
    });
    tap('Change background');
    tap('Scholar');
    await goto('equipment');
    // Back to fix the background: no kit is granted on the way, which would
    // count as an edit and withdraw the offer.
    tap('Back');
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Scholar' })).toBeTruthy());
    expect(saved().equipment).toEqual([]);
    tap('Undo: Background: Kit Sage → Scholar');
    expect(saved().background?.name).toBe('Kit Sage');
  });

  it('offers to undo a species change', () => {
    renderDraft('species', (d) => {
      d.race = { name: 'Testfolk', source: 'TST' };
      d.choices = { 'race:testfolk|tst:language': ['elvish'] };
    });
    tap('Change species');
    tap('Prosefolk');
    expect(saved().race?.name).toBe('Prosefolk');
    expect(saved().choices).toEqual({});

    tap('Undo: Species: Testfolk → Prosefolk');
    expect(saved().race?.name).toBe('Testfolk');
    expect(saved().choices).toEqual({ 'race:testfolk|tst:language': ['elvish'] });
  });

  it("drops the old subclass's picks when it is cleared, and undo puts them back", () => {
    renderDraft('class', (d) => {
      d.classes = [
        {
          ref: { name: 'Warrior', source: 'TST' },
          levels: 3,
          hp: ['avg', 'avg', 'avg'],
          subclass: { name: 'Path of Tests', source: 'TST' },
        },
      ];
      d.choices = { 'subclass:path of tests|tst:pick': ['a'] };
    });
    tap('Change subclass');
    tap('Path of Tests');
    expect(saved().classes[0]?.subclass).toBeUndefined();
    expect(saved().choices).toEqual({});

    tap('Undo: Subclass: Path of Tests → none');
    expect(saved().classes[0]?.subclass?.name).toBe('Path of Tests');
    expect(saved().choices).toEqual({ 'subclass:path of tests|tst:pick': ['a'] });
  });

  it('offers to undo a level taken off', () => {
    renderDraft('class', (d) => {
      d.classes = [{ ref: { name: 'Warrior', source: 'TST' }, levels: 3, hp: ['avg', 'avg', 7] }];
    });
    tap('Decrease level');
    expect(saved().classes[0]?.levels).toBe(2);
    expect(screen.getByRole('status').textContent).toContain('rolled 7 HP for that level cleared');

    tap('Undo: Warrior level 3 → 2');
    expect(saved().classes[0]).toMatchObject({ levels: 3, hp: ['avg', 'avg', 7] });
  });

  describe('ability overwrites', () => {
    const monk = (d: CharacterDoc) => {
      d.classes = [{ ref: { name: 'Monk', source: 'TST' }, levels: 1, hp: ['avg'] }];
    };
    const scores = () => Object.values(saved().abilities.base).join('/');

    it('offers to undo the auto-assigned standard array', () => {
      renderDraft('abilities', monk);
      tap(/^Auto-assign the standard array/);
      expect(scores()).not.toBe('10/10/10/10/10/10');
      tap('Undo: Applied the standard array for a Monk');
      expect(scores()).toBe('10/10/10/10/10/10');
    });

    it('offers to undo point buy resetting the scores, method included', () => {
      renderDraft('abilities', (d) => {
        monk(d);
        d.abilities.method = 'manual';
        d.abilities.base = { str: 12, dex: 16, con: 14, int: 10, wis: 15, cha: 8 };
      });
      tap('Point buy');
      expect(scores()).toBe('8/8/8/8/8/8');
      tap('Undo: Point buy: every score back to 8');
      expect(saved().abilities.method).toBe('manual');
      expect(scores()).toBe('12/16/14/10/15/8');
    });

    it('offers to undo a focus preset, and nothing when the scores did not move', () => {
      renderDraft('abilities', (d) => {
        monk(d);
        d.abilities.method = 'pointbuy';
        d.abilities.base = { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 };
      });
      tap(/^Focus a Monk/);
      expect(scores()).not.toBe('8/8/8/8/8/8');
      tap('Undo: Focused a Monk');
      expect(scores()).toBe('8/8/8/8/8/8');
      // A method switch that leaves every score where it was has nothing to undo.
      tap('Manual');
      expect(saved().abilities.method).toBe('manual');
      expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
    });

    it('dismisses the Abilities step undo offer when navigating to another step', async () => {
      renderDraft('abilities', monk);
      tap(/^Auto-assign the standard array/);
      expect(
        screen.getByRole('button', { name: 'Undo: Applied the standard array for a Monk' }),
      ).toBeTruthy();

      tap(/^Next:/);
      await waitFor(() =>
        expect(screen.getByRole('heading', { level: 1, name: 'Background' })).toBeTruthy(),
      );
      expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
    });
  });

  // UX-001: only the doc was kept, so a reload lost the rows picked for the
  // kit, and the Equipment step showed row (A) pressed over the (B) kit held.
  it('keeps the kit rows picked over a reload', () => {
    withExtras();
    renderDraft('equipment', (d) => {
      d.classes = [{ ref: { name: 'Blade', source: 'TST' }, levels: 1, hp: ['avg'] }];
    });
    tap('(B) Dagger, 5 gp');
    cleanup();
    // The same entry in the next page load: its state is from the one before.
    renderCreator([
      '/',
      {
        pathname: '/create',
        search: '?step=equipment',
        state: { creatorDepth: 1, creatorLoad: 'x' },
      },
    ]);
    expect(pressed('(B) Dagger, 5 gp')).toBe('true');
    expect(pressed('(A) Longsword')).toBe('false');
  });

  // UX-001: the standard array was six free steppers under a sentence, point
  // buy flagged a bad spread only by colour, and switching to point buy always
  // threw the scores away.
  describe('the abilities step', () => {
    const monk = (d: CharacterDoc) => {
      d.classes = [{ ref: { name: 'Monk', source: 'TST' }, levels: 1, hp: ['avg'] }];
    };
    const scores = () => Object.values(saved().abilities.base).join('/');
    const inOrder = { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 };
    const pick = (label: string, value: number) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value: String(value) } });

    describe('standard array', () => {
      it('assigns by picking a value, and swaps with the ability that held it', () => {
        renderDraft('abilities', (d) => {
          monk(d);
          d.abilities.base = { ...inOrder };
        });
        expect(namelessControls()).toEqual([]);
        // Labelled by what it says on screen, with the swap spelled out.
        const dex = screen.getByLabelText('Dexterity (DEX)');
        expect(within(dex).getByRole('option', { name: '15 (swap with STR)' })).toBeTruthy();
        expect(within(dex).getByRole('option', { name: '14' })).toBeTruthy();
        pick('Dexterity (DEX)', 15);
        expect(scores()).toBe('14/15/13/12/10/8');
        expect((dex as HTMLSelectElement).value).toBe('15');
        expect(screen.getByText(/Standard array: each value used once/)).toBeTruthy();
        // No steppers to walk a score off the array.
        expect(screen.queryByRole('button', { name: 'Increase STR' })).toBeNull();
      });

      /** A navigation key on a closed select, and the change it fires in the same task. */
      const step = (label: string, key: string, value: number) => {
        fireEvent.keyDown(screen.getByLabelText(label), { key });
        pick(label, value);
      };
      /** Let the task a key ran in end, as a person reaching for the list does. */
      const nextTask = () => act(() => new Promise<void>((done) => setTimeout(done, 0)));

      it('works out each arrowed change from the scores the run began on', () => {
        renderDraft('abilities', (d) => {
          monk(d);
          d.abilities.base = { ...inOrder };
        });
        const str = screen.getByLabelText('Strength (STR)');
        fireEvent.focus(str);
        // Arrowing a closed select (Windows) fires a change for each option.
        step('Strength (STR)', 'ArrowDown', 14);
        step('Strength (STR)', 'ArrowDown', 13);
        step('Strength (STR)', 'ArrowDown', 12);
        step('Strength (STR)', 'End', 8);
        fireEvent.blur(str);
        // Only STR and the ability that held 8 moved, not a chain of swaps.
        expect(scores()).toBe('8/14/13/12/10/15');
      });

      it('says each arrowed change against the scores just before it', () => {
        renderDraft('abilities', (d) => {
          monk(d);
          d.abilities.base = { ...inOrder };
        });
        fireEvent.focus(screen.getByLabelText('Strength (STR)'));
        step('Strength (STR)', 'ArrowDown', 14);
        expect(screen.getByText('STR 14, DEX 15')).toBeTruthy();
        step('Strength (STR)', 'ArrowDown', 13);
        // DEX gave 15 back as STR moved on: that is said too.
        expect(screen.getByText('STR 13, DEX 14, CON 15')).toBeTruthy();
      });

      it('builds a pick from the open list on the pick before it', () => {
        renderDraft('abilities', (d) => {
          monk(d);
          d.abilities.base = { ...inOrder };
        });
        const str = screen.getByLabelText('Strength (STR)');
        fireEvent.focus(str);
        fireEvent.pointerDown(str);
        pick('Strength (STR)', 14);
        expect(scores()).toBe('14/15/13/12/10/8');
        // Still focused, the list opened again and a value picked from it.
        fireEvent.pointerDown(str);
        expect(within(str).getByRole('option', { name: '15 (swap with DEX)' })).toBeTruthy();
        pick('Strength (STR)', 13);
        expect(scores()).toBe('13/15/14/12/10/8');
        fireEvent.keyDown(str, { key: 'Enter' });
        pick('Strength (STR)', 12);
        expect(scores()).toBe('12/15/14/13/10/8');
      });

      it('builds on the last pick when a plain arrow opens the list, as on a Mac', async () => {
        renderDraft('abilities', (d) => {
          monk(d);
          d.abilities.base = { ...inOrder };
        });
        const str = screen.getByLabelText('Strength (STR)');
        fireEvent.focus(str);
        // The arrow opens the list and changes nothing; the pick comes later.
        fireEvent.keyDown(str, { key: 'ArrowDown' });
        await nextTask();
        pick('Strength (STR)', 14);
        expect(scores()).toBe('14/15/13/12/10/8');
        fireEvent.keyDown(str, { key: 'ArrowDown' });
        await nextTask();
        pick('Strength (STR)', 13);
        // DEX keeps the 15 it took; CON gives up its 13.
        expect(scores()).toBe('13/15/14/12/10/8');
      });

      // Review item 2: an unassigned draft showed no ability rows at all, only
      // two buttons. The rows are there from the start now, each waiting on a value.
      it('shows every row of an unassigned draft, and a first pick lands the whole array', () => {
        renderDraft('abilities', monk);
        expect(namelessControls()).toEqual([]);
        for (const name of ['Strength (STR)', 'Wisdom (WIS)', 'Charisma (CHA)']) {
          expect((screen.getByLabelText(name) as HTMLSelectElement).value).toBe('');
        }
        expect(screen.queryByRole('button', { name: /^Place 15 down to 8/ })).toBeNull();
        (screen.getByLabelText('Wisdom (WIS)') as HTMLSelectElement).focus();
        pick('Wisdom (WIS)', 15);
        // The rest placed 15 down to 8, WIS swapped onto the 15.
        expect(scores()).toBe('10/14/13/12/15/8');
        // The same select keeps focus, and all six are said, the 10 too.
        expect(document.activeElement).toBe(screen.getByLabelText('Wisdom (WIS)'));
        expect(screen.getByText('STR 10, DEX 14, CON 13, INT 12, WIS 15, CHA 8')).toBeTruthy();
        expect((screen.getByLabelText('Strength (STR)') as HTMLSelectElement).value).toBe('10');
        expect(screen.getByText(/Standard array: each value used once/)).toBeTruthy();
      });

      it('shows scores off the array as they are, and keeps them as Manual on request', () => {
        renderDraft('abilities', (d) => {
          monk(d);
          d.abilities.base = { str: 12, dex: 16, con: 14, int: 10, wis: 15, cha: 8 };
        });
        expect(
          screen.getByText("Your scores (12/16/14/10/15/8) aren't the standard array."),
        ).toBeTruthy();
        tap('Keep these as Manual scores');
        expect(saved().abilities.method).toBe('manual');
        expect(scores()).toBe('12/16/14/10/15/8');
        expect(screen.getByRole('button', { name: 'Increase STR' })).toBeTruthy();
        expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
      });
    });

    it('still lets Manual go anywhere from 3 to 18', () => {
      renderDraft('abilities', (d) => {
        d.abilities.method = 'manual';
        d.abilities.base = { str: 17, dex: 4, con: 10, int: 10, wis: 10, cha: 10 };
      });
      tap('Increase STR');
      tap('Increase STR');
      tap('Decrease DEX');
      tap('Decrease DEX');
      expect(scores()).toBe('18/3/10/10/10/10');
      expect(screen.getByText(/No budget or array checks/)).toBeTruthy();
    });

    describe('point buy', () => {
      const pointBuy = (base: CharacterDoc['abilities']['base']) => (d: CharacterDoc) => {
        monk(d);
        d.abilities.method = 'pointbuy';
        d.abilities.base = base;
      };

      it('says one up from 7 lands back in range, and what it costs', () => {
        renderDraft('abilities', pointBuy({ ...inOrder, cha: 7 }));
        expect(
          screen.getByRole('button', {
            name: 'Increase CHA',
            description: /^Below 8 \+1 brings CHA back into point-buy range at 8, costing 0$/,
          }),
        ).toBeTruthy();
        expect(
          screen.getByRole('button', {
            name: 'Increase STR',
            description: 'STR 16 is outside point buy (8 to 15)',
          }),
        ).toBeTruthy();
      });

      it('names a score out of range in words and offers to keep it as Manual', () => {
        renderDraft('abilities', pointBuy({ ...inOrder }));
        expect(screen.getByText('All 27 points spent.')).toBeTruthy();
        tap('Increase STR');
        expect(scores()).toBe('16/14/13/12/10/8');
        expect(screen.getAllByText(/STR 16 is above 15/).length).toBeGreaterThan(0);
        expect(
          screen.getByRole('button', { name: 'Decrease STR', description: /Above 15/ }),
        ).toBeTruthy();
        tap('Keep as Manual scores');
        expect(saved().abilities.method).toBe('manual');
        expect(scores()).toBe('16/14/13/12/10/8');
      });

      it('says how far over budget a spread is', () => {
        renderDraft('abilities', pointBuy({ str: 15, dex: 15, con: 14, int: 12, wis: 10, cha: 8 }));
        expect(screen.getByText(/Over budget: 31 of 27 points \(4 over\)/)).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Keep as Manual scores' })).toBeTruthy();
      });

      it('says what is left to spend, and what the next point costs', () => {
        renderDraft('abilities', pointBuy({ str: 15, dex: 14, con: 13, int: 10, wis: 10, cha: 8 }));
        expect(screen.getByText('25 of 27 points spent, 2 left to spend.')).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Keep as Manual scores' })).toBeNull();
        expect(
          screen.getByRole('button', { name: 'Increase DEX', description: '+1 costs 2 more' }),
        ).toBeTruthy();
        expect(screen.getAllByText('7 pts').length).toBe(1);
      });

      it('keeps the standard array when switching to point buy, with nothing to undo', () => {
        renderDraft('abilities', (d) => {
          monk(d);
          d.abilities.base = { ...inOrder };
        });
        tap('Point buy');
        expect(saved().abilities.method).toBe('pointbuy');
        expect(scores()).toBe('15/14/13/12/10/8');
        expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
      });

      it('starts untouched scores from 8 without offering to undo it', () => {
        renderDraft('abilities', monk);
        tap('Point buy');
        expect(scores()).toBe('8/8/8/8/8/8');
        expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
      });

      it('lists an over-budget spread on Review, one tap from its fix', async () => {
        renderDraft('review', pointBuy({ str: 15, dex: 15, con: 14, int: 12, wis: 10, cha: 8 }));
        tap(/^Point buy over budget \(31 of 27\)/);
        await waitFor(() =>
          expect(screen.getByRole('heading', { name: 'Abilities' })).toBeTruthy(),
        );
      });
    });

    describe('roll 4d6 drop lowest', () => {
      it('rolls six 4d6-drop-lowest scores, saves method roll, swaps cleanly, and supports undo', () => {
        // First set totals: [16, 15, 14, 14, 11, 9]; second set totals: [17, 13, 12, 11, 10, 8].
        const faces = [
          6, 5, 5, 2, 6, 5, 4, 1, 5, 5, 4, 2, 6, 4, 4, 3, 4, 4, 3, 1, 4, 3, 2, 1, 6, 6, 5, 1, 5, 4,
          4, 2, 4, 4, 4, 1, 4, 4, 3, 2, 4, 3, 3, 1, 3, 3, 2, 1,
        ];
        renderDraft('abilities', monk);
        tap('Roll');
        expect(saved().abilities.method).toBe('roll');

        let idx = 0;
        vi.spyOn(Math, 'random').mockImplementation(() => {
          const face = faces[idx % faces.length] ?? 1;
          idx += 1;
          return (face - 1) / 6 + 0.01;
        });

        tap('Roll 4d6 (drop lowest)');
        // Monk priority: DEX 16, WIS 15, CON 14, STR 14, CHA 11, INT 9
        expect(scores()).toBe('14/16/14/9/15/11');
        expect(screen.getByRole('button', { name: 'Roll again' })).toBeTruthy();

        // Swap STR (14) onto 16 -> STR becomes 16, DEX becomes 14.
        pick('Strength (STR)', 16);
        expect(scores()).toBe('16/14/14/9/15/11');

        // Re-roll and verify Undo restores the previous spread.
        tap('Roll again');
        expect(scores()).toBe('11/17/12/8/13/10');
        tap('Undo: Rolled 4d6 (drop lowest)');
        expect(scores()).toBe('16/14/14/9/15/11');
      });
    });
  });

  describe('switching rules version', () => {
    /** A draft with a kitted class, a background with picks, a spell and a kit row. */
    async function builtDraft() {
      withExtras();
      const view = renderDraft('equipment', (d) => {
        d.classes = [{ ref: { name: 'Blade', source: 'TST' }, levels: 1, hp: ['avg'] }];
        d.background = { name: 'Scholar', source: 'TST' };
        d.choices = { 'background:scholar|tst:skill:0': ['arcana', 'history'] };
        d.spellcasting = {
          'mage|tst': { known: [{ name: 'Guidance', source: 'TST' }], prepared: [] },
        };
      });
      tap('(B) Dagger, 5 gp');
      await view.goto('basics');
      return view;
    }

    it('asks first, naming only what goes, and Cancel keeps it all', async () => {
      await builtDraft();
      const before = saved();
      dialogs.askConfirm.mockResolvedValue(false);
      tap(/^Revised/);
      await waitFor(() => expect(dialogs.askConfirm).toHaveBeenCalledOnce());
      expect(dialogs.askConfirm.mock.calls[0]?.[0].detail).toBe(
        'Clears your class Blade, background Scholar, 2 picks, 1 spell and starting equipment, since they come from the other rules. Your name and ability scores stay.',
      );
      expect(saved()).toEqual(before);
    });

    it('clears spells, the kit and its rows too once confirmed', async () => {
      await builtDraft();
      dialogs.askConfirm.mockResolvedValue(true);
      tap(/^Revised/);
      await waitFor(() => expect(saved().rulesVersion).toBe('2024'));
      const after = saved();
      expect(after.classes).toEqual([]);
      expect(after.background).toBeUndefined();
      expect(after.choices).toEqual({});
      expect(after.spellcasting).toEqual({});
      expect(after.equipment).toEqual([]);
      expect(after.play.currency).toEqual({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });
      // The kit rows went too, so nothing is left to clear and switching back
      // does not ask.
      tap(/^Classic/);
      await waitFor(() => expect(saved().rulesVersion).toBe('2014'));
      expect(dialogs.askConfirm).toHaveBeenCalledOnce();
    });

    it('switches an empty draft without asking', () => {
      renderDraft('basics', () => undefined);
      tap(/^Revised/);
      expect(dialogs.askConfirm).not.toHaveBeenCalled();
      expect(saved().rulesVersion).toBe('2024');
    });
  });
});

// UX-001: entering the creator resumed a draft without a word, with nowhere to
// start over but the roster's blank sheet, and a corrupt draft was trusted.
describe('an unfinished draft', () => {
  /** Aria, a level 3 Warrior of the Testfolk, stored as the draft. */
  function seedAria(step?: 'abilities') {
    const doc = newCharacterDoc('hero-1', 'Aria', 't');
    doc.classes = [
      { ref: { name: 'Warrior', source: 'TST' }, levels: 3, hp: ['avg', 'avg', 'avg'] },
    ];
    doc.race = { name: 'Testfolk', source: 'TST' };
    writeDraft({ doc, bundleChoices: {}, slotPicks: {} }, step);
  }
  const continuing = () => screen.queryByText(/Continuing your unfinished character/);
  const nameInput = () =>
    screen.getByRole('textbox', { name: 'Character name' }) as HTMLInputElement;

  it('says it is continuing one entered afresh, and Start over can be undone', () => {
    seedAria();
    renderCreator(['/', '/create']);
    expect(continuing()?.textContent).toContain('Aria (Warrior 3, Testfolk)');
    // A line, not a gate: the step is right there to work on.
    expect(nameInput().value).toBe('Aria');

    fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
    expect(nameInput().value).toBe('');
    expect(saved().classes).toEqual([]);
    expect(continuing()).toBeNull();
    expect(screen.getByRole('status').textContent).toContain(
      'Started a new character · was Aria (Warrior 3, Testfolk)',
    );

    // The line held the Start over button; focus goes to the undo, not the body.
    const undoButton = screen.getByRole('button', { name: 'Undo: Started a new character' });
    expect(document.activeElement).toBe(undoButton);

    fireEvent.click(undoButton);
    expect(nameInput().value).toBe('Aria');
    expect(saved().classes[0]?.levels).toBe(3);
    expect(continuing()?.textContent).toContain('Aria (Warrior 3, Testfolk)');
  });

  it('does not say the character begun after Start over is being continued', () => {
    seedAria();
    renderCreator(['/', '/create']);
    fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
    fireEvent.change(nameInput(), { target: { value: 'Bram' } });
    expect(continuing()).toBeNull();
  });

  it('puts back the step to resume when Start over is undone', () => {
    seedAria('abilities');
    renderCreator(['/', '/create']);
    fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo: Started a new character' }));
    expect(readDraft()?.step).toBe('abilities');
  });

  it('goes back to Basics to start over', async () => {
    seedAria();
    const router = renderCreator(['/', '/create?step=abilities']);
    fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
    await waitFor(() => expect(router.state.location.search).toBe('?step=basics'));
    expect(nameInput().value).toBe('');
    // The step changed, but focus stays on the undo, not the new heading.
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Undo: Started a new character' }),
    );
  });

  it('says nothing for a blank draft, a step of this load, or the roster Resume', () => {
    seedAria();
    renderCreator(['/', '/create']);
    expect(continuing()).not.toBeNull();
    cleanup();

    renderCreator(['/', { pathname: '/create', search: '?step=class', state: wizardState(1) }]);
    expect(continuing()).toBeNull();
    cleanup();

    renderCreator(['/', { pathname: '/create', search: '?step=class', state: RESUME_STATE }]);
    expect(continuing()).toBeNull();
    cleanup();

    seedDoc(newCharacterDoc('hero-1', '', 't'));
    renderCreator(['/', '/create']);
    expect(continuing()).toBeNull();
    // Nor once a name goes in: this is the character just begun.
    fireEvent.change(nameInput(), { target: { value: 'Bram' } });
    expect(continuing()).toBeNull();
  });

  it('records the step to resume once the player moves, not the one it opened on', async () => {
    seedAria('abilities');
    const router = renderCreator(['/', '/create']);
    expect(readDraft()?.step).toBe('abilities');
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    await waitFor(() => expect(router.state.location.search).toBe('?step=class'));
    expect(readDraft()?.step).toBe('class');
  });

  it('starts fresh from a stored value that is not a character', () => {
    sessionStorage.setItem(LEGACY_DRAFT_KEY, JSON.stringify({ id: 'x', classes: 'x' }));
    renderCreator(['/', '/create']);
    expect(screen.getByRole('heading', { name: 'Basics' })).toBeTruthy();
    expect(nameInput().value).toBe('');
    expect(continuing()).toBeNull();
  });
});

// PWA-001: the class step's download was a bare `void`, so without the class
// files the step offered an empty list and the rejection went uncaught.
describe('the class step without its download', () => {
  it('says the device is offline above the list, with Retry', () => {
    // The shell's data banner is alerting the stopped download, as it does offline.
    dataStatusStore.setState({ phase: 'error', error: 'Failed to fetch' });
    registry.classPacks = { status: 'error', error: 'Failed to fetch', offline: true };
    renderCreator(['/', '/create?step=class']);
    expect(screen.queryByRole('alert')).toBeNull();
    const alert = panelOf("You're offline, so the class list can't be downloaded yet.");
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(registry.classRetry).toHaveBeenCalledOnce();
  });
});

describe('2014 starting gold alternative & Dragonborn species collapse', () => {
  it('offers Take starting gold instead of gear on Step 6, updates gp, and clears Review warning', async () => {
    const base = makeTestContext();
    const warrior = base.get('class', 'Warrior', 'TST') as Record<string, unknown>;
    const warlock2014 = {
      ...warrior,
      name: 'Warlock',
      source: 'PHB',
      startingEquipment: {
        goldAlternative: '{@dice 4d4} × 10 gp',
        defaultData: [{ a: ['Dagger|TST'], b: ['Longsword|TST'] }],
      },
    };
    registry.current = {
      get: (type: string, name: string, source?: string) =>
        type === 'class' && name.toLowerCase() === 'warlock'
          ? warlock2014
          : base.get(type as never, name, source),
      byType: (type: string) =>
        type === 'class' ? [warlock2014, ...base.byType('class')] : base.byType(type as never),
    };

    const doc = newCharacterDoc('gold-1', 'Vex', 't');
    doc.rulesVersion = '2014';
    doc.classes = [{ ref: { name: 'Warlock', source: 'PHB' }, levels: 1, hp: ['avg'] }];
    seedDoc(doc);

    renderCreator(['/', { pathname: '/create', search: '?step=equipment', state: wizardState(1) }]);

    const goldBtn = screen.getByRole('button', { name: /Take starting gold instead of gear/ });
    expect(goldBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(goldBtn);

    expect(goldBtn.getAttribute('aria-pressed')).toBe('true');
    expect(saved().equipment).toEqual([]);
    expect(saved().play.currency.gp).toBe(100);
    // Gear bundle rows are hidden while gold mode is selected.
    expect(screen.queryByRole('button', { name: /\(A\) Dagger/ })).toBeNull();

    // Rolling starting gold updates gp and reveals the "Use average" reset button.
    vi.spyOn(Math, 'random').mockReturnValue(0.75); // 4 × 4 × 10 = 160 gp
    fireEvent.click(screen.getByRole('button', { name: 'Roll 4d4 × 10 gp' }));
    expect(saved().play.currency.gp).toBe(160);
    fireEvent.click(screen.getByRole('button', { name: 'Use average (100 gp)' }));
    expect(saved().play.currency.gp).toBe(100);

    // Review recognizes starting gold as valid starting wealth (no "No starting equipment" issue).
    cleanup();
    renderCreator(['/', { pathname: '/create', search: '?step=review', state: wizardState(2) }]);
    expect(screen.queryByText('No starting equipment')).toBeNull();
    expect(screen.getByText('Starting gold: 100 gp')).toBeTruthy();

    // Switching back to gear bundles restores starting gear.
    cleanup();
    renderCreator(['/', { pathname: '/create', search: '?step=equipment', state: wizardState(1) }]);
    fireEvent.click(screen.getByRole('button', { name: 'Starting equipment bundles' }));
    expect(saved().equipment.map((i) => i.ref?.name)).toEqual(['dagger']);
    expect(saved().play.currency.gp).toBe(0);
  });

  it('collapses 2024 Dragonborn colour _versions into one Dragonborn card on Step 3', () => {
    const base = makeTestContext();
    const dragonborn = { name: 'Dragonborn', source: 'XPHB', edition: 'one' };
    const versions = ['Black', 'Blue', 'Red', 'White'].map((c) => ({
      name: `Dragonborn (${c})`,
      source: 'XPHB',
      edition: 'one',
      _versionOf: 'dragonborn|xphb',
    }));
    const races = [dragonborn, ...versions];
    registry.current = {
      get: (type: string, name: string, source?: string) =>
        type === 'race'
          ? races.find((r) => r.name.toLowerCase() === name.toLowerCase())
          : base.get(type as never, name, source),
      byType: (type: string) => (type === 'race' ? races : base.byType(type as never)),
    };

    const doc = newCharacterDoc('db-1', 'Kael', 't');
    doc.rulesVersion = '2024';
    seedDoc(doc);
    renderCreator(['/', { pathname: '/create', search: '?step=species', state: wizardState(1) }]);

    expect(screen.getByRole('button', { name: 'Dragonborn' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Dragonborn \(Black\)/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Dragonborn \(Red\)/ })).toBeNull();
  });

  it('lets the player adjust character sources inline and immediately filters wizard pickers', () => {
    const base = makeTestContext();
    const races = [
      { name: 'Human', source: 'PHB' },
      { name: 'Warforged', source: 'ERLW' },
    ];
    registry.current = {
      get: (type: string, name: string, source?: string) =>
        type === 'race'
          ? races.find((r) => r.name.toLowerCase() === name.toLowerCase())
          : base.get(type as never, name, source),
      byType: (type: string) => (type === 'race' ? races : base.byType(type as never)),
      sourceCounts: () =>
        new Map([
          ['PHB', 1],
          ['ERLW', 1],
        ]),
    };

    const doc = newCharacterDoc('src-1', 'Lyra', 't');
    doc.rulesVersion = '2014';
    seedDoc(doc);
    renderCreator(['/', { pathname: '/create', search: '?step=species', state: wizardState(1) }]);

    // Both books appear before narrowing sources.
    expect(screen.getByRole('button', { name: 'Human' })).toBeTruthy();
    expect(screen.getByText(/Sources:/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Change sources/ }));
    const dialog = screen.getByRole('dialog', { name: 'Character sources' });
    fireEvent.click(within(dialog).getByRole('button', { name: '2014 core only' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));

    // Draft updates allowedSources and keeps PHB while hiding ERLW.
    expect(saved().allowedSources).toContain('PHB');
    expect(saved().allowedSources).not.toContain('ERLW');
    expect(screen.getByText('3 books')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Human' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Warforged' })).toBeNull();
  });

  it('restores focus to Change sources when the Character sources sheet closes', async () => {
    const base = makeTestContext();
    registry.current = {
      get: (type: string, name: string, source?: string) => base.get(type as never, name, source),
      byType: (type: string) => base.byType(type as never),
      sourceCounts: () => new Map([['PHB', 1]]),
    };
    seedDoc(newCharacterDoc('src-focus', 'Lyra', 't'));
    renderCreator(['/', '/create']);

    const trigger = screen.getByRole('button', { name: /Change sources/ });
    fireEvent.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: 'Character sources' });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it('supports 2024 inline sources, warns if the core book is excluded, and lets one tap include it', async () => {
    const base = makeTestContext();
    const races = [
      { name: 'Human', source: 'XPHB', edition: 'one' },
      { name: 'Warforged', source: 'ERLW' },
      { name: 'Elf', source: 'PHB', edition: 'classic' },
    ];
    registry.current = {
      get: (type: string, name: string, source?: string) =>
        type === 'race'
          ? races.find((r) => r.name.toLowerCase() === name.toLowerCase())
          : base.get(type as never, name, source),
      byType: (type: string) => (type === 'race' ? races : base.byType(type as never)),
      sourceCounts: () =>
        new Map([
          ['XPHB', 1],
          ['PHB', 1],
          ['ERLW', 1],
        ]),
    };

    const doc = newCharacterDoc('src-2024', 'Lyra', 't');
    doc.rulesVersion = '2024';
    seedDoc(doc);
    renderCreator(['/', { pathname: '/create', search: '?step=species', state: wizardState(1) }]);

    fireEvent.click(screen.getByRole('button', { name: /Change sources/ }));
    const dialog = screen.getByRole('dialog', { name: 'Character sources' });
    fireEvent.click(within(dialog).getByRole('button', { name: '2024 core only' }));
    expect(saved().allowedSources).toEqual(['XDMG', 'XMM', 'XPHB']);

    // Switching to 2014 core only while on 2024 rules surfaces an inline warning.
    fireEvent.click(within(dialog).getByRole('button', { name: '2014 core only' }));
    expect(
      within(dialog).getByText(/Player's Handbook \(2024\) is not in its sources/),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // Header also surfaces the warning and a one-tap Include button.
    expect(
      screen.getByText(/Player's Handbook \(2024\) is outside this character’s sources/),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Human' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: "Include Player's Handbook (2024)" }));
    expect(saved().allowedSources).toContain('XPHB');
    expect(screen.getByRole('button', { name: 'Human' })).toBeTruthy();
    expect(screen.queryByText(/outside this character’s sources/)).toBeNull();
  });

  it('updates 2014 core only sources to 2024 core only when switching rules version so core pickers stay populated', async () => {
    const base = makeTestContext();
    const races = [
      { name: 'Human', source: 'XPHB', edition: 'one' },
      { name: 'Elf', source: 'PHB', edition: 'classic' },
    ];
    registry.current = {
      get: (type: string, name: string, source?: string) =>
        type === 'race'
          ? races.find((r) => r.name.toLowerCase() === name.toLowerCase())
          : base.get(type as never, name, source),
      byType: (type: string) => (type === 'race' ? races : base.byType(type as never)),
      sourceCounts: () =>
        new Map([
          ['PHB', 1],
          ['XPHB', 1],
        ]),
    };

    const doc = newCharacterDoc('src-switch', 'Lyra', 't');
    doc.rulesVersion = '2014';
    doc.allowedSources = ['DMG', 'MM', 'PHB'];
    seedDoc(doc);
    renderCreator(['/', '/create']);

    fireEvent.click(screen.getByRole('button', { name: /^Revised/ }));
    expect(saved().rulesVersion).toBe('2024');
    expect(saved().allowedSources).toEqual(['XDMG', 'XMM', 'XPHB']);
    expect(screen.getByText(/Character sources updated to 2024 core only/)).toBeTruthy();

    // Walking to Species shows 2024 core Human rather than an empty picker.
    fireEvent.click(screen.getByRole('button', { name: 'Next: Class' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Class' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Next: Species / Race' }));
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Species / Race' })).toBeTruthy(),
    );
    expect(screen.getByRole('button', { name: 'Human' })).toBeTruthy();
  });

  it('resets a custom source list excluding the target core book when switching rules version', () => {
    const doc = newCharacterDoc('src-custom-switch', 'Lyra', 't');
    doc.rulesVersion = '2014';
    doc.allowedSources = ['PHB', 'XGE'];
    seedDoc(doc);
    renderCreator(['/', '/create']);

    fireEvent.click(screen.getByRole('button', { name: /^Revised/ }));
    expect(saved().rulesVersion).toBe('2024');
    expect(saved().allowedSources).toEqual([]);
    expect(screen.getByText(/Character sources reset to all books/)).toBeTruthy();
  });

  it('keeps the out-of-sources cue visible on a collapsed PickedEntityCard after disabling its source', async () => {
    const base = makeTestContext();
    const races = [
      { name: 'Human', source: 'PHB' },
      { name: 'Warforged', source: 'ERLW' },
    ];
    registry.current = {
      get: (type: string, name: string, source?: string) =>
        type === 'race'
          ? races.find((r) => r.name.toLowerCase() === name.toLowerCase())
          : base.get(type as never, name, source),
      byType: (type: string) => (type === 'race' ? races : base.byType(type as never)),
      sourceCounts: () =>
        new Map([
          ['PHB', 1],
          ['ERLW', 1],
        ]),
    };

    const doc = newCharacterDoc('src-picked', 'Lyra', 't');
    doc.rulesVersion = '2014';
    doc.race = { name: 'Warforged', source: 'ERLW' };
    seedDoc(doc);
    renderCreator(['/', { pathname: '/create', search: '?step=species', state: wizardState(1) }]);

    // Picked card is collapsed and initially in-sources.
    expect(screen.getByRole('heading', { level: 2, name: 'Warforged' })).toBeTruthy();
    expect(screen.queryByText("Not in this character's sources")).toBeNull();

    // Restrict character sources to 2014 core only, then close the sheet.
    fireEvent.click(screen.getByRole('button', { name: /Change sources/ }));
    const dialog = screen.getByRole('dialog', { name: 'Character sources' });
    fireEvent.click(within(dialog).getByRole('button', { name: '2014 core only' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // Collapsed PickedEntityCard still signals that Warforged is outside sources.
    expect(screen.getByRole('heading', { level: 2, name: 'Warforged' })).toBeTruthy();
    expect(screen.getByText("Not in this character's sources")).toBeTruthy();
  });
});
