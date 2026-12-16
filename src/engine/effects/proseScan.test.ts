import { describe, expect, it } from 'vitest';
import { BUILT_IN_RULE_SETS, makeTestContext } from '../../../tests-fixtures/testWorld';
import { RULE_SET_TYPE } from '../castGuidance';
import { deriveSheet } from '../derive';
import { type EffectInput, type EffectOrigin, type EngineContext, newCharacterDoc } from '../types';
import { Collector } from './base';
import { mechanicsOf, printingKeys } from './mechanics';
import { castsWithASlot, flattenEntries, proseScanFeature } from './proseScan';
import { collectRace } from './race';

const origin: EffectOrigin = { label: 'Trait', uid: 'race|x', type: 'race' };

function scan(name: string, entries: unknown): EffectInput[] {
  const col = new Collector(newCharacterDoc('c', 'H', 't'), makeTestContext());
  proseScanFeature(col, name, entries, origin);
  return col.effects;
}

describe('flattenEntries', () => {
  it('walks nested entries/entry/items and lowercases', () => {
    expect(flattenEntries([{ entries: ['Hello'] }, { entry: 'World' }, { items: ['A'] }])).toBe(
      'hello world a',
    );
  });

  it('keeps the display text of {@tag ...} markup and folds apostrophes', () => {
    expect(flattenEntries('Cast {@spell bless|phb} once')).toBe('cast bless once');
    expect(flattenEntries('It’s fine')).toBe("it's fine");
  });

  it('reads a three-part tag by its display text, not its name', () => {
    expect(flattenEntries('your {@variantrule Proficiency|XPHB|Proficiency Bonus}')).toBe(
      'your proficiency bonus',
    );
    expect(flattenEntries('a 15-foot {@variantrule Cone [Area of Effect]|XPHB|Cone}')).toBe(
      'a 15-foot cone',
    );
    expect(
      flattenEntries('a {@variantrule Short Rest|XPHB|Short} or {@variantrule Long Rest|XPHB}'),
    ).toBe('a short or long rest');
  });

  it('keeps the body of tags whose third part is not display text', () => {
    expect(flattenEntries('{@scaledamage 8d6|3-9|1d6}')).toBe('8d6');
    expect(flattenEntries('{@filter Light|items|type=martial weapon}')).toBe('light');
  });

  it('reads each string on its own, so an unclosed tag leaves the next one readable', () => {
    expect(
      flattenEntries([
        'broken {@spell bless',
        'your {@variantrule Proficiency|XPHB|Proficiency Bonus}',
      ]),
    ).toBe('broken {@spell bless your proficiency bonus');
  });

  it('is empty for non-text content', () => {
    expect(flattenEntries(undefined)).toBe('');
    expect(flattenEntries([{ type: 'table' }])).toBe('');
  });
});

describe('proseScanFeature — limited-use detection', () => {
  const resource = (effects: EffectInput[]) =>
    effects.find((e): e is Extract<EffectInput, { kind: 'resource' }> => e.kind === 'resource');

  it('emits a once-per-long-rest resource', () => {
    const r = resource(scan('Breath', ['You can use it once per long rest.']));
    expect(r).toMatchObject({ kind: 'resource', label: 'Breath', max: 1, resetOn: 'long' });
  });

  it('resets on a short rest when the prose says so', () => {
    const r = resource(
      scan('Trick', ['You can use it twice, and you regain all uses on a short or long rest.']),
    );
    expect(r?.resetOn).toBe('short');
    expect(r?.max).toBe(2);
  });

  it('reads a proficiency-bonus number of uses', () => {
    const r = resource(
      scan('Channel', ['You can use it a number of times equal to your proficiency bonus.']),
    );
    expect(r?.max).toBe('profBonus');
  });

  it('adds nothing when there is no usage wording', () => {
    expect(scan('Flavor', ['You have a keen sense of smell.'])).toEqual([]);
  });

  it('reads an ability-modifier number of uses (Cleansing Touch wording)', () => {
    const r = resource(
      scan('Cleansing Touch', [
        'You can use this feature a number of times equal to your Charisma modifier (a minimum of once). You regain expended uses when you finish a long rest.',
      ]),
    );
    expect(r).toMatchObject({ max: 'abilityMod:cha', resetOn: 'long' });
  });

  it('reads a "1 + modifier" number of uses (Divine Sense wording)', () => {
    const r = resource(
      scan('Divine Sense', [
        'As an action, you can open your awareness to detect such forces.',
        'You can use this feature a number of times equal to 1 + your Charisma modifier. When you finish a long rest, you regain all expended uses.',
      ]),
    );
    expect(r).toMatchObject({ max: 'abilityModPlus1:cha', resetOn: 'long' });
  });

  it('takes the reset from the clause that returns the uses, not any rest it mentions', () => {
    // Star Map: the short rest here is when a replacement ritual can happen.
    const ritual = resource(
      scan('Star Map', [
        'You can do so a number of times equal to your {@variantrule Proficiency|XPHB|Proficiency Bonus}, and you regain all expended uses when you finish a {@variantrule Long Rest|XPHB}. A ceremony to replace the map can be performed during a {@variantrule Short Rest|XPHB|Short} or {@variantrule Long Rest|XPHB}.',
      ]),
    );
    expect(ritual?.resetOn).toBe('long');

    // Mist Walker: the short rest here is when the mists drain you.
    const drain = resource(
      scan('Mist Walker', [
        'You can use this feature a number of times equal to your proficiency bonus, and you regain all expended uses when you finish a long rest. Whenever you finish a short rest in that area, make a Constitution saving throw.',
      ]),
    );
    expect(drain?.resetOn).toBe('long');
  });

  it.each([
    'You regain one expended use when you finish a short rest, and you regain all expended uses when you finish a long rest.',
    'You regain one of its expended uses when you finish a short rest, and you regain all expended uses when you finish a long rest.',
    'You regain all expended uses when you finish a long rest, and you regain one expended use when you finish a short rest.',
  ])('resets on a short rest when that rest returns even one use: %s', (returning) => {
    const r = resource(scan('Second Wind', [`You can use it twice. ${returning}`]));
    expect(r).toMatchObject({ max: 2, resetOn: 'short' });
  });

  describe('wordings for one use between rests', () => {
    it.each([
      [
        'the feature',
        'Once you wake a wisp, you can’t use the feature again until you finish a long rest.',
      ],
      [
        'the action',
        'Once you sense a gate, you can’t use the action again until you finish a long rest.',
      ],
      [
        'this benefit',
        'Once you hum, you can’t use this benefit again until you finish a long rest.',
      ],
      [
        'this ability',
        'Once you hum, you can’t use this ability again until you finish a long rest.',
      ],
      [
        '"in this way"',
        'Once you hum, you can’t do so in this way again until you finish a long rest.',
      ],
      [
        '"create it"',
        'Once you raise the glow, you can’t create it again until you finish a long rest.',
      ],
      ['"enter"', 'Once you step inside, you can’t enter again until you finish a long rest.'],
      [
        '"cast it in this way"',
        'Once you hum, you can’t cast it in this way again until you finish a long rest.',
      ],
      [
        '"another one"',
        'Once you bottle a mote, you can’t bottle another one with it until you finish a long rest.',
      ],
      ['"start"', 'Once you hum, you can’t do so again until you start a long rest.'],
      [
        '"roll initiative"',
        'Once you hum, you can’t do so again until you roll initiative or a long rest passes.',
      ],
      ['a third person', 'The knight can’t do so again until he or she finishes a long rest.'],
      ['"completes"', 'The knight can’t do so again until he or she completes a long rest.'],
      [
        '"before you can do so"',
        'After humming, you must finish a long rest before you can do so here.',
      ],
      ['a dawn', 'Once used, the lamp can’t be used again until the next dawn.'],
    ])('reads %s', (_wording, text) => {
      expect(resource(scan('Gift', [text]))).toMatchObject({ max: 1, resetOn: 'long' });
    });

    it.each([
      [
        'a target it spares',
        'You can’t use this feature on that foe again until you finish a long rest.',
      ],
      [
        'a target named by a pronoun',
        'Once you charm a foe, you can’t charm it again until you finish a long rest.',
      ],
      [
        'each of several benefits',
        'Once you use one of them, you can’t use that benefit again until you finish a long rest.',
      ],
      [
        'another feature’s wait',
        'You can’t use Bright Prayer again until you finish 2d4 long rests.',
      ],
      ['an unrelated verb', 'You can’t speak again until you finish a long rest.'],
      [
        'a verb in place of "another one"',
        'You can’t bottle a mote with it until you finish a long rest.',
      ],
      ['a wait for a turn', 'You flare. You can’t use it again until you start your next turn.'],
      ['a wait for a ritual', 'You can’t create it again until you finish the ritual.'],
      [
        'a cast’s wait for a ritual',
        'You can’t cast it in this way again until you finish the rite.',
      ],
      ['a wait with no rest', 'You can’t forge another one with it until you finish the blade.'],
      [
        'a rest past the wait',
        'You can’t do so again until you finish the song, or rest your voice.',
      ],
      ['a third person’s wait', 'The knight can’t do so again until he or she finishes the duel.'],
    ])('leaves out %s', (_wording, text) => {
      expect(resource(scan('Gift', [text]))).toBeUndefined();
    });

    it.each([
      [
        'a rest of any kind',
        'Once you hum, you can’t use the feature again until you finish a rest.',
      ],
      [
        '"long rest or short rest" with no initiative',
        'Once you hum, you can’t do so again until you finish a long rest or short rest.',
      ],
      [
        '"long rest or short rest" after initiative',
        'Once you hum, you can’t do so again until you roll initiative or finish a long rest or short rest.',
      ],
      ['"start a short rest"', 'You hum. You can’t do so again until you start a short rest.'],
      ['"complete a short rest"', 'You can’t do so again until you complete a short rest.'],
      ['"finishes"', 'The knight can’t do so again until he or she finishes a short rest.'],
      ['"completes"', 'The knight can’t do so again until he or she completes a short rest.'],
    ])('resets on a short rest with %s', (_wording, text) => {
      expect(resource(scan('Gift', [text]))).toMatchObject({ max: 1, resetOn: 'short' });
    });

    it.each([
      ['a rest with an occasion', 'When you finish a rest, you can choose a new note.'],
      [
        'either rest with an occasion',
        'When you finish a long rest or short rest, you can change your note.',
      ],
      ['a rest in a condition', 'If you finish a rest in the shrine, your hum grows louder.'],
      ['a word that opens on "rest"', 'When you finish a restoration, the ward is whole.'],
    ])('keeps a long rest beside %s', (_wording, sentence) => {
      const text = `Once you hum, you can’t do so again until you finish a long rest. ${sentence}`;
      expect(resource(scan('Gift', [text]))).toMatchObject({ max: 1, resetOn: 'long' });
    });

    it('keeps a long rest when a word only opens on "rest"', () => {
      const text = 'You can’t do so again until you finish a restful long rest.';
      expect(resource(scan('Gift', [text]))).toMatchObject({ max: 1, resetOn: 'long' });
    });
  });

  describe('counts it states outright', () => {
    it.each([
      ['one use', 'You have one use of this feature, which comes back with a long rest.', 1],
      ['two uses', 'You have two uses of this ability, and you regain them with a long rest.', 2],
      ['three uses', 'You have three uses of this trait, and you regain them with a long rest.', 3],
      [
        '"this ability twice"',
        'You can use this ability twice, and you regain them with a long rest.',
        2,
      ],
      [
        '"this ability three times"',
        'You can use this ability three times, and you regain them with a long rest.',
        3,
      ],
      [
        'a count in a later sentence',
        'You hum. You have two uses of this ability, and you regain them with a long rest.',
        2,
      ],
      [
        'a count in a later clause',
        'For this hum, you have three uses of this trait, and you regain them with a long rest.',
        3,
      ],
      [
        'a rate per day',
        'You can use this ability twice per day, and you regain them with a long rest.',
        2,
      ],
      [
        'a count, not a condition on what is left',
        'You can use this ability twice, and you regain them with a long rest. While you have one use of this ability left, your eyes glow.',
        2,
      ],
      [
        'three times over a free use’s words',
        'You can use your shout three times. You regain the ability to do so after a long rest.',
        3,
      ],
      [
        'twice over a free use’s words',
        'You can use this trait twice. You regain the ability to do so after a long rest.',
        2,
      ],
      [
        'twice over a wait',
        'You can use it twice here. You must finish a long rest before you can do so now.',
        2,
      ],
      [
        'a held count over a wait',
        'You have two uses of this trait. You must finish a long rest before you can do so now.',
        2,
      ],
    ])('reads %s', (_wording, text, max) => {
      expect(resource(scan('Gift', [text]))).toMatchObject({ max, resetOn: 'long' });
    });

    it.each([
      ['uses of something else', 'You have two uses of that wand.'],
      ['another feature named', 'You can use Bright Prayer twice before a rest.'],
      ['a count it does not know', 'You have nine uses of this ability.'],
      ['a condition on what is left', 'When you have one use of this feature left, you glow.'],
      ['a prohibition', 'You can’t use this ability twice on the same foe.'],
      ['a rate per turn', 'You can use this ability twice per turn.'],
      ['a rate each turn', 'You can use this ability twice each turn.'],
      ['a rate in a turn', 'You can use this ability twice in a turn.'],
      ['a rate in a round', 'You can use it three times in a round.'],
    ])('leaves out %s', (_wording, text) => {
      expect(resource(scan('Gift', [text]))).toBeUndefined();
    });

    it('keeps the old wait over a stated count', () => {
      const text =
        'You can use it twice here. After that, you can’t do so again until you finish a long rest.';
      expect(resource(scan('Gift', [text]))).toMatchObject({ max: 1, resetOn: 'long' });
    });
  });

  describe('a free cast of one spell', () => {
    it.each([
      [
        'in one sentence',
        'You can cast fake ward once with no slot, and you regain the ability to cast it when you finish a long rest.',
      ],
      [
        'over two sentences',
        'You can cast fake ward once with no slot. You regain the ability to do so after a long rest.',
      ],
      [
        '"before you can cast it"',
        'You can cast fake ward with no slot, and you must finish a long rest before you can cast it in this way again.',
      ],
      [
        '"to cast the spell"',
        'You can cast fake ward with no slot, but you must finish a long rest to cast the spell again.',
      ],
      [
        'with a level opener a class writes',
        'At 11th level, you learn fake ward. You can cast it once with no slot. You must finish a long rest before you can do so once more.',
      ],
      [
        'before a later level',
        'You can cast fake ward once with no slot, and you regain the ability to cast it when you finish a long rest. Starting at 3rd level, you also learn fake bolt.',
      ],
      [
        'at dawn',
        'You can cast fake ward once with no slot, and you regain the ability to do so at dawn.',
      ],
      [
        'with a class’s "starting at" as its first words',
        'Starting at 3rd level, you can cast fake ward once and regain the ability to do so when you finish a long rest.',
      ],
      [
        'with a class’s "beginning at" as its first words',
        'Beginning at 3rd level, you can cast fake ward once and regain the ability to do so when you finish a long rest.',
      ],
      [
        'with a class’s "starting at level" as its first words',
        'Starting at level 3, you can cast fake ward once and regain the ability to do so when you finish a long rest.',
      ],
      [
        'with "starting at" that names no level',
        'You can breathe a line of flame starting at your mouth. You regain the ability to do so after a long rest.',
      ],
      [
        'with "you reach" that names no level',
        'When you reach 0 hit points, you can cast fake ward once with no slot, and you regain the ability to cast it when you finish a long rest.',
      ],
      [
        'with "each" for its rest',
        'You can cast fake ward once with no slot, and you regain the ability to do so after each long rest.',
      ],
      [
        'with "each" for its targets',
        'You can cast fake ward once, for each foe you pick, and you regain the ability to do so when you finish a long rest.',
      ],
      [
        'with "both" for something else',
        'You can hum once, holding the note with both hands, and you regain the ability to do so when you finish a long rest.',
      ],
    ])('is a tracker %s', (_shape, text) => {
      expect(resource(scan('Gift', [text]))).toMatchObject({ max: 1, resetOn: 'long' });
    });

    it('reads its own rest', () => {
      const r = resource(
        scan('Gift', [
          'You can cast fake ward once with no slot, and you regain the ability to cast it when you finish a short or long rest.',
        ]),
      );
      expect(r).toMatchObject({ max: 1, resetOn: 'short' });
    });

    it.each([
      [
        'each of them',
        'You can cast each spell once with no slot, and you regain the ability to cast it when you finish a long rest.',
      ],
      [
        'either of them',
        'Once you cast either spell, you must finish a long rest before you can cast it again.',
      ],
      [
        'any of them',
        'Once you cast any of the spells, you must finish a long rest before you can cast it again.',
      ],
      [
        'both of them',
        'You can cast both spells once with no slot, and you regain the ability to do so when you finish a long rest.',
      ],
      [
        'when a level is reached',
        'When you reach 3rd level, you can cast fake ward once and regain the ability to do so when you finish a long rest.',
      ],
      [
        'once a level is reached',
        'Once you reach 3rd level, you can cast fake ward once and regain the ability to do so when you finish a long rest.',
      ],
      [
        'starting at a level',
        'You know fake light. Starting at 3rd level, you can cast fake ward once and regain the ability to do so when you finish a long rest.',
      ],
      [
        'beginning at a level',
        'You know fake light. Beginning at 3rd level, you can cast fake ward once and regain the ability to do so when you finish a long rest.',
      ],
      [
        'a spell arriving a sentence back',
        'When you reach level 3, you learn fake ward. You can cast it once with no slot, and you regain the ability to cast it when you finish a long rest.',
      ],
      [
        'a character level',
        'You know fake light. When you reach character level 3, you always have fake ward. You can cast it once with no slot, and you regain the ability to cast it when you finish a long rest.',
      ],
      [
        'character levels',
        'When you reach character levels 3 and 5, you learn a fake spell. You can cast it once with no slot, and you regain the ability to cast it when you finish a long rest.',
      ],
      [
        'a wait for a later level’s spell',
        'When you reach 3rd level, you can cast fake ward with no slot. You must finish a long rest before you can do so now.',
      ],
      [
        '"in this way" for a later level’s spell',
        'You know fake light. Starting at 3rd level, you can cast fake ward with no slot. Afterward, you can’t cast it in this way again until you finish a long rest.',
      ],
      [
        'a wait on each spell, a sentence back',
        'You can cast each spell once with no slot. You must finish a long rest before you can do so now.',
      ],
      [
        'a wait on either spell',
        'Once you cast either spell, you must finish a long rest before you can do so now.',
      ],
      [
        'each of them, a sentence back',
        'You can cast each of them once with no slot. You regain the ability to do so after a long rest.',
      ],
      [
        'either of them',
        'You can cast either of them once with no slot, and you regain the ability to do so after a long rest.',
      ],
      [
        'both of them',
        'You can cast both of them once with no slot, and you regain the ability to do so after a long rest.',
      ],
      [
        'each of these',
        'You can cast each these two once with no slot, and you regain the ability to do so after a long rest.',
      ],
      [
        'either of those',
        'You can cast either those two once with no slot, and you regain the ability to do so after a long rest.',
      ],
      [
        'a lost ability that comes back',
        'While you are stunned, you can’t fly. You regain the ability to do so when the stun ends.',
      ],
      [
        'a lost spell that comes back',
        'While you wear metal, you can’t cast fake ward. You regain the ability to cast it when you doff it.',
      ],
      [
        'a target’s wait before your next go',
        'A foe you soothe must finish a long rest before you can do so now.',
      ],
      [
        'a target’s wait to cast',
        'A foe you silence must finish a long rest to cast the spell again.',
      ],
    ])('reads no tracker for %s', (_shape, text) => {
      expect(resource(scan('Gift', [text]))).toBeUndefined();
    });

    it('keeps a standing bonus beside an ability that only comes back', () => {
      const text =
        'You have a +2 bonus to initiative. While you are stunned, you can’t fly. You regain the ability to do so when the stun ends.';
      expect(scan('Gift', [text])).toEqual(
        expect.arrayContaining([expect.objectContaining({ kind: 'initiativeBonus', amount: 2 })]),
      );
    });
  });
});

