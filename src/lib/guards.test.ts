import { describe, expect, it } from 'vitest';
import { MAX_AVATAR_DATA_URL_BYTES } from './avatar';
import {
  assertCharacterDoc,
  assertCharacterExport,
  assertHomebrewFile,
  assertJsonWithinLimits,
  CHARACTER_EXPORT_FORMAT,
  homebrewEntityCounts,
  IMPORT_LIMITS,
  sanitizeCharacterAvatar,
  ValidationError,
  withReadableEntries,
} from './guards';

describe('assertHomebrewFile', () => {
  const valid = {
    _meta: { sources: [{ json: 'MyBrew', abbreviation: 'MB', full: 'My Brew' }] },
    race: [{ name: 'Brewfolk', source: 'MyBrew' }],
    spell: [{ name: 'Brew Bolt', source: 'MyBrew', level: 1 }],
  };

  it('accepts a minimal valid file and counts entities', () => {
    const { meta, json } = assertHomebrewFile(valid);
    expect(meta.sources[0]?.json).toBe('MyBrew');
    expect(homebrewEntityCounts(json)).toEqual({ race: 1, spell: 1 });
  });

  const bad: Array<[string, unknown]> = [
    ['array', []],
    ['string', 'nope'],
    ['missing _meta', { race: [] }],
    ['empty sources', { _meta: { sources: [] } }],
    ['source without json id', { _meta: { sources: [{ full: 'X' }] } }],
  ];
  for (const [label, input] of bad) {
    it(`rejects ${label}`, () => {
      expect(() => assertHomebrewFile(input)).toThrowError(ValidationError);
    });
  }

  it('says why in words a player can check, naming no other app', () => {
    const why = (input: unknown) => {
      try {
        assertHomebrewFile(input);
      } catch (err) {
        return (err as Error).message;
      }
      return undefined;
    };
    expect(bad.map(([, input]) => why(input))).toEqual([
      'not a homebrew file (a homebrew file is one JSON object, with a "_meta" block naming its books)',
      'not a homebrew file (a homebrew file is one JSON object, with a "_meta" block naming its books)',
      'not a homebrew file (it has no "_meta" block naming its books)',
      'the "_meta" block names no books (it has no "sources" list, or an empty one)',
      'a book in the "_meta" block has no "json" id to know it by',
    ]);
  });
});

describe('withReadableEntries (finding 14)', () => {
  const meta = { sources: [{ json: 'MB', abbreviation: 'MB', full: 'My Brew' }] };

  it('hands back the very file when every entry is readable, so its hash stays', () => {
    const file = {
      _meta: meta,
      spell: [{ name: 'Brew Bolt', source: 'MB', level: 1 }],
      // What the game data itself leaves out: a base subrace's name, a
      // variant's own book, a copy's name.
      subrace: [{ raceName: 'Elf', raceSource: 'MB', source: 'MB' }],
      magicvariant: [{ name: '+1 Weapon', inherits: { source: 'MB' } }],
      feat: [{ _copy: { name: 'Alert', source: 'PHB' }, source: 'MB' }],
      // Not a list of entries, so not looked at.
      notes: ['kept'],
    };
    const { json, skipped } = withReadableEntries(file);
    expect(json).toBe(file);
    expect(skipped).toEqual([]);
  });

  it('leaves out what nothing can read, and says which and why', () => {
    const file = {
      _meta: meta,
      spell: [
        { source: 'MB', level: 'two', entries: 'not an array' },
        { name: 'Brew Bolt', source: 'MB', level: 1 },
        { name: '   ', source: 'MB' },
        'Fireball',
        { name: 5, source: 'MB' },
        { name: 'Odd Book', source: ['MB'] },
        // A copy that names nothing can give no name.
        { _copy: {}, source: 'MB', level: 2 },
      ],
      item: [null],
    };
    const { json, skipped } = withReadableEntries(file);
    expect(json.spell).toEqual([{ name: 'Brew Bolt', source: 'MB', level: 1 }]);
    expect(json.item).toEqual([]);
    expect(json._meta).toBe(meta);
    // The file it came from is left as it was.
    expect(file.spell).toHaveLength(7);
    // In the order the lists are read (items before spells), each in file order.
    expect(skipped).toEqual([
      { type: 'item', index: 0, why: 'it is not an entry' },
      { type: 'spell', index: 0, why: 'it has no name' },
      { type: 'spell', index: 2, why: 'it has no name' },
      { type: 'spell', index: 3, why: 'it is not an entry' },
      { type: 'spell', index: 4, why: 'its name is not text' },
      { type: 'spell', index: 5, name: 'Odd Book', why: 'its book is not text' },
      { type: 'spell', index: 6, why: 'it has no name' },
    ]);
    expect(homebrewEntityCounts(json)).toEqual({ spell: 1 });
  });
});

