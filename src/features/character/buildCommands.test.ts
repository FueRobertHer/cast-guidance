import { describe, expect, it } from 'vitest';
import { type CharacterDoc, newCharacterDoc } from '@/engine/types';
import {
  addClass,
  dropClass,
  dropClassNotice,
  gainLevel,
  loseLevel,
  loseLevelNotice,
  pickBackground,
  pickBackgroundNotice,
  pickSpecies,
  pickSpeciesNotice,
  pickSubclass,
  pickSubclassNotice,
  pickSubrace,
  pickSubraceNotice,
  replaceClass,
  replaceClassNotice,
  scoresNotice,
  scoresText,
  setAbilityScores,
  setName,
} from './buildCommands';

const WARRIOR = { name: 'Warrior', source: 'TST' };
const MAGE = { name: 'Mage', source: 'TST' };
const PATH = { name: 'Path of Tests', source: 'TST' };

function doc(build?: (d: CharacterDoc) => void): CharacterDoc {
  const d = newCharacterDoc('c1', 'Aria', 't');
  build?.(d);
  return d;
}

/** Run a command on a copy, and keep both sides, as the pages do. */
function run(before: CharacterDoc, command: (d: CharacterDoc) => void) {
  const after = structuredClone(before);
  command(after);
  return { before, after };
}

/** Every prompt counts as one the player can see. */
const allActive = (d: CharacterDoc) => new Set(Object.keys(d.choices));

describe('setName', () => {
  it('renames the character', () => {
    const { after } = run(doc(), (d) => setName(d, 'Brin'));
    expect(after.name).toBe('Brin');
  });
});

describe('addClass', () => {
  it('adds a class at level 1 with the average hit points, after the others', () => {
    const { after } = run(
      doc((d) => {
        d.classes = [{ ref: WARRIOR, levels: 3, hp: ['avg', 'avg', 'avg'] }];
      }),
      (d) => addClass(d, MAGE),
    );
    expect(after.classes).toEqual([
      { ref: WARRIOR, levels: 3, hp: ['avg', 'avg', 'avg'] },
      { ref: MAGE, levels: 1, hp: ['avg'] },
    ]);
  });
});

describe('replaceClass', () => {
  const warrior = doc((d) => {
    d.classes = [{ ref: WARRIOR, levels: 4, hp: ['avg', 6, 'avg', 3], subclass: PATH }];
    d.choices = {
      'race:testfolk|tst:lang:0': ['elvish'],
      'class:warrior|tst:skill:0': ['athletics', 'survival'],
      'class:warrior|tst:asi:4': ['feat'],
      'class:warrior|tst:asi:4:feat': ['skilled|tst'],
      'feat:skilled|tst:asi4:skill': ['stealth'],
      'subclass:path of tests|tst:pick': ['a'],
    };
    d.spellcasting = {
      'warrior|tst': { known: [{ name: 'Guidance', source: 'TST' }], prepared: [] },
    };
  });

  it("swaps the first class at its level and hit points, taking only the old class's", () => {
    const { after } = run(warrior, (d) => replaceClass(d, MAGE));
    expect(after.classes).toEqual([{ ref: MAGE, levels: 4, hp: ['avg', 6, 'avg', 3] }]);
    expect(after.choices).toEqual({ 'race:testfolk|tst:lang:0': ['elvish'] });
    expect(after.spellcasting).toEqual({});
  });

  it('starts a first class at level 1', () => {
    const { after } = run(doc(), (d) => replaceClass(d, MAGE));
    expect(after.classes).toEqual([{ ref: MAGE, levels: 1, hp: ['avg'] }]);
  });

  it('says what the swap cleared', () => {
    const { before, after } = run(warrior, (d) => replaceClass(d, MAGE));
    expect(replaceClassNotice(before, after, allActive(before))).toEqual({
      title: 'Class: Warrior → Mage',
      detail:
        '5 Warrior picks, subclass Path of Tests (1 pick) and its spell list (1 known) cleared',
    });
  });

  it('counts only the picks the player can see, and names a first class from none', () => {
    const { before, after } = run(warrior, (d) => replaceClass(d, MAGE));
    expect(replaceClassNotice(before, after, new Set()).detail).toBe(
      'subclass Path of Tests and its spell list (1 known) cleared',
    );
    const first = run(doc(), (d) => replaceClass(d, MAGE));
    expect(replaceClassNotice(first.before, first.after, new Set())).toEqual({
      title: 'Class: none → Mage',
      detail: undefined,
    });
  });
});

