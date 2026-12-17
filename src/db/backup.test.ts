import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  TABLE_RULE_DEFS,
  TABLE_RULE_IDS,
  TABLE_RULES,
  type TableRuleChoices,
} from '@/engine/tableRuleDefs';
import { newCharacterDoc } from '@/engine/types';
import { MAX_AVATAR_DATA_URL_BYTES } from '@/lib/avatar';
import { ValidationError } from '@/lib/guards';
import { appTableRules, setAppTableRule } from '@/stores/tableRules';
import { onHomebrewChanged } from './changes';
import { db, type HomebrewFileRow } from './db';
import { homebrewRepo, putHomebrewRow } from './homebrewRepo';
import { DB_INSTANCE_KEY } from './lifecycle';

/** Every committed homebrew write, as the registry hears of it to rebuild. */
const homebrewChanged = vi.fn();
onHomebrewChanged(homebrewChanged);

const { BACKUP_FORMAT, exportFullBackup, parseFullBackup, restoreFullBackup } = await import(
  './backup'
);

function makeHomebrew(
  id: string,
  sourceId: string,
  spellName: string,
  extra: Partial<HomebrewFileRow> = {},
): HomebrewFileRow {
  return {
    id,
    fileName: `${sourceId.toLowerCase()}.json`,
    json: {
      _meta: { sources: [{ json: sourceId, abbreviation: sourceId, full: `${sourceId} Book` }] },
      spell: [{ name: spellName, source: sourceId, level: 1 }],
    },
    enabled: true,
    editable: false,
    sourceIds: [sourceId],
    counts: { spell: 1 },
    addedAt: 1_700_000_000_000,
    ...extra,
  };
}

/** A `localStorage` over `store`, for a test to put in place of the real one. */
function memoryStorage(store: Map<string, string>): Storage {
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => [...store.keys()][i] ?? null,
    removeItem: (k: string) => void store.delete(k),
    setItem: (k: string, v: string) => void store.set(k, v),
  };
}

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  homebrewChanged.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('exportFullBackup', () => {
  it('exports characters (without revision), homebrew with JSON bodies, and user settings only', async () => {
    const aria = newCharacterDoc('char-1', 'Aria', 'v2.41.0');
    aria.avatar = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
    await db.characters.put({ ...aria, revision: 'rev-secret' });

    const brew = makeHomebrew('brew-1', 'MYBREW', 'Spark Bolt', {
      editable: true,
      pack: { appliesTo: { characters: ['char-1'], appDefault: true }, order: 1 },
    });
    await db.transaction('rw', db.homebrewFiles, db.homebrewJson, () => putHomebrewRow(brew));

    await db.settings.bulkPut([
      { key: 'sourcePolicy', value: { mode: 'only', sources: ['PHB', 'XPHB'] } },
      { key: DB_INSTANCE_KEY, value: 'device-instance-1' },
      { key: 'dataTag', value: 'v2.41.0' },
      { key: 'dataTagRollback', value: { prev: 'v2.40.0', to: 'v2.41.0', starts: 1 } },
      { key: 'dataTagRejected', value: { tag: 'v2.42.0', dismissed: false } },
      { key: 'dataTagList', value: { tags: ['v2.41.0'], checkedAt: 123 } },
    ]);

    const envelope = await exportFullBackup();

    expect(envelope.$format).toBe(BACKUP_FORMAT);
    expect(Number.isNaN(Date.parse(envelope.exportedAt))).toBe(false);

    expect(envelope.characters).toHaveLength(1);
    expect(envelope.characters[0]?.id).toBe('char-1');
    expect(envelope.characters[0]?.avatar).toBe(aria.avatar);
    expect('revision' in (envelope.characters[0] as unknown as Record<string, unknown>)).toBe(
      false,
    );

    expect(envelope.homebrewFiles).toHaveLength(1);
    expect(envelope.homebrewFiles[0]?.id).toBe('brew-1');
    expect(envelope.homebrewFiles[0]?.editable).toBe(true);
    expect(envelope.homebrewFiles[0]?.pack).toEqual({
      appliesTo: { characters: ['char-1'], appDefault: true },
      order: 1,
    });
    expect(envelope.homebrewFiles[0]?.json).toEqual(brew.json);

    expect(envelope.settings).toEqual([
      { key: 'sourcePolicy', value: { mode: 'only', sources: ['PHB', 'XPHB'] } },
    ]);
  });
});

