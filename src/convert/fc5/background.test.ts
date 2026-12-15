import { describe, expect, it } from 'vitest';
import { parseXml } from '../xml';
import { addFeatSource, convertBackground, readSkills } from './background';
import { fc5Context } from './compendium';
import type { Fc5Context, Fc5Result, FeatRef } from './context';
import { EXOTIC_LANGUAGES } from './text';

const ctx: Fc5Context = fc5Context('test.xml');

function done(result: Fc5Result) {
  if ('skip' in result) throw new Error(`skipped: ${result.skip}`);
  return result;
}

function trait(name: string, ...text: string[]): string {
  return `<trait><name>${name}</name>${text.map((t) => `<text>${t}</text>`).join('')}</trait>`;
}

/** A 2014 background whose description holds these bullets, with the tag's skills if any. */
function bulleted(bullets: string[], extra = '', context: Fc5Context = ctx) {
  const lines = bullets.map((b) => `• ${b}`).join('\n');
  return done(
    convertBackground(
      parseXml(
        `<background><name>Test</name>${extra}${trait('Test', `A life.\n\n${lines}`)}</background>`,
      ),
      context,
    ),
  );
}

describe('readSkills', () => {
  it('reads "your choice of two of the following" and "two of the following"', () => {
    expect(
      readSkills('Your choice of two of the following: Arcana, History, or Persuasion'),
    ).toEqual({
      entry: { choose: { from: ['arcana', 'history', 'persuasion'], count: 2 } },
      rest: [],
    });
    expect(
      readSkills('Two of the following: Persuasion, Athletics, History, or Intimidation'),
    ).toEqual({
      entry: { choose: { from: ['persuasion', 'athletics', 'history', 'intimidation'], count: 2 } },
      rest: [],
    });
    expect(readSkills('One of the following: Arcana, History, or Persuasion').entry).toEqual({
      choose: { from: ['arcana', 'history', 'persuasion'] },
    });
  });

  it('reads "choose two from" and "choose two skills of" lists, with an "and" before the last', () => {
    expect(
      readSkills(
        'Choose two from Arcana, History, Investigation, Nature, Animal Handling, and Medicine',
      ).entry,
    ).toEqual({
      choose: {
        from: ['arcana', 'history', 'investigation', 'nature', 'animal handling', 'medicine'],
        count: 2,
      },
    });
    expect(
      readSkills('Choose Two Skills of Nature, Animal Handling, Insight, Medicine').entry,
    ).toEqual({
      choose: { from: ['nature', 'animal handling', 'insight', 'medicine'], count: 2 },
    });
    expect(readSkills('Choose one from Arcana, History, Investigation, Religion.').entry).toEqual({
      choose: { from: ['arcana', 'history', 'investigation', 'religion'] },
    });
  });

  it('reads each pair of "choose one between" as a pick of its own', () => {
    expect(
      readSkills('Choose one between Acrobatic or Athletics, one between Medicine or Survival'),
    ).toEqual({
      entries: [
        { choose: { from: ['acrobatics', 'athletics'] } },
        { choose: { from: ['medicine', 'survival'] } },
      ],
      rest: [],
    });
    expect(
      readSkills('Choose one between Arcana or Religion; and one between Persuasion or Survival')
        .entries,
    ).toEqual([
      { choose: { from: ['arcana', 'religion'] } },
      { choose: { from: ['persuasion', 'survival'] } },
    ]);
  });

  it('reads a list of pairs as a pick from each', () => {
    expect(
      readSkills('History or Arcana, Persuasion or Intimidation, Athletics or Acrobatics').entries,
    ).toEqual([
      { choose: { from: ['history', 'arcana'] } },
      { choose: { from: ['persuasion', 'intimidation'] } },
      { choose: { from: ['athletics', 'acrobatics'] } },
    ]);
  });

  it('reads "any two skills that are not" as the other fifteen', () => {
    const { entry } = readSkills('Any two skills that are not Arcana, History, or Religion');
    const choose = entry?.choose as { from: string[]; count: number };
    expect(choose.count).toBe(2);
    expect(choose.from).toHaveLength(15);
    for (const skill of ['arcana', 'history', 'religion']) expect(choose.from).not.toContain(skill);
    expect(choose.from).toContain('sleight of hand');
  });

  it('reads a skill given and a pick beside it in each wording', () => {
    const cases: [string, Record<string, unknown>][] = [
      [
        'Nature, plus your choice of Arcana or Survival',
        { nature: true, choose: { from: ['arcana', 'survival'] } },
      ],
      [
        'Insight plus one of your choice from among Intimidation or Persuasion',
        { insight: true, choose: { from: ['intimidation', 'persuasion'] } },
      ],
      [
        'Investigation and one choice from the following: Stealth, Insight, or Perception',
        { investigation: true, choose: { from: ['stealth', 'insight', 'perception'] } },
      ],
      [
        'Stealth, and one other of your choice from the following list: Arcana, History, Religion, Nature',
        { stealth: true, choose: { from: ['arcana', 'history', 'religion', 'nature'] } },
      ],
      [
        'Survival and choose one additional from either Animal Handling or Deception.',
        { survival: true, choose: { from: ['animal handling', 'deception'] } },
      ],
      [
        'Animal Handling or Nature (choose one), Survival',
        { survival: true, choose: { from: ['animal handling', 'nature'] } },
      ],
      [
        'History, plus your choice of one from among Arcana, Nature, and Religion',
        { history: true, choose: { from: ['arcana', 'nature', 'religion'] } },
      ],
    ];
    for (const [line, entry] of cases) expect(readSkills(line)).toEqual({ entry, rest: [] });
  });

  it('reads a fixed skill beside an "(choose one)" pair, and a plain "(choose one)" list', () => {
    expect(readSkills('Performance, Athletics or Acrobatics (choose one)').entry).toEqual({
      performance: true,
      choose: { from: ['athletics', 'acrobatics'] },
    });
    expect(readSkills('Performance, Athletics, or Acrobatics (choose one)').entry).toEqual({
      choose: { from: ['performance', 'athletics', 'acrobatics'] },
    });
  });

  it('reads "choose one" beside a skill as one skill of any, whatever is recommended', () => {
    expect(
      readSkills('Arcana, choose one (Cultist Affinity table skill recommended)').entry,
    ).toEqual({ arcana: true, any: 1 });
  });

  it('reads a skill with a full stop, and keeps what it read before', () => {
    expect(readSkills('History.').entry).toEqual({ history: true });
    expect(readSkills('History, Arcana').entry).toEqual({ history: true, arcana: true });
    expect(readSkills('Arcana, History, or Religion').entry).toEqual({
      choose: { from: ['arcana', 'history', 'religion'] },
    });
  });

  it('leaves a line that names no skills, or too few, as text', () => {
    expect(readSkills('Mechanics, Salvage').entry).toBeUndefined();
    expect(readSkills('Choose two (see below)')).toEqual({ rest: ['Choose two (see below)'] });
    // A pick of two from two is no pick.
    expect(readSkills('Choose two from Arcana or History').entry).toBeUndefined();
    expect(
      readSkills('Choose one between Arcana or Magic, one between Medicine or Survival').entries,
    ).toBeUndefined();
    expect(readSkills('Any two skills that are not Arcana or Magic').entry).toBeUndefined();
  });
});

