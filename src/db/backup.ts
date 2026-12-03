import { invalidateRegistry } from '@/data5e/registry';
import { readPackLocal } from '@/data5e/rulePack';
import { TABLE_RULES, type TableRuleChoices, type TableRuleId } from '@/engine/castGuidance';
import { MigrationError, migrateCharacter } from '@/engine/migrate';
import type { CharacterDoc } from '@/engine/types';
import { CONDITION_MOTION_KEY, setAnimateConditions } from '@/lib/conditionMotion';
import {
  assertCharacterDoc,
  assertHomebrewFile,
  assertJsonWithinLimits,
  homebrewEntityCounts,
  type JsonLimits,
  sanitizeCharacterAvatar,
  ValidationError,
} from '@/lib/guards';
import { SHOW_SAVES_KEY, setShowSaves } from '@/lib/playPrefs';
import { setQuickRoll } from '@/lib/quickRoll';
import { QUICK_ROLL_KEY, quickRollStoredOn } from '@/lib/quickRollKey';
import { randomId } from '@/lib/randomId';
import { setThemeChoice, THEME_KEY, type ThemeChoice } from '@/lib/theme';
import { ONBOARDING_KEY, onboardingStore } from '@/stores/onboarding';
import { setAppTableRule } from '@/stores/tableRules';
import { partitionCharacterRows } from './characterRepo';
import { db, type HomebrewFileRow, type SettingRow } from './db';
import { partitionHomebrewRows, putHomebrewRow, withContent } from './homebrewRepo';
import { DB_INSTANCE_KEY } from './lifecycle';

/** Envelope format identifier for full-device backups. */
export const BACKUP_FORMAT = 'cast-guidance-backup@1' as const;

const BACKUP_FORMAT_PREFIX = 'cast-guidance-backup@';

/**
 * Structural bounds for a full-device backup file. Generous enough for a
 * roster with portraits and multiple homebrew collections while refusing
 * adversarial or corrupted payloads before touching IndexedDB.
 */
export const BACKUP_LIMITS: JsonLimits & {
  readonly maxImportBytes: number;
  readonly maxCharacters: number;
  readonly maxHomebrewFiles: number;
  readonly maxSettings: number;
} = {
  maxImportBytes: 32 * 1024 * 1024,
  maxNodes: 1_000_000,
  maxDepth: 64,
  maxStringLength: 200_000,
  maxCharacters: 500,
  maxHomebrewFiles: 256,
  maxSettings: 256,
};

/**
 * Device-local and transient `db.settings` keys that must never leave a device
 * or overwrite another device's database lifecycle or dataset cache state.
 */
const TRANSIENT_SETTING_KEYS: ReadonlySet<string> = new Set([
  DB_INSTANCE_KEY,
  'dataTag',
  'dataTagRollback',
  'dataTagRejected',
  'dataTagList',
]);

/**
 * User preferences stored in `localStorage` under `cast-guidance:` keys
 * (excluding transient session/cache keys like the save journal, creator draft,
 * and one-time offline notice).
 */
const TABLE_RULE_KEY_TO_ID: Readonly<Record<string, TableRuleId>> = {
  'cast-guidance:table-rule:critDamage': 'critDamage',
  'cast-guidance:table-rule:restLength': 'restLength',
  'cast-guidance:table-rule:hpEachLevel': 'hpEachLevel',
  'cast-guidance:table-rule:hpOnLongRest': 'hpOnLongRest',
  'cast-guidance:table-rule:flanking': 'flanking',
  'cast-guidance:one-use-dice': 'oneUseDice',
  'cast-guidance:table-rule:armorTraining': 'armorTraining',
};

const BACKUP_LOCAL_STORAGE_KEYS: ReadonlySet<string> = new Set([
  THEME_KEY,
  CONDITION_MOTION_KEY,
  ONBOARDING_KEY,
  QUICK_ROLL_KEY,
  // One setting for every character. Which Play sections a character has
  // folded stays on its device and is not carried.
  SHOW_SAVES_KEY,
  ...Object.keys(TABLE_RULE_KEY_TO_ID),
]);