describe('dropClass', () => {
  const two = doc((d) => {
    d.classes = [
      { ref: WARRIOR, levels: 1, hp: ['avg'], subclass: PATH },
      { ref: MAGE, levels: 1, hp: ['avg'] },
    ];
    d.choices = {
      'class:warrior|tst:skill:0': ['athletics'],
      'subclass:path of tests|tst:pick': ['a'],
      'class:mage|tst:skill:0': ['arcana'],
    };
    d.spellcasting = {
      'warrior|tst': { known: [], prepared: [] },
      'mage|tst': { known: [], prepared: [] },
    };
  });

  it('takes the class off with its picks, subclass and spell list', () => {
    const { after } = run(two, (d) => dropClass(d, { name: 'warrior', source: 'tst' }));
    expect(after.classes).toEqual([{ ref: MAGE, levels: 1, hp: ['avg'] }]);
    expect(after.choices).toEqual({ 'class:mage|tst:skill:0': ['arcana'] });
    expect(Object.keys(after.spellcasting)).toEqual(['mage|tst']);
  });

  it('changes nothing for a class the character does not have', () => {
    const { before, after } = run(two, (d) => dropClass(d, { name: 'Sneak', source: 'TST' }));
    expect(after).toEqual(before);
  });

  it('says what went, as the confirm before it did', () => {
    expect(dropClassNotice('Warrior', ['1 Warrior pick', 'subclass Path of Tests'])).toEqual({
      title: 'Removed Warrior',
      detail: '1 Warrior pick and subclass Path of Tests cleared',
    });
    expect(dropClassNotice('Mage', [])).toEqual({ title: 'Removed Mage', detail: undefined });
  });
});

describe('gainLevel and loseLevel', () => {
  const at = (levels: number, hp: Array<number | 'avg'>, more: CharacterDoc['classes'] = []) =>
    doc((d) => {
      d.classes = [{ ref: WARRIOR, levels, hp }, ...more];
    });

  it('adds a level with the hit points given', () => {
    expect(run(at(2, ['avg', 5]), (d) => gainLevel(d, 0, 7)).after.classes[0]).toEqual({
      ref: WARRIOR,
      levels: 3,
      hp: ['avg', 5, 7],
    });
    expect(run(at(1, ['avg']), (d) => gainLevel(d, 0, 'avg')).after.classes[0]?.hp).toEqual([
      'avg',
      'avg',
    ]);
  });

  it('stops at level 20 across every class, and at a class that is not there', () => {
    const full = at(19, Array(19).fill('avg'), [{ ref: MAGE, levels: 1, hp: ['avg'] }]);
    const capped = run(full, (d) => gainLevel(d, 1, 'avg'));
    expect(capped.after).toEqual(capped.before);
    const missing = run(at(2, ['avg', 'avg']), (d) => gainLevel(d, 3, 'avg'));
    expect(missing.after).toEqual(missing.before);
  });

  it('takes a level off with its hit points, never below 1', () => {
    expect(run(at(3, ['avg', 5, 7]), (d) => loseLevel(d, 0)).after.classes[0]).toEqual({
      ref: WARRIOR,
      levels: 2,
      hp: ['avg', 5],
    });
    const one = run(at(1, ['avg']), (d) => loseLevel(d, 0));
    expect(one.after).toEqual(one.before);
  });

  it('says the level that went, and a rolled value that went with it', () => {
    expect(loseLevelNotice(at(3, ['avg', 5, 7]), 0)).toEqual({
      title: 'Warrior level 3 → 2',
      detail: 'rolled 7 HP for that level cleared',
    });
    expect(loseLevelNotice(at(3, ['avg', 5, 'avg']), 0)).toEqual({
      title: 'Warrior level 3 → 2',
      detail: undefined,
    });
  });
});

