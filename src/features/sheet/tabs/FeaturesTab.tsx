import { ChevronRight, Lightbulb, Plus, Search, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useOutletContext } from 'react-router';
import { EntriesView } from '@/data5e/entries/renderEntries';
import { spellTitle } from '@/engine/effects/additionalSpells';
import { flattenEntries } from '@/engine/effects/proseScan';
import type { CampaignLogEntry, CampaignLogKind, CharacterBio, FeatureCard } from '@/engine/types';
import { Badge } from '@/ui/Badge';
import { Button } from '@/ui/Button';
import { Chip } from '@/ui/Chip';
import { askConfirm } from '@/ui/dialogs';
import { FilterChips } from '@/ui/FilterChips';
import { listClass } from '@/ui/surfaces';
import { fieldClass } from '@/ui/TextField';
import type { BuildFrom } from '../SheetLayout';
import { SpellInfoSheet } from '../SpellInfoSheet';
import { distinctGrants } from '../spellData';
import type { CharacterSheetState } from '../useCharacterSheet';

const BIO_FIELDS: ReadonlyArray<{
  key: keyof CharacterBio;
  label: string;
  placeholder: string;
  rows: number;
}> = [
  {
    key: 'appearance',
    label: 'Appearance',
    placeholder: 'Age, height, eyes, scars, distinctive gear…',
    rows: 2,
  },
  {
    key: 'personality',
    label: 'Personality traits',
    placeholder: 'Habits, outlook, mannerisms…',
    rows: 2,
  },
  {
    key: 'ideals',
    label: 'Ideals',
    placeholder: 'Principles or beliefs that guide you…',
    rows: 2,
  },
  {
    key: 'bonds',
    label: 'Bonds',
    placeholder: 'People, places, or oaths you care about…',
    rows: 2,
  },
  {
    key: 'flaws',
    label: 'Flaws',
    placeholder: 'Weaknesses, fears, or vices…',
    rows: 2,
  },
  {
    key: 'backstory',
    label: 'Backstory',
    placeholder: 'Where you came from and how you began adventuring…',
    rows: 4,
  },
];

const LOG_KINDS: ReadonlyArray<{ value: CampaignLogKind; label: string }> = [
  { value: 'session', label: 'Session' },
  { value: 'npc', label: 'NPC' },
  { value: 'quest', label: 'Quest' },
  { value: 'location', label: 'Location' },
];

const LOG_LABEL: Record<CampaignLogKind, string> = {
  session: 'Session',
  npc: 'NPC',
  quest: 'Quest',
  location: 'Location',
};

const TEXTAREA_CLASS =
  'w-full rounded-control bg-surface-raised px-4 py-3 text-input text-ink ring ring-edge ring-inset transition-shadow duration-120 placeholder:text-ink-faint hover:ring-line-strong';

function shortDate(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  return new Date(ts).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function readCampaignLog(raw: unknown): CampaignLogEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: CampaignLogEntry[] = [];
  for (const item of raw) {
    if (item === null || typeof item !== 'object') continue;
    const e = item as Record<string, unknown>;
    if (
      typeof e.id !== 'string' ||
      e.id === '' ||
      typeof e.title !== 'string' ||
      typeof e.kind !== 'string' ||
      !Object.hasOwn(LOG_LABEL, e.kind)
    ) {
      continue;
    }
    out.push({
      id: e.id,
      kind: e.kind as CampaignLogKind,
      title: e.title,
      ...(typeof e.body === 'string' && e.body !== '' ? { body: e.body } : {}),
      createdAt: typeof e.createdAt === 'string' ? e.createdAt : '',
    });
  }
  return out;
}

const GROUPS: Array<{ types: Array<FeatureCard['origin']['type']>; title: string }> = [
  { types: ['class', 'subclass'], title: 'Class features' },
  { types: ['race'], title: 'Species / race traits' },
  { types: ['background'], title: 'Background' },
  { types: ['feat'], title: 'Feats' },
  { types: ['item', 'custom', 'curated'], title: 'Other' },
];

/** A section heading inside a screen, as Settings has them. */
const H2 = 'px-1 text-heading';

