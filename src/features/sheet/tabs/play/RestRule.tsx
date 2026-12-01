import type { TableRuleChoices, TableRuleId } from '@/engine/castGuidance';
import { choiceTitle } from '@/features/settings/RuleSheet';

/** What a long rest does, said before it is taken, under the table's HP on a long rest rule. */
export function longRestDetail(hp: TableRuleChoices['hpOnLongRest']): string {
  const back =
    hp === 'all'
      ? 'Full HP'
      : hp === 'half'
        ? 'Half your maximum HP back'
        : 'No HP back (spend hit dice to heal)';
  return `${back}, all spell slots and resources restored; regain half your hit dice.`;
}
/** No effects to end. */
export const NONE: ReadonlySet<string> = new Set();

/**
 * One table rule a rest follows, as a chip on the rest card (the Rules board,
 * C): the rule's value in words, opening its sheet.
 */
export function RestRule({
  id,
  value,
  onOpen,
}: {
  id: 'restLength' | 'hpOnLongRest';
  value: string;
  onOpen: (id: TableRuleId) => void;
}) {
  const words =
    id === 'restLength'
      ? choiceTitle(id, value as TableRuleChoices['restLength'])
      : `Long rest HP: ${choiceTitle(id, value as TableRuleChoices['hpOnLongRest']).replace(/^./, (c) => c.toLowerCase())}`;
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={() => onOpen(id)}
      className="inline-flex min-h-tap items-center gap-1 rounded-pill bg-surface-raised px-3 text-label text-ink hover:bg-surface-hover"
    >
      {words}
      <span className="text-ink-muted">· Change</span>
    </button>
  );
}