describe('convertBackground rules lines', () => {
  it('splits a line that runs on to the next one when its bullet is missing', () => {
    const result = bulleted([
      'Skill Proficiencies: Choose one from Animal Handling, Athletics, Medicine, Survival.',
      'Tool Proficiencies: Herbalism Kit Languages: Choose one standard.',
      'Equipment: Common clothes, a hatchet, and 5 gp.',
    ]);
    expect(result.reasons).toEqual([]);
    expect(result.entity.toolProficiencies).toEqual([{ 'herbalism kit': true }]);
    expect(result.entity.languageProficiencies).toEqual([{ anyStandard: 1 }]);
    expect(result.entity.skillProficiencies).toEqual([
      { choose: { from: ['animal handling', 'athletics', 'medicine', 'survival'] } },
    ]);
  });

  it('splits two tools from a language pick that runs on and wants an exotic language', () => {
    const result = bulleted([
      "Tool Proficiencies: Navigator's tools, vehicles (water) Languages: Choose one standard and one exotic.",
    ]);
    expect(result.reasons).toEqual([]);
    expect(result.entity.toolProficiencies).toEqual([
      { "navigator's tools": true, 'vehicles (water)': true },
    ]);
    expect(result.entity.languageProficiencies).toEqual([
      { anyStandard: 1, choose: { from: [...EXOTIC_LANGUAGES] } },
    ]);
  });

  it('drops a Source line a bullet ran on to', () => {
    const result = bulleted([
      "Tool Proficiencies: Either calligrapher's supplies or alchemist's supplies Source: Dungeons p. 245 (Third Party)",
    ]);
    expect(result.reasons).toEqual([]);
    expect(result.entity.toolProficiencies).toEqual([
      { choose: { from: ["calligrapher's supplies", "alchemist's supplies"] } },
    ]);
  });

  it('joins "Choose one from …" and the profession\'s own skill into one entry', () => {
    const result = bulleted(
      [
        'Skill Proficiencies: Choose one from Arcana, History, Investigation, Medicine, Nature, Religion.',
        'Skill Proficiency: History.',
      ],
      '<proficiency>History</proficiency>',
    );
    expect(result.reasons).toEqual([]);
    expect(result.entity.skillProficiencies).toEqual([
      {
        history: true,
        choose: { from: ['arcana', 'history', 'investigation', 'medicine', 'nature', 'religion'] },
      },
    ]);
  });

  it('joins them in the other order too', () => {
    const result = bulleted([
      'Skill Proficiency: Persuasion.',
      'Skill Proficiencies: Choose one from Deception, History, Persuasion.',
    ]);
    expect(result.entity.skillProficiencies).toEqual([
      { persuasion: true, choose: { from: ['deception', 'history', 'persuasion'] } },
    ]);
  });

  it('does not join two lists of given skills', () => {
    const result = bulleted([
      'Skill Proficiencies: Insight, Religion',
      'Skill Proficiency: Stealth.',
    ]);
    expect(result.entity.skillProficiencies).toEqual([{ insight: true, religion: true }]);
  });

  it('keeps one entry per pair when the tag holds the picks', () => {
    const result = bulleted(
      [
        'Skill Proficiencies: Choose one between Acrobatic or Athletics, one between Medicine or Survival',
      ],
      '<proficiency>Athletics, Medicine</proficiency>',
    );
    expect(result.reasons).toEqual([]);
    expect(result.entity.skillProficiencies).toEqual([
      { choose: { from: ['acrobatics', 'athletics'] } },
      { choose: { from: ['medicine', 'survival'] } },
    ]);
  });

  it('lets a tag that names more than the picks allow win', () => {
    const result = bulleted(
      [
        'Skill Proficiencies: Choose one between Arcana or Religion, one between Persuasion or Survival',
      ],
      '<proficiency>Stealth, Medicine</proficiency>',
    );
    expect(result.entity.skillProficiencies).toEqual([{ stealth: true, medicine: true }]);
  });

  it('reads "One racial language" as a pick of one language', () => {
    const result = bulleted(['Languages: One racial language']);
    expect(result.reasons).toEqual([]);
    expect(result.entity.languageProficiencies).toEqual([{ anyStandard: 1 }]);
  });

  it('reads any tool, a kind of tool, and "choose one standard" from the description', () => {
    const result = bulleted([
      'Tool Proficiencies: Choose one tool proficiency.',
      'Languages: Choose one standard language.',
    ]);
    expect(result.reasons).toEqual([]);
    expect(result.entity.toolProficiencies).toEqual([{ any: 1 }]);
    expect(result.entity.languageProficiencies).toEqual([{ anyStandard: 1 }]);
  });

  it('says what it could not read, of each line', () => {
    const result = bulleted([
      'Skill Proficiencies: Mechanics, Salvage',
      'Tool Proficiencies: Special (see origin below)',
      'Languages: Skin cant (see below).',
    ]);
    expect(result.reasons).toEqual([
      'its skill choice (Mechanics, Salvage) is kept as text',
      'its tool choice is kept as text',
      'its language choice is kept as text',
    ]);
  });
});

