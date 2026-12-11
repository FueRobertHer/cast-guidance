import { useContentScope } from '@/stores/contentScope';
import { ALL_GAME_DATA_NOTE, SRD_ATTRIBUTIONS } from './attribution';

/**
 * The free rules' credit, in Settings' About: both SRD statements whatever
 * the device shows, and while all game data is on (a choice made, or one an
 * upgraded device has yet to answer), the line saying the rest is not under
 * their license. The addresses stay text, as the statements give them, and
 * may break anywhere so a narrow screen does not scroll sideways.
 */
export function ContentAttribution() {
  const allGameData = useContentScope()?.scope === 'full';
  return (
    <div className="flex flex-col gap-2 text-caption text-ink-muted wrap-anywhere">
      {SRD_ATTRIBUTIONS.map((statement) => (
        <p key={statement}>{statement}</p>
      ))}
      {allGameData && <p>{ALL_GAME_DATA_NOTE}</p>}
    </div>
  );
}
