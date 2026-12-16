/**
 * The Attack roll card's rules for a spell: several attack rolls, a critical
 * hit's range and dice, and a 1 that makes every attack miss
 * (`castGuidance.spellAttack`). Folded away until a spell has any, so a
 * spell of one plain attack roll shows its reach alone.
 *
 * A box left empty follows the spell's text, and shows what the text says in
 * grey; a box filled is the spell's own, written only where it differs.
 */
import { ChevronRight, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { DAMAGE_TYPES } from '@/engine/vocabulary';
import { Chip } from '@/ui/Chip';
import { Select } from '@/ui/Select';
import { fieldClass } from '@/ui/TextField';
import type { Json } from '../editorTypes';
import { Field, NumberField } from '../fields';
import {
  type AttackRules,
  attackRulesOf,
  CANTRIP_TIERS,
  critRange,
  hasAttackRules,
  ownAttackRules,
  readCritDice,
  severalAttacks,
  textAttackRules,
  tiered,
  withAttackRules,
} from '../spellAttackRules';

const cap = (s: string) => `${s[0]?.toUpperCase() ?? ''}${s.slice(1)}`;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const CRIT_FROM: ReadonlyArray<readonly [number, string]> = [
  [20, '20 (normal)'],
  [19, '19 or 20'],
  [18, '18 to 20'],
];
const UNIT = /^[A-Za-z ]{0,20}$/;

function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="col-span-2 flex min-h-tap items-center gap-2.5 text-body">
      <input
        type="checkbox"
        className="size-4.5 shrink-0 accent-ink"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="min-w-0">{label}</span>
    </label>
  );
}

/**
 * A whole number of the rules: empty follows the text, whose number is the
 * placeholder. What is typed stays while it reads as the number the sheet
 * reads, so a "1" on the way to "12" is kept even where the text says 1.
 */
function RuleNumber({
  label,
  value,
  fromText,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  fromText: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
}) {
  const own = value === fromText ? '' : String(value);
  const [typed, setTyped] = useState(own);
  const read = (s: string) => (s === '' ? fromText : clamp(Number(s), min, max));
  const shown = read(typed) === value ? typed : own;
  const outOfRange = shown !== '' && (Number(shown) < min || Number(shown) > max);
  return (
    <Field label={label}>
      <input
        inputMode="numeric"
        value={shown}
        aria-invalid={outOfRange}
        placeholder={String(fromText)}
        onChange={(e) => {
          const s = e.target.value.trim();
          if (!/^\d{0,3}$/.test(s)) return;
          setTyped(s);
          if (read(s) !== value) onChange(read(s));
        }}
        onBlur={() => {
          if (outOfRange) setTyped(own);
        }}
        className={fieldClass}
      />
    </Field>
  );
}

/**
 * What each attack is called. What is typed stays while it reads as the word
 * the sheet reads ("magic " on the way to "magic dart"); empty follows the text.
 */
function UnitField({
  own,
  unit,
  placeholder,
  onChange,
}: {
  own: string | undefined;
  /** The word the sheet reads: the spell's own, else the text's. */
  unit: string;
  placeholder: string;
  onChange: (unit: string) => void;
}) {
  const [typed, setTyped] = useState(own ?? '');
  const kept = typed.trim() === '' ? own === undefined : typed.trim().toLowerCase() === unit;
  const shown = kept ? typed : (own ?? '');
  return (
    <Field label="Label per attack">
      <input
        value={shown}
        placeholder={placeholder}
        onChange={(e) => {
          if (!UNIT.test(e.target.value)) return;
          setTyped(e.target.value);
          onChange(e.target.value);
        }}
        className={fieldClass}
      />
    </Field>
  );
}

/**
 * Dice a critical hit rolls in place of doubling: written only once the sheet
 * reads them, and empty follows the text (which may give its own).
 */
