import type { ReactNode } from 'react';
import { focusSheetOnTouch, Sheet } from './sheet';

/**
 * The frame every dialog in `dialogs.tsx` is drawn in: a modal bottom sheet
 * named by its title, with focus moved to its first control when it opens.
 * Shared so a dialog with content of its own (the import previews) is the
 * same dialog as the ask* ones, not a lookalike. Focus return stays with the
 * caller: DialogHost keeps the first opener across a chain of dialogs, which a
 * one-off dialog does not need.
 *
 * A module of its own, apart from `dialogs.tsx`, so the drawer library under
 * it stays out of the entry chunk: DialogHost, in the app's shell, loads it
 * only once the page is up (ARCH-16).
 *
 * The sheet keeps to the screen however much it holds: under the title, what
 * is in it scrolls (`Sheet.Body`), so a long list, or text at 200% on a small
 * phone, never pushes the top of it off the screen.
 */
export function DialogFrame({
  title,
  onDismiss,
  searches = false,
  scrollsItself = false,
  closeButton = false,
  children,
}: {
  title: ReactNode;
  onDismiss: () => void;
  /**
   * Its first control is a search box over a long list, which scrolls under
   * it (so the content scrolls itself, as below), and on a touch screen the
   * sheet takes focus itself rather than pop the keyboard (A11Y-003).
   */
  searches?: boolean;
  /**
   * What is in it brings its own scrolling part, between parts that stay in
   * view (the import previews' actions): it is laid out in the sheet as it
   * is, rather than scrolling as a whole.
   */
  scrollsItself?: boolean;
  /**
   * A visible Close at the top right (review item 6: a desktop showed a sheet
   * with no way out but Escape). The ask* sheets have it, but a confirm,
   * whose Cancel is that.
   */
  closeButton?: boolean;
  children: ReactNode;
}) {
  return (
    <Sheet.Root
      open
      // Sheet.Root moves focus to the first control as it opens: Cancel, the
      // first option, or the input.
      onOpenChange={(o) => {
        if (!o) onDismiss();
      }}
    >
      <Sheet.Portal>
        <Sheet.Scrim />
        <Sheet.Panel
          className="flex max-h-[85dvh] flex-col overflow-hidden"
          {...(searches ? { onOpenAutoFocus: focusSheetOnTouch } : {})}
        >
          <Sheet.Heading close={closeButton}>{title}</Sheet.Heading>
          {searches || scrollsItself ? (
            children
          ) : (
            // One body per title: a sheet that turns into the next one (Move
            // into Moved, one ask into another) starts it from the top, not
            // scrolled as far down as the last one was.
            <Sheet.Body key={typeof title === 'string' ? title : undefined}>{children}</Sheet.Body>
          )}
          {closeButton && <Sheet.CloseButton />}
        </Sheet.Panel>
      </Sheet.Portal>
    </Sheet.Root>
  );
}