describe('pickSubclass', () => {
  const pathed = doc((d) => {
    d.classes = [{ ref: WARRIOR, levels: 3, hp: ['avg', 'avg', 'avg'], subclass: PATH }];
    d.choices = {
      'subclass:path of tests|tst:pick': ['a'],
      'class:warrior|tst:skill:0': ['athletics'],
    };
  });
  const knight = { name: 'Spell Knight', source: 'TST' };

  it("swaps or clears the subclass, taking the old one's picks", () => {
    const swapped = run(pathed, (d) => pickSubclass(d, 0, knight)).after;
    expect(swapped.classes[0]?.subclass).toEqual(knight);
    expect(swapped.choices).toEqual({ 'class:warrior|tst:skill:0': ['athletics'] });
    expect(run(pathed, (d) => pickSubclass(d, 0, undefined)).after.classes[0]?.subclass).toBe(
      undefined,
    );
    const missing = run(pathed, (d) => pickSubclass(d, 1, knight));
    expect(missing.after).toEqual(missing.before);
  });

  it("says it in each page's words: the build page names the class", () => {
    const { before, after } = run(pathed, (d) => pickSubclass(d, 0, knight));
    expect(pickSubclassNotice(before, after, 0, allActive(before), 'creator')).toEqual({
      title: 'Subclass: Path of Tests → Spell Knight',
      detail: '1 Path of Tests pick cleared',
    });
    expect(pickSubclassNotice(before, after, 0, allActive(before), 'build')).toEqual({
      title: 'Warrior subclass: Path of Tests → Spell Knight',
      detail: '1 Path of Tests pick cleared',
    });
    const cleared = run(pathed, (d) => pickSubclass(d, 0, undefined));
    expect(pickSubclassNotice(cleared.before, cleared.after, 0, new Set(), 'creator')).toEqual({
      title: 'Subclass: Path of Tests → none',
      detail: undefined,
    });
  });
});

