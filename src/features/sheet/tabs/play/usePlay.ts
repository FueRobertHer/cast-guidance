import { createContext, useContext, useRef } from 'react';
import type { CharacterDoc, DerivedSheet } from '@/engine/types';
import { useConditionEntry } from '@/features/sheet/useConditionEntry';
import { useIgnoreOnce } from '@/ui/d20Tests';
import type { OwedLater, OwedSoon, PlayNow } from './hpActions';
import { buildPlayModel, type PlayDeps, type PlayModel } from './playModel';

/** The Play model, from the tab down to its cards (`usePlay`). */
export const PlayContext = createContext<PlayModel | null>(null);

/** The Play model a card draws from: the tab's, or a test's (`renderWithPlay`). */
export function usePlay(): PlayModel {
  const model = useContext(PlayContext);
  if (model === null) throw new Error('A Play card is drawn outside the Play tab (no PlayContext)');
  return model;
}

/**
 * What the tab builds its model from: the sheet's outlet (its doc and sheet
 * null until the sheet has derived), the spell files, and the HP sheet the
 * tab draws. The rest the model keeps itself (`usePlayModel`).
 */
type PlaySource = Omit<
  PlayDeps,
  'doc' | 'sheet' | 'ignore' | 'conditionEntry' | 'playNow' | 'owedAfterSheet' | 'owedSoon'
> & { doc: CharacterDoc | null; sheet: DerivedSheet | null };

/**
 * The Play model for this render, null until the sheet has derived. It keeps
 * what the factories need from React between renders: the cues' "Ignore
 * once", the condition entries, and the concentration save a hit owes.
 */
export function usePlayModel(source: PlaySource): PlayModel | null {
  const { doc, sheet } = source;
  // The cues' "Ignore once", for as long as the tab is open.
  const ignore = useIgnoreOnce(JSON.stringify(doc?.play.conditions ?? []));
  const conditionEntry = useConditionEntry(source.registry, doc?.rulesVersion ?? '2024');
  // A concentration save lands after the render that asked for it: what it
  // settles against is the newest render's. One the HP sheet's hit owes waits
  // for the sheet to go.
  const playNow = useRef<PlayNow | null>(null);
  const owedAfterSheet = useRef<OwedLater | null>(null);
  const owedSoon = useRef<OwedSoon | null>(null);
  if (sheet === null || doc === null) return null;
  const model = buildPlayModel({
    ...source,
    doc,
    sheet,
    ignore,
    conditionEntry,
    playNow,
    owedAfterSheet,
    owedSoon,
  });
  const { hpNow, concentrationAsk } = model.force;
  playNow.current = {
    charId: doc.id,
    play: doc.play,
    hp: hpNow,
    ask: concentrationAsk,
    hpDelta: model.hp.hpDelta,
  };
  return model;
}
