import { Brain, Star } from 'lucide-react';
import { setConcentration } from '@/engine/effectLife';
import type { CharacterDoc, PlayState } from '@/engine/types';
import { RollEffectCue } from '@/features/sheet/RollEffectCue';
import type { DocUpdater } from '@/stores/characterSession';
import { effectLines, noteLines, type useIgnoreOnce } from '@/ui/d20Tests';
import { askText } from '@/ui/dialogs';
import type { InForce } from './inForce';
import { TOGGLE, TOGGLE_OFF } from './styles';

/** The Inspiration and Concentration toggles, and the concentration saves cue. */
export function InspirationConcentration({
  doc,
  play,
  update,
  ignore,
  hpNow,
  concentrationEffects,
  concentrationRiders,
}: {
  doc: CharacterDoc;
  play: PlayState;
  update: DocUpdater;
  ignore: ReturnType<typeof useIgnoreOnce>;
} & Pick<InForce, 'hpNow' | 'concentrationEffects' | 'concentrationRiders'>) {
  return (
    <section className="flex flex-wrap gap-2">
      <button
        type="button"
        aria-pressed={play.inspiration}
        onClick={() => update((d) => void (d.play.inspiration = !d.play.inspiration))}
        className={`${TOGGLE} ${play.inspiration ? 'bg-guide-soft text-guide' : TOGGLE_OFF}`}
        title={
          doc.rulesVersion === '2024'
            ? 'Heroic Inspiration: spend it to reroll a die you just rolled'
            : 'Inspiration: spend it for advantage on an attack, save or check'
        }
      >
        {/* Filled while held: a change of shape as well as colour. */}
        <Star size={16} fill={play.inspiration ? 'currentColor' : 'none'} className="shrink-0" />
        <span className="truncate">Inspiration</span>
        <span aria-hidden="true" className={play.inspiration ? 'font-bold' : 'font-normal'}>
          {play.inspiration ? 'On' : 'Off'}
        </span>
      </button>
      <button
        type="button"
        aria-pressed={play.concentratingOn !== undefined}
        onClick={async () => {
          if (play.concentratingOn !== undefined) {
            update((d) => void setConcentration(d.play, undefined, hpNow));
            return;
          }
          const label = await askText({
            title: 'Concentrating on…',
            placeholder: 'For example, Bless',
          });
          if (label !== null && label.trim() !== '') {
            update((d) => void setConcentration(d.play, { label: label.trim() }, hpNow));
          }
        }}
        // Sized by its content, so a spell's whole name shows, on a line of
        // its own where it does not fit beside Inspiration.
        className={`${TOGGLE} ${
          play.concentratingOn !== undefined ? 'bg-arcane-soft py-1 text-arcane' : TOGGLE_OFF
        }`}
        title="Concentration: tap to set or clear"
      >
        <Brain size={16} className="shrink-0" />
        {play.concentratingOn !== undefined ? (
          // On, the spell's name takes the place of the word On (DS-001
          // ToggleChip). The name to hear says the same in a sentence.
          <span className="min-w-0 wrap-anywhere">
            <span aria-hidden="true">Concentrating:</span>{' '}
            <span className="sr-only">Concentrating on</span>{' '}
            <span className="font-bold">{play.concentratingOn.label}</span>
          </span>
        ) : (
          <>
            <span className="truncate">Concentration</span>
            <span aria-hidden="true" className="font-normal">
              Off
            </span>
          </>
        )}
      </button>
      {play.concentratingOn !== undefined && (
        <div className="basis-full">
          <RollEffectCue
            heading="Concentration saves"
            lines={effectLines(concentrationEffects, concentrationRiders.advantage)}
            notes={noteLines(concentrationEffects)}
            rolls="concentration save"
            ignored={ignore.armed('concentration')}
            onIgnore={() => ignore.toggle('concentration')}
          />
        </div>
      )}
    </section>
  );
}