describe('castsWithASlot', () => {
  it.each([
    ['You can cast {@spell fake ward} once using a warlock spell slot.', true],
    ['You can cast fake ward using a spell slot, once a day.', true],
    ['You can cast fake ward without using a spell slot.', false],
    ['You can cast fake ward without expending a spell slot.', false],
    ['You can cast fake ward at will.', false],
  ])('reads %s as %s', (text, slot) => {
    expect(castsWithASlot([text])).toBe(slot);
  });
});

describe('proseScanFeature beside a counted spell', () => {
  /** A scan on a sheet whose additionalSpells already count these spells for this origin. */
  function scanBeside(spells: string[], text: string, from: EffectOrigin = origin) {
    const col = new Collector(newCharacterDoc('c', 'H', 't'), makeTestContext());
    for (const name of spells) {
      col.add({
        kind: 'grantSpell',
        spell: { name, source: 'HB' },
        usage: '1/day',
        resourceKey: `spell:${from.uid}:${name}`,
        origin: from,
      });
    }
    proseScanFeature(col, 'Gift', [text], origin);
    return col.effects.filter((e) => e.kind === 'resource' || e.kind === 'action');
  }
  const trackers = (spells: string[], text: string) =>
    scanBeside(spells, text).filter((e) => e.kind === 'resource');
  it('reads no plain action for its save when a counted spell owns the limit', () => {
    const text = `As an action, you can cast Dread with this gift. Each creature within 10 feet of you must make a Wisdom saving throw. Once you cast it with this gift, you can't do so again until you finish a long rest.`;
    expect(scanBeside(['Dread'], text)).toEqual([]);
  });

  /** The plain limit each form takes, in wording of our own. */
  const CAST_LIMIT =
    'Once you cast it with this gift, you can’t do so again until you finish a long rest.';
  const USE_LIMIT =
    'Once you use this trait, you can’t do so again until you complete a long rest.';

  describe('reads no second tracker from', () => {
    it.each([
      ['a limit on casting it', `You may cast fake ward here. ${CAST_LIMIT}`],
      ['a limit on using the trait to cast it', `You may cast fake ward here. ${USE_LIMIT}`],
      ['"the" before the name', `You may cast the fake ward spell here. ${CAST_LIMIT}`],
      ['the spell named some sentences back', `You learn fake ward. It hums softly. ${CAST_LIMIT}`],
      [
        'the spell named in the limit',
        'You learn fake ward. Once you cast fake ward with this gift, you can’t do so again until you finish a long rest.',
      ],
      [
        'a way to cast it again',
        'You may cast fake ward here. Once you cast it with this gift, you can’t do so again until you finish a long rest, unless you pay a mote to cast it again.',
      ],
      [
        'plain words about the spell between',
        `You may cast fake ward here. Its glow is pale. ${USE_LIMIT}`,
      ],
      [
        'a limit done "in this way"',
        'You may cast fake ward here. Once you cast it with this gift, you can’t do so in this way again until you finish a long rest.',
      ],
      [
        'a way to cast it again with no comma',
        'You may cast fake ward here. Once you cast it with this gift, you can’t do so again until you finish a long rest unless you pay a mote.',
      ],
      [
        'a free cast in one sentence',
        'You may cast fake ward once with no slot, and you regain the ability to cast it when you finish a long rest.',
      ],
      [
        'a free cast over two sentences',
        'You may cast fake ward once with no slot. You regain the ability to do so after a long rest.',
      ],
      [
        'a free cast with a wait',
        'You may cast fake ward with no slot, and you must finish a long rest before you can cast it in this way again.',
      ],
      [
        'a free cast of a pick the prose cannot name',
        'You may cast this gift’s spell with no slot, and you must finish a long rest before you can cast it in this way again.',
      ],
      [
        'a free cast a sentence on from "can cast"',
        'You can cast fake ward once with no slot. You regain the ability to do so after a long rest.',
      ],
      [
        'a free cast a sentence on from "can also cast"',
        'You can also cast fake ward once with no slot. You regain the ability to do so after a long rest.',
      ],
      [
        'a free cast that says "to cast" alone',
        'Fake ward needs no slot here, but you must finish a long rest to cast it again.',
      ],
      [
        'a wait in this way',
        'You may cast fake ward with no slot. Afterward, you can’t cast it in this way again until you finish a long rest.',
      ],
      [
        'a wait on each spell',
        'You can cast each spell once with no slot. You must finish a long rest before you can do so now.',
      ],
    ])('%s', (_case, text) => {
      expect(trackers(['fake ward'], text)).toEqual([]);
    });

    it('that limit, keeping an action of its own, which no longer spends a use', () => {
      const text = `You may cast fake ward here. While it lasts, you can make a strike as a bonus action. ${CAST_LIMIT}`;
      expect(scanBeside(['fake ward'], text)).toMatchObject([{ kind: 'action', economy: 'bonus' }]);
    });
  });

  describe('on a subclass, whose features share its uid', () => {
    const classOrigin: EffectOrigin = { label: 'Keeper', uid: 'keeper|hb', type: 'subclass' };
    /** A free cast another feature of the subclass, or its own list, counts. */
    function scanFeature(countedBy: string, owner: string | undefined) {
      const col = new Collector(newCharacterDoc('c', 'H', 't'), makeTestContext());
      col.add({
        kind: 'grantSpell',
        spell: { name: 'fake ward', source: 'HB' },
        usage: '1/day',
        resourceKey: 'fake-ward',
        origin: { ...classOrigin, label: countedBy },
      });
      const text =
        'You can cast your arcanum spell once with no slot. You regain the ability to do so after a long rest.';
      proseScanFeature(col, 'Arcanum', [text], { ...classOrigin, label: 'Arcanum' }, owner);
      return col.effects.filter((e) => e.kind === 'resource');
    }

    it("keeps the tracker of a feature beside another feature's free cast", () => {
      expect(scanFeature('Patron Call', 'Keeper')).toMatchObject([{ key: 'arcanum', max: 1 }]);
    });

    it("reads no second tracker for a spell the subclass's own list counts", () => {
      expect(scanFeature('Keeper', 'Keeper')).toEqual([]);
    });
  });

  describe('keeps the tracker for', () => {
    it.each([
      ['a spell it does not count', ['fake other'], `You may cast fake ward here. ${CAST_LIMIT}`],
      ['a name only inside a longer word', ['fake'], `You may cast fakeness here. ${CAST_LIMIT}`],
      [
        'a change made to the spell',
        ['fake ward'],
        'When you cast fake ward, you may reshape it. Once you use this trait to reshape it, you can’t do so again until you complete a long rest.',
      ],
      [
        'a verb of its own',
        ['fake ward'],
        'You may cast fake ward here. Once you reshape it, you can’t do so again until you finish a long rest.',
      ],
      ['a benefit before the spell', ['fake ward'], `${USE_LIMIT} You also learn fake ward.`],
      [
        'a benefit between the spell and the limit',
        ['fake ward'],
        `You may cast fake ward here. As a bonus action you can hurl a mote. ${USE_LIMIT}`,
      ],
      [
        'dice between the spell and the limit',
        ['fake ward'],
        `You may cast fake ward here. You can add 2d6 to a roll. ${USE_LIMIT}`,
      ],
      [
        'a trait that only names the spell',
        ['fake ward'],
        `You know fake ward. You can raise a glow. ${USE_LIMIT}`,
      ],
      ['a spell name that is an ordinary word', ['glow'], `You raise a glow. ${USE_LIMIT}`],
      [
        'another spell in the limit',
        ['fake ward'],
        'You learn fake ward. You also learn fake bolt. Once you cast fake bolt with this gift, you can’t do so again until you finish a long rest.',
      ],
      [
        'any spell in the limit',
        ['fake ward'],
        'You learn fake ward. When you cast a spell, you can add 1 to it. Once you cast a spell like this, you can’t do so again until you finish a long rest.',
      ],
      [
        'a rider in the limit',
        ['fake ward'],
        'You learn fake ward. Once you cast fake ward, you can reroll one die, and you can’t do so again until you finish a long rest.',
      ],
      [
        'a second limit in the sentence',
        ['fake ward'],
        'You learn fake ward. Once you cast it with this gift, you can’t do so again until you finish a long rest; when struck you can parry, and you must finish a short rest before you can use that again.',
      ],
      [
        'a second limit in the prose',
        ['fake ward'],
        `You may cast fake ward here. ${CAST_LIMIT} You may also dash. After you dash, you can’t use it again until you finish a short rest.`,
      ],
      [
        'a count of another kind',
        ['fake ward'],
        `You may cast fake ward here. ${CAST_LIMIT} You can use your parry twice.`,
      ],
      [
        'a limit of the feature’s own beside a free cast',
        ['fake ward'],
        `You may cast fake ward once with no slot, and you regain the ability to cast it when you finish a long rest. You may also dash. After you dash, you can’t use it again until you finish a short rest.`,
      ],
      [
        'a return of something that is no cast',
        ['fake ward'],
        'You know fake ward. You may hum once. You regain the ability to do so after a long rest.',
      ],
      [
        'a return beside "can’t cast"',
        ['fake ward'],
        'You know fake ward. While you rage you can’t cast spells, but you can roar once. You regain the ability to do so after a short rest.',
      ],
      [
        'a return beside "as you cast"',
        ['fake ward'],
        'You may roar once, even as you cast fake ward, and you regain the ability to do so when you finish a short rest.',
      ],
    ])('%s', (_case, spells, text) => {
      expect(trackers(spells, text)).toHaveLength(1);
    });

    it('a spell counted for another origin', () => {
      const wand: EffectOrigin = { label: 'Wand', uid: 'item|wand', type: 'item' };
      const text = `You may cast fake ward here. ${CAST_LIMIT}`;
      expect(
        scanBeside(['fake ward'], text, wand).filter((e) => e.kind === 'resource'),
      ).toHaveLength(1);
    });

    it('no counted spell, when it is the only count there is', () => {
      expect(trackers([], `You may cast fake ward here. ${CAST_LIMIT}`)).toHaveLength(1);
    });

    it('its roll', () => {
      const text = `You may cast fake ward here. As a bonus action you can hurl a mote, dealing 2d6 fire damage. ${USE_LIMIT}`;
      expect(scanBeside(['fake ward'], text)).toMatchObject([
        { kind: 'resource' },
        { kind: 'action', roll: '2d6' },
      ]);
    });
  });
});

describe('proseScanFeature: whose rest a tracker reads', () => {
  const resets = (text: string) =>
    scan('Gift', [text]).flatMap((e) => (e.kind === 'resource' ? [e.resetOn] : []));
  const LIMIT =
    'When you slip, you can take a reaction to roll 1d6. Once you’ve done it, you can’t do so again until you finish a long rest.';

  it.each([
    [
      'last',
      'You may cast fake ward once with no slot, and you regain the ability to cast it in that way when you finish a short or long rest.',
    ],
    ['first', 'When you finish a short or long rest, you regain the ability to cast fake ward.'],
    ['alone', 'You regain the ability to cast fake ward, when you finish a short or long rest.'],
    [
      'after a trigger',
      'When you finish a short rest, you can regain the ability to cast fake ward, which lasts until you finish a short rest.',
    ],
  ])('takes no rest from a spell’s free cast, with its rest %s', (_order, spellSentence) => {
    expect(resets(`${LIMIT} ${spellSentence}`)).toEqual(['long']);
  });

  it('takes it when the limit is in that same sentence', () => {
    expect(
      resets(
        'You may cast fake ward once per short rest with no slot, and you regain the ability to cast it this way when you finish a short or long rest.',
      ),
    ).toEqual(['short']);
  });

  const ONCE_A_LONG_REST =
    'Once you use this feature, you can’t do so again until you finish a long rest.';

  it.each([
    ['before the limit', `When you finish a short rest, you can mend a cloak. ${ONCE_A_LONG_REST}`],
    ['after the limit', `${ONCE_A_LONG_REST} When you finish a short rest, you can mend a cloak.`],
    [
      'in the limit’s own sentence',
      'When you finish a short rest, you can mend a cloak, but you can’t do so again until you finish a long rest.',
    ],
    [
      'using the feature',
      `When you finish a short rest, you can use this feature to regain your calm. ${ONCE_A_LONG_REST}`,
    ],
  ])('takes no reset from a short rest that triggers the feature, %s', (_where, text) => {
    expect(resets(text)).toEqual(['long']);
  });

  it.each([
    ['are restored', 'and all expended uses are restored when you finish a long rest'],
    ['are recovered', 'and all expended uses are recovered when you finish a long rest'],
    ['you recover', 'and you recover all expended uses when you finish a long rest'],
    ['return', 'and all expended uses return when you finish a long rest'],
    ['on a long rest', 'and you regain all uses on a long rest'],
  ])('takes no reset from a rest in an unrelated sentence: uses %s', (_wording, returned) => {
    const text = `You can use this a number of times equal to your proficiency bonus, ${returned}. A rite to replace the charm can be held during a short or long rest.`;
    expect(resets(text)).toEqual(['long']);
  });

  it.each([
    [
      'a limit',
      'Once you use this feature, you can’t use it again until you finish a short or long rest.',
    ],
    [
      'a limit with no opener',
      'You must finish a short or long rest before you can use this feature again.',
    ],
    [
      'a limit that leaves its rest to the words before it',
      'When you finish a short rest, you can mend a cloak, and you can’t do so again until you finish another.',
    ],
    [
      'a count with no limit it can read',
      'Once it uses this feature, it must finish a short or long rest before it can use it again. It can use this feature twice between rests.',
    ],
    [
      'a return before its rest, beside a long limit',
      `You can use it twice, and you regain all uses on a short or long rest. ${ONCE_A_LONG_REST}`,
    ],
    [
      'a return after its rest, beside a long limit',
      `You can use it twice. When you finish a short rest, you regain one expended use. ${ONCE_A_LONG_REST}`,
    ],
    [
      'passive return, beside a long limit',
      `You can use it twice. When you finish a short rest, one expended use is restored. ${ONCE_A_LONG_REST}`,
    ],
    [
      'a return after its rest, before a long return',
      'You can use it twice. When you finish a short rest, you regain one expended use. All expended uses are restored when you finish a long rest.',
    ],
    [
      'an occasion that is the only rest named',
      'When you finish a short rest, you can mend a cloak. You can use this feature twice.',
    ],
  ])('keeps a true short-rest reset: %s', (_shape, text) => {
    expect(resets(text)).toEqual(['short']);
  });

  it.each([
    'regain one expended use',
    'recover one expended use',
    'restore one expended use',
    'regain it',
    'regain this feature',
    'recharge it',
    'use it again',
    'use it once more',
    'pray, and one expended use is restored',
    'pray, regaining one use',
  ])('keeps a short rest that gives a use back in the shape of a trigger: you can %s', (back) => {
    expect(resets(`When you finish a short rest, you can ${back}. ${ONCE_A_LONG_REST}`)).toEqual([
      'short',
    ]);
  });

  it.each([
    'During a short or long rest, you regain one expended use.',
    'To regain a use, you must meditate during a short or long rest.',
    'Expended uses are restored during a short or long rest.',
    'Expended uses return during a short or long rest.',
    'It recharges during a short or long rest.',
  ])('keeps a rest that gives a use back in the shape of a ceremony: %s', (back) => {
    expect(
      resets(`You can use it twice. ${back} All expended uses return when you finish a long rest.`),
    ).toEqual(['short']);
  });
});