function FeatureDetails({ f, open }: { f: FeatureCard; open: boolean }) {
  // A subclass's own feature shares its name, and then only the level is said.
  const origin = [
    ...(f.origin.label !== '' && f.origin.label !== f.name ? [f.origin.label] : []),
    ...(f.level !== undefined ? [`level ${String(f.level)}`] : []),
  ].join(' · ');
  return (
    <details
      className="cg-card group rounded-card bg-surface shadow-card ring ring-line ring-inset"
      open={open}
    >
      <summary className="flex min-h-tap cursor-pointer list-none items-baseline gap-2 px-4 py-3 text-body-strong">
        <ChevronRight
          size={16}
          aria-hidden="true"
          className="shrink-0 self-center text-ink-muted transition-transform duration-200 group-open:rotate-90"
        />
        {/* Name and origin wrap as two pieces, so with large text the origin
            drops to its own line instead of pushing past the card. */}
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <span className="min-w-0">{f.name}</span>
          {origin !== '' && (
            <span className="min-w-0 font-normal text-caption text-ink-muted">{origin}</span>
          )}
        </span>
      </summary>
      {/* `wrap-anywhere`: rules text can hold one long unbroken token (a
          raw tag), which at large text would push past the card. */}
      <div className="px-4 pb-4 text-body wrap-anywhere">
        <EntriesView entries={f.entries} />
      </div>
    </details>
  );
}

