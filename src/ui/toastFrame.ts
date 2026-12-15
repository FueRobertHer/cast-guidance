/**
 * Where the roll toast and its prompts float, shared by the batch toasts
 * (`BatchRollToast`), which load with the toast.
 */

/** Where every toast floats, whatever its edge. */
export const FRAME =
  'fixed inset-x-3 bottom-[calc(76px+env(safe-area-inset-bottom))] z-30 rounded-sheet bg-surface py-3 pr-4 pl-3 shadow-overlay ring-inset motion-safe:animate-toast-in lg:right-6 lg:bottom-6 lg:left-auto lg:w-80 [:root:has([data-dice-dock])_&]:bottom-[calc(136px+env(safe-area-inset-bottom))] lg:[:root:has([data-dice-dock])_&]:bottom-21';
/**
 * A prompt's tallest: the screen above its foot (FRAME's, the dice button's
 * too), less 0.75rem at the top, so its top row and Cancel stay on screen with
 * text at 200%. Taller, it scrolls inside.
 */
export const PROMPT_FITS =
  'max-h-[calc(100dvh-76px-env(safe-area-inset-bottom)-0.75rem)] overflow-y-auto lg:max-h-[calc(100dvh-2.25rem)] [:root:has([data-dice-dock])_&]:max-h-[calc(100dvh-136px-env(safe-area-inset-bottom)-0.75rem)] lg:[:root:has([data-dice-dock])_&]:max-h-[calc(100dvh-6rem)]';
