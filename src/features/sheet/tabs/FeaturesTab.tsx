import { ChevronRight, Lightbulb, Plus, Search, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useOutletContext } from 'react-router';
import { EntriesView } from '@/data5e/entries/renderEntries';
import { flattenEntries } from '@/engine/effects/proseScan';
import type { CampaignLogEntry, CampaignLogKind, CharacterBio, FeatureCard } from '@/engine/types';
import { Badge } from '@/ui/Badge';
import { Button } from '@/ui/Button';
import { Chip } from '@/ui/Chip';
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
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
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
  const origin = `${f.origin.label !== f.name ? f.origin.label : ''}${
    f.level !== undefined ? ` · level ${f.level}` : ''
  }`;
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
  if (sheet === null || doc === null) return <p className="text-body text-ink-muted">Deriving…</p>;

  const bio = doc.bio ?? {};
  const bioFilled = BIO_FIELDS.filter(({ key }) => (bio[key] ?? '').trim() !== '').length;
  const setBioField = (key: keyof CharacterBio, value: string) => {
    update((d) => {
      const next: CharacterBio = { ...(d.bio ?? {}) };
      if (value.trim() === '') delete next[key];
      else next[key] = value;
      if (Object.keys(next).length === 0) delete d.bio;
      else d.bio = next;
    });
  };

  const logEntries = doc.campaignLog ?? [];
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
      d.campaignLog = [entry, ...(d.campaignLog ?? [])];
    });
    setLogTitle('');
    setLogBody('');
  };
  const removeLogEntry = (id: string) => {
    update((d) => {
      const next = (d.campaignLog ?? []).filter((e) => e.id !== id);
      if (next.length === 0) delete d.campaignLog;
      else d.campaignLog = next;
    });
  };

  const f = filter.trim().toLowerCase();
  // Match the card title, the origin, AND the full trait text — so "breath"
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
                    <span className="capitalize">{g.name}</span>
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
                value={bio[key] ?? ''}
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
            <input
              value={logTitle}
              onChange={(e) => setLogTitle(e.target.value)}
              aria-label="Log entry title"
              placeholder="Title (e.g. Session 4, Lady Ireena, Find the Sunsword…)"
              className={fieldClass}
            />
            <textarea
              value={logBody}
              onChange={(e) => setLogBody(e.target.value)}
              rows={2}
              aria-label="Log entry details"
              placeholder="Optional details…"
              className={TEXTAREA_CLASS}
            />
            <Button
              type="submit"
              variant="outline"
              size="sm"
              disabled={logTitle.trim() === ''}
              className="self-start"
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
                  {filteredLog.map((entry) => {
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
                          type="button"
                          aria-label={`Delete ${entry.title}`}
                          title="Delete entry"
                          onClick={() => removeLogEntry(entry.id)}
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
