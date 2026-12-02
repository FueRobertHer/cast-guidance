import type { DerivedSheet } from '@/engine/types';
import { RollEffectCue } from '@/features/sheet/RollEffectCue';
import { effectLines, noteLines, type useIgnoreOnce } from '@/ui/d20Tests';
import type { InForce } from './inForce';
import { CUE_TONE, HELP } from './styles';

/** Under the core tiles, what conditions and effects in play say about them. */
export function TileCues({
  sheet,
  ignore,
  initiativeEffects,
  against,
}: {
  sheet: DerivedSheet;
  ignore: ReturnType<typeof useIgnoreOnce>;
} & Pick<InForce, 'initiativeEffects' | 'against'>) {
  return (
    <section className="-mt-2 flex flex-col gap-1">
      {/* What the effects in play say with nothing to work out: a help, a
              ward, a cost, a fact. Each names what says it. */}
      {sheet.cues.length > 0 && (
        <ul aria-label="From effects in play" className="flex flex-col gap-0.5 px-1">
          {sheet.cues.map((cue) => {
            const { Icon, className } = CUE_TONE[cue.tone];
            return (
              <li
                key={`${cue.origin}:${cue.text}`}
                className={`flex gap-1.5 text-caption ${className}`}
              >
                <Icon size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
                <span>
                  {cue.text}: {cue.origin}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <RollEffectCue
        heading="Initiative"
        lines={effectLines(initiativeEffects)}
        notes={noteLines(initiativeEffects)}
        rolls="initiative roll"
        ignored={ignore.armed('initiative')}
        onIgnore={() => ignore.toggle('initiative')}
      />
      {against.length > 0 && (
        <ul aria-label="Attacks against you" className={`flex flex-col ${HELP}`}>
          {against.map((line) => (
            <li key={line.text}>
              {line.text}: {line.sources.join(', ')}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
