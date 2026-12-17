import { CircleAlert, CircleCheck, Info, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { NOTICE_MS, type Notice, useNotices } from '@/stores/notices';
import { snackbarDetailClass, snackbarProps } from './Snackbar';

// In the snackbar's own ink, like its text: the theme's hues fall under 3:1 on
// an inverted ground (WCAG 1.4.11), and the title says the rest.
const ICON: Record<Notice['tone'], LucideIcon> = {
  info: Info,
  good: CircleCheck,
  warn: CircleAlert,
};

/**
 * Where the notice sits: at its own height, or above the roll toast where the
 * toast is taller (its foot, plus `--roll-toast-h` and `--roll-toast-gap`,
 * which `ToastShell` publishes while it shows), and never so high that it
 * leaves the top of the screen. Each for a phone and a wide screen, with the
 * dice button on screen and without, as the toast's own foot is (FRAME).
 */
const NOTICE_BOTTOM =
  'bottom-[min(max(calc(10.5rem+env(safe-area-inset-bottom)),calc(76px+env(safe-area-inset-bottom)+var(--roll-toast-h,0px)+var(--roll-toast-gap,0px))),calc(100dvh-6rem))] lg:bottom-[min(max(10.5rem,calc(1.5rem+var(--roll-toast-h,0px)+var(--roll-toast-gap,0px))),calc(100dvh-6rem))] [:root:has([data-dice-dock])_&]:bottom-[min(max(calc(14.25rem+env(safe-area-inset-bottom)),calc(136px+env(safe-area-inset-bottom)+var(--roll-toast-h,0px)+var(--roll-toast-gap,0px))),calc(100dvh-6rem))] lg:[:root:has([data-dice-dock])_&]:bottom-[min(max(11.25rem,calc(5.25rem+var(--roll-toast-h,0px)+var(--roll-toast-gap,0px))),calc(100dvh-6rem))]';

/**
 * App-wide snackbar for one-shot notices (rest summaries, imports, …), in the
 * snackbar's inverted style (DS-001). Sits above the roll toast, however tall
 * the toast grows, so the two can coexist: a concentration save puts up both
 * at once, and the roll would otherwise cover whether concentration held.
 */
export function NoticeToast() {
  const seq = useNotices((s) => s.seq);
  const notice = useNotices((s) => s.notice);
  const [visible, setVisible] = useState<Notice | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    if (seq === 0 || notice === null) return;
    setVisible(notice);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setVisible(null), NOTICE_MS);
    return () => clearTimeout(timer.current);
  }, [seq, notice]);

  if (visible === null) return null;

  const Icon = ICON[visible.tone];
  const snackbar = snackbarProps(false);
  return (
    // A plain visual: `notify` says the notice through the announcer, since
    // an <output> that mounts with its text is announced unreliably.
    // `data-testid` is the toast's stable handle for tests: its element and
    // live-region attributes are free to change, the handle is not.
    <div
      data-testid="notice-toast"
      {...snackbar}
      className={`${snackbar.className} fixed inset-x-4 z-30 lg:right-6 lg:left-auto lg:w-80 ${NOTICE_BOTTOM}`}
    >
      <Icon size={18} aria-hidden="true" className="mt-0.5 shrink-0 self-start" />
      <div className="min-w-0">
        <div className="font-semibold">{visible.title}</div>
        {visible.detail !== undefined && (
          <div className={snackbarDetailClass}>{visible.detail}</div>
        )}
      </div>
    </div>
  );
}