describe('proseScanFeature on 2024 tagged prose', () => {
  const resource = (effects: EffectInput[]) =>
    effects.find((e): e is Extract<EffectInput, { kind: 'resource' }> => e.kind === 'resource');
  const action = (effects: EffectInput[]) =>
    effects.find((e): e is Extract<EffectInput, { kind: 'action' }> => e.kind === 'action');

  /** The shape of the XPHB trait: a typed save, a choice of area, proficiency-bonus uses. */
  const BREATH_WEAPON = [
    'You can replace one of your attacks with a breath in either a 15-foot {@variantrule Cone [Area of Effect]|XPHB|Cone} or a 30-foot {@variantrule Line [Area of Effect]|XPHB|Line}. Each creature there must make a Dexterity saving throw ({@dc 8} plus your Constitution modifier and {@variantrule Proficiency|XPHB|Proficiency Bonus}) or take {@damage 1d10} Fire damage.',
    'You can use this a number of times equal to your {@variantrule Proficiency|XPHB|Proficiency Bonus}, and you regain all expended uses when you finish a {@variantrule Long Rest|XPHB}.',
  ];

  it('gives Adrenaline Rush its proficiency-bonus uses and bonus action', () => {
    const effects = scan('Adrenaline Rush', [
      'You can take the {@action Dash|XPHB} action as a {@variantrule Bonus Action|XPHB}.',
      'You can use this trait a number of times equal to your {@variantrule Proficiency|XPHB|Proficiency Bonus}, and you regain all expended uses when you finish a {@variantrule Short Rest|XPHB|Short} or {@variantrule Long Rest|XPHB}.',
    ]);
    expect(resource(effects)).toMatchObject({
      label: 'Adrenaline Rush',
      max: 'profBonus',
      resetOn: 'short',
    });
    expect(action(effects)).toMatchObject({ label: 'Adrenaline Rush', economy: 'bonus' });
  });

  it('gives Breath Weapon its action, uses, save and damage type', () => {
    const effects = scan('Breath Weapon', BREATH_WEAPON);
    expect(resource(effects)).toMatchObject({ max: 'profBonus', resetOn: 'long' });
    expect(action(effects)).toMatchObject({
      economy: 'action',
      roll: '1d10',
      note: 'fire',
      save: { targetAbility: 'dex', dcAbility: 'con' },
    });
  });

  function collectBreathWeapon(
    raceName: string,
    rulesVersion: '2014' | '2024',
    entries: unknown = BREATH_WEAPON,
  ): EffectInput[] {
    const race = {
      name: raceName,
      source: 'XPHB',
      entries: [{ name: 'Breath Weapon', type: 'entries', entries }],
    };
    const doc = newCharacterDoc('c', 'H', 't');
    doc.rulesVersion = rulesVersion;
    doc.race = { name: race.name, source: race.source };
    const col = new Collector(doc, { get: () => race, byType: () => [race] });
    collectRace(col);
    return col.effects;
  }

  // "in either a ... or a ..." is a choice, not one area the scanner can state.
  // A character switched to 2014 rules keeps the race, and its prose still offers it.
  it.each(['2024', '2014'] as const)(
    'gets the Breath Weapon area from the ancestry table on a %s character',
    (rulesVersion) => {
      const effects = collectBreathWeapon('Dragonborn (Red)', rulesVersion);
      expect(resource(effects)).toMatchObject({ max: 'profBonus', resetOn: 'long' });
      expect(action(effects)).toMatchObject({
        label: 'Breath Weapon',
        economy: 'action',
        note: 'fire · 15 ft cone or 30 ft line',
        save: { targetAbility: 'dex', dcAbility: 'con' },
      });
    },
  );

  it('leaves a scanned damage type alone when the ancestry table disagrees', () => {
    // The table's type for black is acid; this prose says fire.
    expect(action(collectBreathWeapon('Dragonborn (Black)', '2024'))?.note).toBe('fire');
  });

  it('fills in the DC of a Breath Weapon that names its save and no DC', () => {
    const effects = collectBreathWeapon('Dragonborn (Red)', '2014', [
      'As an action, you exhale once per long rest. Each foe must make a Strength saving throw.',
    ]);
    expect(action(effects)?.save).toEqual({ targetAbility: 'str', dcAbility: 'con' });
  });

  it('reads a per-level HP rider worded through a tag (Dwarven Toughness)', () => {
    const effects = scan('Dwarven Toughness', [
      'Your {@variantrule Hit Points|XPHB|Hit Point} maximum increases by 1 whenever you gain a level.',
    ]);
    expect(effects).toMatchObject([{ kind: 'hpPerLevel', amount: 1 }]);
  });
});

describe('proseScanFeature forced saves', () => {
  const saveOf = (entries: unknown) =>
    scan('Trait', entries).flatMap((e) => (e.kind === 'action' ? [e.save] : []))[0];
  const CHIP = 'As a bonus action, you flare.';

  describe('wordings that put a save on someone else', () => {
    it.each([
      ['must make', 'The foe must make a Wisdom saving throw.'],
      ['must then make', 'The foe must then make a Wisdom saving throw.'],
      ['must also make', 'The foe must also make a Wisdom saving throw.'],
      ['must succeed on', 'The foe must succeed on a Wisdom saving throw or fall.'],
      ['a stated DC first', 'The foe must succeed on a DC 12 Wisdom saving throw or fall.'],
      ['"you" placing the targets', 'Foes within 5 feet of you must make a Wisdom saving throw.'],
      ['"you" seen by the targets', 'Foes that can see you must succeed on a Wisdom saving throw.'],
      ['"you" heard by the targets', 'Foes that can hear you must make a Wisdom saving throw.'],
      ['"you" who took the damage', 'A foe that dealt damage to you must make a Wisdom save.'],
      ['"you" as the origin', 'Foes in a cone from you must make a Wisdom saving throw.'],
      ['"you" as the place', 'A foe that lands on you must make a Wisdom saving throw.'],
      ['force', 'You can force it to make a Wisdom saving throw.'],
      ['force your target', 'You can force your target to make a Wisdom saving throw.'],
      ['"when" inside the subject', 'A foe near you when you flare must make a Wisdom save.'],
      ['"if" inside the sentence', 'The foe falls if it is Large and must make a Wisdom save.'],
      ['forces', 'This forces each foe within 5 feet of it to make a Wisdom saving throw.'],
      ['forcing', 'You roar, forcing the foe to make a Wisdom saving throw.'],
      ['cause', 'You can cause each foe nearby to make a Wisdom saving throw.'],
      ['makes, without must', 'Each creature near the flare makes a Wisdom saving throw.'],
      ['unless it succeeds', 'The foe falls unless it succeeds on a Wisdom saving throw.'],
      ['unless the foe succeeds', 'It falls, unless the foe succeeds on a Wisdom saving throw.'],
      ['"save" for "saving throw"', 'You can force a foe to make a Wisdom save.'],
    ])('reads %s', (_wording, sentence) => {
      expect(saveOf([`${CHIP} ${sentence}`])).toEqual({ targetAbility: 'wis' });
    });

    it('names the right ability when the sentence mentions others', () => {
      expect(
        saveOf([
          `${CHIP} You have advantage on Dexterity checks. The foe must make a Strength save.`,
        ]),
      ).toEqual({ targetAbility: 'str' });
    });

    it('reads on past a trigger to the save the feature forces', () => {
      expect(
        saveOf([
          `${CHIP} When an ally must make a Strength save, add 1. The foe must make a Wisdom save.`,
        ]),
      ).toEqual({ targetAbility: 'wis' });
    });
  });

  describe('rolls that are not a forced save', () => {
    it.each([
      ['your own roll', 'You make a Wisdom saving throw.'],
      ['an imperative to you', 'Make a Wisdom saving throw against a set DC.'],
      ['your own advantage', 'You have advantage on Wisdom saving throws.'],
      ['your own failure', 'When you fail a Wisdom saving throw, you can reroll it.'],
      ['your own success', 'If you succeed on a Wisdom saving throw, you take nothing.'],
      ['you must make', 'If it hits, you must make a Wisdom saving throw.'],
      ['you must succeed', 'You must succeed on a Wisdom saving throw or fall.'],
      ['if you must', 'If you must make a Wisdom saving throw, add 1 to it.'],
      ['you must, after a word ending in "on"', 'For this reason you must make a Wisdom save.'],
      ['you must, after a word ending in "to"', 'As it falls into you must make a Wisdom save.'],
      ['a trigger', 'When an ally must make a Wisdom saving throw, you give it advantage.'],
      ['a longer trigger', 'Whenever a foe near you must make a Wisdom saving throw, it falls.'],
      ['a forced save as a trigger', 'If a spell forces an ally to make a Wisdom save, add 1.'],
      ['a repeat', 'The target can repeat the saving throw at the end of its turn.'],
      ['a repeat that names it', 'The target can repeat the Wisdom saving throw.'],
      ['a benefit to an ally', 'When an ally makes a Wisdom saving throw, it adds 1.'],
      ['a success someone had', 'When a foe succeeds on a Wisdom saving throw, you can move.'],
      ['forced on you', 'If a spell forces you to make a Wisdom saving throw, add 1.'],
      ['you being forced', 'When you are forced to make a Wisdom saving throw, add 1.'],
      ['the damage type', 'It takes force damage and has to make a Wisdom saving throw.'],
      ['no ability named', 'The foe must make a saving throw of a type you choose.'],
    ])('leaves out %s', (_wording, sentence) => {
      expect(saveOf([`${CHIP} ${sentence}`])).toBeUndefined();
    });

    it('leaves out a trigger in the sentence of a chip that opens on it', () => {
      expect(
        saveOf([
          'When an ally must make a Wisdom saving throw, you can use your reaction to help.',
        ]),
      ).toBeUndefined();
    });
  });

  describe('which action it belongs to', () => {
    const save = 'The foe must make a Wisdom saving throw.';

    it('reads a later string of the same benefit', () => {
      expect(saveOf([CHIP, save])).toEqual({ targetAbility: 'wis' });
    });

    it('leaves a save before the sentence of the chip to another benefit', () => {
      expect(saveOf([`${save} ${CHIP}`])).toBeUndefined();
      expect(saveOf([save, CHIP])).toBeUndefined();
    });

    it('keeps a save in the same sentence as the chip, on either side of it', () => {
      expect(saveOf(['You can force a foe to make a Wisdom save as a bonus action.'])).toEqual({
        targetAbility: 'wis',
      });
      expect(saveOf(['As a bonus action, you can force a foe to make a Wisdom save.'])).toEqual({
        targetAbility: 'wis',
      });
    });

    const named = (name: string, ...entries: unknown[]) => ({ type: 'entries', name, entries });
    const options = (...items: Array<[string, string]>) => ({
      type: 'list',
      items: items.map(([name, entry]) => ({ type: 'item', name, entry })),
    });

    it('leaves a named option to the player who picks it', () => {
      expect(saveOf([CHIP, options(['Autumn', save], ['Spring', 'You grow.'])])).toBeUndefined();
    });

    it('does not pick between options with different saves', () => {
      expect(
        saveOf([
          CHIP,
          options(['Cold', save], ['Heat', 'The foe must make a Strength saving throw.']),
        ]),
      ).toBeUndefined();
    });

    it('reads the option a chip sits in, and stops at its end', () => {
      expect(saveOf([options(['Retort', `${CHIP} ${save}`], ['Other', 'You grow.'])])).toEqual({
        targetAbility: 'wis',
      });
      expect(saveOf([options(['Retort', CHIP], ['Other', save])])).toBeUndefined();
    });

    it('reads a named benefit of the action, but not a neighbouring benefit', () => {
      expect(saveOf([CHIP, named('Aura', save)])).toEqual({ targetAbility: 'wis' });
      expect(saveOf([named('Bolster', CHIP), named('Burst', save)])).toBeUndefined();
      expect(saveOf([named('Burst', save), named('Bolster', CHIP)])).toBeUndefined();
      expect(saveOf([named('Bolster', `${CHIP} ${save}`)])).toEqual({ targetAbility: 'wis' });
    });

    it('leaves a save after a reaction to that reaction, when a bonus chip won', () => {
      const reaction = 'As a reaction, you can force the foe to make a Wisdom saving throw.';
      expect(saveOf([`${CHIP} ${reaction}`])).toBeUndefined();
    });

    it('leaves a save after a plain action to that action', () => {
      const action = 'As an action, you can force the foe to make a Wisdom save.';
      expect(saveOf([`${CHIP} ${action}`])).toBeUndefined();
      expect(saveOf([`As a reaction, you block. ${action}`])).toBeUndefined();
    });

    it.each([
      ['a reaction', 'When you use your action to cast, you can use your reaction to force a foe'],
      [
        'a bonus action',
        'After you use your action to Dash, as a bonus action you can force a foe',
      ],
      ['either', 'As an action or as a bonus action, you can force a foe'],
    ])('reads no action phrase before the chip when the chip is %s', (_chip, lead) => {
      expect(saveOf([`${lead} to make a Wisdom save.`])).toEqual({ targetAbility: 'wis' });
    });

    it('keeps a reaction chip its own save', () => {
      expect(saveOf(['You can use your reaction to force the foe to make a Wisdom save.'])).toEqual(
        {
          targetAbility: 'wis',
        },
      );
    });

    it('keeps a plain action chip its own save', () => {
      expect(
        saveOf(['Once per long rest, as an action, you can force the foe to make a Wisdom save.']),
      ).toEqual({ targetAbility: 'wis' });
    });
  });

  describe('the DC', () => {
    const dcOf = (after: string) =>
      saveOf([`${CHIP} The foe must make a Wisdom saving throw${after}`]);

    it.each([
      [' (DC 8 + your Charisma modifier + your proficiency bonus).'],
      [' (DC 8 + your proficiency bonus + your Charisma modifier).'],
      [' (DC 8 plus your Charisma modifier and Proficiency Bonus).'],
      [' (DC 8 plus your Charisma modifier and your Proficiency Bonus).'],
      ['. The DC of the save equals 8 + your proficiency bonus + your Charisma modifier.'],
    ])('reads a formula naming its ability: %s', (after) => {
      expect(dcOf(after)).toEqual({ targetAbility: 'wis', dcAbility: 'cha' });
    });

    it.each([
      [' against your spell save DC.'],
      [' against your warlock spell save DC.'],
      ['. The DC equals your spell save DC.'],
    ])('leaves a spell save DC for the sheet to fill in: %s', (after) => {
      expect(dcOf(after)).toEqual({ targetAbility: 'wis', dcAbility: 'spell' });
    });

    it.each([
      ['none stated', '.'],
      ['a fixed number, which the sheet cannot show', ' (DC 14).'],
      ["another feature's DC", ' against your ki save DC.'],
      [
        'a chosen ability',
        ' (DC 8 + your proficiency bonus + the modifier of the raised ability).',
      ],
      [
        'a choice of ability',
        ' (DC 8 + your proficiency bonus + your Wisdom or Charisma modifier).',
      ],
      ['a spellcasting ability', ' (DC 8 + your proficiency bonus + the spellcasting modifier).'],
      ['a formula without proficiency', ' (DC 8 + your Charisma modifier).'],
      [
        'a die that ends in 8',
        ' or take 1d8 + your Charisma modifier + your proficiency bonus damage.',
      ],
      [
        'an AC worked out alike',
        '. Your AC equals 8 + your Dexterity modifier + your proficiency bonus.',
      ],
      [
        'hit points worked out alike',
        ' and gains temporary hit points equal to 8 + your Charisma modifier + your proficiency bonus.',
      ],
      [
        'a formula with more to it',
        ' (DC 8 + your Charisma modifier + your proficiency bonus + 2).',
      ],
      [
        'a choice of whole modifiers',
        ' (DC 8 + your proficiency bonus + your Wisdom modifier or your Charisma modifier).',
      ],
      [
        'a choice after a comma',
        ' (DC 8 + your proficiency bonus + your Strength modifier, or Dexterity modifier if you choose).',
      ],
      [
        'a formula with more after a comma',
        ' (DC 8 + your Charisma modifier + your proficiency bonus, plus 2).',
      ],
      ['a spell save DC less something', ' (DC equal to your spell save DC - 2).'],
      ['a spell save DC plus something', ' (DC equal to your spell save DC plus 2).'],
      ['a spell save DC with a sign', ' (DC equal to your spell save DC +2).'],
      ['a spell save DC minus something', ' (DC equal to your spell save DC minus 2).'],
      ['a fixed DC and a clause', ' (DC 14), and your spell save DC rises by 1.'],
      [
        'a fixed DC and a formula',
        ' against DC 14 or lose 8 + your Strength modifier + your proficiency bonus.',
      ],
      ['a fixed DC or another', ' (DC 15 or your spell save DC, whichever is higher).'],
      [
        'a fixed DC before a spell save DC',
        ' (DC 14). While you flare, your spell save DC rises by 1.',
      ],
    ])('shows no DC for %s', (_case, after) => {
      expect(dcOf(after)).toEqual({ targetAbility: 'wis' });
    });

    it.each([
      [
        'a semicolon',
        '; the DC equals 8 + your Charisma modifier + your proficiency bonus; or else.',
      ],
      [
        'a longer lead-in',
        '. The DC for saving throws against this feature equals 8 + your Charisma modifier + your proficiency bonus.',
      ],
    ])('reads a formula after %s', (_case, after) => {
      expect(dcOf(after)).toEqual({ targetAbility: 'wis', dcAbility: 'cha' });
    });

    it('reads the DC of a save that "each creature" or "unless" leads into', () => {
      const formula = 'DC 8 + your Charisma modifier + your proficiency bonus';
      expect(
        saveOf([
          `${CHIP} Each foe takes 2d6 fire damage unless it succeeds on a Wisdom save (${formula}).`,
        ]),
      ).toEqual({ targetAbility: 'wis', dcAbility: 'cha' });
      expect(
        saveOf([
          `${CHIP} Each creature falls unless it makes a Wisdom save against your spell save DC.`,
        ]),
      ).toEqual({ targetAbility: 'wis', dcAbility: 'spell' });
    });

    it('takes the first DC named from the save on', () => {
      expect(
        dcOf(
          ' against your spell save DC. A later DC is 8 + your Dexterity modifier + your proficiency bonus.',
        ),
      ).toEqual({ targetAbility: 'wis', dcAbility: 'spell' });
    });

    it.each([
      ['. The DC of the rest is 8 + your Charisma modifier + your proficiency bonus.'],
      [' or take damage equal to 8 + your Strength modifier + your proficiency bonus.'],
      [' against your spell save DC.'],
    ])('leaves a fixed DC in the save itself alone, whatever follows: %s', (after) => {
      expect(
        saveOf([`${CHIP} The foe must succeed on a DC 14 Wisdom saving throw${after}`]),
      ).toEqual({
        targetAbility: 'wis',
      });
    });

    it('takes no DC from the next save it forces', () => {
      expect(
        saveOf([
          `${CHIP} The foe must make a Wisdom save. You can force another foe to make a Strength save (DC 8 + your Charisma modifier + your proficiency bonus).`,
        ]),
      ).toEqual({ targetAbility: 'wis' });
    });

    it('takes no DC from a save the chip does not force', () => {
      expect(saveOf([`${CHIP} Against your spell save DC, foes fall.`])).toBeUndefined();
    });

    it('takes no DC from before the sentence of the chip', () => {
      expect(
        saveOf([
          `The DC is 8 + your Charisma modifier + your proficiency bonus. ${CHIP} The foe must make a Wisdom save.`,
        ]),
      ).toEqual({ targetAbility: 'wis' });
    });
  });
});

