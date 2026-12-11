import { Check, CircleCheck, TriangleAlert, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import type { ChoiceOption, ChoicePrompt } from '@/engine/types';
import { abilityMod } from '@/engine/types';
import { signed } from '@/lib/signed';
import { Button } from '@/ui/Button';
import { Chip } from '@/ui/Chip';
import { FreeRulesNote } from '@/ui/gameContent';
import { cardClass } from '@/ui/surfaces';
import { fieldClass } from '@/ui/TextField';

export interface ChoicePromptRendererProps {
  prompt: ChoicePrompt;
  value: string[] | string | number | undefined;
  /** Called only when the reader presses Confirm, never on an individual tap. */
  onChange: (value: string[] | string) => void;
  /**
   * Taps held by the caller instead of this card, so they outlive it: the
   * creator keeps them across steps and applies a full one on Next. With
   * `onStage` absent the card holds its own taps, which go when it does.
   */
  staged?: StagedPick;
  /** Each tap's draft, or undefined once it is back to what is saved. */
  onStage?: (pick: StagedPick | undefined) => void;
  /** When provided, renders a Cancel button (used when re-opening a made pick). */
  onCancel?: () => void;
  /**
   * Optional ⓘ affordance per option (e.g. a feat's full description). The
   * caller owns the registry lookup and returns a rendered node so this stays
   * rules-content-free. Returns undefined for options with no info.
   */
  renderOptionInfo?: (option: ChoiceOption) => ReactNode;
  /**
   * Optional inline badge rendered beside an option's label (e.g. "Already
   * known · Wizard" on a spell the character already has from another source).
   */
  renderOptionBadge?: (option: ChoiceOption) => ReactNode;
}

/** Joins draft ids into a comparison key. Not a space: option ids contain them. */
const KEY_SEP = '\u0000';

/** Taps on a pick card not yet confirmed, held by whoever passed `onStage`. */
export interface StagedPick {
  /** The ids tapped, in order. */
  draft: string[];
  /** The saved value they were tapped over; taps over another one are stale. */
  base: string;
  /** What Confirm would save, when it could save it; undefined otherwise. */
  apply?: string[] | string;
}

/** The key a staged pick records for the value it was tapped over. */
export const stagedBase = (value: unknown): string => JSON.stringify(value ?? null);

/** A score a pick raises: where it stands without the pick, where the taps leave it, and by how much. */
interface ScoreChange {
  from: number;
  to: number;
  added: number;
}

/** A score change in words, for a screen reader: an arrow reads as "right arrow". */
function scoreWords({ from, to, added }: ScoreChange): string {
  if (added === 0) return `Score ${from}, modifier ${signed(abilityMod(from))}`;
  if (to === from) return `Score stays ${from}`;
  return `Score ${from} becomes ${to}, modifier ${signed(abilityMod(to))}`;
}

/**
 * "15 (+2)" before a pick lands on the score, "15 → 16 (+3)" once one does,
 * and "stays 20" when it would add nothing (a cap, or a score set by hand).
 * `toned` colors the change as a stat change is colored elsewhere; a chip
 * leaves it plain, since a picked chip is a filled `ink` pill.
 */
function ScoreText({ change, toned }: { change: ScoreChange; toned: boolean }) {
  const { from, to, added } = change;
  if (added === 0) return `${from} (${signed(abilityMod(from))})`;
  if (to === from) return <span className={toned ? 'text-guide' : undefined}>stays {from}</span>;
  return (
    <>
      <span className={toned ? 'text-ink-muted' : undefined}>{from}</span>
      <span className={toned ? 'text-heal' : undefined}>
        {' '}
        → {to} ({signed(abilityMod(to))})
      </span>
    </>
  );
}

/**
 * The +/− cells: two across, three from `sm`, but never a cell narrower than
 * its two 44px buttons (5.5rem), so with large text the grid drops to one
 * column instead of the buttons running out of the card (A11Y-003).
 */
const STEPPERS =
  'grid grid-cols-[repeat(auto-fit,minmax(max(5.5rem,(100%_-_0.375rem)/2),1fr))] gap-1.5 sm:grid-cols-[repeat(auto-fit,minmax(max(5.5rem,(100%_-_0.75rem)/3),1fr))]';

/**
 * Reduce a stored choice to the prompt's own option ids: case-corrected,
 * de-duplicated unless the prompt allows repeats, and capped at `count`.
 */
function canonicalize(
  prompt: ChoicePrompt,
  value: string[] | string | number | undefined,
): string[] {
  const raw = Array.isArray(value) ? value.map(String) : value !== undefined ? [String(value)] : [];
  const optionIds = new Map(prompt.options.map((o) => [o.id.toLowerCase(), o.id]));
  return raw
    .flatMap((id) => {
      const canonical = optionIds.get(id.toLowerCase());
      return canonical !== undefined ? [canonical] : [];
    })
    .filter((id, index, all) => prompt.allowRepeat === true || all.indexOf(id) === index)
    .slice(0, prompt.count);
}

/**
 * Where a draft stands against the saved picks: what counts of it, whether
 * Confirm could save it, and the value it would save.
 */
function pickState(prompt: ChoicePrompt, committed: string[], draft: string[]) {
  // A tap not yet confirmed lapses if another pick closes that option meanwhile.
  // A saved pick stays, so it can still be seen and swapped out.
  const selected = draft.filter(
    (id) =>
      committed.includes(id) || prompt.options.find((o) => o.id === id)?.disabled === undefined,
  );
  // A prompt can ask for more than it can supply: every other language already
  // known, or expertise offered before the skills it draws on are confirmed.
  // Gating Confirm on `count` would dead-end those with no way out, so gate on
  // what is actually reachable instead.
  const selectable = prompt.options.filter((o) => o.disabled === undefined).length;
  const attainable =
    prompt.allowRepeat === true && selectable > 0
      ? prompt.count
      : Math.min(prompt.count, selectable);
  const short = attainable - selected.length;
  const canConfirm = attainable > 0 && short <= 0;
  const dirty = selected.join(KEY_SEP) !== committed.join(KEY_SEP);
  // asiOrFeat is stored as a bare string; every other kind stores a list.
  const value: string[] | string =
    prompt.kind === 'asiOrFeat' && prompt.count === 1 ? (selected[0] ?? '') : selected;
  return { selected, attainable, short, canConfirm, dirty, value };
}

/**
 * What held taps would save now, as the card's Confirm would, or undefined
 * when that could not save them: worked out against the prompt as it stands,
 * so a tap another pick has since closed lapses here as it does on the card.
 * A spell prompt's options are filled in by the page showing it, so for one
 * the value worked out when the taps were made stands.
 */
export function stagedApply(
  prompt: ChoicePrompt,
  value: string[] | string | number | undefined,
  held: StagedPick,
): string[] | string | undefined {
  if (held.base !== stagedBase(value)) return undefined;
  if (prompt.kind === 'spell') return held.apply;
  const now = pickState(prompt, canonicalize(prompt, value), canonicalize(prompt, held.draft));
  return now.canConfirm && now.dirty ? now.value : undefined;
}

/** The prompts whose options are the game's entries, which the free rules narrow. */
const ENTRY_KINDS: ReadonlySet<ChoicePrompt['kind']> = new Set([
  'feat',
  'spell',
  'optionalfeature',
]);

/**
 * Generic renderer for engine ChoicePrompts: the wizard AND level-up flow
 * are both just lists of these. Never hardcodes rules content.
 *
 * Taps build a local draft; nothing reaches the character until Confirm. That
 * makes a mis-tap free to undo, and it lets a pick already made be re-opened
 * with its options still selected so one can be swapped out without losing the
 * rest. A caller can hold those taps instead (`staged` and `onStage`), so
 * they outlive the card.
 */
export function ChoicePromptRenderer({
  prompt,
  value,
  onChange,
  onCancel,
  renderOptionInfo,
  renderOptionBadge,
  staged,
  onStage,
}: ChoicePromptRendererProps) {
  const committed = canonicalize(prompt, value);
  const committedKey = committed.join(KEY_SEP);
  const [ownDraft, setOwnDraft] = useState(committed);
  // Re-seed the draft if the stored value changes underneath this instance
  // (React's "adjust state during render" pattern, cheaper than an effect).
  const [seededFrom, setSeededFrom] = useState(committedKey);
  if (seededFrom !== committedKey) {
    setSeededFrom(committedKey);
    setOwnDraft(committed);
  }
  const base = stagedBase(value);
  // Taps the caller holds count only over the value they were made on.
  const draft =
    onStage === undefined
      ? ownDraft
      : staged !== undefined && staged.base === base
        ? staged.draft
        : committed;
  const setSelected = (next: string[]) => {
    if (onStage === undefined) {
      setOwnDraft(next);
      return;
    }
    const after = pickState(prompt, committed, next);
    onStage(
      next.join(KEY_SEP) === committedKey
        ? undefined
        : { draft: next, base, apply: after.canConfirm && after.dirty ? after.value : undefined },
    );
  };
  const {
    selected,
    attainable,
    short,
    canConfirm,
    dirty,
    value: confirmed,
  } = pickState(prompt, committed, draft);
  const [filter, setFilter] = useState('');
  const searchable = prompt.options.length > 12;
  // From useId, not the prompt's id: that can hold spaces ("path of tests"),
  // which split an id list such as aria-labelledby's.
  const ownId = useId();
  const statusId = `${ownId}-status`;
  const labelId = `${ownId}-label`;
  const originId = `${ownId}-origin`;

  const status =
    attainable === 0
      ? { text: 'Nothing here is still available to pick.', urgent: true }
      : short > 0
        ? { text: `${short} more to pick`, urgent: true }
        : attainable < prompt.count
          ? { text: `Only ${attainable} of ${prompt.count} still available.`, urgent: true }
          : dirty
            ? {
                text:
                  onStage === undefined
                    ? 'Not saved yet. Confirm to apply.'
                    : 'Not saved yet. Confirm, or Next applies it.',
                urgent: false,
              }
            : { text: '', urgent: false };
  const confirm = () => {
    if (!canConfirm) return;
    onChange(confirmed);
  };

  const toggle = (id: string) => {
    if (prompt.count === 1) {
      setSelected([id]);
      return;
    }
    // Weighted ability picks are distinct, order-sensitive slots.
    if (prompt.kind === 'abilityWeighted') {
      const next = [...selected];
      const existing = next.indexOf(id);
      if (existing >= 0) next.splice(existing, 1);
      else if (next.length < prompt.count) next.push(id);
      setSelected(next);
      return;
    }
    setSelected(
      selected.includes(id)
        ? selected.filter((s) => s !== id)
        : selected.length < prompt.count
          ? [...selected, id]
          : selected,
    );
  };

  // ASI-style ability picks can explicitly allow stacking on one ability (+2),
  // so only those prompts use steppers. Race/background boosts stay distinct.
  const addOne = (id: string) => {
    if (selected.length < prompt.count) setSelected([...selected, id]);
  };
  const removeOne = (id: string) => {
    const i = selected.indexOf(id);
    if (i < 0) return;
    const next = [...selected];
    next.splice(i, 1);
    setSelected(next);
  };

  const options = searchable
    ? prompt.options.filter((o) => o.label.toLowerCase().includes(filter.toLowerCase()))
    : prompt.options;
  // Options with descriptions (feats) render as a readable list, not chips.
  const detailed = prompt.options.some((o) => o.description !== undefined && o.description !== '');
  const stepper = prompt.allowRepeat === true && prompt.count > 1;
  // A weighted ability prompt whose picks get different bonuses (+2 then +1)
  // says so up front and on each picked chip, so the order is not a guess.
  const weights =
    prompt.kind === 'abilityWeighted' &&
    prompt.weights !== undefined &&
    new Set(prompt.weights).size > 1
      ? prompt.weights
      : undefined;
  const bonusOf = (id: string): number | undefined => {
    if (weights === undefined) return undefined;
    const i = selected.indexOf(id);
    return i < 0 ? undefined : weights[i];
  };
  // A pick that raises scores says what each becomes, so the choice is made
  // with the numbers in sight (an odd score's +1 lifts its modifier).
  const raise = prompt.raise;
  const scoreChange = (id: string): ScoreChange | undefined => {
    const scores = (raise?.scores as Partial<Record<string, number[]>> | undefined)?.[id];
    const from = scores?.[0];
    if (raise === undefined || scores === undefined || from === undefined) return undefined;
    let added = 0;
    selected.forEach((s, i) => {
      if (s === id) added += raise.amounts[i] ?? 0;
    });
    return { from, to: scores[Math.min(added, scores.length - 1)] ?? from, added };
  };
  // The words a score change reads as, as a description: the option keeps its name.
  const scoreId = (index: number) => `${ownId}-score-${index}`;

  return (
    // `min-w-0`: a fieldset is otherwise at least as wide as its content's
    // longest line, so one wide row pushes the whole card past the screen.
    // The group takes its name from the visible label, and its origin and
    // count as a description: a hidden legend repeating the label had screen
    // readers say it twice.
    <fieldset
      className={`${cardClass} flex min-w-0 flex-col gap-3`}
      aria-labelledby={labelId}
      aria-describedby={originId}
    >
      {/* The label keeps at least 6rem and its longest word beside the
          origin, which otherwise wraps under it, still at the right (large
          text). `max-w-full` caps that word at the row, where it breaks. */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span id={labelId} className="max-w-full grow basis-24 text-body-strong wrap-break-word">
          {prompt.label}
        </span>
        <span id={originId} className="ml-auto text-caption text-ink-muted">
          {prompt.origin.label} · pick {prompt.count}
        </span>
      </div>
      {weights !== undefined && (
        <p className="text-caption text-ink-muted">
          In the order you pick them: {weights.map((w) => `+${w}`).join(', then ')}.
        </p>
      )}
      {/* A pick from the game's entries, which the free rules narrow. */}
      {ENTRY_KINDS.has(prompt.kind) && <FreeRulesNote />}
      {searchable && (
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          aria-label={`Filter ${prompt.label}`}
          placeholder="Filter…"
          className={fieldClass}
        />
      )}
      {stepper ? (
        <div className={STEPPERS}>
          {options.map((o, index) => {
            const times = selected.filter((s) => s === o.id).length;
            const change = scoreChange(o.id);
            const describedBy = change === undefined ? undefined : scoreId(index);
            // Two 44px buttons either side of "STR +2" over "15 → 17 (+3)"
            // need about 11rem. A cell narrower than that (two columns inside
            // a Build card at 375px) puts the name on its own line above them,
            // so the buttons never overlap the next cell (A11Y-002). DOM order
            // stays −, name, +.
            return (
              // Picked at least once: the 2px `ink` edge of a selection (DS-001).
              <div
                key={o.id}
                className={`@container rounded-control bg-surface-raised ring-inset ${
                  times > 0 ? 'ring-strong ring-ink' : ''
                }`}
              >
                <div className="flex flex-wrap items-center justify-between @min-[11rem]:flex-nowrap">
                  <button
                    type="button"
                    aria-label={`Decrease ${o.label}`}
                    aria-describedby={describedBy}
                    onClick={() => removeOne(o.id)}
                    disabled={times === 0}
                    className="tap shrink-0 rounded-control text-sm unavailable:text-ink-faint"
                  >
                    <span className="flex size-6 items-center justify-center rounded-full bg-surface">
                      −
                    </span>
                  </button>
                  <span className="order-first flex basis-full flex-col items-center pt-1.5 text-center @min-[11rem]:order-none @min-[11rem]:basis-auto @min-[11rem]:pt-0">
                    <span className="text-label">
                      {o.label}
                      {times > 0 && (
                        <span className="ml-1 text-heal tabular-nums">
                          +{change?.added ?? times}
                        </span>
                      )}
                    </span>
                    {change !== undefined && (
                      <>
                        <span aria-hidden="true" className="text-caption tabular-nums">
                          <ScoreText change={change} toned />
                        </span>
                        <span id={describedBy} hidden>
                          {scoreWords(change)}
                        </span>
                      </>
                    )}
                  </span>
                  <button
                    type="button"
                    aria-label={`Increase ${o.label}`}
                    aria-describedby={describedBy}
                    onClick={() => addOne(o.id)}
                    disabled={selected.length >= prompt.count}
                    className="tap shrink-0 rounded-control text-sm unavailable:text-ink-faint"
                  >
                    <span className="flex size-6 items-center justify-center rounded-full bg-surface">
                      +
                    </span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : detailed ? (
        <div className="flex max-h-72 flex-col gap-1 overflow-y-auto">
          {options.map((o) => {
            const active = selected.includes(o.id);
            const info = renderOptionInfo?.(o);
            const badge = renderOptionBadge?.(o);
            return (
              // An option card on the card's raised step; picked, the 2px
              // `ink` edge of a selection (DS-001).
              <div
                key={o.id}
                className={`flex items-start rounded-control bg-surface-raised ring-inset transition-colors duration-120 ${
                  active
                    ? 'ring-strong ring-ink'
                    : o.disabled === undefined
                      ? 'hover:bg-surface-hover'
                      : ''
                }`}
              >
                <button
                  type="button"
                  disabled={o.disabled !== undefined}
                  title={o.disabled?.reason}
                  aria-pressed={active}
                  onClick={() => toggle(o.id)}
                  className="flex min-w-0 flex-1 flex-col gap-0.5 px-3 py-2 text-left"
                >
                  <span
                    className={`flex items-start justify-between gap-2 text-body-strong ${
                      o.disabled !== undefined ? 'text-ink-faint' : ''
                    }`}
                  >
                    <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span>{o.label}</span>
                      {badge}
                    </span>
                    {/* Picked says so in shape as well as by its edge (DS-001 OptionCard). */}
                    {active && (
                      <CircleCheck size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
                    )}
                  </span>
                  {o.description !== undefined && o.description !== '' && (
                    <span className="text-caption text-ink-muted">{o.description}</span>
                  )}
                  {o.advisory !== undefined && (
                    // Selectable, not disabled: a color-independent (icon + word)
                    // "guidance, not gatekeeping" cue, in the guide's gold.
                    <span className="flex items-start gap-1 text-caption font-semibold text-guide">
                      <TriangleAlert size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
                      {o.advisory}
                    </span>
                  )}
                  {/* Why it cannot be picked, in words: a `title` never shows on a phone. */}
                  {o.disabled !== undefined && (
                    <span className="text-caption text-ink-muted">{o.disabled.reason}</span>
                  )}
                </button>
                {/* p-2.5 matches the info button's -m-2.5, so its 44px target
                    stays inside the row instead of poking out of the scroller. */}
                {info != null && <div className="shrink-0 p-2.5">{info}</div>}
              </div>
            );
          })}
        </div>
      ) : (
        // Chips with a 44px tap from their transparent border, so the row
        // pulls in by that border to line up with the text. Picked is the
        // filled `ink` pill.
        <div className={`-mx-1.5 flex flex-wrap ${searchable ? 'max-h-48 overflow-y-auto' : ''}`}>
          {options.map((o, index) => {
            const times = selected.filter((s) => s === o.id).length;
            const active = times > 0;
            const change = scoreChange(o.id);
            return (
              <Chip
                key={o.id}
                tone="outline"
                pressed={active}
                disabled={o.disabled !== undefined}
                title={o.disabled?.reason}
                onClick={() => toggle(o.id)}
                aria-describedby={change === undefined ? undefined : scoreId(index)}
                className={o.disabled !== undefined ? 'opacity-40' : undefined}
              >
                {/* One text, so the name reads "WIS +2" as two words. */}
                {bonusOf(o.id) === undefined ? o.label : `${o.label} +${bonusOf(o.id)}`}
                {times > 1 && <span className="tabular-nums">×{times}</span>}
                {change !== undefined && (
                  <>
                    <span aria-hidden="true" className="font-normal tabular-nums">
                      <ScoreText change={change} toned={false} />
                    </span>
                    <span id={scoreId(index)} hidden>
                      {scoreWords(change)}
                    </span>
                  </>
                )}
                {renderOptionBadge?.(o)}
              </Chip>
            );
          })}
        </div>
      )}
      {/* A list option says why it is closed in its row; a chip has no room, and a
          `title` never shows on a phone. */}
      {prompt.distinct === true &&
        !detailed &&
        [...new Set(options.flatMap((o) => o.disabled?.reason ?? []))].map((reason) => (
          <p key={reason} className="text-caption text-ink-muted">
            {reason}
          </p>
        ))}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* aria-live so a screen reader hears staging progress; until Confirm
            this line is the only signal that anything happened. Stays mounted
            even when empty: a live region has to exist before it changes to be
            announced, and it doubles as the spacer that keeps the buttons right. */}
        <p
          id={statusId}
          aria-live="polite"
          className={`text-caption ${status.urgent ? 'text-guide' : 'text-ink-muted'}`}
        >
          {status.text}
        </p>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {onCancel !== undefined && (
            <Button variant="ghost" size="sm" onClick={onCancel}>
              <X size={16} aria-hidden /> Cancel
            </Button>
          )}
          {/* The card's own action, so an outline (DS-001): the step's one
              primary action is the wizard's Next. */}
          <Button
            variant="outline"
            size="sm"
            onClick={confirm}
            disabled={!canConfirm}
            aria-label={`Confirm ${prompt.label}`}
            aria-describedby={status.text === '' ? undefined : statusId}
          >
            <Check size={16} aria-hidden /> Confirm
          </Button>
        </div>
      </div>
    </fieldset>
  );
}
