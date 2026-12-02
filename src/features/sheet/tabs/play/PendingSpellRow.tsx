import type { RulesVersion } from '@/data5e/rulesVersion';
import { SpellInfoSheet } from '@/features/sheet/SpellInfoSheet';
import { NAME, ROW, ROW_NAME, RULES } from './styles';

/**
 * A spell whose file has not arrived. Its level decides what casting it spends,
 * and guessing that spent a slot on a cantrip, so until the file is here the row
 * offers no way to cast it. The name still opens the rules sheet, which says what
 * became of the file and can ask again. The slot pips above still work.
 */
export function PendingSpellRow({
  name,
  source,
  version,
  subtitle,
  className,
}: {
  name: string;
  source: string;
  version: RulesVersion;
  subtitle: string;
  className: string;
}) {
  return (
    <div className={`${className} ${ROW}`}>
      <div className={ROW_NAME}>
        <span aria-hidden="true" className="w-6 shrink-0 text-caption text-ink-muted">
          …
        </span>
        <SpellInfoSheet
          name={name}
          source={source}
          version={version}
          subtitle={subtitle}
          trigger={
            <button
              type="button"
              className={`min-h-6 min-w-0 flex-1 text-left ${NAME} ${RULES} text-ink-muted underline-offset-2`}
            >
              {name}
            </button>
          }
        />
      </div>
    </div>
  );
}