const UNSAFE_KEYS: ReadonlySet<string> = new Set(['__proto__', 'prototype', 'constructor']);

export interface FullBackupEnvelope {
  $format: typeof BACKUP_FORMAT;
  exportedAt: string;
  characters: CharacterDoc[];
  homebrewFiles: HomebrewFileRow[];
  settings: SettingRow[];
}

export interface BackupSummary {
  characterCount: number;
  homebrewCount: number;
  settingCount: number;
}

export interface ParsedFullBackup {
  exportedAt: string;
  characters: CharacterDoc[];
  homebrewFiles: HomebrewFileRow[];
  settings: SettingRow[];
  summary: BackupSummary;
}

export type RestoreMode = 'merge' | 'replace';

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isLaterBackupFormat(format: unknown): boolean {
  if (typeof format !== 'string' || !format.startsWith(BACKUP_FORMAT_PREFIX)) return false;
  const version = format.slice(BACKUP_FORMAT_PREFIX.length);
  const current = Number(BACKUP_FORMAT.slice(BACKUP_FORMAT_PREFIX.length));
  return /^[1-9]\d*$/.test(version) && Number(version) > current;
}

function assertNoUnsafeKeys(value: unknown, maxDepth: number, depth = 0): void {
  if (depth > maxDepth) {
    throw new ValidationError(`backup nests deeper than ${maxDepth} levels`);
  }
  if (Array.isArray(value)) {
    for (const item of value) assertNoUnsafeKeys(item, maxDepth, depth + 1);
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      if (UNSAFE_KEYS.has(key)) {
        throw new ValidationError(`backup contains an unsafe property name "${key}"`);
      }
      assertNoUnsafeKeys((value as Record<string, unknown>)[key], maxDepth, depth + 1);
    }
  }
}

function readBackupLocalStorageSettings(): SettingRow[] {
  if (typeof localStorage === 'undefined') return [];
  const rows: SettingRow[] = [];
  try {
    for (const key of BACKUP_LOCAL_STORAGE_KEYS) {
      const value = localStorage.getItem(key);
      if (value !== null) rows.push({ key, value });
    }
  } catch {
    // Blocked storage: export Dexie settings alone.
  }
  return rows;
}

function applyBackupLocalStorageSettings(
  localSettings: readonly SettingRow[],
  mode: RestoreMode,
): void {
  if (typeof localStorage === 'undefined') return;
  const incoming = new Map<string, string>();
  for (const row of localSettings) {
    if (BACKUP_LOCAL_STORAGE_KEYS.has(row.key) && typeof row.value === 'string') {
      incoming.set(row.key, row.value);
    }
  }

  try {
    if (mode === 'replace') {
      for (const key of BACKUP_LOCAL_STORAGE_KEYS) {
        if (incoming.has(key)) continue;
        if (key === CONDITION_MOTION_KEY) {
          setAnimateConditions(true);
        } else if (key === ONBOARDING_KEY) {
          onboardingStore.getState().reopen();
        } else if (key === SHOW_SAVES_KEY) {
          setShowSaves(false);
        } else if (key === QUICK_ROLL_KEY) {
          setQuickRoll(false);
        } else if (Object.hasOwn(TABLE_RULE_KEY_TO_ID, key)) {
          const id = TABLE_RULE_KEY_TO_ID[key];
          if (id !== undefined) setAppTableRule(id, undefined);
        } else {
          localStorage.removeItem(key);
        }
      }
    }

    for (const [key, value] of incoming) {
      if (key === THEME_KEY) {
        if (value === 'system' || value === 'light' || value === 'dark') {
          if (typeof document !== 'undefined') setThemeChoice(value as ThemeChoice);
          else localStorage.setItem(key, value);
        }
      } else if (key === CONDITION_MOTION_KEY) {
        setAnimateConditions(value !== 'off');
      } else if (key === ONBOARDING_KEY) {
        localStorage.setItem(key, value);
        try {
          const parsed: unknown = JSON.parse(value);
          if (isPlainObject(parsed) && parsed.v === 1) {
            onboardingStore.setState({ dismissed: true });
          }
        } catch {
          // Leave store as-is for unreadable JSON.
        }
      } else if (key === SHOW_SAVES_KEY) {
        // Through the setter, so an open Play tab shows or hides the strip now
        // (a restore does not reload the app).
        setShowSaves(value === '1');
      } else if (key === QUICK_ROLL_KEY) {
        // Through the setter too, so the Settings switch and every roll button
        // follow at once.
        setQuickRoll(quickRollStoredOn(value));
      } else if (Object.hasOwn(TABLE_RULE_KEY_TO_ID, key)) {
        const id = TABLE_RULE_KEY_TO_ID[key];
        if (id !== undefined && (TABLE_RULES[id] as readonly string[]).includes(value)) {
          setAppTableRule(id, value as TableRuleChoices[typeof id]);
        }
      } else {
        localStorage.setItem(key, value);
      }
    }
  } catch {
    // Blocked or full localStorage must not fail an already-committed Dexie restore.
  }
}

