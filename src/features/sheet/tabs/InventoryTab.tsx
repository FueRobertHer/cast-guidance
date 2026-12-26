import { AlertTriangle, Ellipsis, FolderPlus, Plus, Search, Sparkle } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useOutletContext } from 'react-router';
import type { Entity } from '@/data5e/copyMod';
import { entityLookup } from '@/data5e/engineAdapter';
import { useRegistry } from '@/data5e/hooks';
import { ensureTypePacks } from '@/data5e/loader';
import { registryViewFor } from '@/data5e/registryView';
import {
  applySourcePolicy,
  backToSourcesLabel,
  hiddenSourcesLabel,
  policyAllows,
} from '@/data5e/sourceFilter';
import { sourceName } from '@/data5e/sourceNames';
import type { ArmorCategory } from '@/engine/calc/ac';
import { itemChargeKey } from '@/engine/curated/itemCharges';
import {
  isArmor,
  isShelvedItem,
  isShield,
  isWeapon,
  itemTypeCode,
  needsAttunement,
} from '@/engine/effects/item';
import { sheetRules } from '@/engine/rules';
import type { CharacterDoc, EquipmentEntry, InventoryContainer } from '@/engine/types';
import { usePickSourcePolicy } from '@/lib/usePickSourcePolicy';
import { captureUpdate, sameForUndo, useUndoOffer } from '@/lib/useUndoOffer';
import { Badge } from '@/ui/Badge';
import { Button, buttonClass } from '@/ui/Button';
import { Chip } from '@/ui/Chip';
import { askChoice, askText } from '@/ui/dialogs';
import { EntityInfoSheet } from '@/ui/EntityInfoSheet';
import { FilterChips } from '@/ui/FilterChips';
import { FreeRulesNote, NotInFreeRulesTag } from '@/ui/gameContent';
import { OutsideSourcesChip } from '@/ui/OutsideSourcesChip';
import { focusSheetOnTouch, Sheet } from '@/ui/sheet';
import { listClass } from '@/ui/surfaces';
import { fieldClass, TextField } from '@/ui/TextField';
import { UndoBar } from '@/ui/UndoBar';
import { attunementWords, formatWeight, isCounted, itemCaption } from '../itemCaption';
import { readableName } from '../readableNames';
import type { CharacterSheetState } from '../useCharacterSheet';
import { useSheetBar } from '../useSheetBar';
import { RULES } from './play/styles';

const nameOf = (e: Entity) => String(e.name ?? '?');
const sourceOf = (e: Entity) => String(e.source ?? '?');

/**
 * An offer to show what the source settings hide, or to hide it again: an
 * outlined control in `line-strong`, dashed because it changes the list
 * rather than adding anything.
 */
const OFFER =
  'mb-1 min-h-tap rounded-control border border-line-strong border-dashed px-3 py-2 text-left text-caption text-ink-muted transition-colors duration-120 hover:bg-surface-raised hover:text-ink';

/** The kinds of item Add item can list without a word typed. */
type ItemKind = 'all' | 'weapons' | 'armor' | 'potions' | 'magic' | 'gear';

/** A magic item: one the data gives a rarity other than none. */
const isMagic = (e: Entity) => {
  const rarity = typeof e.rarity === 'string' ? e.rarity : 'none';
  return rarity !== 'none' && rarity !== 'unknown';
};

const KINDS: ReadonlyArray<{ value: ItemKind; label: string; keeps: (e: Entity) => boolean }> = [
  { value: 'all', label: 'All', keeps: () => true },
  { value: 'weapons', label: 'Weapons', keeps: (e) => isWeapon(e) },
  { value: 'armor', label: 'Armor', keeps: (e) => isArmor(e) || isShield(e) },
  { value: 'potions', label: 'Potions', keeps: (e) => itemTypeCode(e) === 'P' },
  { value: 'magic', label: 'Magic', keeps: (e) => isMagic(e) && itemTypeCode(e) !== 'P' },
  {
    value: 'gear',
    label: 'Gear',
    keeps: (e) => !isMagic(e) && !isWeapon(e) && !isArmor(e) && !isShield(e),
  },
];

/** At most this many rows show; typing narrows the rest. */
const ROWS_SHOWN = 30;

/**
 * Types of mundane gear that do nothing worn: tools, instruments, gaming
 * sets, food, trade goods, treasure, focuses and adventuring gear. Equip is
 * not offered on one with no magic and no homebrew effects of its own.
 */
const GEAR_TYPES = new Set(['G', 'AT', 'T', 'INS', 'GS', 'FD', 'TG', '$', 'TAH', 'SCF', 'OTH']);

/**
 * Fields the engine reads off an equipped item: bonuses, defenses, spells and
 * charges. A homebrew "Mundane" item written in the Workshop keeps its
 * bonuses here, not in `castGuidance`, so any of them makes Equip matter.
 */
const WORN_FIELDS = [
  'castGuidance',
  'bonusAc',
  'bonusSavingThrow',
  'bonusAbilityCheck',
  'bonusSpellAttack',
  'bonusSpellSaveDc',
  'bonusWeapon',
  'bonusWeaponAttack',
  'bonusWeaponDamage',
  'resist',
  'immune',
  'vulnerable',
  'conditionImmune',
  'additionalSpells',
  'attachedSpells',
  'charges',
  'ability',
  'modifySpeed',
  'reqAttune',
] as const;

