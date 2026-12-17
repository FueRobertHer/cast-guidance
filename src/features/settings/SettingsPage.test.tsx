// @vitest-environment jsdom
// The data section makes two claims a user acts on: which version is installed
// and whether the compendium is complete. Both can fail, and a failure that
// only reaches the console leaves the page asserting something untrue.
import { existsSync } from 'node:fs';
import path from 'node:path';
import {
  act,
  cleanup,
  fireEvent,
  render as renderInto,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

const loader = vi.hoisted(() => ({
  dismissRollbackNotice: vi.fn(() => Promise.resolve()),
  downloadAllPacks: vi.fn(() => Promise.resolve()),
  retryDataLayer: vi.fn(),
  getActiveTag: vi.fn(() => 'v2.32.0'),
  listAvailableTags: vi.fn(() => Promise.resolve(['v2.33.0', 'v2.32.0'])),
  updateToTag: vi.fn(() => Promise.resolve()),
  verifyFullOffline: vi.fn(() => Promise.resolve({ cached: 31, total: 48 })),
}));

vi.mock('@/data5e/loader', () => ({
  ...loader,
  CompendiumNotDownloadedError: class extends Error {},
}));
// Never read here, so Settings' rules row stays Loading (see "rows into the Workshop").
vi.mock('@/data5e/registry', () => ({
  invalidateRegistry: vi.fn(),
  getRegistry: () => new Promise(() => undefined),
}));
vi.mock('@/db/dataCacheRepo', () => ({
  dataCacheRepo: { totalBytes: () => Promise.resolve(0) },
}));
vi.mock('@/db/reset', () => ({ resetAppData: vi.fn() }));
vi.mock('@/ui/dialogs', () => ({ askConfirm: () => Promise.resolve(true) }));
// The books row counts the books; the page does not need the registry for it.
vi.mock('./SourcesSection', () => ({
  useBooksShown: () => ({ shown: 3, total: 3 }),
  booksShownWords: () => 'All 3 sources show',
}));
// House rules read rule packs from the registry; with none, every rule is as written.
vi.mock('@/data5e/hooks', () => ({ useRegistry: () => null }));

import { flushLanded, noteFileLanded } from '@/data5e/landing';
import { QUOTA_GUIDANCE } from '@/lib/storageErrors';
import { getAnnouncerState, resetAnnouncer } from '@/stores/announcer';
import { dataStatusStore } from '@/stores/dataStatus';
import { OFFLINE_ANNOUNCED_KEY } from '@/stores/offlineReady';
import { onboardingStore } from '@/stores/onboarding';
import { swStatusStore } from '@/stores/swStatus';
import { DataBanner } from '@/ui/DataBanner';
import { listenForAnnouncements } from '../../../tests-fixtures/announcements';
import { quotaExceeded } from '../../../tests-fixtures/idbFaults';
import {
  ABOUT_LINKS,
  ANALYTICS_ON_TEXT,
  OFFLINE_DOWNLOADED_TEXT,
  PHASE_WORDS,
  SETTINGS_SECTIONS,
  Component as SettingsPage,
  sizeText,
  updateStatusText,
} from './SettingsPage';

/** The page links into the Workshop, so it renders under a router. */
const render = (ui: ReactElement) => renderInto(ui, { wrapper: MemoryRouter });

/** The failure line under the control that failed, a plain visual now. */
const failureLine = async (text: RegExp) => {
  const line = (await screen.findByText(text)).closest('div');
  if (line === null) throw new Error(`no line for ${text}`);
  return line;
};

/** Walk the version picker as a user does, up to the install attempt. */
async function installVersion(tag: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Check for data updates' }));
  const select = await screen.findByLabelText('Switch version');
  fireEvent.change(select, { target: { value: tag } });
}

afterEach(() => {
  cleanup();
  for (const fn of Object.values(loader)) fn.mockClear();
  loader.updateToTag.mockResolvedValue(undefined);
  loader.downloadAllPacks.mockResolvedValue(undefined);
  loader.verifyFullOffline.mockResolvedValue({ cached: 31, total: 48 });
  dataStatusStore.setState({
    rolledBackFrom: undefined,
    phase: 'idle',
    error: undefined,
    failedTag: undefined,
  });
  resetAnnouncer();
});

describe('SettingsPage data section', () => {
  it('offers to retry the install that failed, without asking again', async () => {
    loader.updateToTag.mockRejectedValueOnce(new Error('HTTP 500'));
    render(<SettingsPage />);
    await installVersion('v2.33.0');

    const failure = await failureLine(/Update failed/);
    expect(failure.textContent).toContain('HTTP 500');
    // The old version is still the one in use, and the page says so.
    expect(failure.textContent).toContain('current version is untouched');

    fireEvent.click(screen.getByRole('button', { name: 'Retry install' }));
    await waitFor(() => expect(loader.updateToTag).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText(/Update failed/)).toBeNull());
    expect(screen.getByText(/Now on v2\.33\.0/)).toBeTruthy();
  });

  it('gives the incomplete offline compendium a control that completes it', async () => {
    render(<SettingsPage />);
    expect(await screen.findByText('31/48 files')).toBeTruthy();

    loader.verifyFullOffline.mockResolvedValue({ cached: 48, total: 48 });
    fireEvent.click(await screen.findByRole('button', { name: 'Make available offline' }));

    await waitFor(() => expect(loader.downloadAllPacks).toHaveBeenCalledOnce());
    // Once every file is cached the claim is true, so the control retires.
    await waitFor(() => expect(screen.queryByText('31/48 files')).toBeNull());
    expect(screen.getByText('Ready')).toBeTruthy();
  });

  it('counts the compendium again when the background download finishes', async () => {
    // Opened mid-drain: the count on mount is a snapshot of a moving target.
    dataStatusStore.setState({ phase: 'working' });
    render(<SettingsPage />);
    expect(await screen.findByText('31/48 files')).toBeTruthy();

    loader.verifyFullOffline.mockResolvedValue({ cached: 48, total: 48 });
    act(() => dataStatusStore.getState().setPhase('done'));
    expect(await screen.findByText('Ready')).toBeTruthy();
  });

  it('counts the compendium again as downloaded files land', async () => {
    dataStatusStore.setState({ phase: 'working' });
    render(<SettingsPage />);
    expect(await screen.findByText('31/48 files')).toBeTruthy();

    loader.verifyFullOffline.mockResolvedValue({ cached: 40, total: 48 });
    act(() => {
      noteFileLanded();
      flushLanded();
    });
    expect(await screen.findByText('40/48 files')).toBeTruthy();
  });

  it('keeps the newest count when an older one resolves after it', async () => {
    let finishFirst: (v: { cached: number; total: number }) => void = () => undefined;
    loader.verifyFullOffline.mockReturnValueOnce(
      new Promise((resolve) => {
        finishFirst = resolve;
      }),
    );
    dataStatusStore.setState({ phase: 'working' });
    render(<SettingsPage />);

    loader.verifyFullOffline.mockResolvedValue({ cached: 48, total: 48 });
    act(() => dataStatusStore.getState().setPhase('done'));
    expect(await screen.findByText('Ready')).toBeTruthy();

    // The mount's count, taken before the drain finished, arrives last.
    await act(async () => finishFirst({ cached: 13, total: 48 }));
    expect(screen.getByText('Ready')).toBeTruthy();
    expect(screen.queryByText('13/48 files')).toBeNull();
  });

  it('says the offline inventory could not be read, and still offers the download', async () => {
    // "…" forever with no error and no control is the dead end this replaces.
    loader.verifyFullOffline.mockRejectedValue(new Error('offline'));
    render(<SettingsPage />);

    expect(await screen.findByText('could not be read')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Make available offline' })).toBeTruthy();
  });

  it('announces a failure to list versions as a failure', async () => {
    loader.listAvailableTags.mockRejectedValueOnce(new Error('rate limited'));
    render(<SettingsPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Check for data updates' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Could not list versions');
    // Nothing to retry an install of, so the only affordance is the check again.
    expect(screen.queryByRole('button', { name: 'Retry install' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Check for data updates' })).toBeTruthy();
  });

  it('reports a failed download and turns the same control into a retry', async () => {
    loader.downloadAllPacks.mockRejectedValueOnce(new Error('offline'));
    render(<SettingsPage />);

    fireEvent.click(await screen.findByRole('button', { name: 'Make available offline' }));

    expect((await failureLine(/Download failed/)).textContent).toContain('offline');
    fireEvent.click(screen.getByRole('button', { name: 'Retry download' }));
    await waitFor(() => expect(loader.downloadAllPacks).toHaveBeenCalledTimes(2));
  });

  // Both failures are shown as text, so a full device is told what to do
  // rather than "The quota has been exceeded." (TEST-002).
  it('words a failed install on a full device as guidance', async () => {
    loader.updateToTag.mockRejectedValueOnce(quotaExceeded());
    render(<SettingsPage />);
    await installVersion('v2.33.0');

    const alert = await failureLine(/Update failed/);
    expect(alert.textContent).toContain(QUOTA_GUIDANCE);
    expect(alert.textContent).not.toContain('quota has been exceeded');
  });

  it('words a failed download on a full device as guidance', async () => {
    loader.downloadAllPacks.mockRejectedValueOnce(quotaExceeded());
    render(<SettingsPage />);

    fireEvent.click(await screen.findByRole('button', { name: 'Make available offline' }));

    const alert = await failureLine(/Download failed/);
    expect(alert.textContent).toContain(QUOTA_GUIDANCE);
    expect(alert.textContent).not.toContain('quota has been exceeded');
  });

  it('says when the installed version is one the app went back to', () => {
    // The banner can be dismissed; the version line is where someone looking
    // for why their update is gone will look next.
    dataStatusStore.setState({ rolledBackFrom: 'v2.33.0' });
    render(<SettingsPage />);
    expect(screen.getByText(/went back from v2\.33\.0, which could not start/)).toBeTruthy();
  });
});

describe('SettingsPage data wording', () => {
  // Catches: "4.4 MB of 10244.4 MB", where the reader does the division.
  it('writes a size in MB, and in GB from 1 GB up', () => {
    const MB = 1024 * 1024;
    expect(sizeText(undefined)).toBe('?');
    expect(sizeText(4.4 * MB)).toBe('4.4 MB');
    expect(sizeText(1023.9 * MB)).toBe('1023.9 MB');
    expect(sizeText(1023.96 * MB)).toBe('1.0 GB');
    expect(sizeText(1024 * MB)).toBe('1.0 GB');
    expect(sizeText(10244.4 * MB)).toBe('10.0 GB');
  });

  it('says up to date when the newest version is the installed one', () => {
    expect(updateStatusText(['v2.32.0', 'v2.31.0'], 'v2.32.0')).toBe(
      'Up to date: v2.32.0 is the newest version this app can use.',
    );
    expect(updateStatusText(['v2.33.0', 'v2.32.0'], 'v2.32.0')).toBe(
      'v2.33.0 is available. You have v2.32.0.',
    );
    // Like the boot check, it does not offer the release this device went back from.
    expect(updateStatusText(['v2.33.0', 'v2.32.0'], 'v2.32.0', 'v2.33.0')).toBe(
      'Up to date: v2.32.0 is the newest version this app can use. v2.33.0 could not start on this device.',
    );
    expect(updateStatusText(['v2.34.0', 'v2.33.0', 'v2.32.0'], 'v2.32.0', 'v2.33.0')).toBe(
      'v2.34.0 is available. You have v2.32.0.',
    );
  });

  // Catches: the check turning into a version list that never says whether
  // anything newer exists, with the pressed button gone and nothing said.
  it('answers the update check on screen and to a screen reader', async () => {
    loader.listAvailableTags.mockResolvedValueOnce(['v2.32.0', 'v2.31.0']);
    render(<SettingsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Check for data updates' }));
    const text = 'Up to date: v2.32.0 is the newest version this app can use.';
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.getByLabelText('Switch version')).toBeTruthy();
    await waitFor(() => expect(getAnnouncerState().messages.map((m) => m.text)).toContain(text));
  });

  it('says a newer version is there when one is', async () => {
    render(<SettingsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Check for data updates' }));
    expect(await screen.findByText('v2.33.0 is available. You have v2.32.0.')).toBeTruthy();
  });

  // Catches: Storage details pointing at "Make available offline" once the
  // compendium is whole, when that button is no longer on the page.
  it('points at the offline button only while the button is there', async () => {
    render(<SettingsPage />);
    expect(await screen.findByRole('button', { name: 'Make available offline' })).toBeTruthy();
    expect(screen.getByText(/Use “Make available offline” above/)).toBeTruthy();
    cleanup();

    loader.verifyFullOffline.mockResolvedValue({ cached: 48, total: 48 });
    render(<SettingsPage />);
    expect(await screen.findByText('Ready')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Make available offline' })).toBeNull();
    expect(screen.queryByText(/Make available offline/)).toBeNull();
    expect(screen.getByText(/already cached for offline use/)).toBeTruthy();
  });
});

// A11Y-002: a failure here also reaches the shell's DataBanner, whose alert
// says it. Two alerts for one failure were read back to back, so the page's own
// lines are visual, and an outcome nothing else says goes through the announcer.
describe('SettingsPage data announcements', () => {
  /** The page as the shell shows it, with the banner beside it. */
  const renderInShell = () =>
    render(
      <>
        <DataBanner />
        <SettingsPage />
      </>,
    );

  it('alerts a failed download once, through the banner', async () => {
    // The loader records the failure where the banner reads it, then rejects.
    loader.downloadAllPacks.mockImplementationOnce(() => {
      dataStatusStore.getState().setPhase('error', 'offline');
      return Promise.reject(new Error('offline'));
    });
    renderInShell();
    const download = await screen.findByRole('button', { name: 'Make available offline' });
    const listener = listenForAnnouncements();
    fireEvent.click(download);
    await screen.findByText(/Download failed/);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Retry download' })).toBeTruthy(),
    );
    listener.stop();

    expect(listener.heard).toHaveLength(1);
    expect(listener.heard[0]).toContain('Game data download failed: offline');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('alerts a failed install once, through the banner', async () => {
    loader.updateToTag.mockImplementationOnce(() => {
      const status = dataStatusStore.getState();
      status.setPhase('error', 'HTTP 500');
      status.setFailedTag('v2.33.0');
      return Promise.reject(new Error('HTTP 500'));
    });
    renderInShell();
    await installVersion('v2.33.0');
    await screen.findByText(/Update failed/);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('alert').textContent).toContain('Update to v2.33.0 failed');
  });

  it('decides a failure line is not an alert once, and a banner Retry does not change that', async () => {
    // The line stays on screen through a Retry from the banner. Read from the
    // live phase, it became an alert the moment the retry moved the phase
    // on, and stayed one after the retry worked.
    loader.updateToTag.mockImplementationOnce(() => {
      const status = dataStatusStore.getState();
      status.setPhase('error', 'HTTP 500');
      status.setFailedTag('v2.33.0');
      return Promise.reject(new Error('HTTP 500'));
    });
    let finish: () => void = () => undefined;
    loader.updateToTag.mockImplementationOnce(() => {
      dataStatusStore.getState().beginRun();
      return new Promise<void>((resolve) => {
        finish = () => {
          dataStatusStore.getState().setPhase('done');
          resolve();
        };
      });
    });
    renderInShell();
    await installVersion('v2.33.0');
    const line = (await screen.findByText(/^Update failed: HTTP 500/)).parentElement;
    const roles: Array<string | null> = [line?.getAttribute('role') ?? null];

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(loader.updateToTag).toHaveBeenCalledTimes(2));
    roles.push(line?.getAttribute('role') ?? null);
    await act(async () => finish());
    roles.push(line?.getAttribute('role') ?? null);

    expect(roles).toEqual([null, null, null]);
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
  });

  it('decides a download failure line is not an alert once, through a banner Retry', async () => {
    loader.downloadAllPacks.mockImplementationOnce(() => {
      dataStatusStore.getState().setPhase('error', 'offline');
      return Promise.reject(new Error('offline'));
    });
    // The banner's Retry re-arms the background queue.
    loader.retryDataLayer.mockImplementationOnce(() => {
      dataStatusStore.getState().beginRun();
    });
    renderInShell();
    fireEvent.click(await screen.findByRole('button', { name: 'Make available offline' }));
    const line = await screen.findByText(/^Download failed: offline/);
    expect(line.getAttribute('role')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(loader.retryDataLayer).toHaveBeenCalledOnce());
    act(() => dataStatusStore.getState().setPhase('done'));
    expect(screen.getByText(/^Download failed: offline/).getAttribute('role')).toBeNull();
  });

  it('keeps a failed version check an alert, since nothing else reports it', async () => {
    loader.listAvailableTags.mockRejectedValueOnce(new Error('rate limited'));
    renderInShell();
    fireEvent.click(screen.getByRole('button', { name: 'Check for data updates' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Could not list versions');
  });

  it('says once that a requested download finished, on a device past its offline notice', async () => {
    localStorage.setItem(OFFLINE_ANNOUNCED_KEY, 'earlier');
    loader.verifyFullOffline.mockResolvedValueOnce({ cached: 31, total: 48 });
    render(<SettingsPage />);
    loader.verifyFullOffline.mockResolvedValue({ cached: 48, total: 48 });
    fireEvent.click(await screen.findByRole('button', { name: 'Make available offline' }));
    await screen.findByText('Ready');
    expect(getAnnouncerState().messages.map((m) => m.text)).toEqual([OFFLINE_DOWNLOADED_TEXT]);
    localStorage.removeItem(OFFLINE_ANNOUNCED_KEY);
  });

  it('leaves the news to the one-time offline notice when that is still to come', async () => {
    // Finishing the download is what fires "Ready to use offline"; saying
    // "Game data downloaded" as well would be two lines for one event.
    localStorage.removeItem(OFFLINE_ANNOUNCED_KEY);
    loader.verifyFullOffline.mockResolvedValueOnce({ cached: 31, total: 48 });
    render(<SettingsPage />);
    loader.verifyFullOffline.mockResolvedValue({ cached: 48, total: 48 });
    fireEvent.click(await screen.findByRole('button', { name: 'Make available offline' }));
    await screen.findByText('Ready');
    expect(getAnnouncerState().emitted).toBe(0);
  });

  it('marks the download control busy while it runs, described by the queue count', async () => {
    let finish: () => void = () => undefined;
    loader.downloadAllPacks.mockImplementationOnce(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    render(<SettingsPage />);
    const button = await screen.findByRole('button', { name: 'Make available offline' });
    expect(button.getAttribute('aria-busy')).toBe('false');
    const queue = document.getElementById(button.getAttribute('aria-describedby') ?? '');
    expect(queue?.previousElementSibling?.textContent).toBe('Download');
    fireEvent.click(button);
    expect(screen.getByRole('button', { name: 'Downloading…' }).getAttribute('aria-busy')).toBe(
      'true',
    );
    await act(async () => finish());
  });

  it('keeps a failed install an alert when the banner is not showing it', async () => {
    // Rejected with nothing recorded where the banner reads, as a failure
    // outside the loader's own catch would be.
    loader.updateToTag.mockRejectedValueOnce(new Error('HTTP 500'));
    renderInShell();
    await installVersion('v2.33.0');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Update failed: HTTP 500');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('keeps a failed download an alert when the banner is not showing it', async () => {
    loader.downloadAllPacks.mockRejectedValueOnce(new Error('offline'));
    renderInShell();
    fireEvent.click(await screen.findByRole('button', { name: 'Make available offline' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Download failed: offline');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('says once that an install finished', async () => {
    render(<SettingsPage />);
    await installVersion('v2.33.0');
    await screen.findByText(/Now on v2\.33\.0/);
    // The check's own answer first (it is said since the button goes away),
    // then the install, once.
    expect(getAnnouncerState().messages.map((m) => m.text)).toEqual([
      'v2.33.0 is available. You have v2.32.0.',
      'Now on v2.33.0. Characters re-derive automatically.',
    ]);
  });
});

describe('SettingsPage data and privacy', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    onboardingStore.setState({ dismissed: false });
    Reflect.deleteProperty(navigator, 'storage');
  });

  // Catches: privacy copy that claims more than the build does (top 4). The
  // claim is about the user's data, and analytics is named only when on.
  it('says nothing is sent, and names analytics only in a build that has it', () => {
    vi.stubEnv('VITE_ANALYTICS', '');
    render(<SettingsPage />);
    expect(screen.getByText(/None of it is sent to a server/)).toBeTruthy();
    expect(screen.queryByText(ANALYTICS_ON_TEXT)).toBeNull();
    cleanup();
    vi.stubEnv('VITE_ANALYTICS', 'vercel');
    render(<SettingsPage />);
    expect(screen.getByText(ANALYTICS_ON_TEXT)).toBeTruthy();
  });

  it('brings the getting-started guide back and says where it went', () => {
    // UX-002: reopened in place, with no navigation and no focus jump.
    onboardingStore.setState({ dismissed: true });
    render(<SettingsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Show the getting-started guide' }));
    expect(onboardingStore.getState().dismissed).toBe(false);
    expect(screen.getByText('Shown on the Characters page.')).toBeTruthy();
  });

  it('shows whether storage is persistent and asks from a click', async () => {
    const persist = vi.fn(() => Promise.resolve(true));
    Object.defineProperty(navigator, 'storage', {
      value: { persisted: () => Promise.resolve(false), persist },
      configurable: true,
    });
    render(<SettingsPage />);
    expect(await screen.findByText('Not protected yet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ask the browser to keep my data' }));
    expect(await screen.findByText('Protected')).toBeTruthy();
    expect(persist).toHaveBeenCalledOnce();
  });

  it('keeps the longer storage explanations behind Storage details', () => {
    render(<SettingsPage />);
    const summary = screen.getByText('Storage details');
    const details = summary.closest('details');
    if (details === null) throw new Error('no Storage details disclosure');
    // Closed unless the roster's checklist sent someone here.
    expect(details.open).toBe(false);
    expect(details.id).toBe('storage-details');
    // What the roster's getting-started card used to say at length.
    for (const text of [
      'when storage runs low or when you clear browsing data',
      'Your browser may ask to allow persistent storage.',
      'open its ⋯ menu on Characters and choose Export',
      'Safari can clear a site’s data after about a week without a visit.',
      'The Home Screen app has its own storage, so Export from Safari and Import there.',
    ]) {
      expect(details.textContent).toContain(text);
    }
    expect(document.activeElement).toBe(document.body);
  });

  it('opens Storage details and moves focus to it when linked there', () => {
    window.history.replaceState(null, '', '/settings#storage-details');
    try {
      render(<SettingsPage />);
      const summary = screen.getByText('Storage details');
      expect(summary.closest('details')?.open).toBe(true);
      expect(document.activeElement).toBe(summary);
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });

  it('opens Storage details on a jump to it with the page already open', () => {
    render(<SettingsPage />);
    const summary = screen.getByText('Storage details');
    expect(summary.closest('details')?.open).toBe(false);
    try {
      // Back or Forward to it, or the address bar: the page stays mounted.
      act(() => {
        window.history.replaceState(null, '', '/settings#storage-details');
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
      expect(summary.closest('details')?.open).toBe(true);
      expect(document.activeElement).toBe(summary);
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });

  it('keeps focus on the ask while it runs, then moves it to the answer', async () => {
    Object.defineProperty(navigator, 'storage', {
      value: { persisted: () => Promise.resolve(false), persist: () => Promise.resolve(false) },
      configurable: true,
    });
    render(<SettingsPage />);
    const ask = await screen.findByRole('button', { name: 'Ask the browser to keep my data' });
    ask.focus();
    fireEvent.click(ask);
    expect(ask.getAttribute('aria-disabled')).toBe('true');
    expect(ask.hasAttribute('disabled')).toBe(false);
    const status = await screen.findByText('Not protected');
    await waitFor(() => expect(document.activeElement).toBe(status));
  });

  it('offers full-device backup and restore under Your data & privacy', () => {
    render(<SettingsPage />);
    const section = screen.getByRole('heading', { name: 'Your data & privacy' }).closest('section');
    if (section === null) throw new Error('no Your data & privacy section');
    const exportBtn = screen.getByRole('button', { name: 'Export full backup' });
    const restoreBtn = screen.getByRole('button', { name: 'Restore from backup' });
    expect(section.contains(exportBtn)).toBe(true);
    expect(section.contains(restoreBtn)).toBe(true);
  });

  it('offers the Quick roll switch under Rules & content', () => {
    render(<SettingsPage />);
    const section = screen.getByRole('heading', { name: 'Rules & content' }).closest('section');
    if (section === null) throw new Error('no Rules & content section');
    const toggle = screen.getByRole('switch', { name: 'Quick roll' });
    expect(section.contains(toggle)).toBe(true);
  });

  it('offers Auto-dismiss roll results right below the multi-attack switch', () => {
    render(<SettingsPage />);
    const section = screen.getByRole('heading', { name: 'Rules & content' }).closest('section');
    if (section === null) throw new Error('no Rules & content section');
    const multi = screen.getByRole('switch', { name: 'Roll multi-attacks all at once' });
    const dismiss = screen.getByRole('switch', { name: 'Auto-dismiss roll results' });
    expect(section.contains(dismiss)).toBe(true);
    const switches = Array.from(section.querySelectorAll('[role="switch"]'));
    expect(switches.indexOf(dismiss)).toBe(switches.indexOf(multi) + 1);
  });
});

describe('SettingsPage rows into the Workshop', () => {
  it('opens the Rules page and The books, saying Loading for the rules until packs are read', () => {
    // The registry is never read here (`getRegistry` never settles), so an
    // every-character pack could still set a rule: no value is claimed yet.
    render(<SettingsPage />);
    const rules = screen.getByRole('link', { name: /^Table rules and rule packs/ });
    expect(rules.getAttribute('href')).toBe('/workshop/rules');
    expect(rules.textContent).toContain('Loading…');
    expect(rules.textContent).not.toContain('Every rule as written');
    const books = screen.getByRole('link', { name: /^The books/ });
    expect(books.getAttribute('href')).toBe('/workshop/collection/books');
    expect(books.textContent).toContain('All 3 sources show');
  });
});

describe('SettingsPage about', () => {
  it('states the license and links the license, notices and content notice on GitHub', () => {
    render(<SettingsPage />);
    const about = screen.getByRole('heading', { name: 'Help & about' }).closest('section');
    if (!about) throw new Error('no Help & about section');
    expect(about.textContent).toContain('Cast Guidance is open source under the MIT License.');
    const links = Array.from(about.querySelectorAll('a'), (a) => ({
      name: a.textContent,
      href: a.getAttribute('href'),
      target: a.getAttribute('target'),
      rel: a.getAttribute('rel'),
    }));
    const blob = 'https://github.com/FueRobertHer/cast-guidance/blob/main';
    const opens = { target: '_blank', rel: 'noreferrer noopener' };
    // Said after each name, since each link opens a new tab.
    const tab = ' (opens in a new tab)';
    expect(links).toEqual([
      { name: `License${tab}`, href: `${blob}/LICENSE`, ...opens },
      { name: `Third-party notices${tab}`, href: `${blob}/THIRD_PARTY_NOTICES.md`, ...opens },
      { name: `Content notice${tab}`, href: `${blob}/docs/content-notice.md`, ...opens },
    ]);
    expect(screen.getByRole('link', { name: `License${tab}` })).toBeTruthy();
  });

  // Catches: a link that 404s on GitHub because its file was renamed or never added.
  it('links only files that exist in the repository', () => {
    const root = path.resolve(import.meta.dirname, '../../..');
    for (const link of ABOUT_LINKS) {
      expect(existsSync(path.join(root, link.path)), link.path).toBe(true);
    }
  });
});

describe('SettingsPage appearance', () => {
  it("draws itself in a built-in theme while one of the player's own is in use", async () => {
    const theme = await import('@/lib/theme');
    const saved = theme.saveTheme({
      castGuidanceTheme: 1,
      name: 'Unreadable',
      base: 'light',
      tokens: { bg: '#777777', ink: '#787878' },
    }).theme;
    theme.setThemeChoice(theme.customChoice(saved.id));
    render(<SettingsPage />);
    const section = screen
      .getByRole('heading', { level: 2, name: 'Appearance' })
      .closest('section');
    expect(section?.getAttribute('data-theme')).toBe('light');
    theme.setThemeChoice('dark');
    await waitFor(() => expect(section?.hasAttribute('data-theme')).toBe(false));
    localStorage.clear();
  });
});

describe('SettingsPage layout', () => {
  // Catches: a contents link to a section that moved, was renamed or lost its
  // anchor, and a section left out of the list.
  it('lists every section under On this page, in page order, each landing on its own heading', () => {
    render(<SettingsPage />);
    const labels = SETTINGS_SECTIONS.map((s) => s.label);
    const nav = screen.getByRole('navigation', { name: 'On this page' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((a) => a.textContent)).toEqual(labels);
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(labels);
    for (const link of links) {
      const target = document.getElementById((link.getAttribute('href') ?? '').slice(1));
      expect(target?.tagName, link.textContent ?? '').toBe('SECTION');
      expect(target?.querySelector('h2')?.textContent).toBe(link.textContent);
    }
  });

  it('keeps Reset last, with the one destructive control', () => {
    render(<SettingsPage />);
    const last = screen.getAllByRole('heading', { level: 2 }).at(-1)?.closest('section');
    expect(last?.querySelector('h2')?.textContent).toBe('Reset');
    expect(
      within(last as HTMLElement).getByRole('button', { name: 'Reset app data' }),
    ).toBeTruthy();
  });

  it('says where the download is in words rather than the queue’s code names', () => {
    dataStatusStore.setState({ phase: 'working' });
    render(<SettingsPage />);
    const label = screen.getByText('Download', { selector: 'dt' });
    expect(label.nextElementSibling?.textContent).toBe(PHASE_WORDS.working);
    expect(Object.values(PHASE_WORDS)).toEqual([
      'Not started',
      'In progress',
      'Complete',
      'Failed',
    ]);
  });

  it('keeps the measured sizes in Storage details', () => {
    render(<SettingsPage />);
    const details = screen.getByText('Storage details').closest('details');
    if (details === null) throw new Error('no Storage details disclosure');
    const terms = Array.from(details.querySelectorAll('dt'), (dt) => dt.textContent);
    expect(terms).toEqual(['Game data', 'Browser storage used']);
  });

  it('shows Offline app status separately from Offline compendium across readiness states', async () => {
    const stubSw = (value: unknown) =>
      Object.defineProperty(navigator, 'serviceWorker', { value, configurable: true });
    const offlineAppValue = () =>
      screen.getByText('Offline app', { selector: 'dt' }).nextElementSibling?.textContent;

    try {
      // 1. Ready (controlled + active worker + full compendium)
      vi.stubEnv('DEV', false);
      stubSw({ controller: {}, getRegistration: () => Promise.resolve({ active: {} }) });
      swStatusStore.setState({ state: 'ready' });
      loader.verifyFullOffline.mockResolvedValue({ cached: 48, total: 48 });
      dataStatusStore.setState({ phase: 'done' });
      render(<SettingsPage />);
      const compendium = screen.getByText('Offline compendium', { selector: 'dt' });
      await waitFor(() => expect(compendium.nextElementSibling?.textContent).toBe('Ready'));
      expect(offlineAppValue()).toBe('Ready to open offline');
      cleanup();

      // 2. Ready after reload (active worker, tab not yet controlled)
      stubSw({ controller: null, getRegistration: () => Promise.resolve({ active: {} }) });
      swStatusStore.setState({ state: 'ready' });
      dataStatusStore.setState({ phase: 'done' });
      render(<SettingsPage />);
      expect(offlineAppValue()).toBe('Ready after reload');
      cleanup();

      // 3. Pending shell + complete compendium -> Installing offline app…
      stubSw({ controller: null, getRegistration: () => Promise.resolve(undefined) });
      swStatusStore.setState({ state: 'pending' });
      dataStatusStore.setState({ phase: 'done' });
      render(<SettingsPage />);
      await waitFor(() => expect(offlineAppValue()).toBe('Installing offline app…'));
      cleanup();

      // 4. Stopped download -> Download stopped
      stubSw({ controller: {}, getRegistration: () => Promise.resolve({ active: {} }) });
      swStatusStore.setState({ state: 'ready' });
      dataStatusStore.setState({ phase: 'error', error: 'offline', failedTag: undefined });
      render(<SettingsPage />);
      expect(offlineAppValue()).toBe('Download stopped');
      cleanup();

      // 5. Unsupported in dev build
      vi.stubEnv('DEV', true);
      Reflect.deleteProperty(navigator, 'serviceWorker');
      swStatusStore.setState({ state: 'pending' });
      dataStatusStore.setState({ phase: 'done' });
      render(<SettingsPage />);
      expect(offlineAppValue()).toBe('Unavailable in dev build (needs a connection to open)');
      cleanup();

      // 6. Unsupported in non-dev browser without serviceWorker
      vi.stubEnv('DEV', false);
      Reflect.deleteProperty(navigator, 'serviceWorker');
      swStatusStore.setState({ state: 'pending' });
      dataStatusStore.setState({ phase: 'done' });
      render(<SettingsPage />);
      expect(offlineAppValue()).toBe('Unavailable in this browser (needs a connection to open)');
    } finally {
      vi.unstubAllEnvs();
      swStatusStore.setState({ state: 'pending' });
      Reflect.deleteProperty(navigator, 'serviceWorker');
    }
  });
});