describe('proseScanFeature reaction wording', () => {
  const economies = (entries: unknown) =>
    scan('Trait', entries).flatMap((e) => (e.kind === 'action' ? [e.economy] : []));

  it('keeps the 2014 phrasings', () => {
    expect(economies(['As a reaction, you can halve the damage.'])).toEqual(['reaction']);
    expect(economies(['You can use your reaction to halve the damage.'])).toEqual(['reaction']);
  });

  it.each([
    ['you can', 'When an attacker hits you, you can take a Reaction to halve the damage.'],
    ['you must', 'To help another creature, you must take a Reaction to do so.'],
    // How the 2024 data really writes it, tag and all.
    ['the tagged rule', 'When you fall, you can take a {@variantrule Reaction|XPHB} to slow it.'],
  ])('reads the 2024 phrasing: %s', (_, prose) => {
    expect(economies([prose])).toEqual(['reaction']);
  });

  it.each([
    ['a familiar', 'Your familiar can take a Reaction to add a bonus to the armor class.'],
    ['a mount', 'Your mount can take a {@variantrule Reaction|XPHB} to move up to its speed.'],
    ['each target', 'Each target can then take a Reaction to also teleport up to 30 feet.'],
    ['each ally', 'Each of those allies can immediately take a Reaction to move.'],
    ['one creature', 'The creature can also immediately take a Reaction to teleport.'],
  ])('leaves out a Reaction that %s takes', (_, prose) => {
    expect(economies([prose])).toEqual([]);
  });

  it('does not read a Reaction the prose forbids', () => {
    expect(economies(["While the rage lasts, you can't take a Reaction."])).toEqual([]);
  });

  it('gives the 2024 chip what a limited-use chip carries', () => {
    const effects = scan('Trait', [
      "When you fail a save, you can take a Reaction to roll 1d4 and add it. You can't use this feature again until you finish a long rest.",
    ]);
    expect(effects).toContainEqual(
      expect.objectContaining({ kind: 'action', economy: 'reaction', roll: '1d4' }),
    );
    expect(effects).toContainEqual(
      expect.objectContaining({ kind: 'resource', max: 1, resetOn: 'long' }),
    );
  });
});

describe('proseScanFeature: which slot a feature takes', () => {
  const economies = (entries: string) =>
    scan('Trait', [entries]).flatMap((e) => (e.kind === 'action' ? [e.economy] : []));
  const LIMIT = 'Afterward, you can’t use this feature again until you finish a long rest.';

  describe('reactions', () => {
    it.each([
      ['"use a reaction"', 'Right after you take damage, you can use a reaction to fade.'],
      ['"using your reaction"', 'You can stop the damage by using your reaction to drop a ward.'],
      ['a sidekick’s', 'The sidekick can use its reaction to shield a friend.'],
      ['a special one', 'In a fight, you get a special reaction to take on a foe’s turn.'],
      ['an Opportunity Attack', 'Right after a foe hits you, you can make an Opportunity Attack.'],
      ['"using" with no comma', 'You can stamp a hoof using your reaction.'],
      ['an attack, a sentence ahead', 'You can make an Opportunity Attack. Without it, you fall.'],
      ['an attack, a clause ahead', 'You can make an Opportunity Attack, without moving.'],
      ['an attack, a part ahead', 'You can make an Opportunity Attack; without it, you fall.'],
    ])('reads %s', (_wording, text) => {
      expect(economies(text)).toEqual(['reaction']);
    });

    it.each([
      ['a wielder’s', 'While holding it, the wielder can use a reaction to push the foe.'],
      ['another creature’s', 'The creature can use its reaction to dodge the blow.'],
      ['a rider', 'You can move your speed as part of the same reaction.'],
      ['a rider on an Opportunity Attack', 'When you roll for an Opportunity Attack, roll twice.'],
      ['"without using"', 'You can drop your shield without using your reaction.'],
      ['"instead of using"', 'Instead of using your reaction to dodge, you can slip away.'],
      ['"when using"', 'When using your reaction to swing, you gain a bonus.'],
      ['"while using"', 'While using your reaction to swing, you gain a bonus.'],
      ['a word ending on "use"', 'Because your reaction is spent, you gain a bonus.'],
      ['a word ending on "using"', 'Focusing your reaction on one foe gives you a bonus.'],
      ['an ally’s special one', 'Your ally gains a special reaction it can use to strike a foe.'],
      [
        'an attack with no reaction',
        'You can make an Opportunity Attack without spending anything.',
      ],
      ['an attack on a bonus action', 'You can make an Opportunity Attack in this bonus action.'],
    ])('leaves out %s', (_wording, text) => {
      expect(economies(text)).toEqual([]);
    });
  });

  describe('bonus actions', () => {
    it.each([
      ['"can use a bonus action"', 'You can use a bonus action to start the hum.'],
      ['"can take a bonus action"', 'While hurt, you can take a Bonus Action to steady yourself.'],
      ['"the bonus action"', 'You can use the bonus action from your Quick Feet to pick a lock.'],
      ['a sidekick’s', 'The sidekick can use a bonus action on its turn to catch its breath.'],
      ['a command', 'It only dodges unless you take a bonus action to command it.'],
      ['a follow-up', 'You can follow that attack with a bonus action, making one kick.'],
      ['an end to something else', 'You can use a bonus action to end one charm on you.'],
      ['more past the end', 'You can use a bonus action to end it and heal.'],
      ['a longer object', 'You can use a bonus action to end the charm on yourself.'],
    ])('reads %s', (_wording, text) => {
      expect(economies(text)).toEqual(['bonus']);
    });

    it.each([
      ['a rider', 'When you take a bonus action to inspire, you can also teleport.'],
      ['a casting time', 'You can cast it here using your bonus action instead.'],
      ['a changed casting time', 'You can change the casting time to 1 bonus action.'],
      ['someone else’s', 'The knight can use a bonus action to command the shade.'],
      ['part of another', 'As part of this bonus action, you can strike.'],
      ['a prohibition', 'While it lasts, you can’t take a bonus action.'],
      ['an end, then a stop', 'You sprout wings. You can use a bonus action to dismiss them.'],
      ['an end, then a comma', 'You can use a bonus action to dismiss it, and it fades.'],
      ['an end, then a semicolon', 'You can use a bonus action to dismiss it; it fades.'],
      ['an end with nothing past it', 'You can use a bonus action to dismiss it'],
    ])('leaves out %s', (_wording, text) => {
      expect(economies(text)).toEqual([]);
    });
  });

  describe('plain actions, which need a limit', () => {
    it.each([
      ['"using your action"', 'Using your action, you grow wings.'],
      ['"take a Magic action"', 'You can take a Magic action to change shape.'],
      ['"one of the attacks"', 'You can replace one of the attacks with a gust.'],
      ['"a single attack"', 'You can replace a single attack with a gust.'],
      ['"using" past a sentence', 'You glow. Using your action, you grow wings.'],
      ['"using" past a clause', 'In a fight, using your action, you grow wings.'],
      ['"using" past a part', 'You glow; using your action, you grow wings.'],
      ['a Magic action to end something else', 'You can take a Magic action to end one charm.'],
      ['a Magic action with more past the end', 'You can take a Magic action to end it and heal.'],
    ])('reads %s', (_wording, text) => {
      expect(economies(`${text} ${LIMIT}`)).toEqual(['action']);
      expect(economies(text)).toEqual([]);
    });

    it.each([
      ['a Magic action with no subject', 'It lasts until you take a Magic action to end it.'],
      ['a Magic action as a trigger', 'When you take a Magic action to speak, you gain a bonus.'],
      ['a Magic action that only ends it', 'You can take a Magic action to end it.'],
      ['a Magic action, then a comma', 'You can take a Magic action to end it, and it fades.'],
      ['a Magic action, then a semicolon', 'You can take a Magic action to end it; it fades.'],
      ['"without using"', 'You can swap your gear without using your action.'],
      ['"instead of using"', 'Instead of using your action to hide, you can slip away.'],
      ['"by using"', 'You can end the wings by using your action.'],
      ['a word ending on "use"', 'Because your action is spent, you gain a bonus.'],
      ['a wolf’s single attack', 'Your wolf can replace a single attack with a bite.'],
      ['a drone’s attack', 'Your drone can replace one of the attacks with a spark.'],
    ])('leaves out %s', (_wording, text) => {
      expect(economies(`${text} ${LIMIT}`)).toEqual([]);
    });

    it('leaves out a Magic action that ends it with nothing past it', () => {
      expect(economies(`${LIMIT} You can take a Magic action to end it`)).toEqual([]);
    });
  });

  describe('plain actions that force a save, with no limit', () => {
    const SAVE = 'Each creature within 10 feet of you must make a Wisdom saving throw.';
    const wisdomChip = expect.objectContaining({
      kind: 'action',
      economy: 'action',
      save: expect.objectContaining({ targetAbility: 'wis' }),
    });
    const chips = (entries: unknown[]) => scan('Trait', entries).filter((e) => e.kind === 'action');
    const named = (name: string, ...entries: string[]) => ({ type: 'entries', name, entries });
    const options = (...entries: unknown[]) => ({ type: 'options', entries });

    it.each([
      ['"as an action, you"', 'As an action, you roar.'],
      ['"as a Magic action, you"', 'As a Magic action, you roar.'],
      ['"as an action, choose"', 'As an action, choose a foe.'],
      ['"as an action, the paladin"', 'As an action, the paladin roars.'],
      ['"you can use your action"', 'You can use your action to roar.'],
      ['"you can take a Magic action"', 'You can take a Magic action to roar.'],
      ['"you can spend ... as an action"', 'You can spend a point as an action to roar.'],
      ['"you gain the ability to ... as an action"', 'You gain the ability to roar as an action.'],
      ['it past a stop', 'You glow. As an action, you roar.'],
      ['it past a comma', 'In a fight, as an action, you roar.'],
      ['it past a semicolon', 'You glow; as an action, you roar.'],
      ['"you can use" past a stop', 'You glow. You can use your action to roar.'],
      ['"you can use" past a comma', 'In a fight, you can use your action to roar.'],
      ['"you can use" past a semicolon', 'You glow; you can use your action to roar.'],
      ['"you can spend" past a comma', 'In a fight, you can spend a point as an action to roar.'],
      [
        '"you gain the ability" past a comma',
        'At dusk, you gain the ability to roar as an action.',
      ],
      ['an end to something else, "as an action"', 'As an action, you can end one charm on you.'],
      ['an end to something else, "use"', 'You can use your action to end one charm on you.'],
    ])('reads %s', (_wording, text) => {
      expect(scan('Trait', [`${text} ${SAVE}`])).toContainEqual(wisdomChip);
    });

    it('reads a save in its sentence', () => {
      const text = `As an action, you roar, and ${SAVE.toLowerCase()}`;
      expect(scan('Trait', [text])).toContainEqual(wisdomChip);
    });

    it('reads a save in a later paragraph', () => {
      expect(chips(['As an action, you roar.', `The air shakes. ${SAVE}`])).toContainEqual(
        wisdomChip,
      );
    });

    it('reads the save past it over a save before it', () => {
      const before = 'Each foe within 5 feet of you must make a Dexterity saving throw.';
      expect(scan('Trait', [`${before} As an action, you roar. ${SAVE}`])).toContainEqual(
        wisdomChip,
      );
    });

    it.each([
      ['no save', 'As an action, you roar.'],
      [
        'the character’s own save',
        'As an action, you roar. Then you must make a Wisdom saving throw.',
      ],
      ['a save before its sentence', `${SAVE} As an action, you roar.`],
      ['a save before it in its sentence', `${SAVE.slice(0, -1)}; as an action, you roar.`],
      [
        'a save that is only a trigger',
        'As an action, you roar. When a foe must make a Wisdom saving throw, you gain a bonus.',
      ],
    ])('earns no chip with %s', (_case, text) => {
      expect(economies(text)).toEqual([]);
    });

    it.each([
      ['"until you use your action"', 'It lasts until you use your action to stop it.'],
      ['"you don’t need to use"', 'You don’t need to use your action to keep it going.'],
      ['"you can’t use"', 'While changed, you can’t use your action to cast spells.'],
      ['"when you use"', 'When you use your action to rest, you glow.'],
      ['a rider past an opening clause', 'When you rest as an action, you glow.'],
      ['a rider on a Magic action', 'When you rest as a Magic action, you glow.'],
      ['"as an action" with no clause', 'The hum lasts as an action would.'],
      ['"as an action" with no comma', 'As an action you roar.'],
      ['"you can use" with no "to"', 'You can use your action when the moon rises.'],
      ['"you can" with no cost', 'You can roar as an action.'],
      ['a cost, past a stop', 'You can spend a point. The hum lasts as an action would.'],
      ['a cost, past a comma', 'You can spend a point, and it lasts as an action would.'],
      ['a cost, past a semicolon', 'You can spend a point; it lasts as an action would.'],
      ['a cost, then a Magic action', 'You can spend a point as a Magic action to roar.'],
      ['"you can no longer"', 'While changed, you can no longer cast spells as an action.'],
      ['"without it counting"', 'You can hum without it counting as an action.'],
      ['someone else’s, past a comma', 'Your wolf can, as an action, howl.'],
      ['someone else’s, opening on it', 'As an action, your wolf howls.'],
      ['an ally’s', 'As an action, an ally of yours can touch the ward.'],
      ['"you can see", then a use', 'A creature you can see can shake off the charm as an action.'],
      ['"you can use" inside a clause', 'A foe you can use your action to touch flinches.'],
      ['"you can take" inside a clause', 'A foe you can take a Magic action to touch flinches.'],
      [
        '"you can spend" inside a clause',
        'A foe you can spend a point as an action to touch flinches.',
      ],
      [
        '"you gain the ability" inside a clause',
        'Once you gain the ability to roar as an action, you glow.',
      ],
      ['"you can end it", opening on it', 'As a Magic action, you can end it.'],
      ['"you end it", opening on it', 'As an action, you end it.'],
      ['ending it with "you can use"', 'You can use your action to end it.'],
      ['ending it, then more', 'You can use your action to end it early.'],
      ['ending it with "you can take"', 'You can take a Magic action to end it.'],
      ['ending it with "as an action"', 'You can end the aura as an action.'],
      ['"using your action", read with a limit', 'Using your action, you grow wings.'],
      ['a replaced attack, read with a limit', 'You can replace a single attack with a gust.'],
    ])('earns no chip from %s', (_case, text) => {
      expect(economies(`${text} ${SAVE}`)).toEqual([]);
    });

    it.each([
      ['a named option’s save', ['As an action, you roar:', options(named('Fear', SAVE))]],
      ['a named option’s action', [options(named('Fear', `As an action, you roar. ${SAVE}`))]],
      ['a named benefit’s save', ['As an action, you roar.', named('Fear', SAVE)]],
      ['a named benefit’s action', [named('Fear', `As an action, you roar. ${SAVE}`)]],
    ])('earns no chip from %s', (_case, entries) => {
      expect(chips(entries)).toEqual([]);
    });

    it.each([
      ['a bonus action past a named option', 'You can use a bonus action to glow.', 'bonus'],
      [
        'an Opportunity Attack past a named option',
        'You can make an Opportunity Attack on a foe.',
        'reaction',
      ],
    ])('keeps %s', (_case, text, economy) => {
      const effects = chips(['As an action, you roar:', options(named('Fear', SAVE)), text]);
      expect(effects).toEqual([expect.objectContaining({ economy })]);
    });

    it('keeps a bonus action’s own save past a named option', () => {
      const effects = chips([
        'As an action, you roar:',
        options(named('Fear', SAVE)),
        `You can use a bonus action to bellow. ${SAVE}`,
      ]);
      expect(effects).toEqual([
        expect.objectContaining({
          economy: 'bonus',
          save: expect.objectContaining({ targetAbility: 'wis' }),
        }),
      ]);
    });

    it.each([
      [
        'its save before a bonus action',
        `As an action, you build a drone. ${SAVE} You can take a bonus action to command it.`,
      ],
      [
        'an Opportunity Attack past it',
        `As an action, you roar. ${SAVE} You can make an Opportunity Attack on a foe.`,
      ],
    ])('takes the plain action with %s', (_case, text) => {
      expect(scan('Trait', [text])).toContainEqual(wisdomChip);
    });

    it.each([
      [
        'a bonus action named first',
        `You can use a bonus action to glow. As an action, you roar. ${SAVE}`,
        'bonus',
      ],
      [
        'an Opportunity Attack named first',
        `You can make an Opportunity Attack on a foe. As an action, you roar. ${SAVE}`,
        'reaction',
      ],
      [
        'an Opportunity Attack in its clause',
        `You can make an Opportunity Attack on a foe or roar as an action. ${SAVE}`,
        'reaction',
      ],
      [
        'a reaction anywhere',
        `As an action, you roar. ${SAVE} You can use a reaction to flare.`,
        'reaction',
      ],
      [
        '"as a bonus action" anywhere',
        `As an action, you roar. ${SAVE} As a bonus action, you glow.`,
        'bonus',
      ],
    ])('leaves the chip on the other slot with %s', (_case, text, economy) => {
      expect(economies(text)).toEqual([economy]);
    });

    it('gives a save past a bonus action to that bonus action', () => {
      const effects = chips([
        `As an action, you build a drone. You can take a bonus action to command it. ${SAVE}`,
      ]);
      expect(effects).toEqual([
        expect.objectContaining({
          economy: 'bonus',
          save: expect.objectContaining({ targetAbility: 'wis' }),
        }),
      ]);
    });

    it('leaves a save past a bonus action off a limited plain action', () => {
      const effects = chips([
        `As an action, you build a drone. You can take a bonus action to command it. ${SAVE} ${LIMIT}`,
      ]);
      expect(effects).toEqual([
        expect.objectContaining({ economy: 'action', save: undefined }),
        expect.objectContaining({
          economy: 'bonus',
          save: expect.objectContaining({ targetAbility: 'wis' }),
        }),
      ]);
    });

    it('gives a save past a bonus action to the bonus action, not a reaction before it', () => {
      const effects = chips([
        `You can use a reaction to flare. You can use a bonus action to burn. ${SAVE}`,
      ]);
      expect(effects).toEqual([
        expect.objectContaining({ economy: 'reaction', save: undefined }),
        expect.objectContaining({
          economy: 'bonus',
          save: expect.objectContaining({ targetAbility: 'wis' }),
        }),
      ]);
    });

    it('shows its dice with no limit of its own', () => {
      const text = `As an action, you roar. ${SAVE} A creature takes 2d6 thunder damage on a failure.`;
      const effects = scan('Trait', [text]);
      expect(effects.filter((e) => e.kind === 'resource')).toEqual([]);
      expect(effects).toContainEqual(
        expect.objectContaining({ kind: 'action', roll: '2d6', heals: false, plainDice: false }),
      );
    });
  });

  describe('a feature that names more than one', () => {
    // The first chip is the one that carries the feature's roll and use; the rest
    // are follow-ups (see `proseScanFeature: a chip for each slot`).
    it.each([
      [
        'a limit on the plain action, not the bonus action after it',
        `As an action, you build a drone. You can take a bonus action to command it. ${LIMIT}`,
        ['action', 'bonus'],
      ],
      [
        'the bonus action named before a plain action',
        `You can use a bonus action to don it. ${LIMIT} You can take a Magic action to doff it.`,
        ['bonus'],
      ],
      [
        'the bonus action, with no limit to make the plain action worth a chip',
        'As an action, you build a drone. You can take a bonus action to command it.',
        ['bonus'],
      ],
      [
        'the reaction over a looser bonus action',
        'You can use a bonus action to glow. You can use your reaction to flare.',
        ['reaction', 'bonus'],
      ],
      [
        'the bonus action over an Opportunity Attack',
        'You can use a bonus action to glow. You can make an Opportunity Attack on a foe.',
        ['bonus', 'reaction'],
      ],
      [
        'the plain action over an Opportunity Attack',
        `As an action, you glow. You can make an Opportunity Attack on a foe. ${LIMIT}`,
        ['action', 'reaction'],
      ],
    ])('takes %s first', (_case, text, chips) => {
      expect(economies(text)).toEqual(chips);
    });

    it.each([
      ['end', 'You can use your reaction to flare. It lasts until you end it as a bonus action.'],
      ['dismiss', 'You can use your reaction to flare. You can dismiss it as a bonus action.'],
      [
        'extinguish',
        'You can use your reaction to flare. You can extinguish it as a bonus action.',
      ],
      [
        'extinguish or restore',
        'You can use your reaction to flare. You can extinguish or restore it as a bonus action.',
      ],
    ])('reads no chip from a bonus action to %s it', (_verb, text) => {
      expect(economies(text)).toEqual(['reaction']);
    });

    it.each([
      ['them', 'They fade once you dismiss them as a bonus action.'],
      ['this', 'You can end this hum as a bonus action.'],
      ['that', 'You can end that hum as a bonus action.'],
      ['the', 'You can end the hum as a bonus action.'],
      ['your', 'You can end your hum as a bonus action.'],
      ['two words', 'You can end the loud hum as a bonus action.'],
    ])('reads no chip from a bonus action to end %s', (_object, text) => {
      expect(economies(`You can use your reaction to flare. ${text}`)).toEqual(['reaction']);
    });

    it.each([
      [
        'the plain action',
        `You can use your action to shift. ${LIMIT} You can end it as a bonus action.`,
        'action',
      ],
      [
        'its looser wording',
        'You can use a bonus action to shift. You can end it as a bonus action.',
        'bonus',
      ],
      [
        'an earlier one',
        'As a bonus action, you glow. You can end the glow as a bonus action.',
        'bonus',
      ],
    ])('reads what starts it from %s', (_case, text, economy) => {
      expect(economies(text)).toEqual([economy]);
    });

    it.each([
      ['a word that holds "end"', 'You can tend the fire as a bonus action.'],
      ['a word that opens on "end"', 'You can endure the pain as a bonus action.'],
      ['a sentence before', 'You can end it. As a bonus action, you glow.'],
      ['a clause before', 'You can end it, and as a bonus action, you glow.'],
      ['a part before', 'You can end it; as a bonus action, you glow.'],
      ['a choice that also starts it', 'You can summon or dismiss your blade as a bonus action.'],
      ['an end to something else', 'You can end one charm on you as a bonus action.'],
      ['a longer object', 'You can dismiss the old spirit and call a new one as a bonus action.'],
      ['the noun "end"', 'You gain a ward until the end of your turn as a bonus action.'],
      ['a clause opening on the noun', 'At the end of a turn you can move as a bonus action.'],
    ])('still reads a bonus action past %s', (_case, text) => {
      expect(economies(text)).toEqual(['bonus']);
    });

    it('leaves a bonus action’s save its own past an Opportunity Attack', () => {
      const text =
        'As a Bonus Action, you change. You can make an Opportunity Attack on a foe. Each creature within 10 feet of you must make a Wisdom saving throw.';
      expect(scan('Trait', [text]).filter((e) => e.kind === 'action')).toEqual([
        expect.objectContaining({
          economy: 'bonus',
          save: expect.objectContaining({ targetAbility: 'wis' }),
        }),
        // The attack's chip shows no second copy of it.
        expect.objectContaining({ economy: 'reaction', save: undefined }),
      ]);
    });
  });
});