/** Equipping it can change something: armor, a weapon, magic, or effects of its own. */
export function equipMatters(e: Entity): boolean {
  if (isMagic(e) || WORN_FIELDS.some((f) => e[f] !== undefined)) return true;
  const type = itemTypeCode(e);
  return type === undefined || !GEAR_TYPES.has(type);
}

/** Its weight in pounds, for each one carried; none when the data gives none. */
const weightOf = (e: Entity): number => (typeof e.weight === 'number' ? e.weight : 0);

/** `location === 'stored'` excludes an item from carried encumbrance (e.g. Bag of Holding). */
const STORED_LOCATION = 'stored';
/** Choice id representing Backpack (unassigned `location`) in the move picker. */
const BACKPACK_LOCATION = '__backpack__';

const isStored = (entry: EquipmentEntry): boolean =>
  !entry.equipped && entry.location === STORED_LOCATION;

const CONTAINER_PRESETS: ReadonlyArray<{ name: string; weightless: boolean }> = [
  { name: 'Bag of Holding', weightless: true },
  { name: 'Saddlebags', weightless: true },
  { name: 'Cart / Wagon', weightless: true },
  { name: 'Belt Pouch', weightless: false },
];

function readContainers(raw: unknown): InventoryContainer[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: InventoryContainer[] = [];
  for (const item of raw) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) continue;
    const c = item as Record<string, unknown>;
    if (
      typeof c.id !== 'string' ||
      c.id === '' ||
      c.id === STORED_LOCATION ||
      c.id === BACKPACK_LOCATION ||
      seen.has(c.id) ||
      typeof c.name !== 'string'
    ) {
      continue;
    }
    seen.add(c.id);
    out.push({ id: c.id, name: c.name, weightless: c.weightless === true });
  }
  return out;
}