function CritDiceField({
  own,
  fromText,
  dice,
  onChange,
}: {
  own: string | undefined;
  fromText: string | undefined;
  /** The dice the sheet reads: the spell's own, else the text's. */
  dice: string | undefined;
  onChange: (dice: string | undefined) => void;
}) {
  const [typed, setTyped] = useState(own ?? '');
  const [prevOwn, setPrevOwn] = useState(own);
  if (prevOwn !== own) {
    setPrevOwn(own);
    setTyped(own ?? '');
  }
  const read = typed.trim() === '' ? fromText : readCritDice(typed);
  const bad = typed.trim() !== '' && read === undefined;
  const shown = bad || read === dice ? typed : (own ?? '');
  return (
    <div className="col-span-2 flex flex-col gap-1.5">
      <Field label="Critical hit damage">
        <input
          value={shown}
          inputMode="text"
          aria-invalid={bad}
          placeholder={fromText ?? 'Double the dice'}
          onChange={(e) => {
            setTyped(e.target.value);
            const v = e.target.value;
            if (v.trim() === '') onChange(undefined);
            else {
              const dice = readCritDice(v);
              if (dice !== undefined) onChange(dice);
            }
          }}
          className={fieldClass}
        />
      </Field>
      <p className="text-caption text-ink-muted">
        {bad
          ? 'Write dice the sheet can roll, such as 5d4 or 2d6+3.'
          : 'Rolls these dice instead of doubling normal dice (fixed; does not scale).'}
      </p>
    </div>
  );
}