describe('proseScanFeature: a chip for each slot', () => {
  const LIMIT = 'Once you do this, you can’t do so again until you finish a long rest.';
  const chips = (...entries: unknown[]) =>
    scan('Trait', entries).filter(
      (e): e is Extract<EffectInput, { kind: 'action' }> => e.kind === 'action',
    );
  const economies = (...entries: unknown[]) => chips(...entries).map((e) => e.economy);
  const named = (name: string, ...entries: string[]) => ({ type: 'entries', name, entries });

  describe('follow-ups it reads', () => {
    it.each([
      [
        'a command after a summon',
        `As an action, you call up a hound. It only dodges unless you take a bonus action to command it. ${LIMIT}`,
        ['action', 'bonus'],
      ],
      [
        'a bonus action the character can take to work it',
        `As an action, you raise a totem. On your turn, you can take a bonus action to make it pulse. ${LIMIT}`,
        ['action', 'bonus'],
      ],
      [
        'the paladin’s bonus action, in the third person',
        `The paladin can, as an action, call a storm. While it rages, the paladin can use a bonus action to aim a bolt. ${LIMIT}`,
        ['action', 'bonus'],
      ],
      [
        'a reaction while a bonus action’s state lasts',
        `As a bonus action, you blaze for 1 minute. While you blaze, you can use your reaction to reroll a failed save. ${LIMIT}`,
        ['bonus', 'reaction'],
      ],
      [
        'a reaction as a named benefit',
        named('Glare', 'When a foe misses you, you can take a Reaction to glare back.'),
        ['bonus', 'reaction'],
      ],
      [
        'a move as a reaction',
        'As a bonus action, you change shape. While changed, you can step 10 feet as a reaction when a foe comes near.',
        ['bonus', 'reaction'],
      ],
      [
        'an Opportunity Attack',
        'You can use a bonus action to send out a double. When a foe leaves it, you can make an Opportunity Attack on that foe.',
        ['bonus', 'reaction'],
      ],
    ])('reads %s', (_case, entry, expected) => {
      const entries =
        typeof entry === 'string' ? [entry] : ['As a Bonus Action, you change shape.', entry];
      expect(economies(...entries)).toEqual(expected);
    });

    it('reads one chip for each slot, however often the prose names it', () => {
      expect(
        economies(
          'As a bonus action, you change. As a bonus action, you leap. You can use your reaction to dodge. You can use your reaction to parry.',
        ),
      ).toEqual(['bonus', 'reaction']);
    });
  });

  describe('follow-ups it leaves out', () => {
    it.each([
      [
        'an ally’s reaction',
        'As a bonus action, you call an ally to strike. If it hears you, it can make one attack as a reaction.',
      ],
      [
        'allies’ reactions',
        'As a bonus action, you rally your friends. They can each move up to half their speed as a reaction.',
      ],
      [
        'its reaction',
        'As a bonus action, you call a hound. It can use its reaction to bite a foe.',
      ],
      [
        'a mount’s reaction',
        'As a bonus action, you spur your mount. Your mount can take a Reaction to charge.',
      ],
      [
        'a bonus action that only ends it',
        `As an action, you step into a pocket realm. You leave early if you end it as a bonus action. ${LIMIT}`,
      ],
      [
        'a reaction that only ends it',
        'As a bonus action, you blaze for 1 minute. The blaze lasts until you use your reaction to end it.',
      ],
      [
        'a reaction that only dismisses it',
        'As a bonus action, you call a wisp. You can dismiss the wisp as a reaction.',
      ],
      [
        'a plain action beside a faster slot',
        `As a bonus action, you glow. As an action, you can flare. ${LIMIT}`,
      ],
    ])('leaves out %s', (_case, text) => {
      expect(economies(text)).toHaveLength(1);
    });

    it.each([
      ['the sidekick', 'The sidekick can step 5 feet as a reaction when hit.'],
      ['the paladin', 'The paladin can step 5 feet as a reaction when hit.'],
      ['a clause opening on it', 'As a reaction when you are hit, you can step 5 feet.'],
    ])('still reads "as a reaction" for %s', (_case, text) => {
      expect(economies(text)).toEqual(['reaction']);
    });

    it('reads no reaction an ally takes, even with no other chip', () => {
      expect(economies('If your friend hears you, they can attack once as a reaction.')).toEqual(
        [],
      );
    });
  });

  describe('what a follow-up carries', () => {
    it('rolls nothing and notes nothing: the first chip has the feature’s dice', () => {
      const [first, next] = chips(
        `As an action, you raise a gloom in a 30-foot radius, and foes in it take 2d10 psychic damage. While it lasts, you can use a bonus action to strike with it for 3d10 necrotic damage. ${LIMIT}`,
      );
      expect(first).toMatchObject({ economy: 'action', roll: '2d10' });
      expect(first?.note).toBeDefined();
      expect(next).toMatchObject({ economy: 'bonus' });
      expect(next).not.toHaveProperty('roll');
      expect(next).not.toHaveProperty('note');
    });

    it('spends no use of the feature’s pool, which the first chip spends', () => {
      const [first, next] = chips(
        `As a bonus action, you blaze. While you blaze, you can use your reaction to reroll a save. ${LIMIT}`,
      );
      expect(first).not.toHaveProperty('spendsNoUse');
      expect(next).toMatchObject({ economy: 'reaction', spendsNoUse: true });
    });

    it('spends the pool when the prose counts that slot itself, and the other chip does not', () => {
      const [first, next] = chips(
        named('Infuse', 'As a bonus action, you coat a blade in acid.'),
        named(
          'Shrug',
          'When you take acid damage, you can use your reaction to resist it. You can use this reaction a number of times equal to your proficiency bonus, and you regain all expended uses when you finish a long rest.',
        ),
      );
      expect(first).toMatchObject({ economy: 'bonus', spendsNoUse: true });
      expect(next).toMatchObject({ economy: 'reaction' });
      expect(next).not.toHaveProperty('spendsNoUse');
    });

    it('lets every slot the prose counts spend the pool', () => {
      const count = (slot: string) =>
        `You can take this ${slot} a number of times equal to your Intelligence modifier, and you regain all expended uses when you finish a long rest.`;
      const effects = chips(
        named(
          'Warden',
          `When a foe ends its turn near you, you can take a Reaction to pull it. ${count('Reaction')}`,
        ),
        named(
          'Glider',
          `As a Bonus Action, you can fly until the end of the turn. ${count('Bonus Action')}`,
        ),
      );
      expect(effects.map((e) => e.economy)).toEqual(['bonus', 'reaction']);
      expect(effects.filter((e) => e.spendsNoUse === true)).toEqual([]);
    });

    it('takes a save past its own phrase, which the first chip then does not show', () => {
      const effects = chips(
        named(
          'Warden',
          'When a foe ends its turn near you, you can take a Reaction to force it to make a Strength saving throw against your spell save DC.',
        ),
        named('Glider', 'As a Bonus Action, you can fly until the end of the turn.'),
      );
      expect(effects).toEqual([
        expect.objectContaining({ economy: 'bonus', save: undefined }),
        expect.objectContaining({
          economy: 'reaction',
          save: { targetAbility: 'str', dcAbility: 'spell' },
        }),
      ]);
    });

    it('reads a reaction from its first phrase, ahead of an Opportunity Attack after it', () => {
      const effects = chips(
        'As a bonus action, you change. While changed, you can use your reaction to snarl, and each creature within 10 feet of you must make a Wisdom saving throw. Later, you can make an Opportunity Attack on a foe that leaves you.',
      );
      expect(effects).toEqual([
        expect.objectContaining({ economy: 'bonus', save: undefined }),
        expect.objectContaining({
          economy: 'reaction',
          save: expect.objectContaining({ targetAbility: 'wis' }),
        }),
      ]);
    });

    it('leaves a save past "as a bonus action" off a reaction before it', () => {
      const effects = chips(
        'When a foe hits you, you can use your reaction to flash. As a bonus action, you can flare, and each creature within 10 feet of you must make a Wisdom saving throw.',
      );
      expect(effects).toEqual([
        expect.objectContaining({
          economy: 'bonus',
          save: expect.objectContaining({ targetAbility: 'wis' }),
        }),
        expect.objectContaining({ economy: 'reaction', save: undefined }),
      ]);
    });

    it.each([
      ['an earlier sentence', '. It only dodges unless'],
      ['its own sentence', ', and it only dodges unless'],
    ])('leaves a save before its phrase, in %s, to the first chip', (_case, joint) => {
      const effects = chips(
        `As an action, you call up a spirit, and each creature within 10 feet of it must succeed on a Dexterity saving throw against your spell save DC${joint} you take a bonus action to command it. ${LIMIT}`,
      );
      expect(effects).toEqual([
        expect.objectContaining({
          economy: 'action',
          save: { targetAbility: 'dex', dcAbility: 'spell' },
        }),
        expect.objectContaining({ economy: 'bonus', save: undefined }),
      ]);
    });

    it('leaves a save before a reaction in its sentence to the bonus action', () => {
      const effects = chips(
        'As a bonus action, you roar, and each creature within 10 feet of you must make a Wisdom saving throw, and while you roar you can use your reaction to snarl.',
      );
      expect(effects).toEqual([
        expect.objectContaining({
          economy: 'bonus',
          save: expect.objectContaining({ targetAbility: 'wis' }),
        }),
        expect.objectContaining({ economy: 'reaction', save: undefined }),
      ]);
    });
  });
});