/**
 * Snapshot all characters, homebrew collections (metadata + JSON content), and
 * user settings on this device into a portable JSON envelope.
 */
export async function exportFullBackup(): Promise<FullBackupEnvelope> {
  const { characters, homebrewFiles, dbSettings } = await db.transaction(
    'r',
    db.characters,
    db.homebrewFiles,
    db.homebrewJson,
    db.settings,
    async () => {
      const charRows = await db.characters.toArray();
      const brewRows = await withContent(await db.homebrewFiles.toArray());
      const settingRows = await db.settings.toArray();
      return {
        characters: partitionCharacterRows(charRows).characters,
        homebrewFiles: partitionHomebrewRows(brewRows).files as HomebrewFileRow[],
        dbSettings: settingRows.filter((row) => !TRANSIENT_SETTING_KEYS.has(row.key)),
      };
    },
  );
  const localSettings = readBackupLocalStorageSettings();
  return {
    $format: BACKUP_FORMAT,
    exportedAt: new Date().toISOString(),
    characters,
    homebrewFiles,
    settings: [...dbSettings, ...localSettings],
  };
}

function parseCharacterEntry(raw: unknown, index: number): CharacterDoc {
  if (!isPlainObject(raw)) {
    throw new ValidationError(`Character #${index + 1} is invalid: expected an object.`);
  }
  const { revision: _, ...withoutRev } = raw;
  const cleaned = sanitizeCharacterAvatar(withoutRev);
  try {
    assertCharacterDoc(cleaned);
    return migrateCharacter(cleaned);
  } catch (err) {
    const reason =
      err instanceof ValidationError || err instanceof MigrationError
        ? err.message
        : err instanceof Error
          ? err.message
          : String(err);
    throw new ValidationError(`Character #${index + 1} is invalid: ${reason}`);
  }
}

