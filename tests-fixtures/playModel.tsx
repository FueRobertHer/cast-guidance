/**
 * A Play card drawn on its own, from the model the Play tab builds
 * (`buildPlayModel`), for a test that needs one card and not the whole tab.
 *
 * A test gives the doc and the sheet, and whatever else it needs (the
 * registry, the entities, an `update` that keeps what it writes). The rest is
 * as a tab just opened has it: nothing armed to ignore, no homebrew
 * condition, no HP sheet open, and the spell files settled. `adjust` changes
 * the model before it is drawn, for a case the data cannot make.
 */
import { type RenderResult, render } from '@testing-library/react';
import type { ReactElement } from 'react';
import {
  buildPlayModel,
  type PlayDeps,
  type PlayModel,
} from '@/features/sheet/tabs/play/playModel';
import { PlayContext } from '@/features/sheet/tabs/play/usePlay';

/** The cues' "Ignore once" with nothing armed, as a tab just opened has it. */
const IGNORE_NOTHING: PlayDeps['ignore'] = {
  armed: () => false,
  toggle: () => undefined,
  take: () => false,
};

/** No entities, as before the registry has loaded. */
const NO_ENTITIES: PlayDeps['entities'] = { get: () => undefined, byType: () => [] };

export function renderWithPlay(
  ui: ReactElement,
  deps: Pick<PlayDeps, 'doc' | 'sheet'> & Partial<PlayDeps>,
  adjust: (model: PlayModel) => PlayModel = (model) => model,
): RenderResult {
  const model = buildPlayModel({
    update: () => undefined,
    registry: null,
    entities: NO_ENTITIES,
    spellsSettling: false,
    ignore: IGNORE_NOTHING,
    conditionEntry: () => undefined,
    hpSheetFrom: { current: null },
    hpNumber: { current: null },
    setHpSheet: () => undefined,
    playNow: { current: null },
    owedAfterSheet: { current: null },
    owedSoon: { current: null },
    ...deps,
  });
  return render(<PlayContext value={adjust(model)}>{ui}</PlayContext>);
}