function uniqueContainerName(base: string, existing: readonly InventoryContainer[]): string {
  const taken = new Set(existing.map((c) => c.name.trim().toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  let n = 2;
  while (taken.has(`${base} (${n})`.toLowerCase())) n += 1;
  return `${base} (${n})`;
}

/**
 * What wearing armor or a shield without training costs, by the character's
 * rules: as written (the sheet applies it), or waived by the `armorTraining`
 * house rule, which says where to change it.
 */
export function untrainedSays(
  category: ArmorCategory,
  edition: '2014' | '2024',
  applied: boolean,
): string {
  const what = category === 'shield' ? 'shields' : `${category} armor`;
  const lacks =
    edition === '2024'
      ? `No ${category === 'shield' ? 'shield' : what} training`
      : `Not proficient with ${what}`;
  if (!applied) return `${lacks}. Your house rules waive what it costs.`;
  const costs =
    edition === '2024' && category === 'shield'
      ? 'it gives no AC'
      : `${edition === '2024' ? 'Disadvantage' : 'disadvantage'} on Strength and Dexterity rolls, and no spellcasting`;
  return `${lacks}: ${costs}. House rules can turn this off.`;
}

/** A section heading inside a screen, as Settings has them. */
const H2 = 'px-1 text-heading';

export function AddItemDrawer({
  onAdd,
  sources,
  switches,
}: {
  onAdd: (entry: EquipmentEntry) => void;
  /** The character's own `allowedSources`; a non-empty list replaces the device settings. */
  sources?: readonly string[];
  /** The character's own `sourceSwitches`, laid over whichever of those applies. */
  switches?: CharacterDoc['sourceSwitches'];
}) {
  const registry = useRegistry();
  const [q, setQ] = useState('');
  const [customName, setCustomName] = useState('');
  const [load, setLoad] = useState<'pending' | 'done' | 'failed'>('pending');
  const [showHiddenSources, setShowHiddenSources] = useState(false);
  const [kind, setKind] = useState<ItemKind>('all');
  const { policy, scope } = usePickSourcePolicy(sources, switches);

  const { results, matched, poolSize, sourceHiddenCount, counts } = useMemo(() => {
    const none = {
      results: [] as Entity[],
      matched: 0,
      poolSize: 0,
      sourceHiddenCount: 0,
      counts: null as Record<ItemKind, number> | null,
    };
    if (registry === null) return none;
    const all = [...registry.byType('baseitem'), ...registry.byType('item')];
    // `poolSize` stays the unfiltered total: it exists to tell "still
    // downloading" apart from "nothing matched", and hidden books are neither.
    const pool = showHiddenSources ? all : applySourcePolicy(all, policy, sourceOf);
    const needle = q.trim().toLowerCase();
    // A kind chip lists without a word; a word of two letters searches.
    const searching = needle.length >= 2;
    const named = (e: Entity) => !searching || nameOf(e).toLowerCase().includes(needle);
    // One pass over the pool for every chip's count.
    const counts = Object.fromEntries(KINDS.map((k) => [k.value, 0])) as Record<ItemKind, number>;
    for (const e of pool) {
      if (!named(e)) continue;
      for (const k of KINDS) if (k.keeps(e)) counts[k.value] += 1;
    }
    if (!searching && kind === 'all') return { ...none, poolSize: all.length, counts };
    const keeps = KINDS.find((k) => k.value === kind)?.keeps ?? (() => true);
    const matches = (e: Entity) => named(e) && keeps(e);
    const found = pool.filter(matches);
    // A kind listed by itself: everyday items first (a Longsword before a
    // +1 Moon Sickle), then by name.
    if (!searching)
      found.sort(
        (a, b) => Number(isMagic(a)) - Number(isMagic(b)) || nameOf(a).localeCompare(nameOf(b)),
      );
    return {
      results: found.slice(0, ROWS_SHOWN),
      matched: found.length,
      poolSize: all.length,
      counts,
      sourceHiddenCount: showHiddenSources
        ? 0
        : all.filter((e) => matches(e) && !policyAllows(policy, sourceOf(e))).length,
    };
  }, [registry, q, kind, policy, showHiddenSources]);
  const listing = q.trim().length >= 2 || kind !== 'all';

  // Mundane gear ships in the essentials pack, but magic items come from
  // `items-full`, which the background drain fetches later. On a slow phone this
  // can open before those arrive. An empty pool is the honest signal: it means
  // nothing is queryable yet, whatever the download plumbing believes.
  const ready = poolSize > 0;

  const loadItems = () => {
    setLoad('pending');
    ensureTypePacks('item').then(
      () => setLoad('done'),
      () => setLoad('failed'),
    );
  };

  return (
    <Sheet.Root
      onOpenChange={(open) => {
        if (open) loadItems();
      }}
    >
      <Sheet.Trigger asChild>
        <button type="button" className={buttonClass({ variant: 'secondary' })}>
          <Plus size={18} aria-hidden="true" /> Add item
        </button>
      </Sheet.Trigger>
      <Sheet.Portal>
        <Sheet.Scrim />
        <Sheet.Panel onOpenAutoFocus={focusSheetOnTouch} className="flex max-h-[80dvh] flex-col">
          <Sheet.Heading>Add item</Sheet.Heading>
          <FreeRulesNote className="mb-2" />
          <div className="relative mb-2">
            <Search
              size={20}
              aria-hidden="true"
              className="pointer-events-none absolute top-3.5 left-3.5 text-ink-muted"
            />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Search items"
              placeholder="Search items…"
              className={`${fieldClass} pl-10.5`}
            />
          </div>
          {ready && counts !== null && (
            <div className="mb-2">
              <FilterChips
                label="Show"
                options={KINDS.map((k) => ({
                  value: k.value,
                  label: k.label,
                  count: counts[k.value],
                }))}
                value={kind}
                onChange={setKind}
              />
            </div>
          )}
          {/* role=status so the shift from "downloading" to a result count, and
              from a count to "no match", is announced rather than silent. */}
          <div role="status" className="px-1 text-body text-ink-muted empty:hidden">
            {!ready && (
              <div className="flex flex-col items-start gap-1 py-3">
                <p>
                  {load === 'failed'
                    ? 'Could not download the item compendium.'
                    : load === 'done'
                      ? 'The item compendium loaded, but it contains no items.'
                      : 'Downloading the item compendium…'}
                </p>
                {load === 'pending' ? (
                  <p>You can still add a custom item below.</p>
                ) : (
                  <button
                    type="button"
                    onClick={loadItems}
                    className="-mx-2 min-h-tap rounded-control px-2 text-body-strong text-ink underline underline-offset-3 hover:bg-surface-raised"
                  >
                    Try again
                  </button>
                )}
              </div>
            )}
            {ready && !listing && (
              <p className="py-3">
                Type at least two letters to search {poolSize} items, or pick a kind.
              </p>
            )}
            {ready && listing && results.length === 0 && (
              <p className="py-3">
                {q.trim().length >= 2 ? `No items match “${q.trim()}”.` : 'No items of this kind.'}
              </p>
            )}
            {ready && matched > results.length && (
              <p className="py-1">
                {results.length} of {matched} shown. Type to narrow them.
              </p>
            )}
          </div>
          {sourceHiddenCount > 0 && (
            <button type="button" onClick={() => setShowHiddenSources(true)} className={OFFER}>
              {hiddenSourcesLabel(sourceHiddenCount, scope)}
            </button>
          )}
          {showHiddenSources && (
            <button type="button" onClick={() => setShowHiddenSources(false)} className={OFFER}>
              {backToSourcesLabel(scope)}
            </button>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto">
            {results.map((e) => (
              <Sheet.Close asChild key={`${nameOf(e)}|${sourceOf(e)}`}>
                <button
                  type="button"
                  onClick={() =>
                    onAdd({
                      id: crypto.randomUUID(),
                      ref: { name: nameOf(e), source: sourceOf(e) },
                      qty: 1,
                      equipped: false,
                      attuned: false,
                    })
                  }
                  className="flex min-h-tap w-full items-center justify-between gap-2 border-line border-b px-1 py-2 text-left text-body transition-colors duration-120 last:border-b-0 hover:bg-surface-raised"
                >
                  <span className="truncate">{nameOf(e)}</span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {/* Only reachable through "show them anyway". */}
                    {scope !== 'device' && !policyAllows(policy, sourceOf(e)) && (
                      <OutsideSourcesChip />
                    )}
                    <span className="text-caption text-ink-muted">{sourceOf(e)}</span>
                  </span>
                </button>
              </Sheet.Close>
            ))}
          </div>
          <form
            className="mt-2 flex gap-2 border-line border-t pt-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (customName.trim() === '') return;
              onAdd({
                id: crypto.randomUUID(),
                custom: { name: customName.trim() },
                qty: 1,
                equipped: false,
                attuned: false,
              });
              setCustomName('');
            }}
          >
            <input
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              aria-label="Custom item name"
              placeholder="Or add a custom item…"
              className={`${fieldClass} min-w-0 flex-1`}
            />
            <Button type="submit" variant="brand">
              Add
            </Button>
          </form>
        </Sheet.Panel>
      </Sheet.Portal>
    </Sheet.Root>
  );
}

const COINS = ['pp', 'gp', 'ep', 'sp', 'cp'] as const;

/**
 * A quantity step: a 28px `surface-raised` square that shows, inside a 32 by
 * 44 target (A11Y-002), as a pip is. The target's edges space the two apart.
 */
const STEP = 'group inline-flex h-tap w-8 items-center justify-center';
const STEP_FACE =
  'flex size-7 items-center justify-center rounded-control bg-surface-raised transition-colors duration-120 group-hover:bg-surface-hover';

export function Component() {
  const { sheet, doc, update, restore, data } = useOutletContext<CharacterSheetState>();
  const registry = useRegistry();
  const undo = useUndoOffer({ current: doc, same: sameForUndo, restore });
  // The books as this character sees them, as the engine reads them: its own
  // collection switches can bring back a file the device has off.
  const view = useMemo(
    () => (registry === null || doc === null ? null : registryViewFor(registry, doc)),
    [registry, doc],
  );
  // Under the sheet header, so the scroll padding counts it too (A11Y-003).
  const bar = useSheetBar();
  // The row goes with its Remove button, so focus goes on to the offer.
  const [undoFocus, setUndoFocus] = useState(0);
  // Rows whose count was stepped this visit keep the stepper down to one, so it
  // does not go from under the finger that pressed it.
  const [stepped, setStepped] = useState<ReadonlySet<string>>(() => new Set());
  // An item that changes section takes its row, and the menu button that had
  // focus, with it: focus goes on to the button in the row's new place.
  const [moved, setMoved] = useState<string | null>(null);
  useEffect(() => {
    if (moved === null) return;
    setMoved(null);
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    for (const button of document.querySelectorAll<HTMLElement>('[data-item-menu]')) {
      if (button.dataset.itemMenu === moved) button.focus({ preventScroll: true });
    }
  }, [moved]);
  const [containerOpen, setContainerOpen] = useState(false);
  const [containerName, setContainerName] = useState('');
  const [containerWeightless, setContainerWeightless] = useState(true);
  const containerTriggerRef = useRef<HTMLButtonElement>(null);
  const containerSubmittedRef = useRef(false);
  const handleContainerOpenChange = (open: boolean) => {
    if (open) {
      containerSubmittedRef.current = false;
    } else {
      setContainerName('');
      setContainerWeightless(true);
    }
    setContainerOpen(open);
  };
  if (sheet === null || doc === null) return <p className="text-body text-ink-muted">Deriving…</p>;

  /**
   * The compendium entry behind a carried item, if there is one. Custom items
   * and refs that no longer resolve (a homebrew file was removed, a data
   * version dropped something) return undefined and stay plain text.
   */
  const resolve = (entry: EquipmentEntry): { entity: Entity; type: string } | undefined => {
    if (entry.custom !== undefined || entry.ref === undefined || view === null) return undefined;
    const source = entry.ref.source || undefined;
    for (const type of ['item', 'baseitem', 'itemGroup'] as const) {
      const entity = view.get(type, entry.ref.name, source);
      // itemGroup has no header-facts case of its own, and reads as an item.
      if (entity !== undefined) return { entity, type: type === 'itemGroup' ? 'item' : type };
    }
    return undefined;
  };

  // Bundle uids arrive lowercased; show the resolved entity's proper name.
  const displayName = (entry: EquipmentEntry): string => {
    if (entry.custom !== undefined) return entry.custom.name;
    if (entry.ref === undefined) return '?';
    const name = resolve(entry)?.entity.name;
    return typeof name === 'string' ? name : readableName(entry.ref.name);
  };

  /**
   * A carried item whose entry the free rules leave out: on the device, so
   * not missing, but it gives nothing until all game data is on. Its row keeps
   * the name it was saved under, with a tag saying why.
   */
  const outsideFreeRules = (entry: EquipmentEntry): boolean =>
    entry.custom === undefined &&
    entry.ref !== undefined &&
    view !== null &&
    resolve(entry) === undefined &&
    isShelvedItem(entityLookup(view), entry.ref.name, entry.ref.source);

  /**
   * Equipped gear whose entry is gone (its homebrew file or book was removed):
   * it gives nothing, so it holds no attunement and says so. The sheet derives
   * only once equipped gear's packs are in, so an equipped ref that still does
   * not resolve is not coming; one in the backpack might still be downloading,
   * and a download that failed is said elsewhere, so neither is called missing.
   */
  const missing = (entry: EquipmentEntry): boolean =>
    entry.equipped &&
    entry.custom === undefined &&
    entry.ref !== undefined &&
    view !== null &&
    data?.equipment === undefined &&
    resolve(entry) === undefined &&
    !outsideFreeRules(entry);

  const attunedCount = doc.equipment.filter((e) => e.attuned && !missing(e)).length;
  const armorApplied = sheetRules(sheet, doc.rulesVersion).armorTraining === 'applied';

  const entryWeight = (entry: EquipmentEntry): number => {
    const found = resolve(entry);
    if (found !== undefined) return weightOf(found.entity) * entry.qty;
    return typeof entry.custom?.weightLb === 'number' ? entry.custom.weightLb * entry.qty : 0;
  };

  const containers = readContainers(doc.containers);
  const containerById = new Map(containers.map((c) => [c.id, c]));

  const addContainer = (name: string, weightless: boolean) => {
    if (containerSubmittedRef.current) return;
    const trimmed = name.trim();
    if (trimmed === '') return;
    containerSubmittedRef.current = true;
    update((d) => {
      const live = readContainers(d.containers);
      const next: InventoryContainer = {
        id: crypto.randomUUID(),
        name: uniqueContainerName(trimmed, live),
        weightless,
      };
      d.containers = [...live, next];
    });
    handleContainerOpenChange(false);
  };

  const manageContainer = async (container: InventoryContainer) => {
    const picked = await askChoice({
      title: container.name,
      options: [
        { id: 'rename', label: 'Rename' },
        {
          id: 'weightless',
          label: container.weightless
            ? 'Count toward carried weight'
            : 'Make weightless (exclude from carried)',
        },
        {
          id: 'delete',
          label: 'Delete container',
          hint: 'Items move back to Backpack',
          danger: true,
        },
      ],
    });
    if (picked === 'rename') {
      const nextName = await askText({ title: 'Rename container', initial: container.name });
      const trimmed = nextName?.trim() ?? '';
      if (trimmed === '' || trimmed === container.name) return;
      update((d) => {
        const live = readContainers(d.containers);
        const found = live.find((c) => c.id === container.id);
        if (found === undefined) return;
        found.name = trimmed;
        d.containers = live;
      });
    } else if (picked === 'weightless') {
      update((d) => {
        const live = readContainers(d.containers);
        const found = live.find((c) => c.id === container.id);
        if (found === undefined) return;
        found.weightless = !found.weightless;
        d.containers = live;
      });
    } else if (picked === 'delete') {
      const change = captureUpdate<CharacterDoc>(update, (d) => {
        for (const item of d.equipment) {
          if (item.location === container.id) delete item.location;
        }
        const rest = readContainers(d.containers).filter((c) => c.id !== container.id);
        if (rest.length === 0) delete d.containers;
        else d.containers = rest;
      });
      if (change === undefined || sameForUndo(change.before, change.after)) return;
      const movedCount = change.before.equipment.filter(
        (e) => !e.equipped && e.location === container.id,
      ).length;
      undo.offer(
        change.before,
        change.after,
        `Deleted ${container.name}`,
        movedCount > 0
          ? `${movedCount} ${movedCount === 1 ? 'item' : 'items'} moved to Backpack`
          : undefined,
      );
      setUndoFocus((n) => n + 1);
    }
  };

  const moveItemToContainer = async (entry: EquipmentEntry, name: string) => {
    const current = entry.location;
    const inBackpack =
      current === undefined || (current !== STORED_LOCATION && !containerById.has(current));
    const options = [
      {
        id: BACKPACK_LOCATION,
        label: 'Backpack',
        hint: inBackpack ? 'Current · carried' : 'Carried',
      },
      ...containers.map((c) => ({
        id: c.id,
        label: c.name,
        hint:
          current === c.id
            ? `Current · ${c.weightless ? 'weightless' : 'carried'}`
            : c.weightless
              ? 'Weightless'
              : 'Carried',
      })),
      ...(doc.equipment.some(isStored)
        ? [
            {
              id: STORED_LOCATION,
              label: 'Stored / Bag of Holding',
              hint: current === STORED_LOCATION ? 'Current · weightless' : 'Weightless',
            },
          ]
        : []),
    ];
    const picked = await askChoice({ title: `Move ${name}`, options });
    if (picked === null || picked === current || (picked === BACKPACK_LOCATION && inBackpack)) {
      return;
    }
    update((d) => {
      const it = d.equipment.find((x) => x.id === entry.id);
      if (it === undefined) return;
      if (picked === BACKPACK_LOCATION) {
        delete it.location;
        return;
      }
      if (
        picked !== STORED_LOCATION &&
        !readContainers(d.containers).some((c) => c.id === picked)
      ) {
        delete it.location;
        return;
      }
      it.equipped = false;
      it.location = picked;
    });
  };

  // What everything carried weighs, excluding weightless containers and legacy
  // `stored` items (e.g. Bag of Holding). Coins count nothing.
  let carried = 0;
  let legacyStoredWeight = 0;
  let weightlessContainerWeight = 0;
  const containerWeights = new Map<string, number>();
  for (const entry of doc.equipment) {
    const w = entryWeight(entry);
    if (entry.equipped) {
      carried += w;
      continue;
    }
    if (entry.location === STORED_LOCATION) {
      legacyStoredWeight += w;
      continue;
    }
    const container = entry.location !== undefined ? containerById.get(entry.location) : undefined;
    if (container !== undefined) {
      containerWeights.set(container.id, (containerWeights.get(container.id) ?? 0) + w);
      if (container.weightless) weightlessContainerWeight += w;
      else carried += w;
    } else {
      carried += w;
    }
  }
  const excludedWeight = legacyStoredWeight + weightlessContainerWeight;

  const equipped = doc.equipment.filter((e) => e.equipped);
  const stored = doc.equipment.filter(isStored);
  const backpack = doc.equipment.filter(
    (e) =>
      !e.equipped &&
      e.location !== STORED_LOCATION &&
      (e.location === undefined || !containerById.has(e.location)),
  );

  /** What Move does to an item where there are no containers: in and out of storage. */
  const toggleStored = (entry: EquipmentEntry) =>
    update((d) => {
      const it = d.equipment.find((x) => x.id === entry.id);
      if (it === undefined) return;
      if (it.location === STORED_LOCATION) {
        delete it.location;
      } else {
        it.equipped = false;
        it.location = STORED_LOCATION;
      }
    });

  const step = (entry: EquipmentEntry, by: 1 | -1) => {
    setStepped((ids) => new Set(ids).add(entry.id));
    update((d) => {
      const it = d.equipment.find((x) => x.id === entry.id);
      if (it !== undefined) it.qty = Math.max(1, it.qty + by);
    });
  };

  const removeItem = (entry: EquipmentEntry, name: string) => {
    const change = captureUpdate<CharacterDoc>(update, (d) => {
      d.equipment = d.equipment.filter((x) => x.id !== entry.id);
    });
    if (change === undefined) return;
    undo.offer(change.before, change.after, `Removed ${name}`);
    setUndoFocus((n) => n + 1);
  };

  /** A row's menu: everything done to an item now and then, so the row keeps its name. */
  const manageItem = async (
    entry: EquipmentEntry,
    name: string,
    offers: { equip: boolean; attune: boolean; another: boolean },
  ) => {
    const picked = await askChoice({
      title: name,
      options: [
        ...(offers.equip ? [{ id: 'equip', label: entry.equipped ? 'Unequip' : 'Equip' }] : []),
        ...(offers.attune
          ? [
              {
                id: 'attune',
                label: entry.attuned ? 'End attunement' : 'Attune',
                hint: `${String(attunedCount)} of 3 attuned`,
              },
            ]
          : []),
        ...(offers.another ? [{ id: 'another', label: 'Add another' }] : []),
        ...(entry.equipped
          ? []
          : containers.length > 0
            ? [{ id: 'move', label: 'Move' }]
            : isStored(entry)
              ? [{ id: 'store', label: 'Move to backpack' }]
              : [{ id: 'store', label: 'Store', hint: 'As in a Bag of Holding: weighs nothing' }]),
        { id: 'remove', label: 'Remove', danger: true },
      ],
    });
    if (picked === 'equip') {
      update((d) => {
        const it = d.equipment.find((x) => x.id === entry.id);
        if (it === undefined) return;
        it.equipped = !it.equipped;
        if (it.equipped) delete it.location;
      });
      setMoved(entry.id);
    } else if (picked === 'attune') {
      update((d) => {
        const it = d.equipment.find((x) => x.id === entry.id);
        if (it !== undefined) it.attuned = !it.attuned;
      });
    } else if (picked === 'another') {
      step(entry, 1);
    } else if (picked === 'move') {
      await moveItemToContainer(entry, name);
      setMoved(entry.id);
    } else if (picked === 'store') {
      toggleStored(entry);
      setMoved(entry.id);
    } else if (picked === 'remove') {
      removeItem(entry, name);
    }
  };

  // A row is its name, whole, over what the item is; the count to step where
  // it is carried by the count; and one menu for the rest, which names the
  // item it acts on. At a narrow width the two controls wrap under the name as
  // one group rather than squeeze it.
  const row = (entry: EquipmentEntry) => {
    const found = resolve(entry);
    const name = displayName(entry);
    // Equip and Attune show where they can change something: on gear that
    // does something worn, an item that asks attunement, and anything the
    // data cannot say about (a user custom item, one not found). Mundane
    // starting-equipment fallback notes ("sticks of incense", "prayer wheel")
    // are keepsakes rather than worn gear or magic items. One already equipped
    // or attuned keeps its control, so it can be undone.
    const startingNote =
      entry.custom?.note === 'from starting equipment' && entry.custom.attack === undefined;
    const canEquip =
      entry.equipped || (!startingNote && (found === undefined || equipMatters(found.entity)));
    const canAttune =
      entry.attuned || (!startingNote && (found === undefined || needsAttunement(found.entity)));
    // The engine's reading, so Items says what the sheet applies.
    const untrained = sheet.untrainedArmor.find((u) => u.id === entry.id)?.category;
    const counts = entry.qty > 1 || stepped.has(entry.id) || isCounted(found?.entity);
    const pool = sheet.resources.find((r) => r.key === itemChargeKey(entry.id));
    const spent = doc.play.resources.find((r) => r.key === pool?.key)?.used ?? 0;
    const caption = itemCaption(found?.entity, {
      qty: entry.qty,
      attuned: entry.attuned,
      charges:
        pool === undefined ? undefined : { left: Math.max(0, pool.max - spent), max: pool.max },
    });
    const attunement = attunementWords(found?.entity, entry.attuned);
    return (
      <div
        key={entry.id}
        className="flex min-h-14 flex-wrap items-center gap-x-1 py-1.5 pr-1 pl-4 text-body"
      >
        <div className="min-w-0 flex-1 basis-32">
          {/* Tapping the name reads the item, the same in-place drawer the
              pickers and the Play tab use. Nothing to open for a custom item. */}
          {found === undefined ? (
            <div className="text-body-strong wrap-anywhere">{name}</div>
          ) : (
            <EntityInfoSheet
              type={found.type}
              entity={found.entity}
              subtitle={sourceName(sourceOf(found.entity))}
              trigger={
                <button
                  type="button"
                  title="What does this do?"
                  className={`min-h-6 min-w-6 max-w-full text-left text-body-strong wrap-anywhere ${RULES} underline-offset-4 hover:decoration-ink`}
                >
                  {name}
                </button>
              }
            />
          )}
          {(caption !== '' || attunement !== undefined) && (
            <div className="flex flex-wrap items-center gap-x-1 text-caption text-ink-muted">
              {caption !== '' && <span>{caption}</span>}
              {caption !== '' && attunement !== undefined && <span aria-hidden="true">·</span>}
              {/* A lasting state, as Inspiration is: `guide` and a filled spark
                  when on, an outline in `ink-muted` when off, beside its word. */}
              {attunement !== undefined && (
                <span className="inline-flex items-center gap-1">
                  <Sparkle
                    size={12}
                    aria-hidden="true"
                    className={entry.attuned ? 'text-guide' : ''}
                    fill={entry.attuned ? 'currentColor' : 'none'}
                  />
                  {attunement}
                </span>
              )}
            </div>
          )}
          {entry.custom?.note !== undefined && (
            <div className="text-caption text-ink-muted wrap-anywhere">{entry.custom.note}</div>
          )}
          {missing(entry) && (
            <div className="flex flex-wrap items-center gap-x-1.5 text-caption text-ink-muted">
              <Badge tone="danger">Missing</Badge>
              Not in your books or homebrew any more, so it gives nothing.
            </div>
          )}
          {outsideFreeRules(entry) && (
            <div className="flex flex-wrap items-center gap-x-1.5">
              <NotInFreeRulesTag />
            </div>
          )}
        </div>
        {/* The menu drops under the count where large text leaves no room for both. */}
        <span className="ml-auto flex max-w-full flex-wrap items-center justify-end">
          {counts && (
            <>
              <button
                type="button"
                aria-label={`Decrease ${name} quantity`}
                // Off, not gone, at one: Remove in the menu takes the last one.
                aria-disabled={entry.qty <= 1}
                onClick={() => {
                  if (entry.qty > 1) step(entry, -1);
                }}
                className={STEP}
              >
                <span
                  aria-hidden="true"
                  className={`${STEP_FACE} ${entry.qty <= 1 ? 'text-ink-faint' : 'text-ink'}`}
                >
                  −
                </span>
              </button>
              <span className="min-w-7 px-0.5 text-center text-body-strong tabular-nums">
                <span className="sr-only">Quantity </span>
                {entry.qty}
              </span>
              <button
                type="button"
                aria-label={`Increase ${name} quantity`}
                onClick={() => step(entry, 1)}
                className={STEP}
              >
                <span aria-hidden="true" className={`${STEP_FACE} text-ink`}>
                  +
                </span>
              </button>
            </>
          )}
          <button
            type="button"
            data-item-menu={entry.id}
            // A container of the same name has a Manage button of its own.
            aria-label={`Options for ${name}`}
            aria-haspopup="dialog"
            title="Item options"
            onClick={() =>
              void manageItem(entry, name, {
                equip: canEquip,
                attune: canAttune,
                another: !counts,
              })
            }
            className="inline-flex min-h-tap min-w-tap items-center justify-center rounded-control text-ink-muted transition-colors duration-120 hover:bg-surface-raised hover:text-ink"
          >
            <Ellipsis size={16} aria-hidden="true" />
          </button>
        </span>
        {/* A line of its own under the row, the whole width, so it reads in a few lines. */}
        {untrained !== undefined && (
          <p className="flex basis-full gap-1 pb-1 text-caption text-guide">
            <AlertTriangle size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
            {untrainedSays(untrained, doc.rulesVersion, armorApplied)}
          </p>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Under the header while it is up. Empty, it stays mounted, as a live
          region has to be, and gives back the gap it would leave. */}
      <div {...bar} className="sticky top-(--sheet-header-h,0px) z-10 has-[>:empty]:-mb-6">
        <UndoBar
          pending={undo.pending}
          undone={undo.undone}
          onUndo={() => void undo.run()}
          focusRequest={undoFocus}
        />
      </div>
      <section className="flex flex-col gap-2">
        <h2 className={`flex items-baseline justify-between gap-2 ${H2}`}>
          Equipped
          {/* Over three is allowed and flagged, in the guide's gold. */}
          <span
            className={`text-caption tabular-nums ${
              attunedCount > 3 ? 'font-semibold text-guide' : 'font-normal text-ink-muted'
            }`}
          >
            attunement {attunedCount}/3
          </span>
        </h2>
        <div className={listClass}>
          {equipped.length === 0 && (
            <p className="px-4 py-3 text-body text-ink-muted">Nothing equipped.</p>
          )}
          {equipped.map(row)}
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className={`flex items-baseline justify-between gap-2 ${H2}`}>
          Backpack
          {(carried > 0 || excludedWeight > 0) && (
            <span className="font-normal text-caption text-ink-muted tabular-nums">
              carrying {formatWeight(carried)}
              {excludedWeight > 0 ? ` · ${formatWeight(excludedWeight)} stored` : ''}
            </span>
          )}
        </h2>
        <div className={listClass}>
          {backpack.length === 0 && (
            <p className="px-4 py-3 text-body text-ink-muted">Backpack is empty.</p>
          )}
          {backpack.map(row)}
        </div>
      </section>

      {containers.map((container) => {
        const items = doc.equipment.filter((e) => !e.equipped && e.location === container.id);
        const weight = containerWeights.get(container.id) ?? 0;
        return (
          <section key={container.id} className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-1">
              <h2 className="min-w-0 text-heading wrap-anywhere">{container.name}</h2>
              <div className="ml-auto flex items-center gap-1">
                <span className="text-caption text-ink-muted tabular-nums">
                  {items.length === 0
                    ? 'Empty'
                    : weight > 0
                      ? formatWeight(weight)
                      : `${items.length} ${items.length === 1 ? 'item' : 'items'}`}
                  {container.weightless ? ' · weightless' : ''}
                </span>
                <button
                  type="button"
                  aria-label={`Manage ${container.name}`}
                  aria-haspopup="dialog"
                  title="Container options"
                  onClick={() => void manageContainer(container)}
                  className="inline-flex min-h-tap min-w-tap items-center justify-center rounded-control text-ink-muted transition-colors duration-120 hover:bg-surface-raised hover:text-ink"
                >
                  <Ellipsis size={16} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className={listClass}>
              {items.length === 0 && (
                <p className="px-4 py-3 text-body text-ink-muted">
                  No items here yet. Move one here from its menu.
                </p>
              )}
              {items.map(row)}
            </div>
          </section>
        );
      })}

      {stored.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className={`flex items-baseline justify-between gap-2 ${H2}`}>
            Stored / Bag of Holding
            {legacyStoredWeight > 0 && (
              <span className="font-normal text-caption text-ink-muted tabular-nums">
                {formatWeight(legacyStoredWeight)} excluded
              </span>
            )}
          </h2>
          <div className={listClass}>{stored.map(row)}</div>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 basis-36">
          <AddItemDrawer
            sources={doc.allowedSources}
            switches={doc.sourceSwitches}
            onAdd={(entry) => update((d) => void d.equipment.push(entry))}
          />
        </div>
        <button
          ref={containerTriggerRef}
          type="button"
          aria-haspopup="dialog"
          onClick={() => handleContainerOpenChange(true)}
          className={`${buttonClass({ variant: 'outline' })} shrink-0`}
        >
          <FolderPlus size={16} aria-hidden /> Add container
        </button>
      </div>

      <Sheet.Root open={containerOpen} onOpenChange={handleContainerOpenChange}>
        <Sheet.Portal>
          <Sheet.Scrim />
          <Sheet.Panel
            aria-describedby={undefined}
            className="flex max-h-[85dvh] flex-col"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              containerTriggerRef.current?.focus();
            }}
          >
            <Sheet.Heading close>Add container</Sheet.Heading>
            <Sheet.Body className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <div className="flex flex-col gap-1">
                  <span className="text-label text-ink-muted">Quick add · weightless</span>
                  {/* biome-ignore lint/a11y/useSemanticElements: a group of preset action chips */}
                  <div
                    role="group"
                    aria-label="Quick add weightless containers"
                    className="-mx-1.5 flex flex-wrap"
                  >
                    {CONTAINER_PRESETS.filter((preset) => preset.weightless).map((preset) => (
                      <Chip
                        key={preset.name}
                        tone="outline"
                        onClick={() => addContainer(preset.name, preset.weightless)}
                      >
                        {preset.name}
                      </Chip>
                    ))}
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-label text-ink-muted">Quick add · carried</span>
                  {/* biome-ignore lint/a11y/useSemanticElements: a group of preset action chips */}
                  <div
                    role="group"
                    aria-label="Quick add carried containers"
                    className="-mx-1.5 flex flex-wrap"
                  >
                    {CONTAINER_PRESETS.filter((preset) => !preset.weightless).map((preset) => (
                      <Chip
                        key={preset.name}
                        tone="outline"
                        onClick={() => addContainer(preset.name, preset.weightless)}
                      >
                        {preset.name}
                      </Chip>
                    ))}
                  </div>
                </div>
              </div>
              <form
                className="flex flex-col gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  addContainer(containerName, containerWeightless);
                }}
              >
                <TextField
                  label="Custom container name"
                  value={containerName}
                  onChange={(e) => setContainerName(e.target.value)}
                  placeholder="For example, Handy Haversack"
                />
                <label className="flex min-h-tap cursor-pointer items-center gap-2.5 text-body">
                  <input
                    type="checkbox"
                    checked={containerWeightless}
                    onChange={(e) => setContainerWeightless(e.target.checked)}
                    className="size-4 shrink-0 accent-ink"
                  />
                  <span>Weightless (exclude contents from carried weight)</span>
                </label>
                <Button type="submit" variant="brand" block disabled={containerName.trim() === ''}>
                  Create container
                </Button>
              </form>
            </Sheet.Body>
            <Sheet.CloseButton />
          </Sheet.Panel>
        </Sheet.Portal>
      </Sheet.Root>

      <section className="flex flex-col gap-2">
        <h2 className={H2}>Currency</h2>
        <div className="grid grid-cols-5 gap-2">
          {COINS.map((coin) => (
            <label
              key={coin}
              className="flex flex-col items-center gap-1 rounded-control bg-surface px-1 pt-2 pb-1 shadow-card ring ring-line ring-inset"
            >
              <span className="text-ink-muted text-overline uppercase">{coin}</span>
              <input
                inputMode="numeric"
                value={doc.play.currency[coin]}
                onChange={(e) => {
                  const n = Number.parseInt(e.target.value || '0', 10);
                  if (!Number.isNaN(n))
                    update((d) => void (d.play.currency[coin] = Math.max(0, n)));
                }}
                className="h-8 w-full rounded-chip bg-transparent text-center font-semibold tabular-nums hover:bg-surface-raised"
              />
            </label>
          ))}
        </div>
      </section>
    </div>
  );
}
