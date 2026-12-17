import { afterEach } from 'vitest';
import { resetArming, setArmingMs } from '@/ui/toastFrame';

// Vitest setup file (vite.config.ts `test.setupFiles`), run in every test file.
// jsdom 31 brought three browser features the tests were written without; this
// file keeps the environment they expect. It does nothing under `node`.
if (typeof window !== 'undefined') {
  // jsdom 31 computes styles through a full cascade, so it now sees the
  // animations vaul injects for its drawers. Radix Presence then keeps a
  // closing sheet mounted until `animationend`, which jsdom never fires, so
  // every sheet stays open after it closes. Turning animations and transitions
  // off gives the computed `animation-name: none` that jsdom 29 reported, and
  // a sheet unmounts as soon as it closes. E2E still runs the real animations.
  const style = document.createElement('style');
  style.dataset.testSetup = 'no-animations';
  style.textContent =
    '*, *::before, *::after { animation: none !important; transition: none !important; }';
  document.head.append(style);

  // jsdom 31 added `matchMedia`, answering for its 1024px window. The tests
  // take a missing one to mean a phone (useMediaQuery, prefersReducedMotion),
  // and those that need an answer stub it themselves (`window.matchMedia ??=`),
  // so it is taken away again here.
  Object.defineProperty(window, 'matchMedia', {
    value: undefined,
    writable: true,
    configurable: true,
  });

  // jsdom 31 matches `:focus-visible`, but it has no input modality, so it
  // matches whatever has focus, a click's included. The app takes that as a
  // roll made from the keyboard (RollToast `keyboardFocus`). As in jsdom 29,
  // where the selector threw, it never matches here; a test of the keyboard
  // path stubs it for the focused element (RollToast.rerolls.test.tsx).
  const matches = Element.prototype.matches;
  Element.prototype.matches = function (this: Element, selectors: string) {
    return selectors === ':focus-visible' ? false : matches.call(this, selectors);
  } as typeof matches;
}

// The roll toast's forward button ignores a tap within 300ms of the step
// before it (`usePrimaryArming`). Tests click as fast as code runs, so the
// window is off here; a test of the guard sets it back (toastFrame.test.ts),
// and it is put back to off after every test so that one never leaks.
setArmingMs(0);
afterEach(() => {
  setArmingMs(0);
  resetArming();
});