describe('proseScanFeature rolls', () => {
  const action = (entries: string) =>
    scan('Trait', entries).find((e) => e.kind === 'action') as
      | (EffectInput & { kind: 'action' })
      | undefined;

  it('marks dice in a sentence about regaining hit points as a heal', () => {
    const heal = action('Once per long rest, as a bonus action, you regain 1d10 + 2 hit points.');
    expect(heal?.roll).toBe('1d10+2');
    expect(heal?.heals).toBe(true);
  });

  it('leaves damage dice as damage where the same sentence heals you by their result', () => {
    const drain = action(
      'Once per long rest, as a bonus action, a creature takes 2d6 necrotic damage, and you regain hit points equal to half of it.',
    );
    expect(drain?.roll).toBe('2d6');
    expect(drain?.heals).toBe(false);
  });

  it('leaves damage dice as they were, even beside a sentence about regaining a use', () => {
    const breath = action(
      'Once per long rest, as a bonus action, each creature takes 2d6 fire damage. You regain hit points only by resting.',
    );
    expect(breath).toMatchObject({ roll: '2d6', heals: false, plainDice: false });
  });

  it.each([
    ['dice then damage', 'a creature takes 2d6 damage.', '2d6'],
    ['dice then a type', 'a creature takes 2d6 fire damage.', '2d6'],
    ['dice then two types', 'a creature takes 2d8 lightning or thunder damage.', '2d8'],
    ['dice then a list of types', 'a creature takes 1d6 acid, cold, or fire damage.', '1d6'],
    ['dice then a modifier', 'it deals 1d8 + your Strength modifier slashing damage.', '1d8'],
    ['dice then extra damage', 'your weapon deals 1d6 extra damage.', '1d6'],
    ['an explicit 1d20', 'a creature takes 1d20 fire damage.', '1d20'],
    ['a type then dice', 'a creature takes cold damage equal to 1d8.', '1d8'],
    ['damage that grows', 'your attack hits, and this damage increases by 1d6.', '1d6'],
  ])('reads dice as damage only where the prose says they deal it: %s', (_, sentence, roll) => {
    const hit = action(`Once per long rest, as a bonus action, ${sentence}`);
    expect(hit).toMatchObject({ roll, heals: false, plainDice: false });
  });

  it.each([
    ['temporary hit points', 'an ally gains temporary hit points equal to 2d6.', '2d6'],
    ['damage reduced', 'when you take damage, you reduce the damage taken by 1d4.', '1d4'],
    ['a bonus die', 'an ally can roll a d8 and add it to an attack roll.', '1d8'],
    ['a die swapped for another', 'you can roll 1d6 instead of 1d4.', '1d6'],
    ['less damage taken', 'you take 1d6 less damage.', '1d6'],
    ['a die rolled ahead of damage', 'you can roll 1d6 before damage is dealt.', '1d6'],
    ['a bonus to a damage roll', 'an ally adds 1d8 as a bonus to the damage roll.', '1d8'],
  ])('reads other dice as plain dice: %s', (_, sentence, roll) => {
    const die = action(`Once per long rest, as a bonus action, ${sentence}`);
    expect(die).toMatchObject({ roll, heals: false, plainDice: true });
  });

  it.each([
    'a creature returns to life, regaining a number of hit points equal to 4d10.',
    'a creature returns to life with a number of hit points equal to 4d10.',
  ])('reads hit points brought back as a heal (Hand of Ultimate Mercy wording): %s', (sentence) => {
    const heal = action(`Once per long rest, as a bonus action, ${sentence}`);
    expect(heal).toMatchObject({ roll: '4d10', heals: true, plainDice: false });
  });

  it('keeps damage as damage when it comes first in a sentence that also heals', () => {
    const drain = action(
      'Once per long rest, as a bonus action, a creature takes necrotic damage equal to 1d6, and you regain hit points equal to half of it.',
    );
    expect(drain).toMatchObject({ roll: '1d6', heals: false, plainDice: false });
  });

  it('offers no roll for a d20 it only mentions, nor reads one in place of real dice', () => {
    const test = action(
      'Once per long rest, as a bonus action, you have advantage on d20 tests for 1 hour.',
    );
    expect(test?.economy).toBe('bonus');
    expect(test?.roll).toBeUndefined();
    expect(test?.plainDice).toBe(false);

    const later = action(
      'Once per long rest, as a bonus action, a creature that rolls a d20 takes 2d6 fire damage.',
    );
    expect(later).toMatchObject({ roll: '2d6', plainDice: false });
  });

  it("offers no roll for a d20 that ends a sentence (Hexblade's Curse wording)", () => {
    const crit = action(
      'Once per long rest, as a bonus action, you score a critical hit on a roll of 19 or 20 on the d20.',
    );
    expect(crit?.economy).toBe('bonus');
    expect(crit?.roll).toBeUndefined();
  });

  const ONCE = 'You can use this once per long rest.';

  it.each([
    [
      'reaction',
      'Greater Mark of Warding',
      'You can roll 1d6 instead of 1d4. When a creature attacks you, you can take a Reaction to impose Disadvantage.',
    ],
    [
      'bonus',
      'Spellfire Spark',
      'You reduce the damage taken by 1d4. You can also cast this cantrip as a Bonus Action.',
    ],
    [
      'action',
      'Eldritch Cannon',
      'If the Mending spell is cast on it, it regains 2d6 hit points. You can dismiss it as an action.',
    ],
  ])('offers no %s roll from a die before its sentence (%s wording)', (economy, _, prose) => {
    const chip = action(`${prose} ${ONCE}`);
    expect(chip?.economy).toBe(economy);
    expect(chip?.roll).toBeUndefined();
    expect(chip?.heals).toBe(false);
    expect(chip?.plainDice).toBe(false);
  });

  it('reads past a die before its sentence to the one the action rolls', () => {
    const chip = action(
      `You can roll 1d6 instead of 1d4. As a bonus action, a foe takes 2d8 fire damage. ${ONCE}`,
    );
    expect(chip).toMatchObject({ roll: '2d8', plainDice: false, note: 'fire' });
  });

  it('rolls a die named after its sentence (Elemental Rebuke wording)', () => {
    const chip = action(
      `When you are hit, you can take a Reaction to halve the damage. On a failed save, the attacker takes damage equal to 2d10 plus your Charisma modifier. ${ONCE}`,
    );
    expect(chip).toMatchObject({ economy: 'reaction', roll: '2d10', plainDice: false });
  });

  it('rolls a heal named after its sentence (Fortifying Soul wording)', () => {
    const chip = action(
      `As a Magic action, choose creatures you can see. Each regains hit points equal to 1d10 plus your level. ${ONCE}`,
    );
    expect(chip).toMatchObject({ economy: 'action', roll: '1d10', heals: true });
  });

  it('rolls a die ahead of the phrase in its own sentence (Warding Maneuver wording)', () => {
    const chip = action(`If you are hit by an attack, you can roll 1d8 as a reaction. ${ONCE}`);
    expect(chip).toMatchObject({ economy: 'reaction', roll: '1d8', plainDice: true });
  });

  it.each([
    ['hours (Symbiotic Being)', 'you are Charmed for 1d12 hours.'],
    ['a modifier', 'you are Charmed for 1d4 + 1 hours.'],
    ['rounds', 'you are Stunned for 1d4 rounds.'],
    ['minutes', 'it lasts 1d10 minutes.'],
    ['days', 'it vanishes after 1d4 days.'],
    ['long rests (Limited Wish)', 'you must wait until you finish 1d4 long rests.'],
    ['short rests', 'you must wait until you finish 1d4 short rests.'],
  ])('offers no roll for a die that is a span of time: %s', (_, sentence) => {
    const chip = action(`When you fail a save, you can take a Reaction. ${ONCE} Then ${sentence}`);
    expect(chip?.economy).toBe('reaction');
    expect(chip?.roll).toBeUndefined();
  });

  it('reads past a span of time to the die the action rolls', () => {
    const chip = action(
      `As a bonus action, a foe is Charmed for 1d4 hours and takes 2d6 fire damage. ${ONCE}`,
    );
    expect(chip).toMatchObject({ roll: '2d6', plainDice: false });
  });

  it.each([
    ['the die alone (Psionic Power)', 'at 5th level (d8), 11th level (d10), and 17th level (d12).'],
    ['2024 levels', 'at character levels 5 (2d10), 11 (3d10), and 17 (4d10).'],
    ['2014 levels', 'at 5th level (2d10) and 11th level (3d10).'],
    ['a die before its level', 'to 3d6 at 6th level and 4d6 at 11th level.'],
  ])('offers no roll for a die that is a later level size: %s', (_, steps) => {
    const chip = action(
      `Your dice are each a d6. As a bonus action, you regain one die. ${ONCE} They grow ${steps}`,
    );
    expect(chip?.economy).toBe('bonus');
    expect(chip?.roll).toBeUndefined();
  });

  it('offers no roll for damage the action risks costing you (Ghost Walk wording)', () => {
    const chip = action(
      `As a bonus action, you assume a spectral form. ${ONCE} You can move through objects, but you take 1d10 force damage if you end your turn inside one.`,
    );
    expect(chip?.economy).toBe('bonus');
    expect(chip?.roll).toBeUndefined();
    expect(chip?.note).toBeUndefined();
  });

  it('shows no damage type from a die the limited-use chip does not roll (Dreadnaught wording)', () => {
    const chip = action(
      `The demolisher deals 1d10 force damage on a hit. As a bonus action, you enlarge your armor. ${ONCE}`,
    );
    expect(chip?.economy).toBe('bonus');
    expect(chip?.roll).toBeUndefined();
    expect(chip?.note).toBeUndefined();
  });

  it('reads the damage type from the die it rolls, past a typed die before its sentence', () => {
    const chip = action(
      `The demolisher deals 1d10 force damage on a hit. As a bonus action, a foe takes 2d8 fire damage. ${ONCE}`,
    );
    expect(chip).toMatchObject({ roll: '2d8', note: 'fire' });
  });

  const chipAtLevel = (levels: number, entries: string) => {
    const doc = newCharacterDoc('c', 'H', 't');
    doc.classes = [{ ref: { name: 'Fighter', source: 'PHB' }, levels, hp: [] }];
    const col = new Collector(doc, makeTestContext());
    proseScanFeature(col, 'Trait', entries, origin);
    return col.effects.find((e) => e.kind === 'action');
  };

  it.each([
    ['a die before its level', 'Your bite deals 1d6 damage, and 2d6 at 5th level.'],
    ['a level before its die', 'Your bite deals 1d6 damage, or at 5th level (2d6).'],
  ])('takes no level step from before the die it rolls: %s', (_, earlier) => {
    const prose = `${earlier} As a bonus action, you regain 1d4 hit points. ${ONCE}`;
    expect(chipAtLevel(20, prose)).toMatchObject({ roll: '1d4', heals: true });
  });

  it.each([
    ['a die before its level', 'It grows to 3d6 at 6th level.'],
    ['a level before its die', 'It grows at 6th level (3d6).'],
    ['2024 levels', 'It grows at character levels 6 (3d6) and 11 (4d6).'],
  ])('still scales the die it rolls with its level steps: %s', (_, steps) => {
    const prose = `As a bonus action, a foe takes 2d6 fire damage. ${steps} ${ONCE}`;
    expect(chipAtLevel(5, prose)).toMatchObject({ roll: '2d6' });
    expect(chipAtLevel(6, prose)).toMatchObject({ roll: '3d6' });
  });

  it('still names the damage type on a chip with no uses, which rolls nothing', () => {
    const chip = action('A foe takes 2d6 fire damage. As a bonus action, you do it again.');
    expect(chip?.economy).toBe('bonus');
    expect(chip?.roll).toBeUndefined();
    expect(chip?.note).toBe('fire');
  });

  it('reads dynamic proficiency-bonus dice and next-sentence healing (Healing Hands wording)', () => {
    const prose =
      "As a Magic action, you touch a creature and roll a number of d4s equal to your Proficiency Bonus. The creature regains a number of Hit Points equal to the total rolled. Once you use this trait, you can't use it again until you finish a Long Rest.";
    expect(chipAtLevel(1, prose)).toMatchObject({
      economy: 'action',
      roll: '2d4',
      rollSpec: { dynamic: { count: { kind: 'profBonus' }, sides: 4 } },
      heals: true,
      plainDice: false,
    });
    expect(chipAtLevel(5, prose)).toMatchObject({ roll: '3d4', heals: true });
    expect(chipAtLevel(17, prose)).toMatchObject({ roll: '6d4', heals: true });
  });

  it('reads unlimited-use and shared-pool actions with dice and stat modifiers', () => {
    const deflect = action(
      'You can use your reaction to deflect the missile. When you do so, the damage you take from the attack is reduced by 1d10 + your Dexterity modifier + your monk level.',
    );
    expect(deflect).toMatchObject({
      economy: 'reaction',
      roll: '1d10',
      rollSpec: {
        base: '1d10',
        adds: [
          { kind: 'abilityMod', ability: 'dex' },
          { kind: 'classLevel', className: 'monk' },
        ],
      },
      heals: false,
      plainDice: true,
    });

    const footwork = action(
      'When you fail a Dexterity saving throw, you can use your reaction to roll a d4 and add it to the save.',
    );
    expect(footwork).toMatchObject({ economy: 'reaction', roll: '1d4', plainDice: true });

    const balm = action(
      'As an action, you can move up to your speed and restore a number of hit points to that creature equal to 2d6 + your Wisdom modifier.',
    );
    expect(balm).toMatchObject({
      economy: 'action',
      roll: '2d6',
      rollSpec: { base: '2d6', adds: [{ kind: 'abilityMod', ability: 'wis' }] },
      heals: true,
      plainDice: false,
    });
  });

  it('reads pool die rolls and next-sentence modifiers (Quickened Healing / Cutting Words)', () => {
    const quickened = action(
      'As an action, you can spend 2 ki points and roll a martial arts die. You regain a number of hit points equal to the number rolled plus your proficiency bonus.',
    );
    expect(quickened).toMatchObject({
      economy: 'action',
      rollSpec: { pool: 'martialArts', adds: [{ kind: 'profBonus' }] },
      heals: true,
      plainDice: false,
    });

    const cutting = action(
      'You can take a reaction to expend one use of your Bardic Inspiration; roll a Bardic Inspiration die and subtract the number rolled from the attack roll.',
    );
    expect(cutting).toMatchObject({
      economy: 'reaction',
      rollSpec: { pool: 'bardicInspiration' },
      heals: false,
      plainDice: true,
    });
  });

  it('does not treat pool-size descriptions as an action roll', () => {
    const pool = action(
      'You have a pool of fey energy represented by a number of d6s equal to your druid level. As a bonus action, you can touch an ally.',
    );
    expect(pool?.roll).toBeUndefined();
    expect(pool?.rollSpec).toBeUndefined();
  });

  it('marks healing even when temporary hit points are also granted in the same sentence', () => {
    const mixed = action(
      'As a bonus action, you and one ally each regain 1d6 hit points and gain an equal number of temporary hit points.',
    );
    expect(mixed).toMatchObject({ roll: '1d6', heals: true, plainDice: false });
  });

  it('handles minimum-of-one, trailing class/PB damage classification, half-of, and avoids false next-sentence total', () => {
    const minOne = action(
      'As an action, you strike and a creature takes 1d6 + your Wisdom modifier (minimum of one) cold damage.',
    );
    expect(minOne).toMatchObject({
      roll: '1d6',
      rollSpec: { base: '1d6', adds: [{ kind: 'abilityMod', ability: 'wis', min: 1 }] },
      heals: false,
      plainDice: false,
    });

    const clericDmg = action(
      'As an action, you flare and each hostile creature takes 2d10 + your cleric level radiant damage.',
    );
    expect(clericDmg).toMatchObject({
      roll: '2d10',
      rollSpec: { base: '2d10', adds: [{ kind: 'classLevel', className: 'cleric' }] },
      heals: false,
      plainDice: false,
    });

    const halfOf = action(
      'As an action, you roll a martial arts die. You regain hit points equal to half of your cleric level plus the total rolled.',
    );
    expect(halfOf).toMatchObject({
      rollSpec: {
        pool: 'martialArts',
        adds: [{ kind: 'halfClassLevel', className: 'cleric', round: 'down' }],
      },
      heals: true,
    });

    const summon = action(
      'As a bonus action, you command the beast to strike. It deals 1d8 + its Strength modifier piercing damage.',
    );
    expect(summon?.rollSpec).toBeUndefined();

    const tempHp = action(
      'As a bonus action, you gain 1d8 temporary hit points. While you have fewer than half your total hit points, you regain 5 hit points at the start of your turn.',
    );
    expect(tempHp).toMatchObject({ roll: '1d8', heals: false, plainDice: true });
  });

  it('skips passive weapon/unarmed damage riders and handles 2014/2024 Cutting Words, Deflect Attacks, Divine Spark, and Wrath of the Sea', () => {
    const shadowStep = action(
      'As a bonus action, you can step into shadow. Your unarmed strikes deal 1d6 extra cold damage while you are hidden.',
    );
    expect(shadowStep?.roll).toBeUndefined();
    expect(shadowStep?.rollSpec).toBeUndefined();

    const cutting2014 = action(
      "When a creature that you can see within 60 feet of you makes an attack roll, an ability check, or a damage roll, you can use your reaction to expend one of your uses of Bardic Inspiration, rolling a Bardic Inspiration die and subtracting the number rolled from the creature's roll.",
    );
    expect(cutting2014).toMatchObject({
      economy: 'reaction',
      rollSpec: { pool: 'bardicInspiration' },
      heals: false,
      plainDice: true,
    });

    const cutting2024 = action(
      "When a creature that you can see within 60 feet of yourself makes a damage roll or succeeds on an ability check or attack roll, you can take a Reaction to expend one use of your Bardic Inspiration; roll your Bardic Inspiration die, and subtract the number rolled from the creature's roll, reducing the damage or potentially turning the success into a failure.",
    );
    expect(cutting2024).toMatchObject({
      economy: 'reaction',
      rollSpec: { pool: 'bardicInspiration' },
      heals: false,
      plainDice: true,
    });

    const deflect2024 = action(
      "When an attack roll hits you and its damage includes Bludgeoning, Piercing, or Slashing damage, you can take a Reaction to reduce the attack's total damage against you. The reduction equals 1d10 plus your Dexterity modifier and Monk level.",
    );
    expect(deflect2024).toMatchObject({
      economy: 'reaction',
      roll: '1d10',
      rollSpec: {
        base: '1d10',
        adds: [
          { kind: 'abilityMod', ability: 'dex' },
          { kind: 'classLevel', className: 'monk' },
        ],
      },
      heals: false,
      plainDice: true,
    });

    const divineSparkText =
      'As a Magic action, you point your Holy Symbol at another creature you can see within 30 feet of yourself and focus divine energy at it. Roll 1d8 and add your Wisdom modifier. You either restore Hit Points to the creature equal to that total or force the creature to make a Constitution saving throw. On a failed save, the creature takes Necrotic or Radiant damage (your choice) equal to that total. You roll an additional d8 when you reach Cleric levels 7 (2d8), 13 (3d8), and 18 (4d8).';
    expect(chipAtLevel(5, divineSparkText)).toMatchObject({
      economy: 'action',
      roll: '1d8',
      rollSpec: { base: '1d8', adds: [{ kind: 'abilityMod', ability: 'wis' }] },
      heals: true,
      plainDice: false,
    });
    expect(chipAtLevel(7, divineSparkText)).toMatchObject({
      roll: '2d8',
      rollSpec: { base: '2d8', adds: [{ kind: 'abilityMod', ability: 'wis' }] },
      heals: true,
    });

    const wrath = action(
      'As a Bonus Action, you manifest an emanation. The target must succeed on a Constitution saving throw or take Cold damage. To determine the damage, roll a number of d6s equal to your Wisdom modifier (minimum of one die).',
    );
    expect(wrath).toMatchObject({
      economy: 'bonus',
      rollSpec: { dynamic: { count: { kind: 'abilityMod', ability: 'wis', min: 1 }, sides: 6 } },
      heals: false,
      plainDice: false,
    });
  });
});