describe('pickSpecies and pickSubrace', () => {
  const elf = doc((d) => {
    d.race = { name: 'Elf', source: 'TST' };
    d.subrace = { name: 'High', source: 'TST' };
    d.choices = {
      'race:elf|tst:lang:0': ['dwarvish'],
      'subrace:high|tst:cantrip': ['light|tst'],
      'background:scholar|tst:skill:0': ['arcana', 'history'],
    };
  });
  const testfolk = { name: 'Testfolk', source: 'TST' };

  it("picks a species without a subrace, taking both one's picks", () => {
    const { after } = run(elf, (d) => pickSpecies(d, testfolk));
    expect(after.race).toEqual(testfolk);
    expect(after.subrace).toBeUndefined();
    expect(after.choices).toEqual({ 'background:scholar|tst:skill:0': ['arcana', 'history'] });
  });

  it('names the species picks after the species, unless a subrace had some too', () => {
    const { before, after } = run(elf, (d) => pickSpecies(d, testfolk));
    expect(pickSpeciesNotice(before, after, allActive(before))).toEqual({
      title: 'Species: Elf → Testfolk',
      detail: '2 picks cleared',
    });
    const plain = structuredClone(elf);
    plain.subrace = undefined;
    delete plain.choices['subrace:high|tst:cantrip'];
    const swapped = run(plain, (d) => pickSpecies(d, testfolk));
    expect(pickSpeciesNotice(swapped.before, swapped.after, allActive(plain))).toEqual({
      title: 'Species: Elf → Testfolk',
      detail: '1 Elf pick cleared',
    });
  });

  it("swaps or clears the subrace, taking the old one's picks", () => {
    const wood = { name: 'Wood', source: 'TST' };
    const { after } = run(elf, (d) => pickSubrace(d, wood));
    expect(after.subrace).toEqual(wood);
    expect(Object.keys(after.choices)).toEqual([
      'race:elf|tst:lang:0',
      'background:scholar|tst:skill:0',
    ]);
    expect(run(elf, (d) => pickSubrace(d, undefined)).after.subrace).toBeUndefined();
  });

  it("says it in each page's words: the creator names the subrace with its species", () => {
    const wood = { name: 'Wood', source: 'TST' };
    const swapped = run(elf, (d) => pickSubrace(d, wood));
    const active = allActive(elf);
    expect(pickSubraceNotice(swapped.before, swapped.after, active, 'creator')).toEqual({
      title: 'Subrace: High Elf → Wood Elf',
      detail: '1 High Elf pick cleared',
    });
    expect(pickSubraceNotice(swapped.before, swapped.after, active, 'build')).toEqual({
      title: 'Subrace: High → Wood',
      detail: '1 High pick cleared',
    });
    const cleared = run(elf, (d) => pickSubrace(d, undefined));
    expect(pickSubraceNotice(cleared.before, cleared.after, active, 'creator').title).toBe(
      'Subrace: High Elf → none',
    );
    const first = run(cleared.after, (d) => pickSubrace(d, wood));
    expect(pickSubraceNotice(first.before, first.after, active, 'build')).toEqual({
      title: 'Subrace: none → Wood',
      detail: undefined,
    });
  });
});

describe('pickBackground', () => {
  const scholar = doc((d) => {
    d.background = { name: 'Scholar', source: 'TST' };
    d.choices = {
      'background:scholar|tst:skill:0': ['arcana', 'history'],
      'feat:skilled|tst:scholar|tst:skill': ['stealth'],
      'race:testfolk|tst:lang:0': ['elvish'],
    };
  });
  const linguist = { name: 'Linguist', source: 'TST' };

  it("takes the old background's picks and those of the feats it granted", () => {
    const { after } = run(scholar, (d) => pickBackground(d, linguist));
    expect(after.background).toEqual(linguist);
    expect(after.choices).toEqual({ 'race:testfolk|tst:lang:0': ['elvish'] });
  });

  it('says what went, counting only the picks the player can see', () => {
    const { before, after } = run(scholar, (d) => pickBackground(d, linguist));
    expect(pickBackgroundNotice(before, after, allActive(before))).toEqual({
      title: 'Background: Scholar → Linguist',
      detail: '3 Scholar picks cleared',
    });
    expect(
      pickBackgroundNotice(before, after, new Set(['background:scholar|tst:skill:0'])).detail,
    ).toBe('2 Scholar picks cleared');
    const first = run(doc(), (d) => pickBackground(d, linguist));
    expect(pickBackgroundNotice(first.before, first.after, new Set())).toEqual({
      title: 'Background: none → Linguist',
      detail: undefined,
    });
  });
});

describe('setAbilityScores', () => {
  const scores = { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 };

  it('sets all six scores, from a copy of what it is given', () => {
    const { after } = run(doc(), (d) => setAbilityScores(d, scores));
    expect(after.abilities.base).toEqual(scores);
    expect(after.abilities.base).not.toBe(scores);
  });

  it('writes the scores STR first, and says what they were', () => {
    const before = doc((d) => {
      d.abilities.base = { cha: 8, str: 12, dex: 16, con: 14, int: 10, wis: 15 };
    });
    expect(scoresText(before)).toBe('12/16/14/10/15/8');
    expect(scoresNotice('Applied standard array', before)).toEqual({
      title: 'Applied standard array',
      detail: 'was 12/16/14/10/15/8',
    });
  });
});