describe('assertCharacterExport', () => {
  it('accepts a valid export and round-trips', () => {
    const payload = {
      $format: CHARACTER_EXPORT_FORMAT,
      character: { id: 'x', schemaVersion: 1, name: 'Hero' },
      homebrew: [],
    };
    const parsed = assertCharacterExport(JSON.parse(JSON.stringify(payload)));
    expect((parsed.character as { name: string }).name).toBe('Hero');
  });

  it('rejects wrong format tag and missing character', () => {
    expect(() => assertCharacterExport({ $format: 'other@1', character: {} })).toThrowError(
      ValidationError,
    );
    expect(() => assertCharacterExport({ $format: CHARACTER_EXPORT_FORMAT })).toThrowError(
      ValidationError,
    );
  });

  it('says what is wrong without repeating what the file calls itself', () => {
    const why = (input: unknown) => () => assertCharacterExport(input);
    expect(why({ $format: 'someone-else/character@1', character: {} })).toThrowError(
      /^this is not a character file from this app$/,
    );
    expect(why([])).toThrowError(/^this is not a character file from this app$/);
    // A later version of this app's own format asks for an update instead.
    expect(why({ $format: 'cast-guidance/character@2', character: {} })).toThrowError(
      /^this character file is from a newer version of the app: update the app, then import it again$/,
    );
    // Never "newer" for a version that is not one above this app's.
    for (const format of [
      'cast-guidance/character@0',
      'cast-guidance/character@',
      'cast-guidance/character@2.0',
      'cast-guidance/character@02',
      'cast-guidance/character@1 ',
    ]) {
      expect(why({ $format: format, character: {} })).toThrowError(
        /^this is not a character file from this app$/,
      );
    }
    expect(why({ $format: CHARACTER_EXPORT_FORMAT })).toThrowError(
      /^this character file has no character in it$/,
    );
  });

  it('rejects an oversized embedded-homebrew array', () => {
    const homebrew = Array.from({ length: IMPORT_LIMITS.maxHomebrewFiles + 1 }, () => ({}));
    expect(() =>
      assertCharacterExport({
        $format: CHARACTER_EXPORT_FORMAT,
        character: { id: 'x', schemaVersion: 1, name: 'Hero' },
        homebrew,
      }),
    ).toThrowError(ValidationError);
  });

  it('rejects a character document whose fields have the wrong shape', () => {
    expect(() =>
      assertCharacterExport({
        $format: CHARACTER_EXPORT_FORMAT,
        character: { id: 'x', name: 'Hero', classes: 'not-an-array' },
      }),
    ).toThrowError(ValidationError);
  });

  it('treats a missing homebrew field as an empty array', () => {
    const parsed = assertCharacterExport({
      $format: CHARACTER_EXPORT_FORMAT,
      character: { id: 'x', schemaVersion: 1, name: 'Hero' },
    });
    expect(parsed.homebrew).toEqual([]);
  });

  it('preserves a valid portrait data URL and strips invalid or oversized avatars safely', () => {
    const validAvatar = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
    const kept = assertCharacterExport({
      $format: CHARACTER_EXPORT_FORMAT,
      character: { id: 'x', schemaVersion: 1, name: 'Hero', avatar: validAvatar },
    });
    expect((kept.character as { avatar?: unknown }).avatar).toBe(validAvatar);

    const oversized = `data:image/jpeg;base64,${'A'.repeat(MAX_AVATAR_DATA_URL_BYTES)}`;
    for (const badAvatar of [
      'data:image/svg+xml;base64,PHN2Zz4=',
      'https://example.com/pic.png',
      oversized,
      123,
      null,
    ]) {
      const frozenChar = Object.freeze({
        id: 'x',
        schemaVersion: 1,
        name: 'Hero',
        avatar: badAvatar,
      });
      const parsed = assertCharacterExport({
        $format: CHARACTER_EXPORT_FORMAT,
        character: frozenChar,
      });
      expect('avatar' in (parsed.character as Record<string, unknown>)).toBe(false);
    }
  });
});