function parseHomebrewEntry(raw: unknown, index: number): HomebrewFileRow {
  const label = `Homebrew collection #${index + 1}`;
  if (!isPlainObject(raw)) {
    throw new ValidationError(`${label} is invalid: expected an object.`);
  }
  if (typeof raw.id !== 'string' || raw.id.trim() === '') {
    throw new ValidationError(`${label} is missing a valid id.`);
  }
  if (typeof raw.fileName !== 'string' || raw.fileName.trim() === '') {
    throw new ValidationError(`${label} is missing a file name.`);
  }
  if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') {
    throw new ValidationError(`${label} has an invalid enabled flag.`);
  }
  if (raw.editable !== undefined && typeof raw.editable !== 'boolean') {
    throw new ValidationError(`${label} has an invalid editable flag.`);
  }
  if (
    raw.addedAt !== undefined &&
    (typeof raw.addedAt !== 'number' || !Number.isFinite(raw.addedAt))
  ) {
    throw new ValidationError(`${label} has an invalid timestamp.`);
  }
  if (raw.rev !== undefined && (typeof raw.rev !== 'number' || !Number.isFinite(raw.rev))) {
    throw new ValidationError(`${label} has an invalid revision number.`);
  }
  let validated: { meta: { sources: Array<{ json: string }> }; json: Record<string, unknown> };
  try {
    validated = assertHomebrewFile(raw.json);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new ValidationError(`${label} is invalid: ${reason}`);
  }

  const editable = raw.editable === true;
  const sourceIds =
    Array.isArray(raw.sourceIds) && raw.sourceIds.every((s) => typeof s === 'string')
      ? raw.sourceIds
      : validated.meta.sources.map((s) => s.json);
  const counts = homebrewEntityCounts(validated.json);
  const pack = readPackLocal(raw.pack);

  return {
    id: raw.id,
    fileName: raw.fileName,
    ...(typeof raw.url === 'string' ? { url: raw.url } : {}),
    json: validated.json,
    enabled: raw.enabled !== false,
    editable,
    sourceIds,
    counts,
    addedAt: typeof raw.addedAt === 'number' ? raw.addedAt : 0,
    ...(typeof raw.rev === 'number' ? { rev: raw.rev } : {}),
    ...(typeof raw.book === 'string' && raw.book !== '' ? { book: raw.book } : {}),
    ...(typeof raw.title === 'string' && raw.title.trim() !== ''
      ? { title: raw.title.trim() }
      : {}),
    ...(raw.subset === true ? { subset: true as const } : {}),
    ...(!editable && typeof raw.key === 'string' && raw.key !== '' ? { key: raw.key } : {}),
    ...(pack === undefined ? {} : { pack }),
    ...(editable && raw.role === 'changes' ? { role: 'changes' as const } : {}),
  };
}

function parseSettingEntry(raw: unknown, index: number): SettingRow | undefined {
  if (!isPlainObject(raw)) {
    throw new ValidationError(`Setting #${index + 1} is invalid: expected an object.`);
  }
  if (typeof raw.key !== 'string' || raw.key.trim() === '') {
    throw new ValidationError(`Setting #${index + 1} is missing a key.`);
  }
  if (!Object.hasOwn(raw, 'value')) {
    throw new ValidationError(`Setting "${raw.key}" is missing a value.`);
  }
  if (TRANSIENT_SETTING_KEYS.has(raw.key)) return undefined;
  if (raw.key.startsWith('cast-guidance:')) {
    if (!BACKUP_LOCAL_STORAGE_KEYS.has(raw.key) || typeof raw.value !== 'string') {
      return undefined;
    }
  }
  return { key: raw.key, value: raw.value };
}

/**
 * Strictly validate an untrusted backup payload without mutating `raw` or
 * touching IndexedDB. Throws {@link ValidationError} with a clear human message
 * when the file is malformed, adversarial, or from a newer backup version.
 */