describe('parseFullBackup', () => {
  it('validates a round-tripped backup and computes exact summary counts', async () => {
    const hero = newCharacterDoc('h1', 'Hero', 'v2.41.0');
    await db.characters.put(hero);
    await db.transaction('rw', db.homebrewFiles, db.homebrewJson, () =>
      putHomebrewRow(makeHomebrew('hb1', 'HB1', 'Glow')),
    );
    await db.settings.put({ key: 'sourcePolicy', value: { mode: 'all', except: ['UA'] } });

    const serialized = JSON.stringify(await exportFullBackup());
    const parsed = parseFullBackup(JSON.parse(serialized));

    expect(parsed.summary).toEqual({
      characterCount: 1,
      homebrewCount: 1,
      settingCount: 1,
    });
    expect(parsed.characters[0]?.name).toBe('Hero');
    expect(parsed.homebrewFiles[0]?.sourceIds).toEqual(['HB1']);
    expect(parsed.settings[0]?.key).toBe('sourcePolicy');
  });

  it('rejects non-objects, wrong format, newer format versions, and malformed fields', () => {
    expect(() => parseFullBackup(null)).toThrowError(ValidationError);
    expect(() => parseFullBackup([])).toThrowError(ValidationError);
    expect(() => parseFullBackup({ $format: 'other@1' })).toThrowError(
      /not a Cast Guidance backup file/,
    );
    expect(() =>
      parseFullBackup({
        $format: 'cast-guidance-backup@2',
        exportedAt: '2026-01-01T00:00:00.000Z',
        characters: [],
        homebrewFiles: [],
        settings: [],
      }),
    ).toThrowError(/newer version of Cast Guidance/);

    const base = {
      $format: BACKUP_FORMAT,
      exportedAt: '2026-01-01T00:00:00.000Z',
      characters: [],
      homebrewFiles: [],
      settings: [],
    };
    expect(() => parseFullBackup({ ...base, exportedAt: '' })).toThrowError(/export date/);
    expect(() => parseFullBackup({ ...base, characters: 'nope' })).toThrowError(/characters/);
    expect(() => parseFullBackup({ ...base, homebrewFiles: {} })).toThrowError(/homebrew/);
    expect(() => parseFullBackup({ ...base, settings: null })).toThrowError(/settings/);
  });

  it('rejects prototype pollution keys in parsed JSON', () => {
    const hostile = JSON.parse(
      `{"$format":"${BACKUP_FORMAT}","exportedAt":"2026-01-01T00:00:00.000Z","characters":[],"homebrewFiles":[],"settings":[{"key":"x","value":{"__proto__":{"polluted":true}}}]}`,
    );
    expect(() => parseFullBackup(hostile)).toThrowError(/unsafe property name/);

    const ctor = JSON.parse(
      `{"$format":"${BACKUP_FORMAT}","exportedAt":"2026-01-01T00:00:00.000Z","characters":[],"homebrewFiles":[],"settings":[],"constructor":{}}`,
    );
    expect(() => parseFullBackup(ctor)).toThrowError(/unsafe property name/);
  });

  it('rejects invalid characters, invalid homebrew, and invalid settings with clear messages', () => {
    const base = {
      $format: BACKUP_FORMAT,
      exportedAt: '2026-01-01T00:00:00.000Z',
      characters: [],
      homebrewFiles: [],
      settings: [],
    };
    expect(() => parseFullBackup({ ...base, characters: [{ id: '', name: 'Bad' }] })).toThrowError(
      /Character #1 is invalid/,
    );

    expect(() =>
      parseFullBackup({
        ...base,
        characters: [{ ...newCharacterDoc('c1', 'Future', 't'), schemaVersion: 99 }],
      }),
    ).toThrowError(/Character #1 is invalid.*newer/);

    expect(() =>
      parseFullBackup({
        ...base,
        homebrewFiles: [{ id: 'hb', fileName: 'bad.json', json: { spell: [] } }],
      }),
    ).toThrowError(/Homebrew collection #1 is invalid/);

    expect(() => parseFullBackup({ ...base, settings: [{ key: 'sourcePolicy' }] })).toThrowError(
      /missing a value/,
    );
  });

  it('strips invalid or oversized character avatars and transient settings safely', () => {
    const validAvatar = 'data:image/png;base64,iVBORw0KGgo=';
    const oversizedAvatar = `data:image/jpeg;base64,${'A'.repeat(MAX_AVATAR_DATA_URL_BYTES)}`;
    const parsed = parseFullBackup({
      $format: BACKUP_FORMAT,
      exportedAt: '2026-01-01T00:00:00.000Z',
      characters: [
        { ...newCharacterDoc('c1', 'Good', 't'), avatar: validAvatar },
        { ...newCharacterDoc('c2', 'Svg', 't'), avatar: 'data:image/svg+xml;base64,PHN2Zz4=' },
        { ...newCharacterDoc('c3', 'Huge', 't'), avatar: oversizedAvatar },
      ],
      homebrewFiles: [],
      settings: [
        { key: 'sourcePolicy', value: { mode: 'all', except: [] } },
        { key: DB_INSTANCE_KEY, value: 'foreign-instance' },
        { key: 'dataTag', value: 'v2.99.0' },
        { key: 'dataTagRollback', value: { prev: 'a', to: 'b', starts: 1 } },
      ],
    });

    expect(parsed.characters[0]?.avatar).toBe(validAvatar);
    expect(parsed.characters[1]?.avatar).toBeUndefined();
    expect(parsed.characters[2]?.avatar).toBeUndefined();
    expect(parsed.settings).toEqual([{ key: 'sourcePolicy', value: { mode: 'all', except: [] } }]);
    expect(parsed.summary.settingCount).toBe(1);
  });
});

describe('restoreFullBackup', () => {
  it('merges characters, homebrew (both tables), and user settings without touching device metadata', async () => {
    // Existing data on target device.
    await db.characters.bulkPut([
      { ...newCharacterDoc('c1', 'Aria Old', 't'), revision: 'old-rev' },
      { ...newCharacterDoc('c-local', 'Borin Local', 't'), revision: 'local-rev' },
    ]);
    await db.transaction('rw', db.homebrewFiles, db.homebrewJson, () =>
      putHomebrewRow(makeHomebrew('hb-local', 'LOC', 'Local Bolt')),
    );
    await db.settings.bulkPut([
      { key: DB_INSTANCE_KEY, value: 'keep-this-instance' },
      { key: 'dataTag', value: 'v2.41.0' },
      { key: 'sourcePolicy', value: { mode: 'all', except: [] } },
    ]);

    const parsed = parseFullBackup({
      $format: BACKUP_FORMAT,
      exportedAt: '2026-12-01T12:00:00.000Z',
      characters: [
        newCharacterDoc('c1', 'Aria Restored', 't'),
        newCharacterDoc('c2', 'Cael New', 't'),
      ],
      homebrewFiles: [makeHomebrew('hb-restored', 'REST', 'Restore Ray')],
      settings: [{ key: 'sourcePolicy', value: { mode: 'only', sources: ['PHB'] } }],
    });

    // The file put here first was announced too: only the restore counts.
    homebrewChanged.mockClear();
    const summary = await restoreFullBackup(parsed, 'merge');
    expect(summary).toEqual({ characterCount: 2, homebrewCount: 1, settingCount: 1 });
    expect(homebrewChanged).toHaveBeenCalledOnce();

    const chars = await db.characters.toArray();
    expect(chars.map((c) => `${c.id}:${c.name}`).sort()).toEqual([
      'c-local:Borin Local',
      'c1:Aria Restored',
      'c2:Cael New',
    ]);
    // Restored characters get a fresh storage revision token.
    const c1Row = await db.characters.get('c1');
    expect(c1Row?.revision).toBeTruthy();
    expect(c1Row?.revision).not.toBe('old-rev');

    // Both local and restored homebrew are readable with their full JSON bodies.
    const brews = await homebrewRepo.listSafe();
    expect(brews.errors).toEqual([]);
    expect(brews.files.map((f) => f.id).sort()).toEqual(['hb-local', 'hb-restored']);
    expect(await db.homebrewJson.get('hb-restored')).toBeTruthy();

    // User setting updated; device-local instance and dataTag untouched.
    expect((await db.settings.get('sourcePolicy'))?.value).toEqual({
      mode: 'only',
      sources: ['PHB'],
    });
    expect((await db.settings.get(DB_INSTANCE_KEY))?.value).toBe('keep-this-instance');
    expect((await db.settings.get('dataTag'))?.value).toBe('v2.41.0');
  });

  it('replaces existing user data in replace mode while preserving device metadata', async () => {
    const localChar = newCharacterDoc('c-local', 'Old Hero', 't');
    await db.characters.put(localChar);
    await db.characterHistory.put({
      id: 'hist-1',
      charId: 'c-local',
      at: Date.now(),
      label: 'Old snap',
      doc: localChar,
    });
    await db.transaction('rw', db.homebrewFiles, db.homebrewJson, () =>
      putHomebrewRow(makeHomebrew('hb-old', 'OLD', 'Old Spell')),
    );
    await db.settings.bulkPut([
      { key: DB_INSTANCE_KEY, value: 'keep-me' },
      { key: 'dataTag', value: 'v2.41.0' },
      { key: 'customUserPref', value: 'should-be-cleared' },
    ]);

    const parsed = parseFullBackup({
      $format: BACKUP_FORMAT,
      exportedAt: '2026-12-01T12:00:00.000Z',
      characters: [newCharacterDoc('c-new', 'Fresh Hero', 't')],
      homebrewFiles: [makeHomebrew('hb-new', 'NEW', 'New Spell')],
      settings: [{ key: 'sourcePolicy', value: { mode: 'only', sources: ['XPHB'] } }],
    });

    homebrewChanged.mockClear();
    await restoreFullBackup(parsed, 'replace');
    expect(homebrewChanged).toHaveBeenCalledOnce();

    expect((await db.characters.toArray()).map((c) => c.id)).toEqual(['c-new']);
    expect(await db.characterHistory.count()).toBe(0);
    expect((await db.homebrewFiles.toArray()).map((f) => f.id)).toEqual(['hb-new']);
    expect((await db.homebrewJson.toArray()).map((f) => f.id)).toEqual(['hb-new']);
    expect(await db.settings.get('customUserPref')).toBeUndefined();
    expect((await db.settings.get('sourcePolicy'))?.value).toEqual({
      mode: 'only',
      sources: ['XPHB'],
    });
    expect((await db.settings.get(DB_INSTANCE_KEY))?.value).toBe('keep-me');
    expect((await db.settings.get('dataTag'))?.value).toBe('v2.41.0');
  });

  it('rolls back the transaction and skips registry invalidation if a write fails', async () => {
    await db.characters.put(newCharacterDoc('existing', 'Existing', 't'));

    const parsed = parseFullBackup({
      $format: BACKUP_FORMAT,
      exportedAt: '2026-12-01T12:00:00.000Z',
      characters: [newCharacterDoc('incoming', 'Incoming', 't')],
      homebrewFiles: [makeHomebrew('hb1', 'HB1', 'Zap')],
      settings: [{ key: 'sourcePolicy', value: { mode: 'only', sources: ['PHB'] } }],
    });

    vi.spyOn(db.settings, 'bulkPut').mockRejectedValueOnce(new Error('disk full'));

    await expect(restoreFullBackup(parsed, 'merge')).rejects.toThrow('disk full');
    expect(homebrewChanged).not.toHaveBeenCalled();
    expect((await db.characters.toArray()).map((c) => c.id)).toEqual(['existing']);
    expect(await db.homebrewFiles.count()).toBe(0);
    expect(await db.homebrewJson.count()).toBe(0);
  });

  it('exports and restores allowlisted localStorage user preferences while skipping transient keys', async () => {
    const store = new Map<string, string>([
      ['cast-guidance:theme', 'light'],
      ['cast-guidance:table-rule:critDamage', 'maxPlusRoll'],
      ['cast-guidance:save-journal', 'transient-do-not-export'],
    ]);
    const mockStorage = memoryStorage(store);
    const originalStorage = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      value: mockStorage,
      configurable: true,
      writable: true,
    });
    try {
      const exported = await exportFullBackup();
      expect(exported.settings).toEqual([
        { key: 'cast-guidance:theme', value: 'light' },
        { key: 'cast-guidance:table-rule:critDamage', value: 'maxPlusRoll' },
      ]);

      store.clear();
      store.set('cast-guidance:table-rule:flanking', 'advantage');
      store.set('cast-guidance:save-journal', 'keep-local-journal');

      const parsed = parseFullBackup(JSON.parse(JSON.stringify(exported)));
      await restoreFullBackup(parsed, 'replace');

      expect(store.get('cast-guidance:theme')).toBe('light');
      expect(store.get('cast-guidance:table-rule:critDamage')).toBe('maxPlusRoll');
      expect(store.get('cast-guidance:table-rule:flanking')).toBeUndefined();
      // Transient session key stays untouched.
      expect(store.get('cast-guidance:save-journal')).toBe('keep-local-journal');
    } finally {
      if (originalStorage === undefined) {
        Reflect.deleteProperty(globalThis, 'localStorage');
      } else {
        Object.defineProperty(globalThis, 'localStorage', {
          value: originalStorage,
          configurable: true,
          writable: true,
        });
      }
    }
  });
});