describe('assertCharacterDoc', () => {
  it('accepts a well-typed document', () => {
    expect(() =>
      assertCharacterDoc({ id: 'abc', name: 'Hero', schemaVersion: 1, classes: [], play: {} }),
    ).not.toThrow();
  });

  it('keeps a valid avatar and strips an invalid one without failing validation', () => {
    const good: Record<string, unknown> = {
      id: 'abc',
      name: 'Hero',
      avatar: 'data:image/webp;base64,UklGRh4AAABXRUJQ',
    };
    assertCharacterDoc(good);
    expect(good.avatar).toBe('data:image/webp;base64,UklGRh4AAABXRUJQ');

    const bad: Record<string, unknown> = {
      id: 'abc',
      name: 'Hero',
      avatar: 'data:image/svg+xml;base64,PHN2Zz4=',
    };
    expect(() => assertCharacterDoc(bad)).not.toThrow();
    expect('avatar' in bad).toBe(false);

    expect(sanitizeCharacterAvatar({ id: 'a', avatar: 'not-a-data-url' })).toEqual({ id: 'a' });
  });

  it('accepts collection switches, reading what is inside them later', () => {
    for (const sourceSwitches of [{}, { on: [] }, { on: ['PHB', 7], off: ['KIB'] }]) {
      expect(() => assertCharacterDoc({ id: 'abc', sourceSwitches })).not.toThrow();
    }
  });

  it('accepts campaign, pinned, bio, campaignLog, and containers', () => {
    expect(() =>
      assertCharacterDoc({
        id: 'abc',
        name: 'Hero',
        campaign: 'Curse of Strahd',
        pinned: true,
        bio: {
          appearance: 'Tall',
          personality: 'Quiet',
          ideals: 'Justice',
          bonds: 'Home',
          flaws: 'Stubborn',
          backstory: 'From Barovia',
        },
        campaignLog: [
          {
            id: 'l1',
            kind: 'session',
            title: 'Session 1',
            body: 'Arrived in Barovia',
            createdAt: '2026-01-01',
          },
          { id: 'l2', kind: 'npc', title: 'Ismark', createdAt: '2026-01-02' },
          { id: 'l3', kind: 'quest', title: 'Escort Ireena', createdAt: '2026-01-03' },
          { id: 'l4', kind: 'location', title: 'Vallaki', createdAt: '2026-01-04' },
        ],
        containers: [
          { id: 'c1', name: 'Bag of Holding', weightless: true },
          { id: 'c2', name: 'Belt Pouch', weightless: false },
        ],
      }),
    ).not.toThrow();
    expect(() =>
      assertCharacterDoc({ id: 'abc', bio: {}, campaignLog: [], containers: [] }),
    ).not.toThrow();
  });

  const validLog = { id: 'l1', kind: 'session', title: 'Session 1', createdAt: '2026-01-01' };
  const validContainer = { id: 'c1', name: 'Bag of Holding', weightless: true };

  const bad: Array<[string, unknown]> = [
    ['not an object', 'nope'],
    ['array', []],
    ['missing id', { name: 'Hero' }],
    ['empty id', { id: '   ' }],
    ['non-string name', { id: 'x', name: 42 }],
    ['non-string campaign', { id: 'x', campaign: 42 }],
    ['non-boolean pinned', { id: 'x', pinned: 'yes' }],
    ['non-object bio', { id: 'x', bio: 'plain text' }],
    ['null bio', { id: 'x', bio: null }],
    ['array bio', { id: 'x', bio: [] }],
    ['non-string bio field (number)', { id: 'x', bio: { appearance: 42 } }],
    ['non-string bio field (null)', { id: 'x', bio: { backstory: null } }],
    ['non-string bio field (array)', { id: 'x', bio: { ideals: ['Honor'] } }],
    ['unsafe bio key __proto__', JSON.parse('{"id":"x","bio":{"__proto__":"pollute"}}')],
    ['unsafe bio key constructor', { id: 'x', bio: { constructor: 'evil' } }],
    ['unsafe bio key prototype', { id: 'x', bio: { prototype: 'evil' } }],
    ['non-array campaignLog', { id: 'x', campaignLog: {} }],
    ['null campaignLog element', { id: 'x', campaignLog: [null] }],
    ['array campaignLog element', { id: 'x', campaignLog: [[]] }],
    ['primitive campaignLog element', { id: 'x', campaignLog: ['session'] }],
    ['campaignLog missing id', { id: 'x', campaignLog: [{ ...validLog, id: undefined }] }],
    ['campaignLog empty id', { id: 'x', campaignLog: [{ ...validLog, id: '   ' }] }],
    ['campaignLog non-string id', { id: 'x', campaignLog: [{ ...validLog, id: 1 }] }],
    ['campaignLog duplicate ids', { id: 'x', campaignLog: [validLog, { ...validLog }] }],
    ['campaignLog invalid kind', { id: 'x', campaignLog: [{ ...validLog, kind: 'rumor' }] }],
    ['campaignLog kind __proto__', { id: 'x', campaignLog: [{ ...validLog, kind: '__proto__' }] }],
    ['campaignLog kind toString', { id: 'x', campaignLog: [{ ...validLog, kind: 'toString' }] }],
    [
      'campaignLog kind constructor',
      { id: 'x', campaignLog: [{ ...validLog, kind: 'constructor' }] },
    ],
    ['campaignLog non-string title', { id: 'x', campaignLog: [{ ...validLog, title: 123 }] }],
    ['campaignLog missing title', { id: 'x', campaignLog: [{ ...validLog, title: undefined }] }],
    ['campaignLog non-string body', { id: 'x', campaignLog: [{ ...validLog, body: 99 }] }],
    ['campaignLog null body', { id: 'x', campaignLog: [{ ...validLog, body: null }] }],
    [
      'campaignLog non-string createdAt',
      { id: 'x', campaignLog: [{ ...validLog, createdAt: 1234 }] },
    ],
    [
      'campaignLog missing createdAt',
      { id: 'x', campaignLog: [{ ...validLog, createdAt: undefined }] },
    ],
    ['non-array containers', { id: 'x', containers: {} }],
    ['null container element', { id: 'x', containers: [null] }],
    ['array container element', { id: 'x', containers: [[]] }],
    ['container missing id', { id: 'x', containers: [{ ...validContainer, id: undefined }] }],
    ['container empty id', { id: 'x', containers: [{ ...validContainer, id: '' }] }],
    ['container whitespace id', { id: 'x', containers: [{ ...validContainer, id: '  ' }] }],
    ['container duplicate ids', { id: 'x', containers: [validContainer, { ...validContainer }] }],
    [
      'container reserved id stored',
      { id: 'x', containers: [{ ...validContainer, id: 'stored' }] },
    ],
    [
      'container reserved id __backpack__',
      { id: 'x', containers: [{ ...validContainer, id: '__backpack__' }] },
    ],
    ['container non-string name', { id: 'x', containers: [{ ...validContainer, name: 42 }] }],
    ['container missing name', { id: 'x', containers: [{ ...validContainer, name: undefined }] }],
    [
      'container string weightless',
      { id: 'x', containers: [{ ...validContainer, weightless: 'false' }] },
    ],
    [
      'container missing weightless',
      { id: 'x', containers: [{ ...validContainer, weightless: undefined }] },
    ],
    ['non-number schemaVersion', { id: 'x', schemaVersion: 'v1' }],
    ['non-array classes', { id: 'x', classes: {} }],
    ['non-object play', { id: 'x', play: [] }],
    ['array sourceSwitches', { id: 'x', sourceSwitches: ['PHB'] }],
    ['null sourceSwitches', { id: 'x', sourceSwitches: null }],
    ['string sourceSwitches', { id: 'x', sourceSwitches: 'PHB' }],
    ['non-array sourceSwitches.on', { id: 'x', sourceSwitches: { on: 'PHB' } }],
    ['non-array sourceSwitches.off', { id: 'x', sourceSwitches: { off: { PHB: true } } }],
  ];
  for (const [label, input] of bad) {
    it(`rejects ${label}`, () => {
      expect(() => assertCharacterDoc(input)).toThrowError(ValidationError);
    });
  }
});

describe('assertJsonWithinLimits', () => {
  it('accepts an ordinary object', () => {
    expect(() => assertJsonWithinLimits({ a: 1, b: [1, 2, 3], c: 'ok' })).not.toThrow();
  });

  it('rejects nesting deeper than the limit', () => {
    let deep: unknown = 0;
    for (let i = 0; i <= IMPORT_LIMITS.maxDepth + 1; i++) deep = [deep];
    expect(() => assertJsonWithinLimits(deep)).toThrowError(ValidationError);
  });

  it('rejects an over-long string', () => {
    const big = 'a'.repeat(IMPORT_LIMITS.maxStringLength + 1);
    expect(() => assertJsonWithinLimits({ note: big })).toThrowError(ValidationError);
  });

  it('rejects too many total values', () => {
    const arr = new Array(IMPORT_LIMITS.maxNodes + 2).fill(0);
    expect(() => assertJsonWithinLimits(arr)).toThrowError(ValidationError);
  });
});
