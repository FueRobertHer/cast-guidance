import { AlertTriangle, Brain } from 'lucide-react';
import { RAGE_NO_SPELLS } from '@/engine/curated/namedEffects';
import { type HpLimits, setConcentration } from '@/engine/effectLife';
import type { DerivedSheet } from '@/engine/types';
import type { DocUpdater } from '@/stores/characterSession';
import { Badge } from '@/ui/Badge';
import { Button } from '@/ui/Button';
import { Lift } from '@/ui/Lift';

/**
 * The `arcane` Brain a concentration spell carries (the Play tab mocks' mark,
 * the Concentration toggle's icon), on Spells and on Play alike. While the
 * character concentrates on it, it fills: a light Brain on an `arcane` square.
 */
export function ConcentrationMark({ on }: { on: boolean }) {
  return (
    <span
      title={on ? 'Concentrating on it' : 'Concentration'}
      className={`inline-flex size-4.5 shrink-0 items-center justify-center rounded-tick ${
        on ? 'bg-arcane text-surface' : 'text-arcane'
      }`}
    >
      <Brain size={14} aria-hidden="true" />
      <span className="sr-only">Concentration</span>
    </span>
  );
}

/** Ends the concentration a spell row started: its Cast, while it lasts. */
export function EndButton({
  name,
  update,
  hp,
}: {
  name: string;
  update: DocUpdater;
  /** Its own effects held by this concentration end with it. */
  hp: HpLimits;
}) {
  return (
    <Button
      variant="outline"
      size="sm"
      aria-label={`End concentration on ${name}`}
      className="-my-1"
      onClick={() =>
        update((d) => {
          setConcentration(d.play, undefined, hp);
        })
      }
    >
      End
    </Button>
  );
}

/**
 * Why spells are out, when the sheet says they are: Rage (spells and
 * concentration are out while it lasts), or armor worn without training under
 * the `armorTraining` table rule (`DerivedSheet.armorPenalty`). A warning,
 * never a lock, as the conditions' cues are: the table has the last word.
 */
export function noSpellsWhy(
  sheet: Pick<DerivedSheet, 'cues' | 'armorPenalty'>,
): string | undefined {
  if (sheet.cues.some((c) => c.text === RAGE_NO_SPELLS)) {
    return 'You cannot cast spells while raging';
  }
  if (sheet.armorPenalty !== undefined) {
    // The origin names the armor: "Untrained armor (Chain Mail)".
    const { origin } = sheet.armorPenalty;
    return `You cannot cast spells in ${origin.charAt(0).toLowerCase()}${origin.slice(1)}`;
  }
  return undefined;
}

/**
 * Over each spellcasting block while spells are out (the buffs canvas, Edges),
 * on Play and on the Spells tab, saying why. Nothing when they are not. A
 * warning, not a lock: Cast still works.
 */
export function NoSpellsCue({
  sheet,
  className = '',
}: {
  sheet: Pick<DerivedSheet, 'cues' | 'armorPenalty'>;
  className?: string;
}) {
  const why = noSpellsWhy(sheet);
  if (why === undefined) return null;
  return (
    <p className={`flex gap-1.5 text-caption text-guide ${className}`}>
      <AlertTriangle size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
      {why}
    </p>
  );
}

/**
 * A casting class's save DC in `arcane`, the colour of what spellcasting
 * spends, ringed when an effect in play raised it (Innate Sorcery's +1) or
 * lowered it (in red), and saying by what. `short` is a spell row's "DC 14";
 * the class's own reads "Save DC 14".
 */
export function SaveDcBadge({
  value,
  raisedBy,
  loweredBy = [],
  short = false,
}: {
  value: number;
  raisedBy: readonly string[];
  loweredBy?: readonly string[];
  short?: boolean;
}) {
  const up = raisedBy.length > 0;
  const down = !up && loweredBy.length > 0;
  return (
    <Lift on={up || down} down={down} className="rounded-chip">
      <Badge tone="arcane">
        {short ? (
          `DC ${value}`
        ) : (
          <>
            Save DC <strong>{value}</strong>
          </>
        )}
        {up && <span className="sr-only">, raised by {raisedBy.join(', ')}</span>}
        {down && <span className="sr-only">, lowered by {loweredBy.join(', ')}</span>}
      </Badge>
    </Lift>
  );
}