describe('table rules in a backup', () => {
  // Every rule there is, each on a value other than as written, so a rule the
  // backup leaves out cannot pass by being unset on both sides.
  const chosen: Record<string, string> = {};
  for (const id of TABLE_RULE_IDS) {
    const value = (TABLE_RULES[id] as readonly string[]).find(
      (v) => v !== TABLE_RULE_DEFS[id].asWritten,
    );
    if (value !== undefined) chosen[id] = value;
  }

  it('has a value other than as written for every rule, each under a key of its own', () => {
    expect(Object.keys(chosen)).toEqual(TABLE_RULE_IDS);
    const keys = TABLE_RULE_IDS.map((id) => TABLE_RULE_DEFS[id].key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it.each(['merge', 'replace'] as const)('carries every rule out and back (%s)', async (mode) => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', memoryStorage(store));
    try {
      for (const id of TABLE_RULE_IDS) {
        setAppTableRule(id, chosen[id] as TableRuleChoices[typeof id]);
      }
      expect(appTableRules()).toEqual(chosen);

      const exported = await exportFullBackup();
      // A device with none of them: a new one, or this one cleared.
      store.clear();
      expect(appTableRules()).toEqual({});

      await restoreFullBackup(parseFullBackup(JSON.parse(JSON.stringify(exported))), mode);
      expect(appTableRules()).toEqual(chosen);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('every backed-up preference in a backup', () => {
  // Each listed key holding a value other than its default, so a preference
  // the backup leaves out cannot pass by being at its default on both sides.
  const values: Record<string, string> = {
    'cast-guidance:theme': 'dark',
    'cast-guidance:condition-motion': 'off',
    'cast-guidance:onboarding': JSON.stringify({ v: 1, dismissedAt: '2026-01-01T00:00:00.000Z' }),
    'cast-guidance:quick-roll': '1',
    'cast-guidance:remember-weapon-mode': '1',
    'cast-guidance:multi-attack-batch': '1',
    'cast-guidance:roll-toast-dismiss': '10',
    'cast-guidance:saves-on-play': '1',
  };
  for (const id of TABLE_RULE_IDS) {
    const other = (TABLE_RULES[id] as readonly string[]).find(
      (v) => v !== TABLE_RULE_DEFS[id].asWritten,
    );
    if (other !== undefined) values[TABLE_RULE_DEFS[id].key] = other;
  }

  it.each(['merge', 'replace'] as const)('carries each one out and back (%s)', async (mode) => {
    const { BACKED_UP_PREFS } = await import('@/stores/devicePrefs');
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', memoryStorage(store));
    try {
      expect(BACKED_UP_PREFS.map((pref) => pref.key).sort()).toEqual(Object.keys(values).sort());
      for (const [key, value] of Object.entries(values)) store.set(key, value);

      const exported = await exportFullBackup();
      const exportedKeys = exported.settings.map((row) => row.key);
      expect(exportedKeys).toEqual(BACKED_UP_PREFS.map((pref) => pref.key));

      store.clear();
      await restoreFullBackup(parseFullBackup(JSON.parse(JSON.stringify(exported))), mode);
      expect(Object.fromEntries(store)).toEqual(values);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