export function parseFullBackup(raw: unknown): ParsedFullBackup {
  assertJsonWithinLimits(raw, BACKUP_LIMITS, 'backup');
  assertNoUnsafeKeys(raw, BACKUP_LIMITS.maxDepth);

  if (!isPlainObject(raw)) {
    throw new ValidationError('This is not a Cast Guidance backup file.');
  }
  if (raw.$format !== BACKUP_FORMAT) {
    throw new ValidationError(
      isLaterBackupFormat(raw.$format)
        ? 'This backup file is from a newer version of Cast Guidance. Update the app, then restore it again.'
        : 'This is not a Cast Guidance backup file.',
    );
  }
  if (typeof raw.exportedAt !== 'string' || raw.exportedAt.trim() === '') {
    throw new ValidationError('This backup file is missing its export date.');
  }
  if (!Array.isArray(raw.characters)) {
    throw new ValidationError('This backup file has an invalid characters list.');
  }
  if (raw.characters.length > BACKUP_LIMITS.maxCharacters) {
    throw new ValidationError(
      `This backup file contains more than ${BACKUP_LIMITS.maxCharacters} characters.`,
    );
  }
  if (!Array.isArray(raw.homebrewFiles)) {
    throw new ValidationError('This backup file has an invalid homebrew list.');
  }
  if (raw.homebrewFiles.length > BACKUP_LIMITS.maxHomebrewFiles) {
    throw new ValidationError(
      `This backup file contains more than ${BACKUP_LIMITS.maxHomebrewFiles} homebrew collections.`,
    );
  }
  if (!Array.isArray(raw.settings)) {
    throw new ValidationError('This backup file has an invalid settings list.');
  }
  if (raw.settings.length > BACKUP_LIMITS.maxSettings) {
    throw new ValidationError(
      `This backup file contains more than ${BACKUP_LIMITS.maxSettings} settings.`,
    );
  }

  const characters = raw.characters.map((entry, i) => parseCharacterEntry(entry, i));
  const homebrewFiles = raw.homebrewFiles.map((entry, i) => parseHomebrewEntry(entry, i));
  const settings: SettingRow[] = [];
  for (let i = 0; i < raw.settings.length; i += 1) {
    const parsed = parseSettingEntry(raw.settings[i], i);
    if (parsed !== undefined) settings.push(parsed);
  }

  return {
    exportedAt: raw.exportedAt,
    characters,
    homebrewFiles,
    settings,
    summary: {
      characterCount: characters.length,
      homebrewCount: homebrewFiles.length,
      settingCount: settings.length,
    },
  };
}

/**
 * Restore a validated full backup inside a single Dexie transaction, then
 * invalidate the in-memory data registry so restored homebrew and settings take
 * effect immediately.
 *
 * - `merge`: upserts characters, homebrew, and user settings by key/id; keeps
 *   other existing local items intact.
 * - `replace`: clears existing characters, character history, homebrew, and
 *   non-transient user settings before writing the backup contents (always
 *   preserving device-local `dbInstance` and cached dataset metadata).
 */
export async function restoreFullBackup(
  parsed: ParsedFullBackup,
  mode: RestoreMode = 'merge',
): Promise<BackupSummary> {
  const dbSettings: SettingRow[] = [];
  const localSettings: SettingRow[] = [];
  for (const row of parsed.settings) {
    if (TRANSIENT_SETTING_KEYS.has(row.key)) continue;
    if (row.key.startsWith('cast-guidance:')) {
      if (BACKUP_LOCAL_STORAGE_KEYS.has(row.key) && typeof row.value === 'string') {
        localSettings.push(row);
      }
    } else {
      dbSettings.push(row);
    }
  }

  await db.transaction(
    'rw',
    db.characters,
    db.characterHistory,
    db.homebrewFiles,
    db.homebrewJson,
    db.settings,
    async () => {
      if (mode === 'replace') {
        await db.characters.clear();
        await db.characterHistory.clear();
        await db.homebrewFiles.clear();
        await db.homebrewJson.clear();
        const existingKeys = await db.settings.toCollection().primaryKeys();
        const removable = existingKeys.filter((k) => !TRANSIENT_SETTING_KEYS.has(k));
        if (removable.length > 0) await db.settings.bulkDelete(removable);
      }

      if (parsed.characters.length > 0) {
        await db.characters.bulkPut(
          parsed.characters.map((doc) => ({ ...doc, revision: randomId() })),
        );
      }
      for (const row of parsed.homebrewFiles) {
        await putHomebrewRow(row, 'put');
      }
      if (dbSettings.length > 0) {
        await db.settings.bulkPut(dbSettings);
      }
    },
  );

  applyBackupLocalStorageSettings(localSettings, mode);
  invalidateRegistry();
  return parsed.summary;
}