describe('proseScanFeature natural weapons', () => {
  const weapon = (effects: EffectInput[]) =>
    effects.find(
      (e): e is Extract<EffectInput, { kind: 'naturalWeapon' }> => e.kind === 'naturalWeapon',
    );

  it('reads the type-first phrasing (Satyr Ram, MOT)', () => {
    const w = weapon(
      scan('Ram', [
        'You can use your head and horns to make unarmed strikes. If you hit with them, you deal bludgeoning damage equal to {@damage 1d4} + your Strength modifier.',
      ]),
    );
    expect(w).toMatchObject({
      label: 'Ram',
      dice: '1d4',
      damageType: 'bludgeoning',
      ability: 'str',
    });
  });

  it('reads the dice-first phrasing (Satyr Ram, MPMM)', () => {
    const w = weapon(
      scan('Ram', [
        'You can use your head and horns to make unarmed strikes. When you hit with them, the strike deals {@damage 1d6} + your Strength modifier bludgeoning damage, instead of the bludgeoning damage normal for an unarmed strike.',
      ]),
    );
    expect(w).toMatchObject({
      label: 'Ram',
      dice: '1d6',
      damageType: 'bludgeoning',
      ability: 'str',
    });
  });

  it('takes the ability from the damage phrase, not elsewhere in the trait', () => {
    // Dhampir: the bite adds CON. A Naga-style trait names CON only in its save
    // DC, so the modifier has to come from the damage sentence itself.
    const bite = weapon(
      scan('Vampiric Bite', [
        'When you use your unarmed strike and deal damage, you can choose to bite with your fangs. You deal piercing damage equal to {@damage 1d4} plus your Constitution modifier instead of the normal damage of an unarmed strike.',
      ]),
    );
    expect(bite).toMatchObject({ dice: '1d4', damageType: 'piercing', ability: 'con' });

    const maw = weapon(
      scan('Natural Weapons', [
        'Your fanged maw is a natural weapon, which you can use to make unarmed strikes. If you hit with your bite, you deal piercing damage equal to {@damage 1d4} + your Strength modifier, and your target must make a Constitution saving throw ({@dc 8} + your proficiency bonus + your Constitution modifier).',
      ]),
    );
    expect(maw?.ability).toBe('str');
  });

  it('ignores a weapon that belongs to a named sub-option (Shifter Longtooth)', () => {
    // Only the Longtooth shifter gets the bite, and only while shifted, so the
    // trait itself must not arm every Beasthide and Swiftstride.
    const w = weapon(
      scan('Shifting', [
        'As a bonus action, you can assume a more bestial appearance.',
        'Whenever you shift, you gain an additional benefit based on one of the following options:',
        {
          type: 'list',
          items: [
            {
              type: 'item',
              name: 'Longtooth',
              entry:
                'You can use your elongated fangs to make an unarmed strike. If you hit with your fangs, you can deal piercing damage equal to {@damage 1d6} + your Strength modifier, instead of the bludgeoning damage normal for an unarmed strike.',
            },
            { type: 'item', name: 'Beasthide', entry: 'You gain temporary hit points.' },
          ],
        },
      ]),
    );
    expect(w).toBeUndefined();
  });

  it('does not turn dice mentioned outside unarmed-strike wording into a weapon', () => {
    expect(
      weapon(scan('Mirthful Leaps', ['Whenever you make a long or high jump, you can roll a d8.'])),
    ).toBeUndefined();
  });
});

describe('proseScanFeature unarmed strike upgrades', () => {
  const weapon = (effects: EffectInput[]) =>
    effects.find(
      (e): e is Extract<EffectInput, { kind: 'naturalWeapon' }> => e.kind === 'naturalWeapon',
    );
  const punch = (effects: EffectInput[]) =>
    effects.find(
      (e): e is Extract<EffectInput, { kind: 'unarmedDamage' }> => e.kind === 'unarmedDamage',
    );

  it('treats a bigger die on an ordinary punch as an upgrade, not a weapon', () => {
    // Unarmed Fighting deals the same damage type off the same ability as the
    // built-in unarmed strike, so its own row would be a strictly better copy.
    const effects = scan('Unarmed Fighting', [
      'When you hit with your unarmed strike and deal damage, you can deal bludgeoning damage equal to {@damage 1d6} plus your Strength modifier instead of the normal damage of an unarmed strike.',
    ]);
    expect(punch(effects)).toMatchObject({ label: 'Unarmed Fighting', dice: '1d6' });
    expect(weapon(effects)).toBeUndefined();
  });

  it('keeps a weapon row when the trait names a body part', () => {
    // Same "instead of the normal damage" wording as the feats above, but a
    // Ram is a distinct thing to attack with.
    const effects = scan('Ram', [
      'You can use your head and horns to make unarmed strikes. When you hit with them, the strike deals {@damage 1d6} + your Strength modifier bludgeoning damage, instead of the bludgeoning damage normal for an unarmed strike.',
    ]);
    expect(weapon(effects)).toMatchObject({ label: 'Ram' });
    expect(punch(effects)).toBeUndefined();
  });

  it('keeps a weapon row when the damage or ability differs from a punch', () => {
    // A Dhampir's bite names no natural weapon, but piercing off CON is a real
    // choice against a bludgeoning STR punch, not a replacement for it.
    const effects = scan('Vampiric Bite', [
      'When you use your unarmed strike and deal damage, you can choose to bite with your fangs. You deal piercing damage equal to {@damage 1d4} plus your Constitution modifier instead of the normal damage of an unarmed strike.',
    ]);
    expect(weapon(effects)).toMatchObject({ ability: 'con', damageType: 'piercing' });
    expect(punch(effects)).toBeUndefined();
  });
});

