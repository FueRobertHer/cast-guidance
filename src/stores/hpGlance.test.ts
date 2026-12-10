// @vitest-environment jsdom
// The HP button's store: what the Play tab publishes, and the watch that says
// whether the HP card is out of view under the sticky header.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearHpGlance, hpGlanceStore, watchHpCard } from './hpGlance';

/** An IntersectionObserver that records how it was made and lets a test call it back. */
class FakeObserver {
  static made: FakeObserver[] = [];
  observed: Element[] = [];
  disconnected = false;
  readonly callback: IntersectionObserverCallback;
  readonly options: IntersectionObserverInit;
  constructor(callback: IntersectionObserverCallback, options: IntersectionObserverInit = {}) {
    this.callback = callback;
    this.options = options;
    FakeObserver.made.push(this);
  }
  observe(el: Element) {
    this.observed.push(el);
  }
  disconnect() {
    this.disconnected = true;
  }
  /** Says whether any of the card is in view, as the browser would. */
  report(inView: boolean) {
    this.callback(
      [{ isIntersecting: inView } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver,
    );
  }
}

const latest = () => FakeObserver.made.at(-1) as FakeObserver;
/** MutationObserver calls back in a microtask. */
const settle = () => new Promise((done) => setTimeout(done, 0));

afterEach(() => {
  vi.unstubAllGlobals();
  FakeObserver.made = [];
  document.documentElement.style.removeProperty('--sheet-header-h');
  clearHpGlance();
});

describe('the HP glance store', () => {
  it('starts empty, and clears back to empty', () => {
    expect(hpGlanceStore.getState()).toEqual({ hp: null, offscreen: false, open: null });
    hpGlanceStore.setState({ hp: { current: 3, max: 9, temp: 0 }, offscreen: true, open: vi.fn() });
    clearHpGlance();
    expect(hpGlanceStore.getState()).toEqual({ hp: null, offscreen: false, open: null });
  });
});

describe('watchHpCard', () => {
  it('does nothing where there is no IntersectionObserver, so the button never shows', () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    const stop = watchHpCard(document.createElement('section'));
    expect(hpGlanceStore.getState().offscreen).toBe(false);
    stop();
    expect(hpGlanceStore.getState().offscreen).toBe(false);
  });

  it('watches the card below the header, and says when none of it is in view', () => {
    vi.stubGlobal('IntersectionObserver', FakeObserver);
    document.documentElement.style.setProperty('--sheet-header-h', '68px');
    const card = document.createElement('section');
    const stop = watchHpCard(card);
    expect(FakeObserver.made).toHaveLength(1);
    expect(latest().observed).toEqual([card]);
    // The header's foot is the top of what counts as in view.
    expect(latest().options.rootMargin).toBe('-68px 0px 0px 0px');

    latest().report(false);
    expect(hpGlanceStore.getState().offscreen).toBe(true);
    latest().report(true);
    expect(hpGlanceStore.getState().offscreen).toBe(false);
    latest().report(false);

    // Stopping disconnects it and takes the button away.
    stop();
    expect(latest().disconnected).toBe(true);
    expect(hpGlanceStore.getState().offscreen).toBe(false);
  });

  it('watches again from a new foot as the header changes height, and only then', async () => {
    vi.stubGlobal('IntersectionObserver', FakeObserver);
    document.documentElement.style.setProperty('--sheet-header-h', '68px');
    const stop = watchHpCard(document.createElement('section'));
    const first = latest();

    document.documentElement.style.setProperty('--sheet-header-h', '112px');
    await settle();
    expect(first.disconnected).toBe(true);
    expect(FakeObserver.made).toHaveLength(2);
    expect(latest().options.rootMargin).toBe('-112px 0px 0px 0px');

    // Another inline style on the root, with the same height: no new watch.
    document.documentElement.style.setProperty('--some-other-bar-h', '10px');
    await settle();
    expect(FakeObserver.made).toHaveLength(2);
    document.documentElement.style.removeProperty('--some-other-bar-h');

    // A window resize reads the height again too.
    document.documentElement.style.setProperty('--sheet-header-h', '56px');
    window.dispatchEvent(new Event('resize'));
    expect(latest().options.rootMargin).toBe('-56px 0px 0px 0px');
    stop();
  });

  it('counts from the top of the window where the header does not stick', () => {
    vi.stubGlobal('IntersectionObserver', FakeObserver);
    const stop = watchHpCard(document.createElement('section'));
    expect(latest().options.rootMargin).toBe('-0px 0px 0px 0px');
    stop();
  });
});