/** The rules' fields, inside the Attack roll card's grid. */
export function AttackRulesFields({
  draft,
  change,
}: {
  draft: Json;
  change: (patch: Json) => void;
}) {
  const level = typeof draft.level === 'number' ? draft.level : 0;
  const text = textAttackRules(draft);
  const rules = attackRulesOf(draft, text);
  const own = ownAttackRules(draft);
  const [open] = useState(() => hasAttackRules(rules));
  const [tierMode, setTierMode] = useState(() => level === 0 && tiered(rules.tiers));
  const hasCrit = rules.critFrom < 20 || rules.critDice !== undefined;
  const [showCrit, setShowCrit] = useState(false);
  const critOpen = showCrit || hasCrit;
  const set = (patch: Partial<AttackRules>) =>
    change(withAttackRules(draft, { ...rules, ...patch }));
  const several = severalAttacks(rules);
  const ladder = level === 0 && (tierMode || tiered(rules.tiers));
  const fromText = hasAttackRules(text);
  const misfire = rules.misfire;
  const critKnown = CRIT_FROM.some(([n]) => n === rules.critFrom);
  const showAddRow = !critOpen || (several && misfire === undefined);
  return (
    <details className="group col-span-2 rounded-control ring ring-line ring-inset" open={open}>
      <summary className="flex min-h-tap cursor-pointer list-none items-center gap-2 px-3 text-body-strong">
        <ChevronRight
          aria-hidden
          size={14}
          className="shrink-0 text-ink-muted transition-transform group-open:rotate-90"
        />
        <span className="flex-1">Attacks and critical hits</span>
        <span className="text-caption text-ink-muted">
          {hasAttackRules(rules) ? 'Set' : 'One attack'}
        </span>
      </summary>
      <div className="grid grid-cols-2 items-end gap-2 px-3 pb-3">
        {fromText && (
          <p className="col-span-2 text-caption text-ink-muted">
            Values in grey are what the spell’s text says. Type over one to change it; empty follows
            the text again.
          </p>
        )}
        {level === 0 && (
          <Check
            label="More attacks at levels 5, 11, and 17"
            checked={ladder}
            onChange={(on) => {
              setTierMode(on);
              set({ tiers: on ? [1, 2, 3, 4] : [1, 1, 1, 1] });
            }}
          />
        )}
        {ladder ? (
          CANTRIP_TIERS.map((l, i) => (
            <RuleNumber
              key={l}
              label={`At level ${String(l)}`}
              value={rules.tiers[i] ?? 1}
              fromText={text.tiers[i] ?? 1}
              min={1}
              max={20}
              onChange={(n) => {
                const tiers = [...rules.tiers] as [number, number, number, number];
                tiers[i] = n;
                set({ tiers });
              }}
            />
          ))
        ) : (
          <RuleNumber
            label="Attacks per cast"
            value={rules.count}
            fromText={text.count}
            min={1}
            max={20}
            // A cantrip's count is its tiers, all one number here.
            onChange={(count) => set({ count, tiers: [count, count, count, count] })}
          />
        )}
        {level > 0 && level < 9 && (
          <RuleNumber
            label="Extra attacks per higher slot"
            value={rules.perSlot}
            fromText={text.perSlot}
            min={0}
            max={10}
            onChange={(perSlot) => set({ perSlot })}
          />
        )}
        {several && (
          <>
            <UnitField
              own={own.unit?.toLowerCase()}
              unit={rules.unit}
              placeholder={text.unit !== 'attack' ? text.unit : 'ray, beam, dart, target'}
              onChange={(unit) => set({ unit: unit.trim() === '' ? text.unit : unit })}
            />
            <Check
              label="Up to this many targets"
              checked={rules.upTo}
              onChange={(upTo) => set({ upTo })}
            />
            <Check
              label="Different target for each"
              checked={rules.distinctTargets}
              onChange={(distinctTargets) => set({ distinctTargets })}
            />
          </>
        )}
        {critOpen && (
          <div className="col-span-2 grid grid-cols-2 items-end gap-2 border-line border-t pt-2.5">
            <div className="col-span-2 flex items-center gap-2">
              <span className="flex-1 font-semibold text-caption text-ink-muted">
                Critical hit rules
              </span>
              {text.critDice === undefined && (
                <button
                  type="button"
                  aria-label="Remove critical hit rules"
                  onClick={() => {
                    setShowCrit(false);
                    set({ critFrom: 20, critDice: text.critDice });
                  }}
                  className="tap -my-2 -mr-1 rounded-full text-ink-muted hover:bg-surface-raised hover:text-ink"
                >
                  <X size={16} aria-hidden />
                </button>
              )}
            </div>
            <Field label="Critical hit on a d20 of">
              <Select
                value={String(rules.critFrom)}
                onChange={(e) => set({ critFrom: Number(e.target.value) })}
              >
                {!critKnown && (
                  <option value={String(rules.critFrom)}>
                    {critRange(rules.critFrom)}, as written
                  </option>
                )}
                {CRIT_FROM.map(([n, label]) => (
                  <option key={n} value={String(n)}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
            <CritDiceField
              own={own.critDice}
              fromText={text.critDice}
              dice={rules.critDice}
              onChange={(dice) =>
                set(dice === undefined ? { critDice: text.critDice } : { critDice: dice })
              }
            />
          </div>
        )}
        {misfire !== undefined && (
          <div className="col-span-2 grid grid-cols-2 items-end gap-2 border-line border-t pt-2.5">
            <div className="col-span-2 flex items-center gap-2">
              <span className="flex-1 font-semibold text-caption text-ink-muted">
                Any natural 1 makes all attacks miss
              </span>
              <button
                type="button"
                aria-label="Remove misfire on a 1"
                onClick={() => set({ misfire: undefined })}
                className="tap -my-2 -mr-1 rounded-full text-ink-muted hover:bg-surface-raised hover:text-ink"
              >
                <X size={16} aria-hidden />
              </button>
            </div>
            <NumberField
              label="Self-damage per attack"
              value={misfire.selfDamagePerAttack}
              placeholder="None"
              onChange={(v) => {
                const { selfDamagePerAttack: _, ...rest } = misfire;
                set({
                  misfire:
                    v === undefined ? rest : { ...rest, selfDamagePerAttack: clamp(v, 0, 100) },
                });
              }}
            />
            <Field label="Damage type">
              <Select
                value={misfire.damageType ?? ''}
                onChange={(e) => {
                  const { damageType: _, ...rest } = misfire;
                  const damageType = e.target.value;
                  set({ misfire: damageType === '' ? rest : { ...rest, damageType } });
                }}
              >
                <option value="">Not said</option>
                {DAMAGE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {cap(t)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        )}
        {showAddRow && (
          <div className="-mx-1.5 col-span-2 flex flex-wrap pt-1">
            {!critOpen && (
              <Chip tone="outline" className="px-2.5" onClick={() => setShowCrit(true)}>
                <Plus size={14} aria-hidden />
                Critical hit rules
              </Chip>
            )}
            {several && misfire === undefined && (
              <Chip
                tone="outline"
                className="px-2.5"
                onClick={() => set({ misfire: text.misfire ?? {} })}
              >
                <Plus size={14} aria-hidden />
                Misfire on a 1
              </Chip>
            )}
          </div>
        )}
      </div>
    </details>
  );
}