describe('convertBackground feats and modifiers', () => {
  function files(...feats: [string, string][]): Fc5Context {
    const featSources = new Map<string, FeatRef[]>();
    for (const [name, source] of feats) addFeatSource(featSources, name, source);
    return fc5Context('test.xml', { featSources });
  }

  const inquisitive = `<background>
    <name>Inquisitive [5.5e]</name>
    ${trait('Description', 'You ask questions.')}
    <trait><name>Feat: Alert</name><text>You gain Alert.</text><modifier category="bonus">initiative+prof</modifier></trait>
  </background>`;

  it('leaves the modifier of a granted feat the file converts to that feat', () => {
    const result = done(convertBackground(parseXml(inquisitive), files(['Alert', 'FCTest'])));
    expect(result.entity.feats).toEqual([{ 'alert|fctest': true }]);
    expect(result.entity.castGuidance).toBeUndefined();
    expect(result.reasons).toEqual([]);
  });

  it('leaves the modifier of a chosen feat category to the chosen feat', () => {
    const result = done(
      convertBackground(
        parseXml(`<background>
          <name>Cursed [5.5e]</name>
          <trait><name>Feat: A Dark Gift feat of your choice</name><text>You gain a Dark Gift.</text><modifier category="bonus">initiative+2</modifier></trait>
        </background>`),
        ctx,
      ),
    );
    expect(result.entity.feats).toEqual([{ anyFromCategory: { category: ['DG'] } }]);
    expect(result.entity.castGuidance).toBeUndefined();
  });

  it('keeps the modifier on a Feat trait when the feat itself could not be resolved', () => {
    const result = done(convertBackground(parseXml(inquisitive), ctx));
    expect(result.entity.feats).toBeUndefined();
    expect(result.entity.castGuidance).toMatchObject({
      effects: [{ kind: 'initiativeBonus', profBonus: true }],
      drop: [{ kind: 'initiativeBonus' }],
    });
  });

  it('leaves the modifier of an installed feat to that feat', () => {
    const official = fc5Context('test.xml', {
      officialFeat: (name, edition) =>
        name.toLowerCase() === 'alert' && edition === '2024' ? 'alert|xphb' : undefined,
    });
    const result = done(convertBackground(parseXml(inquisitive), official));
    expect(result.entity.feats).toEqual([{ 'alert|xphb': true }]);
    expect(result.entity.castGuidance).toBeUndefined();
  });

  it('reads the modifier of a trait that grants no feat', () => {
    const result = done(
      convertBackground(
        parseXml(`<background><name>Quick</name>
          <trait><name>Quick Reflexes</name><text>You react fast.</text><modifier category="bonus">initiative+2</modifier></trait>
        </background>`),
        ctx,
      ),
    );
    expect(result.entity.castGuidance).toMatchObject({
      effects: [{ kind: 'initiativeBonus', amount: 2 }],
    });
  });

  it('says what a modifier it cannot read keeps as text', () => {
    const result = done(
      convertBackground(
        parseXml(`<background><name>Odd</name>
          <trait><name>Oddity</name><text>Strange.</text><modifier category="bonus">luck+1</modifier></trait>
        </background>`),
        ctx,
      ),
    );
    expect(result.entity.castGuidance).toBeUndefined();
    expect(result.reasons).toEqual(['the modifier "luck+1" is kept as text']);
  });

  it('keeps a feat choice from a group the data has no code for as text', () => {
    const result = done(
      convertBackground(
        parseXml(`<background><name>Pact Seeker [5.5e]</name>
          ${trait('Feat: Choose one Planar Pact feat', 'You gain a pact.')}
        </background>`),
        ctx,
      ),
    );
    expect(result.entity.feats).toBeUndefined();
    expect(result.reasons).toEqual([
      'its feat choice (Choose one Planar Pact feat) is kept as text',
    ]);
  });
});