describe('proseScanFeature: standing bonuses to checks and initiative', () => {
  const BONUS_KINDS: readonly string[] = [
    'halfProf',
    'initiativeBonus',
    'checkBonus',
    'passivePerceptionBonus',
  ];
  const bonusesIn = (effects: readonly EffectInput[]) =>
    effects.filter((e) => BONUS_KINDS.includes(e.kind)).map(({ origin: _, ...effect }) => effect);
  const bonuses = (entries: unknown) => bonusesIn(scan('Odd Knack', entries));

  describe('half proficiency', () => {
    it.each([
      [
        'every check, rounded down',
        "You can add half your proficiency bonus, rounded down, to any ability check that doesn't add your proficiency bonus.",
        { round: 'down' },
      ],
      [
        'the rounding left unsaid, which rounds down',
        'You add half your proficiency bonus to any ability check you make.',
        { round: 'down' },
      ],
      [
        'one ability',
        "You can add half your proficiency bonus (round down) to any Charisma check you make that doesn't already use your proficiency bonus.",
        { round: 'down', abilities: ['cha'] },
      ],
      [
        'a list of abilities, rounded up',
        'You can add half your proficiency bonus (rounded up) to any Intelligence, Wisdom, or Charisma check.',
        { round: 'up', abilities: ['int', 'wis', 'cha'] },
      ],
      [
        'only skills the character lacks',
        "You can add half your proficiency bonus, round down, to any ability check that uses a skill proficiency you lack and that doesn't otherwise use your proficiency bonus.",
        { round: 'down', skillsOnly: true },
      ],
    ])('reads %s', (_name, sentence, expected) => {
      expect(bonuses([sentence])).toEqual([{ kind: 'halfProf', ...expected }]);
    });
  });

  describe('initiative', () => {
    it.each([
      [
        'the proficiency bonus',
        'You can add your proficiency bonus to your initiative roll.',
        'profBonus',
      ],
      [
        'the proficiency bonus once the roll is named',
        'Whenever you roll initiative, you can add your proficiency bonus to the roll.',
        'profBonus',
      ],
      [
        'a bonus that only equals the proficiency bonus',
        'You gain a bonus to initiative equal to your proficiency bonus.',
        'equalToProfBonus',
      ],
      [
        'a bonus shared with others',
        'When you and any allies you choose within 5 feet of you roll initiative, you all gain a bonus to initiative equal to your proficiency bonus.',
        'equalToProfBonus',
      ],
      [
        'an optional modifier given as a bonus',
        'You can give yourself a bonus to initiative equal to your Intelligence modifier.',
        'abilityModMin0:int',
      ],
      [
        'an optional modifier added to the rolls',
        'You can add your Strength modifier to your initiative rolls.',
        'abilityModMin0:str',
      ],
      [
        'an optional modifier added to the roll',
        'When you roll initiative, you can add your Charisma modifier to the roll.',
        'abilityModMin0:cha',
      ],
      [
        'a modifier that is not optional',
        'You gain a bonus to your initiative rolls equal to your Wisdom modifier.',
        'abilityMod:wis',
      ],
      [
        'a modifier with a floor',
        'You gain a bonus to your initiative rolls equal to your Wisdom modifier (minimum of +1).',
        'abilityModMin1:wis',
      ],
      ['a flat number', 'You gain a +3 bonus to initiative.', 3],
      ['a flat number on the rolls', 'You have a +2 bonus to your initiative rolls.', 2],
    ])('reads %s', (_name, sentence, amount) => {
      expect(bonuses([sentence])).toEqual([{ kind: 'initiativeBonus', amount }]);
    });
  });

  describe('named checks', () => {
    it.each([
      [
        'every check of an ability',
        'Whenever you make a Charisma check, you gain a bonus to the check equal to your Intelligence modifier (minimum of +1).',
        { ability: 'cha', amount: 'abilityModMin1:int' },
      ],
      [
        'one skill',
        'Whenever you make a Wisdom (Survival) check, you gain a bonus to the check equal to your Strength modifier.',
        { skills: ['Survival'], amount: 'abilityMod:str' },
      ],
      [
        'a skill of more than one word',
        'You gain a bonus to your Dexterity (Sleight of Hand) checks equal to your Charisma modifier.',
        { skills: ['Sleight of Hand'], amount: 'abilityMod:cha' },
      ],
      [
        'several skills',
        'You have a bonus to your Intelligence (Arcana, History, or Nature) checks equal to your Wisdom modifier.',
        { skills: ['Arcana', 'History', 'Nature'], amount: 'abilityMod:wis' },
      ],
      [
        'a skill with no ability beside it, and an optional modifier',
        'You can give yourself a bonus to your Perception checks equal to your Intelligence modifier.',
        { skills: ['Perception'], amount: 'abilityModMin0:int' },
      ],
      [
        'a size left to the next sentence',
        'Your bond with the deep woods gives you a bonus to your Intelligence (Nature or History) checks. The bonus equals your Charisma modifier (a minimum of +1).',
        { skills: ['Nature', 'History'], amount: 'abilityModMin1:cha' },
      ],
      [
        'the other spelling of the floor',
        'Your bond with the tides gives you a bonus to your Strength checks. The bonus equals your Charisma modifier (minimum bonus of +1).',
        { ability: 'str', amount: 'abilityModMin1:cha' },
      ],
    ])('reads %s', (_name, entries, expected) => {
      expect(bonuses([entries])).toEqual([{ kind: 'checkBonus', ...expected }]);
    });
  });

  it.each([
    'You have a +3 bonus to your passive Wisdom (Perception) score.',
    'You gain a +3 bonus to your passive Perception.',
    'You have a +3 bonus to your passive Perception and passive Investigation scores.',
  ])('reads a flat bonus to passive Perception: %s', (sentence) => {
    expect(bonuses([sentence])).toEqual([{ kind: 'passivePerceptionBonus', amount: 3 }]);
  });

  describe('where the sentence sits', () => {
    const hare = [{ kind: 'initiativeBonus', amount: 'profBonus' }];
    const SENTENCE = 'You add your proficiency bonus to your initiative rolls.';
    const CLAUSE = 'you add your proficiency bonus to your initiative rolls.';

    it.each([
      ['after other sentences', `Your ears twitch at any snap. ${SENTENCE}`],
      ['after "in addition"', `In addition, ${CLAUSE}`],
      ['after "additionally"', `Additionally, ${CLAUSE}`],
      ['after "as a result"', `As a result, ${CLAUSE}`],
      ['before other sentences', `${SENTENCE} Your ears twitch at any snap.`],
      ['after a sentence with a condition of its own', `You glow while awake. ${SENTENCE}`],
    ])('finds it %s', (_name, entries) => {
      expect(bonuses([entries])).toEqual(hare);
    });

    describe('after a level', () => {
      const atLevel = (levels: number, entries: unknown) => {
        const doc = newCharacterDoc('c', 'H', 't');
        doc.classes = [{ ref: { name: 'Fighter', source: 'PHB' }, levels, hp: [] }];
        const col = new Collector(doc, makeTestContext());
        proseScanFeature(col, 'Odd Knack', entries, origin);
        return bonusesIn(col.effects);
      };

      it.each(['Starting at 6th level', 'Beginning at 6th level', 'At 6th level', 'By 6th level'])(
        'waits for the level: %s',
        (lead) => {
          expect(atLevel(5, [`${lead}, ${CLAUSE}`])).toEqual([]);
          expect(atLevel(6, [`${lead}, ${CLAUSE}`])).toEqual(hare);
        },
      );

      it('holds back only the bonus that names the level', () => {
        const entries = [
          'You gain a +1 bonus to initiative. At 10th level, you can add half your proficiency bonus to any Strength check.',
        ];
        expect(atLevel(9, entries)).toEqual([{ kind: 'initiativeBonus', amount: 1 }]);
        expect(atLevel(10, entries)).toEqual([
          { kind: 'initiativeBonus', amount: 1 },
          { kind: 'halfProf', round: 'down', abilities: ['str'] },
        ]);
      });
    });

    describe('under a heading that governs what follows', () => {
      const list = {
        type: 'list',
        items: ['You gain a +3 bonus to initiative.', 'You never trip.'],
      };
      const quick = {
        type: 'entries',
        name: 'Quick',
        entries: ['You gain a +3 bonus to initiative.'],
      };
      const keen = {
        type: 'entries',
        name: 'Keen',
        entries: ['You gain a +1 bonus to initiative.'],
      };

      it.each([
        ['a state over a list', ['While you are raging, you gain the following benefits:', list]],
        [
          'a state over a benefit',
          ['While you are raging, you gain the following benefits.', quick],
        ],
        [
          'a state ending the heading',
          ['You gain the following benefits while you are raging:', list],
        ],
        ['a trigger with no "following"', ['When you rage, you gain these benefits:', list]],
        ['a choice over benefits', ['Choose one of the following benefits.', quick, keen]],
        ['a choice over a list', ['Choose one of the following:', list]],
        ['a choice mid-sentence', ['You gain one of the following benefits of your choice:', list]],
      ])('adds nothing for %s', (_name, entries) => {
        expect(bonuses(entries)).toEqual([]);
      });
    });

    describe('after a sentence that governs what follows', () => {
      it.each([
        [
          'a state',
          'While you are raging, you have resistance to cold damage. In addition, you gain a +2 bonus to initiative.',
        ],
        [
          'an action in its opener',
          'As a bonus action, you can enter a battle trance for 1 minute. You have a +5 bonus to your initiative rolls.',
        ],
        [
          'an action in its tail',
          'You can enter a battle trance as a bonus action. You have a +5 bonus to your initiative rolls.',
        ],
        [
          'a trigger',
          'When you are hit, you can snarl. Additionally, you can add half your proficiency bonus to any Strength check.',
        ],
        [
          'a duration',
          'For 1 minute, you glow. As a result, whenever you make a Strength check, you gain a bonus to the check equal to your Constitution modifier.',
        ],
      ])('adds nothing for %s', (_name, entries) => {
        expect(bonuses([entries])).toEqual([]);
      });

      it('stands in a later string, which is another benefit', () => {
        expect(bonuses(['When you are hit, you can snarl.', SENTENCE])).toEqual(hare);
      });
    });

    it('reads a string of its own after a heading with no full stop', () => {
      expect(bonuses(['{@i 3rd-level Odd feature}', SENTENCE])).toEqual(hare);
    });

    it('reads tags as the words they display', () => {
      expect(
        bonuses([
          'Whenever you roll {@variantrule Initiative|XPHB}, you can add your {@variantrule Proficiency|XPHB|Proficiency Bonus} to the roll.',
        ]),
      ).toEqual(hare);
      expect(
        bonuses([
          'Your bond with the tides gives you a bonus to your Intelligence ({@skill Arcana|XPHB} or {@skill Nature|XPHB}) checks. The bonus equals your Constitution modifier.',
        ]),
      ).toEqual([{ kind: 'checkBonus', skills: ['Arcana', 'Nature'], amount: 'abilityMod:con' }]);
      expect(
        bonuses([
          'You can add half your {@variantrule Proficiency|XPHB|Proficiency Bonus} to any ability check that doesn’t already include your {@variantrule Proficiency|XPHB|Proficiency Bonus}.',
        ]),
      ).toEqual([{ kind: 'halfProf', round: 'down' }]);
    });

    it('reads a named benefit under a plain heading', () => {
      expect(
        bonuses([
          'You gain the following boons.',
          { type: 'entries', name: 'Quick Ears', entries: [SENTENCE] },
        ]),
      ).toEqual(hare);
    });

    it('reads an unnamed list item under a plain heading', () => {
      expect(
        bonuses([
          'You gain the following boons:',
          { type: 'list', items: ['You gain a +3 bonus to initiative.', 'You never trip.'] },
        ]),
      ).toEqual([{ kind: 'initiativeBonus', amount: 3 }]);
    });

    it('skips a named option, which the player has to pick', () => {
      expect(
        bonuses([
          'Choose one of these knacks.',
          {
            type: 'list',
            items: [{ type: 'item', name: 'Quick Ears', entries: [SENTENCE] }],
          },
        ]),
      ).toEqual([]);
    });

    it('takes each bonus a feature grants', () => {
      expect(
        bonuses([
          'You can add your Wisdom modifier to your initiative rolls.',
          'You can add half your proficiency bonus to any Strength check.',
        ]),
      ).toEqual([
        { kind: 'initiativeBonus', amount: 'abilityModMin0:wis' },
        { kind: 'halfProf', round: 'down', abilities: ['str'] },
      ]);
    });
  });

  describe('a bonus with limited uses', () => {
    it.each([
      [
        'a limit by name',
        'Whenever you roll initiative, you can add your proficiency bonus to the roll. Once you do so, you must wait until dawn.',
      ],
      [
        'a limit by rest',
        "You can add your Wisdom modifier to your initiative rolls. You can't use this trait again until you finish a long rest.",
      ],
      [
        'a limit by count',
        'You gain a +2 bonus to initiative. You can do so a number of times equal to your proficiency bonus.',
      ],
      [
        'a limit past the size',
        'You gain a bonus to your Strength checks. The bonus equals your Wisdom modifier. You can do so a number of times equal to your proficiency bonus.',
      ],
      [
        'a limit past another sentence',
        "You can add your Wisdom modifier to your initiative rolls. You feel the rush. You can't use this trait again until you finish a long rest.",
      ],
      [
        'a limit on a benefit',
        "You gain a +2 bonus to initiative. You can't use this benefit again until you finish a long rest.",
      ],
      ['a limit per day', 'You gain a +2 bonus to initiative. You can do so once per day.'],
      ['a duration', 'You gain a +2 bonus to initiative. This bonus lasts for 3 rounds.'],
      [
        'a way to lose it',
        'You gain a +2 bonus to initiative. You lose this bonus if you wear heavy armor.',
      ],
      [
        'a place',
        'You gain a +2 bonus to initiative. This bonus applies only in your favored terrain.',
      ],
    ])('is no sheet number when a later sentence sets %s', (_name, entries) => {
      expect(bonuses([entries])).toEqual([]);
    });

    it('stands beside a limit that belongs to another benefit', () => {
      const effects = scan('Odd Knack', [
        'You can bite for 1d6 extra damage. You can use it a number of times equal to your Wisdom modifier, and you regain all expended uses when you finish a long rest.',
        'Whenever you roll initiative, you can add your Wisdom modifier to the roll.',
      ]);
      expect(bonusesIn(effects)).toEqual([
        { kind: 'initiativeBonus', amount: 'abilityModMin0:wis' },
      ]);
      expect(effects.find((e) => e.kind === 'resource')).toMatchObject({ max: 'abilityMod:wis' });
    });
  });

  describe('adds nothing for', () => {
    it.each([
      // A condition the openers and tails leave room for.
      [
        'a condition inside the subject',
        'Your aura while you are raging gives you a bonus to your Strength checks equal to your Wisdom modifier.',
      ],
      [
        'a condition among those rolling',
        'When you and your allies are surprised and roll initiative, you can add your Wisdom modifier to the roll.',
      ],
      [
        'a place among those rolling',
        'When you and any allies in a forest roll initiative, you can add your Wisdom modifier to the roll.',
      ],
      // Doubling is a proficiency level the data grants, not a bonus.
      [
        'doubled proficiency',
        'Your proficiency bonus is doubled for any ability check you make with the chosen skill.',
      ],
      [
        'a doubled bonus on a condition',
        'Whenever you make an Intelligence (History) check about old maps, you can add twice your proficiency bonus.',
      ],
      ['an added doubled bonus', 'You add double your proficiency bonus to your initiative roll.'],
      // Advantage has no number on the sheet.
      ['advantage on initiative', 'You have advantage on your initiative rolls.'],
      ['advantage on a check', 'You have advantage on your Strength checks.'],
      // A trigger: rolls cannot take a toggled bonus yet.
      [
        'a state in the opener',
        'While raging, you add your proficiency bonus to your initiative rolls.',
      ],
      ['a duration in the opener', 'For 10 minutes, you gain a +2 bonus to initiative.'],
      ['an action in the opener', 'As a bonus action, you gain a +5 bonus to initiative.'],
      ['a state in the tail', 'You gain a +10 bonus to initiative as long as you stay hidden.'],
      [
        'half proficiency in a state',
        'You can add half your proficiency bonus to any Strength check while you hold a rope.',
      ],
      [
        'a narrowed check',
        'Whenever you make a Wisdom (Survival) check related to swamps, you gain a bonus to the check equal to your Wisdom modifier.',
      ],
      [
        'a flat bonus in a state',
        'For 1 hour, you gain a +2 bonus to all ability checks that use Strength.',
      ],
      [
        'a reaction',
        'When a creature you can see makes an ability check, you can use your reaction to add your Intelligence modifier to the roll.',
      ],
      [
        'a spent resource',
        'When you roll initiative, you can expend one knack die and add the die to the roll.',
      ],
      [
        'a spell',
        'You can cast the spell, and you can add your proficiency bonus to its ability check.',
      ],
      // Someone else's roll.
      ['an ally', 'Each ally within 30 feet of you gains a +2 bonus to initiative.'],
      ['a target', 'The target adds 1d6 to its initiative roll.'],
      [
        'a wearer',
        'When the wearer makes a Strength check, it can spend a charge to add a bonus to the roll equal to its Intelligence modifier.',
      ],
      ['a companion', 'Your companion can add your proficiency bonus to its initiative rolls.'],
      // No number the sheet can use.
      [
        'a skill the player chose',
        'When you make a check with the chosen skill, you have a bonus to the check equal to your Constitution modifier.',
      ],
      ['no size', 'Whenever you make a Strength check, you gain a bonus to the check.'],
      [
        'a size that is not a modifier',
        'You gain a bonus to initiative equal to the number rolled.',
      ],
      [
        'a name that is no skill',
        'You gain a bonus to your Cooking checks equal to your Wisdom modifier.',
      ],
      [
        'every check by modifier',
        'You gain a bonus to your ability checks equal to your Wisdom modifier.',
      ],
      ['a roll it does not name', 'You can add your proficiency bonus to the roll.'],
      // The same words, about something else.
      [
        'half proficiency setting a level',
        'You regain one spell slot of a level no higher than half your proficiency bonus (rounded up).',
      ],
      [
        'half proficiency setting a count',
        'You know a number of tricks equal to half your proficiency bonus (rounded down).',
      ],
      [
        'half proficiency as hit points',
        'You regain hit points equal to half your proficiency bonus.',
      ],
      [
        'a use back on initiative',
        'When you roll initiative, you regain one expended use of this trait.',
      ],
      ['a turn order', 'In combat, the companion shares your initiative count.'],
      ['a companion rolling', 'Roll initiative for the companion, which takes its own turns.'],
      [
        'a save DC',
        'A creature can see through it with a Wisdom (Insight) check against a DC of 8 + your proficiency bonus + your Charisma modifier.',
      ],
      ['a passive score left alone', 'You always know your passive Wisdom (Perception) score.'],
      [
        'passive Perception for others',
        'Each ally within 10 feet of you has a +2 bonus to passive Wisdom (Perception) scores.',
      ],
    ])('%s', (_name, entries) => {
      expect(bonuses([entries])).toEqual([]);
    });
  });

  describe('a homebrew feature worded like a curated one', () => {
    // No data but the rule sets every registry holds: the built-in curated rows.
    const noData: EngineContext = {
      get: () => undefined,
      byType: (type) => (type === RULE_SET_TYPE ? BUILT_IN_RULE_SETS : []),
    };
    /**
     * The shipped rule set's curated row's effects, as the seam emits it, under
     * the key for the printing in `uid` first.
     */
    const curatedEffects = (key: string, uid: string) => {
      const col = new Collector(newCharacterDoc('c', 'H', 't'), noData);
      const at = { ...origin, uid };
      let builtIn = false;
      mechanicsOf(col, {
        entry: {},
        label: at.label,
        origin: at,
        target: key,
        ruleKeys: printingKeys([key], '', uid),
        inherited: (hit) => {
          builtIn = hit !== undefined;
        },
      });
      expect(builtIn).toBe(true);
      return col.effects;
    };

    const WORDED_LIKE: ReadonlyArray<[string, string, string[]]> = [
      [
        'jack of all trades|bard',
        'bard|phb',
        [
          "Your years on the road pay off. You can add half your proficiency bonus, rounded down, to any ability check that doesn't already add your proficiency bonus.",
        ],
      ],
      [
        'jack of all trades|bard',
        'bard|xphb',
        [
          "You can add half your proficiency bonus (round down) to any ability check that uses a skill proficiency you lack and that doesn't otherwise add your proficiency bonus.",
        ],
      ],
      [
        'remarkable athlete|champion',
        'champion|phb',
        [
          "You can add half your proficiency bonus (round up) to any Strength, Dexterity, or Constitution check that doesn't already add your proficiency bonus.",
        ],
      ],
      [
        "trait:kefnet's blessing",
        'race|x',
        [
          "You can add half your proficiency bonus, rounded down, to any Intelligence check that doesn't already add your proficiency bonus.",
        ],
      ],
      [
        'trait:hare-trigger',
        'race|x',
        ['Nothing startles you for long. You add your proficiency bonus to your initiative rolls.'],
      ],
      [
        'alert|xphb',
        'x',
        ['Whenever you roll initiative, you can add your proficiency bonus to the roll.'],
      ],
      ['alert|phb', 'x', ['You have a +5 bonus to your initiative rolls.']],
      [
        'dread ambusher|gloom stalker',
        'gloom stalker|xge',
        [
          'You sense trouble early. You can give yourself a bonus to your initiative roll equal to your Wisdom modifier.',
        ],
      ],
      [
        'temporal awareness|chronurgy magic',
        'x',
        ['Whenever you roll initiative, you can add your Intelligence modifier to the roll.'],
      ],
      [
        'thaumaturge|cleric',
        'x',
        [
          'Your study of old temples gives you a bonus to your Intelligence (Arcana or Religion) checks. The bonus equals your Wisdom modifier (a minimum of +1).',
        ],
      ],
      [
        'otherworldly glamour|fey wanderer',
        'x',
        [
          'When you make a Charisma check, you have a bonus to the check equal to your Wisdom modifier (a minimum of +1).',
        ],
      ],
      [
        'elegant courtier|samurai',
        'x',
        [
          'When you make a Charisma (Persuasion) check, you have a bonus to the check equal to your Wisdom modifier.',
        ],
      ],
      ['observant|phb', 'x', ['You have a +5 bonus to your passive Wisdom (Perception) score.']],
    ];

    it.each(WORDED_LIKE)('emits what %s (%s) emits', (key, uid, entries) => {
      const curated = bonusesIn(curatedEffects(key, uid));
      expect(curated.length).toBeGreaterThan(0);
      // A moved row's formula is a number only once the sheet folds it, so the
      // sheet tests below compare its amount, at scores where a minimum shows.
      const folded = new Set(curated.flatMap((e, i) => ('formulas' in e ? [i] : [])));
      const unfolded = (effects: readonly object[]) =>
        effects.map((e, i) => {
          const { amount, formulas: _, ...rest } = e as Record<string, unknown>;
          return folded.has(i) ? rest : { ...rest, amount };
        });
      expect(unfolded(bonuses(entries))).toEqual(unfolded(curated));
    });

    // The sheet, end to end: a homebrew race's trait against the same race with
    // the curated entry's effects on it. DEX +1, INT +1, WIS +2, CHA -1, proficiency +2;
    // `LOW` puts INT and WIS at -1, where a minimum of +0 or +1 shows.
    const HIGH = { str: 10, dex: 12, con: 10, int: 13, wis: 14, cha: 8 };
    const LOW = { ...HIGH, int: 8, wis: 8 };
    const sheetOf = (
      entries: string[] | undefined,
      customEffects: EffectInput[] = [],
      base = HIGH,
    ) => {
      const race = {
        name: 'Hearthkin',
        source: 'HB',
        entries: entries === undefined ? [] : [{ name: 'Odd Knack', type: 'entries', entries }],
      };
      const doc = newCharacterDoc('c', 'H', 't');
      doc.abilities.method = 'manual';
      doc.abilities.base = base;
      doc.race = { name: race.name, source: race.source };
      doc.customEffects = customEffects;
      return deriveSheet(doc, {
        get: (type) => (type === 'race' ? race : undefined),
        byType: (type) => (type === 'race' ? [race] : []),
      });
    };
    const numbers = (sheet: ReturnType<typeof sheetOf>) => ({
      initiative: sheet.initiative.value,
      passive: sheet.passivePerception.value,
      checks: Object.fromEntries(
        Object.entries(sheet.checks).map(([ability, check]) => [ability, check.total.value]),
      ),
      skills: Object.fromEntries(
        Object.entries(sheet.skills).map(([name, skill]) => [name, skill?.total.value]),
      ),
    });

    it.each(WORDED_LIKE)('changes the sheet as %s (%s) does', (key, uid, entries) => {
      const homebrew = numbers(sheetOf(entries));
      expect(homebrew).toEqual(numbers(sheetOf(undefined, curatedEffects(key, uid))));
      expect(homebrew).not.toEqual(numbers(sheetOf(undefined)));
      expect(numbers(sheetOf(entries, [], LOW))).toEqual(
        numbers(sheetOf(undefined, curatedEffects(key, uid), LOW)),
      );
    });

    it('puts the numbers where the prose says', () => {
      const plain = numbers(sheetOf(undefined));
      expect(plain.initiative).toBe(1);
      const initiativeOf = (sentence: string) => numbers(sheetOf([sentence])).initiative;
      expect(initiativeOf('You add your proficiency bonus to your initiative rolls.')).toBe(3);
      expect(initiativeOf('You can add your Wisdom modifier to your initiative rolls.')).toBe(3);
      const student = numbers(
        sheetOf([
          'Your study gives you a bonus to your Intelligence (Arcana or Religion) checks. The bonus equals your Wisdom modifier (a minimum of +1).',
        ]),
      );
      expect(student.skills.Arcana).toBe((plain.skills.Arcana ?? 0) + 2);
      expect(student.skills.Religion).toBe((plain.skills.Religion ?? 0) + 2);
      expect(student.skills.History).toBe(plain.skills.History);
      expect(student.initiative).toBe(plain.initiative);
    });

    it('keeps a negative modifier off the roll only where the prose makes it optional', () => {
      const initiativeOf = (sentence: string) => numbers(sheetOf([sentence])).initiative;
      expect(initiativeOf('You can add your Charisma modifier to your initiative rolls.')).toBe(1);
      expect(
        initiativeOf('You gain a bonus to your initiative rolls equal to your Charisma modifier.'),
      ).toBe(0);
      expect(
        initiativeOf(
          'You gain a bonus to your initiative rolls equal to your Charisma modifier (minimum of +1).',
        ),
      ).toBe(2);
    });

    it('changes nothing for a trait without that wording', () => {
      expect(numbers(sheetOf(['You have advantage on your initiative rolls.']))).toEqual(
        numbers(sheetOf(undefined)),
      );
    });
  });
});