export function Component() {
  const { sheet, doc, update } = useOutletContext<CharacterSheetState>();
  const [filter, setFilter] = useState('');
  const [logKind, setLogKind] = useState<CampaignLogKind>('session');
  const [logTitle, setLogTitle] = useState('');
  const [logBody, setLogBody] = useState('');
  const [logFilter, setLogFilter] = useState<'all' | CampaignLogKind>('all');
  const logTitleInputRef = useRef<HTMLInputElement>(null);
  const deleteButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const pendingDeleteFocus = useRef<string | null>(null);
  const [deleteFocusSeq, setDeleteFocusSeq] = useState(0);

  useEffect(() => {
    if (deleteFocusSeq === 0) return;
    const target = pendingDeleteFocus.current;
    if (target === null) return;
    pendingDeleteFocus.current = null;
    const btn = target === '__title__' ? undefined : deleteButtonRefs.current.get(target);
    if (btn?.isConnected === true) btn.focus();
    else logTitleInputRef.current?.focus();
  }, [deleteFocusSeq]);

  if (sheet === null || doc === null) return <p className="text-body text-ink-muted">Deriving…</p>;

  const rawBio =
    doc.bio !== null && typeof doc.bio === 'object'
      ? (doc.bio as Partial<Record<keyof CharacterBio, unknown>>)
      : undefined;
  const bioValue = (key: keyof CharacterBio): string => {
    const value = rawBio?.[key];
    return typeof value === 'string' ? value : '';
  };
  const bioFilled = BIO_FIELDS.filter(({ key }) => bioValue(key).trim() !== '').length;
  const setBioField = (key: keyof CharacterBio, value: string) => {
    update((d) => {
      const prev =
        d.bio !== null && typeof d.bio === 'object'
          ? (d.bio as Partial<Record<keyof CharacterBio, unknown>>)
          : undefined;
      const next: CharacterBio = {};
      for (const field of BIO_FIELDS) {
        const candidate = field.key === key ? value : prev?.[field.key];
        if (typeof candidate === 'string' && candidate.trim() !== '') {
          next[field.key] = candidate;
        }
      }
      if (Object.keys(next).length === 0) delete d.bio;
      else d.bio = next;
    });
  };

  const logEntries = readCampaignLog(doc.campaignLog);
  const filteredLog =
    logFilter === 'all' ? logEntries : logEntries.filter((entry) => entry.kind === logFilter);
  const addLogEntry = () => {
    const title = logTitle.trim();
    if (title === '') return;
    const body = logBody.trim();
    const entry: CampaignLogEntry = {
      id: crypto.randomUUID(),
      kind: logKind,
      title,
      ...(body !== '' ? { body } : {}),
      createdAt: new Date().toISOString(),
    };
    update((d) => {
      d.campaignLog = [entry, ...readCampaignLog(d.campaignLog)];
    });
    if (logFilter !== 'all' && logFilter !== logKind) setLogFilter('all');
    setLogTitle('');
    setLogBody('');
  };
  const removeLogEntry = async (entry: CampaignLogEntry, indexInFiltered: number) => {
    const ok = await askConfirm({
      title: `Delete "${entry.title}"?`,
      detail: 'This removes the entry from your campaign log.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    const nextTargetId =
      filteredLog[indexInFiltered + 1]?.id ?? filteredLog[indexInFiltered - 1]?.id ?? null;
    const remainingAll = logEntries.filter((e) => e.id !== entry.id).length;
    update((d) => {
      const next = readCampaignLog(d.campaignLog).filter((e) => e.id !== entry.id);
      if (next.length === 0) delete d.campaignLog;
      else d.campaignLog = next;
    });
    if (remainingAll === 0) setLogFilter('all');
    pendingDeleteFocus.current = nextTargetId ?? '__title__';
    setDeleteFocusSeq((n) => n + 1);
  };

  const f = filter.trim().toLowerCase();
  // Match the card title, the origin, AND the full trait text so "breath"
  // finds Breath Weapon nested inside the Dragonborn card, not just top-level
  // card names.
  const matches = (card: FeatureCard) =>
    f === '' ||
    card.name.toLowerCase().includes(f) ||
    card.origin.label.toLowerCase().includes(f) ||
    flattenEntries(card.entries).includes(f);
  const grouped = GROUPS.map((g) => ({
    title: g.title,
    cards: sheet.features
      .filter((card) => g.types.includes(card.origin.type) && matches(card))
      .sort((a, b) => (a.level ?? 0) - (b.level ?? 0)),
  })).filter((g) => g.cards.length > 0);

  return (
    <div className="flex flex-col gap-6">
      {sheet.pending.length > 0 && (
        // Choices waiting on the player are guidance (DS-001): `guide-soft`,
        // with the guide's lightbulb.
        // From Features, so Back on Build returns here (SheetLayout's BuildFrom).
        <Link
          to="../build"
          state={{ sheetFrom: 'features' } satisfies BuildFrom}
          className="flex gap-3 rounded-control bg-guide-soft px-3 py-3 text-body text-ink"
        >
          <Lightbulb size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-guide" />
          <span>
            {sheet.pending.length} unresolved choice{sheet.pending.length > 1 ? 's' : ''}. Tap to
            resolve {sheet.pending.length > 1 ? 'them' : 'it'} in Build.
          </span>
        </Link>
      )}

      <div className="relative">
        <Search
          size={20}
          aria-hidden="true"
          className="pointer-events-none absolute top-3.5 left-3.5 text-ink-muted"
        />
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          aria-label="Filter features and traits"
          placeholder="Filter features & traits…"
          className={`${fieldClass} pl-10.5`}
        />
      </div>

      {sheet.grantedSpells.length > 0 && f === '' && (
        <section className="flex flex-col gap-2">
          <h2 className={H2}>Innate & granted spells</h2>
          <div className={listClass}>
            {distinctGrants(sheet.grantedSpells).map((g) => (
              <SpellInfoSheet
                key={`${g.name}|${g.source}|${g.origin}`}
                name={g.name}
                source={g.source}
                version={doc.rulesVersion}
                subtitle={`${g.origin}${g.usage === 'prepared' ? ' · always prepared' : ''}`}
                trigger={
                  <button
                    type="button"
                    className="flex min-h-tap w-full items-center justify-between gap-3 px-4 py-2 text-left text-body transition-colors duration-120 hover:bg-surface-raised"
                  >
                    <span>{spellTitle(g.name)}</span>
                    <span className="text-caption text-ink-muted">
                      {g.origin}
                      {g.ability !== undefined ? ` · ${g.ability.toUpperCase()}` : ''}
                    </span>
                  </button>
                }
              />
            ))}
          </div>
        </section>
      )}

      {grouped.map((g) => (
        <section key={g.title} className="flex flex-col gap-2">
          <h2 className={H2}>{g.title}</h2>
          {g.cards.map((card, i) => (
            <FeatureDetails
              // biome-ignore lint/suspicious/noArrayIndexKey: repeated feature names (e.g. ASI) need the index; list is derivation-stable
              key={`${card.origin.uid}:${card.name}:${i}`}
              f={card}
              open={f !== ''}
            />
          ))}
        </section>
      ))}
      {grouped.length === 0 && f !== '' && (
        <p className="px-1 text-body text-ink-muted">Nothing matches "{filter}".</p>
      )}

      <details className="cg-card group rounded-card bg-surface shadow-card ring ring-line ring-inset">
        <summary className="flex min-h-tap cursor-pointer list-none flex-wrap items-center justify-between gap-x-2 px-4 py-3 text-body-strong">
          <span className="flex items-center gap-2">
            <ChevronRight
              size={16}
              aria-hidden="true"
              className="shrink-0 text-ink-muted transition-transform duration-200 group-open:rotate-90"
            />
            Character bio
          </span>
          <span className="font-normal text-caption text-ink-muted">
            {bioFilled > 0
              ? `${bioFilled} of ${BIO_FIELDS.length} filled`
              : 'Appearance, traits, backstory'}
          </span>
        </summary>
        <div className="flex flex-col gap-3 border-line border-t p-4">
          {BIO_FIELDS.map(({ key, label, placeholder, rows }) => (
            <label key={key} className="flex flex-col gap-1">
              <span className="text-label text-ink-muted">{label}</span>
              <textarea
                value={bioValue(key)}
                onChange={(e) => setBioField(key, e.target.value)}
                rows={rows}
                placeholder={placeholder}
                className={TEXTAREA_CLASS}
              />
            </label>
          ))}
        </div>
      </details>

      <details className="cg-card group rounded-card bg-surface shadow-card ring ring-line ring-inset">
        <summary className="flex min-h-tap cursor-pointer list-none flex-wrap items-center justify-between gap-x-2 px-4 py-3 text-body-strong">
          <span className="flex items-center gap-2">
            <ChevronRight
              size={16}
              aria-hidden="true"
              className="shrink-0 text-ink-muted transition-transform duration-200 group-open:rotate-90"
            />
            Campaign log
          </span>
          <span className="font-normal text-caption text-ink-muted">
            {logEntries.length > 0
              ? `${logEntries.length} ${logEntries.length === 1 ? 'entry' : 'entries'}`
              : 'Sessions, NPCs, quests'}
          </span>
        </summary>
        <div className="flex flex-col gap-3 border-line border-t p-4">
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              addLogEntry();
            }}
          >
            {/* biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons, not a fieldset of inputs */}
            <div role="group" aria-label="Entry type" className="-mx-1.5 flex flex-wrap">
              {LOG_KINDS.map((k) => (
                <Chip
                  key={k.value}
                  tone="outline"
                  pressed={logKind === k.value}
                  onClick={() => setLogKind(k.value)}
                >
                  {k.label}
                </Chip>
              ))}
            </div>
            <label className="flex flex-col gap-1">
              <span className="text-label text-ink-muted">Title</span>
              <input
                ref={logTitleInputRef}
                value={logTitle}
                onChange={(e) => setLogTitle(e.target.value)}
                placeholder="For example, Met Strahd in Vallaki"
                className={fieldClass}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-label text-ink-muted">Details (optional)</span>
              <textarea
                value={logBody}
                onChange={(e) => setLogBody(e.target.value)}
                rows={2}
                placeholder="For example, Notes on what happened…"
                className={TEXTAREA_CLASS}
              />
            </label>
            <Button
              type="submit"
              variant="outline"
              size="sm"
              disabled={logTitle.trim() === ''}
              className="-ml-1 self-start"
            >
              <Plus size={15} aria-hidden /> Add entry
            </Button>
          </form>

          {logEntries.length > 0 && (
            <>
              <FilterChips
                label="Filter campaign log"
                value={logFilter}
                onChange={setLogFilter}
                options={[
                  { value: 'all', label: 'All', count: logEntries.length },
                  ...LOG_KINDS.map((k) => ({
                    value: k.value,
                    label: k.label,
                    count: logEntries.filter((e) => e.kind === k.value).length,
                  })),
                ]}
              />
              {filteredLog.length === 0 ? (
                <p className="text-caption text-ink-muted">No entries of this type yet.</p>
              ) : (
                <div className="flex flex-col divide-y divide-line overflow-hidden rounded-control ring ring-line ring-inset">
                  {filteredLog.map((entry, idx) => {
                    const when = shortDate(entry.createdAt);
                    return (
                      <div key={entry.id} className="flex items-start gap-2 px-3 py-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <Badge>{LOG_LABEL[entry.kind]}</Badge>
                            <span className="text-body-strong wrap-anywhere">{entry.title}</span>
                            {when !== '' && (
                              <span className="text-caption text-ink-muted">{when}</span>
                            )}
                          </div>
                          {entry.body !== undefined && entry.body !== '' && (
                            <p className="mt-1 whitespace-pre-wrap text-caption text-ink-muted wrap-anywhere">
                              {entry.body}
                            </p>
                          )}
                        </div>
                        <button
                          ref={(el) => {
                            if (el === null) deleteButtonRefs.current.delete(entry.id);
                            else deleteButtonRefs.current.set(entry.id, el);
                          }}
                          type="button"
                          aria-label={`Delete ${entry.title}`}
                          title="Delete entry"
                          onClick={() => void removeLogEntry(entry, idx)}
                          className="inline-flex min-h-tap min-w-tap shrink-0 items-center justify-center rounded-control text-ink-muted transition-colors duration-120 hover:bg-surface-raised hover:text-danger"
                        >
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </details>

      <section className="flex flex-col gap-2">
        <h2 className={H2}>Notes</h2>
        {/* The field look (`fieldClass`), grown to its rows instead of 48px. */}
        <textarea
          value={doc.notes}
          onChange={(e) => update((d) => void (d.notes = e.target.value))}
          rows={6}
          aria-label="Notes"
          placeholder="Session notes, goals, contacts…"
          className={TEXTAREA_CLASS}
        />
      </section>
    </div>
  );
}
