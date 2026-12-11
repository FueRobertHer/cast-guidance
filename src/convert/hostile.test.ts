// Files a player imports are untrusted. These inputs each took seconds to
// minutes, or crashed, before the converter bounded them; at these sizes a
// quadratic path runs past the test timeout rather than through a timing
// assertion.
import { describe, expect, it } from 'vitest';
import { CAST_GUIDANCE_LIMITS } from '../engine/castGuidance';
import { namedClassList, readFeatureSpells } from './fc5/classSpells';
import { ownerKey } from './fc5/text';
import { convertXmlText } from './index';
import { looksLikeXml } from './sniff';

const spell = (inner: string) =>
  `<compendium><spell><name>Test</name><level>1</level>${inner}</spell></compendium>`;
const convert = (xml: string) => convertXmlText(xml, { fileName: 'hostile.xml' });
const firstSpell = (xml: string) => (convert(xml).json.spell as Record<string, unknown>[])[0];

describe('hostile input', () => {
  it('reads a line of unclosed emphasis tags in one pass', () => {
    const s = firstSpell(spell(`<text><![CDATA[${'<b>'.repeat(300_000)}]]></text>`));
    expect(s?.entries).toEqual(['']);
  });

  it('still turns closed emphasis into tags', () => {
    const s = firstSpell(spell('<text><![CDATA[<b>Hot</b> and <em>sharp</em>, <i>open]]></text>'));
    expect(s?.entries).toEqual(['{@b Hot} and {@i sharp}, open']);
  });

  it('keeps a header wider than any rules table as text, not a padded table', () => {
    const s = firstSpell(spell(`<text>${'a|'.repeat(50_000)}\n${'a|b\n'.repeat(25_000)}</text>`));
    const entries = s?.entries as unknown[];
    expect(
      entries.some((e) => typeof e === 'object' && (e as { type?: string }).type === 'table'),
    ).toBe(true);
    // The wide line is a paragraph; only the narrow rows became a table.
    expect(typeof entries[0]).toBe('string');
  });

  it('dedupes a very long class list in linear time', () => {
    const names = Array.from({ length: 200_000 }, (_, i) => `C${i % 1000}`);
    const s = firstSpell(spell(`<school>EV</school><classes>${names.join(',')}</classes>`));
    const classes = s?.classes as { fromClassList: unknown[] };
    expect(classes.fromClassList).toHaveLength(1000);
  });

  it('reads a class list entry of many brackets in linear time', () => {
    const entry = `Fighter [5.5e] ${'(a) ['.repeat(100_000)}(Ash)${')'.repeat(100_000)}`;
    const s = firstSpell(spell(`<school>EV</school><classes>${entry}</classes>`));
    const classes = s?.classes as { fromSubclass?: { class: { name: string } }[] } | undefined;
    expect(classes?.fromSubclass?.[0]?.class.name).toBe('Fighter');
  });

  it('keys an option list owner of many brackets and spaces in linear time', () => {
    const owner = `Fighter ${'( ( ['.repeat(50_000)}${' '.repeat(100_000)}(Ash (TP))${'))'.repeat(50_000)}`;
    expect(ownerKey(owner).key.startsWith('fighter')).toBe(true);
  });

  it('names many qualified classes in linear time', () => {
    const classes = Array.from(
      { length: 20_000 },
      (_, i) => `<class><name>Ember${i} (Valda)</name><hd>10</hd></class>`,
    ).join('');
    const { json } = convert(`<compendium>${classes}</compendium>`);
    expect(json.class as unknown[]).toHaveLength(20_000);
  });

  it('reads a class list a caster names, in very long text, in linear time', () => {
    const text = `${'the wizard '.repeat(100_000)}and the wizard spell list`;
    expect(namedClassList([text], (n) => (n === 'wizard' ? 'Wizard' : undefined))).toBe('Wizard');
  });

  it('reads a table of very many columns and very long cells in linear time', () => {
    const labels = ['Level', ...Array.from({ length: 200_000 }, (_, i) => `Aspect ${i}`)];
    const cell = 'fireball, '.repeat(20_000).slice(0, -2);
    const row = ['1st', ...labels.slice(1).map(() => cell)];
    const index = { level: (n: string) => (n === 'fireball' ? 3 : undefined) };
    // More than eight columns are no table of picks, looked at no further than their count.
    const entries = [
      'Choose an aspect. You gain domain spells.',
      { type: 'table', colLabels: labels, rows: [row] },
    ];
    expect(readFeatureSpells([{ level: 1, entries }], { tables: true, index })).toEqual({
      unread: false,
    });
    // Eight columns of long cells are read whole.
    const eight = { type: 'table', colLabels: labels.slice(0, 9), rows: [row.slice(0, 9)] };
    const got = readFeatureSpells([{ level: 1, entries: [entries[0] as string, eight] }], {
      tables: true,
      index,
    });
    expect(got.blocks).toHaveLength(8);
  });

  it('reads a very long list of option lists in linear time', () => {
    const lists = Array.from({ length: 200_000 }, (_, i) => `Order ${i % 1000}: Tricks [5.5e]`);
    const { json } = convert(spell(`<classes>${lists.join(',')}</classes>`));
    const [option] = json.optionalfeature as Record<string, unknown>[];
    expect(option?.featureType).toHaveLength(1000);
  });

  it('reads a very long Source line in linear time', () => {
    const books = Array.from({ length: 200_000 }, (_, i) => `Book ${i}`).join(', ');
    const item = `<item><name>Rope</name><type>G</type><text>Source: ${books}</text></item>`;
    const { json } = convert(`<compendium>${item}</compendium>`);
    const [rope] = json.item as Record<string, unknown>[];
    // A title past any real one is cut, with a hash to keep it apart from others.
    expect(String(rope?.source)).toMatch(/^FCBook0Book1\w{30}$/);
  });

  it('reads a Source line of spaces and dots in linear time', () => {
    const line = `Book${' .'.repeat(200_000)} p. 3${' '.repeat(200_000)}(Indie)`;
    const item = `<item><name>Rope</name><type>G</type><source>${line}</source></item>`;
    const { json } = convert(`<compendium>${item}</compendium>`);
    expect((json.item as Record<string, unknown>[] | undefined)?.length ?? 0).toBeLessThan(2);
  });

  it('reads a name ending in many brackets in linear time', () => {
    const s = firstSpell(
      spell('').replace('<name>Test</name>', `<name>Ember${'(a)'.repeat(200_000)}</name>`),
    );
    expect(String(s?.name).startsWith('Ember')).toBe(true);
  });

  it('looks for a very long name in the books it cites in linear time', () => {
    const name = `${'Ember, '.repeat(50_000)}Ash / Grey (Ash, ${'x'.repeat(50_000)}) +1`;
    const books = Array.from({ length: 30 }, () => "Player's Handbook p. 1").join(', ');
    const race = `<race><name>${name}</name><trait><name>T</name><text>Source: ${books}</text></trait></race>`;
    const { json } = convertXmlText(`<compendium>${race}</compendium>`, {
      fileName: 'hostile.xml',
      isInstalled: () => false,
      hasBook: () => true,
    });
    expect(json.race as unknown[]).toHaveLength(1);
  });

  it.each(['constructor', '__proto__'])(
    'treats a <%s> element as unknown, not a converter',
    (name) => {
      const { report } = convert(`<compendium><${name}><name>X</name></${name}></compendium>`);
      expect(report.warnings).toEqual([`1 <${name}> element left out: not part of this format.`]);
    },
  );

  it.each(['constructor', '__proto__'])('does not read %s as a spell school', (school) => {
    const s = firstSpell(spell(`<school>${school}</school>`));
    expect(s?.school).toBeUndefined();
  });

  it.each(['constructor', '__proto__'])('names an option %s as itself in printingOf', (name) => {
    const { json } = convert(
      `<compendium><spell><name>${name}</name><level>0</level><classes>Monk (Way of the Four Elements)</classes><text>Source: Player's Handbook p. 1</text></spell></compendium>`,
    );
    const option = (json.optionalfeature as Record<string, unknown>[])[0];
    expect(option?.printingOf).toEqual([`${name}|PHB`]);
  });

  it('reads an option name of many level brackets in linear time', () => {
    const name = `Helm${' (Level 1)'.repeat(100_000)}`;
    const { json } = convert(
      `<compendium><spell><name>${name}</name><level>0</level><classes>Artificer Infusions</classes><text>Source: Tasha's Cauldron of Everything p. 1</text></spell></compendium>`,
    );
    const option = (json.optionalfeature as Record<string, unknown>[])[0];
    expect((option?.printingOf as string[] | undefined)?.[0]?.endsWith(' (Level 1)|TCE')).toBe(
      true,
    );
  });

  it('passes an unknown damage type code through, uppercased like every code', () => {
    const { json } = convert(
      '<compendium><item><name>Odd Blade</name><type>M</type><dmg1>1d8</dmg1><dmgType>constructor</dmgType></item></compendium>',
    );
    expect((json.item as Record<string, unknown>[])[0]?.dmgType).toBe('CONSTRUCTOR');
  });

  it('sniffs XML after any amount of leading space', () => {
    expect(looksLikeXml(`${' '.repeat(100_000)}<compendium/>`)).toBe(true);
    expect(looksLikeXml('﻿<compendium/>')).toBe(true);
    expect(looksLikeXml('  {"_meta":{}}')).toBe(false);
    expect(looksLikeXml('   ')).toBe(false);
  });
});

describe('more input that once scanned to the end per character', () => {
  it.each([
    ['unclosed 5etools tags', spell(`<text>${'{@'.repeat(200_000)}</text>`)],
    ['unclosed HTML tags', spell(`<text><![CDATA[${'<a '.repeat(200_000)}]]></text>`)],
    ['a class name of open parentheses', spell(`<classes>${'('.repeat(200_000)}</classes>`)],
    [
      'a long run of spaces in a casting time',
      spell(`<time>1 action${' '.repeat(200_000)}x</time>`),
    ],
    [
      'an item bonus with long tails, clause runs and headings',
      `<compendium><item><name>I</name><type>M</type><dmg1>1d8</dmg1><detail>rare (requires attunement)</detail><text>While wearing this armor and ${'you are and '.repeat(50_000)}you gain a +1 bonus to AC and to ${'saving throws '.repeat(50_000)}.\n${'WORD '.repeat(100_000)}\nYou gain a +1 bonus to attack and damage rolls made with this weapon, ${'and it '.repeat(100_000)}against undead.\n${'You, you, '.repeat(50_000)}have resistance to fire damage while you wear this armor.</text></item></compendium>`,
    ],
    [
      'an item bonus with a long comma list, many commas after a weapon bonus and many short labels',
      `<compendium><item><name>I</name><type>M</type><dmg1>1d8</dmg1><text>While holding it, you gain a +2 bonus to armor class${', saving throws'.repeat(50_000)}, and spell attack rolls.\nYou gain a +1 bonus to attack and damage rolls made with this magic weapon${', '.repeat(100_000)}only.\n${'Stirring (Rare): x\n'.repeat(20_000)}Stirring (Rare):\nWhile wearing this cap ${'underwater '.repeat(50_000)}, you gain a +1 bonus to AC.</text></item></compendium>`,
    ],
    [
      'a long run of spaces in a modifier',
      `<compendium><item><name>I</name><type>W</type><modifier category="bonus">ac${' '.repeat(200_000)}x</modifier></item></compendium>`,
    ],
    [
      'a speed trait of many joined clauses and a long lead-in',
      `<compendium><race><name>R</name><speed>30</speed><trait><name>Speed</name><text>${'you have a swimming speed of 30 feet, and '.repeat(20_000)}because of your ${'a '.repeat(100_000)}, you have a flying speed of 30 feet as long as you are not ${'encumbered or '.repeat(50_000)}wearing heavy armor.</text></trait></race></compendium>`,
    ],
    [
      'a speed trait of many short sentences, state leads and terms words',
      `<compendium><race><name>R</name><speed>30</speed><trait><name>Speed</name><text>${'because of your beast form, you can breathe air and water. at night. '.repeat(20_000)}in ${'only '.repeat(50_000)}you have a flying speed of 30 feet.</text></trait></race></compendium>`,
    ],
    [
      'a spell whose higher-level text repeats a cap',
      `<compendium><spell><name>S</name><level>1</level><text>At Higher Levels. ${'up to {@dice '.repeat(50_000)}1d6.</text><roll description="Fire" level="1">1d6</roll><roll description="Fire" level="2">2d6</roll></spell></compendium>`,
    ],
    [
      'many class-list stubs for one spell',
      `<compendium><spell><name>Test</name><level>1</level></spell>${'<spell><name>Test</name><classes>Wizard</classes></spell>'.repeat(50_000)}</compendium>`,
    ],
  ])('converts %s', (_label, xml) => {
    expect(convert(xml).report.converted).not.toEqual({});
  });
});

describe('a file that is not well formed', () => {
  it('says when the file is cut off', () => {
    const { report } = convert(
      '<compendium><spell><name>A</name><level>1</level></spell><spell><name>B</name><text>cut',
    );
    expect(report.warnings[0]).toBe(
      'The file ends before its <compendium> element is closed, so it may be cut off: entries near the end can be missing or incomplete.',
    );
  });

  it('says when an attribute quote is never closed', () => {
    const { report } = convert(
      '<compendium><spell><name>A</name><level>1</level></spell><spell x="y><name>B</name></spell></compendium>',
    );
    expect(report.warnings[0]).toBe(
      'The file ends inside a tag, so it may be cut off: entries near the end can be missing or incomplete.',
    );
  });

  it('counts closing tags that do not match', () => {
    const { report } = convert(
      '<compendium><spell><name>A</name><level>1</level></level></spell></compendium>',
    );
    expect(report.warnings).toEqual([
      '1 closing tag does not match the tag it closes, so some entries may be read wrong.',
    ]);
  });

  it('says nothing about a well-formed file', () => {
    expect(convert(spell('<text>Fine.</text>')).report.warnings).toEqual([]);
  });

  it('names a web page as one', () => {
    expect(() => convert('\n<!DOCTYPE html><html><body>Index of /</body></html>')).toThrow(
      /^This is a web page, not a file the app can import\./,
    );
  });
});

describe('choices read from prose', () => {
  const race = (text: string, count: number) =>
    `<compendium>${`<race><name>R</name><trait><name>T</name><text>${text}</text></trait></race>`.repeat(count)}</compendium>`;

  it.each([
    [
      'sentences of lead-ins',
      race(`${'thanks to a gift, '.repeat(2000)}you gain proficiency in arcana. `.repeat(5), 40),
    ],
    [
      'clauses joined to clauses',
      race('you gain proficiency in arcana, and you '.repeat(3000), 40),
    ],
    [
      'lead-ins that name a race at length',
      race(`${'as a forest '.repeat(3000)}gnome, you have proficiency in the arcana skill. `, 40),
    ],
    [
      'clauses that set terms',
      race(`you gain proficiency in arcana; ${'you lose it when '.repeat(3000)}you rest.`, 40),
    ],
    [
      'grants after a list of options',
      race(
        `You gain the following benefits:\n${'• You have proficiency in the Stealth skill.\n'.repeat(3000)}Choose one of the following options:\n${'• You have proficiency in the Arcana skill.\n'.repeat(3000)}`,
        20,
      ),
    ],
    [
      'expertise sentences in a feat',
      `<compendium><feat><name>F</name><text>${'Choose one skill in which you have proficiency. You gain expertise with that skill, which means '.repeat(3000)}x.</text></feat></compendium>`,
    ],
    [
      'picks of many items',
      race(`You gain ${'one skill proficiency, '.repeat(3000)}of your choice. `, 100),
    ],
    [
      'resistance lists',
      race(
        `You have resistance to one of the following damage types: ${'fire, '.repeat(20_000)}or cold.`,
        50,
      ),
    ],
    [
      'ancestry tables',
      race(
        `Dragon | Damage Type\n${'Red | Fire\n'.repeat(2000)}You have resistance to the damage type associated with your draconic ancestry.`,
        100,
      ),
    ],
    [
      'background skill picks',
      `<compendium>${`<background><name>B</name><trait><name>Skill Proficiencies: History, plus one from among ${'Arcana, '.repeat(20_000)}and Religion</name><text>x</text></trait></background>`.repeat(10)}</compendium>`,
    ],
    [
      'background tool picks',
      `<compendium>${`<background><name>B</name><trait><name>Tool Proficiencies: Choose two from among ${'one musical instrument, '.repeat(20_000)}and thieves' tools</name><text>x</text></trait></background>`.repeat(10)}</compendium>`,
    ],
  ])('reads %s in linear time', (_label, xml) => {
    expect(convert(xml).report.converted).not.toEqual({});
  });

  it('keeps each distinct resistance pick once, in linear time', () => {
    const types = ['acid', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'poison', 'psychic'];
    // Picks that differ only in order: none is a repeat of another.
    const lines = Array.from({ length: 20_000 }, (_, i) => {
      const t = [...types];
      for (let pos = 0; pos < 4; pos += 1) {
        const d = Math.floor(i / 8 ** pos) % 8;
        [t[pos], t[d]] = [t[d] ?? '', t[pos] ?? ''];
      }
      return `You have resistance to one of the following damage types: ${t.slice(0, 7).join(', ')}, or ${t[7]}.`;
    });
    const { json } = convert(race(lines.join(' '), 1));
    const [r] = json.race as Record<string, unknown>[];
    expect((r?.resist as unknown[] | undefined)?.length).toBeGreaterThan(1000);
  });
});

describe('the spells a trait grants', () => {
  const race = (text: string, count: number) =>
    `<compendium>${`<race><name>R</name><trait><name>T</name><text>${text}</text></trait></race>`.repeat(count)}</compendium>`;

  it.each([
    [
      'traits full of picks',
      race('You learn one 1st-level spell of your choice. '.repeat(150), 300),
    ],
    [
      'traits naming many spells',
      race('You can cast the hex spell and the bane spell. '.repeat(150), 300),
    ],
    ['traits of verbs that grant', race('you can cast '.repeat(500), 300)],
    [
      'traits of spell rows',
      race(`For you, these are added to the spell list.\n${'1st | a, b\n'.repeat(600)}`, 300),
    ],
    ['traits of level rows', race('Level 3 | a, b, c\n'.repeat(400), 300)],
  ])('reads %s in linear time', (_label, xml) => {
    expect(convert(xml).report.converted).not.toEqual({});
  });

  it('grants spells named like what every object has', () => {
    const { json } = convert(
      `<compendium><spell><name>constructor</name><level>1</level></spell><spell><name>__proto__</name><level>0</level></spell><race><name>R</name><trait><name>T</name><text>You can cast __proto__ and constructor with this trait.</text></trait></race></compendium>`,
    );
    const [r] = json.race as Record<string, unknown>[];
    expect(r?.additionalSpells).toEqual([
      { known: { 1: ['__proto__#c'] }, innate: { 1: ['constructor'] } },
    ]);
  });
});

describe('what an item gives while you wear it', () => {
  const firstItem = (name: string, text: string, extra = '') =>
    (
      convert(
        `<compendium><item><name>${name}</name><type>W</type>${extra}<text>${text}</text></item></compendium>`,
      ).json.item as Record<string, unknown>[]
    )[0];

  it('reads an item named with every pattern character as plain text', () => {
    const name = 'Orb [x]{2}|a*b?c^$./-+\\';
    const i = firstItem(name, `While holding ${name}, you have resistance to fire damage.`);
    expect(i?.resist).toEqual(['fire']);
  });

  it.each([
    ['clauses', `While wearing this armor, ${'you gain a +1 bonus to AC, '.repeat(20_000)}x.`],
    ['armor terms', `You gain a +1 bonus to AC${', if you are wearing no armor'.repeat(20_000)}.`],
    ['wearing words', `You gain a +1 bonus to AC${' while wearing this armor'.repeat(20_000)}.`],
  ])('reads long runs of %s in linear time', (_label, text) => {
    expect(firstItem('Ward', text)?.name).toBe('Ward');
  });
});

describe('a class', () => {
  const cls = (inner: string) =>
    `<compendium><class><name>Ash Mage</name><hd>6</hd><spellAbility>Intelligence</spellAbility>${inner}</class></compendium>`;
  /** A spell's name of letters alone, distinct for each number: `xa`, `xqr`. */
  const spellNamed = (i: number) =>
    `x${i.toString(26).replace(/\d/g, (d) => 'qrstuvwxyz'.charAt(Number(d)))}`;
  const named = (name: string, inner: string) =>
    `<compendium><class><name>${name}</name><hd>8</hd>${inner}</class></compendium>`;
  const casting = (text: string) =>
    cls(
      `<autolevel level="1"><slots>3,2</slots><feature><name>Spellcasting</name><text>${text}</text></feature></autolevel>`,
    );

  it.each([
    [
      'armor of unread words, then read ones',
      cls(`<armor>${'Plate Mail, '.repeat(100_000)}${'Light, '.repeat(100_000)}</armor>`),
    ],
    ['an armor note of open brackets', cls(`<armor>Light (${'( '.repeat(100_000)}</armor>`)],
    [
      'weapons of many martial-property parts',
      cls(
        `<weapons>${'Martial weapons that have the Light property, Ember Lance, '.repeat(30_000)}</weapons>`,
      ),
    ],
    [
      'many features at one level',
      cls(
        `<autolevel level="2">${Array.from({ length: 40_000 }, (_, i) => `<feature><name>F${i}</name><text>x</text></feature>`).join('')}</autolevel>`,
      ),
    ],
    [
      'many blocks at one level',
      cls(
        '<autolevel level="4" scoreImprovement="YES"><slots>3,4,3</slots></autolevel>'.repeat(
          50_000,
        ),
      ),
    ],
    [
      'a feature named like a long start note',
      cls(
        `<autolevel level="1"><feature><name>Becoming a ${'x As a '.repeat(50_000)}</name><text>x</text></feature><feature><name>Level 1: ${'Starting '.repeat(50_000)}</name><text>x</text></feature></autolevel>`,
      ),
    ],
    [
      'spellcasting prose of repeated lead-ins',
      casting(
        `${'equal to your wisdom modifier + your '.repeat(20_000)}${'add two '.repeat(20_000)}${'spellbook containing '.repeat(20_000)}${'you know four 1st-level '.repeat(20_000)}${'at each level except 1st, '.repeat(20_000)}${'at 2nd through '.repeat(20_000)}`,
      ),
    ],
    [
      'a spellcasting table of many rows',
      casting(`Level | Spells Known\n${'1st | 4\n'.repeat(50_000)}`),
    ],
    [
      'many subclasses, each with a feature',
      cls(
        `<autolevel level="3"><feature><name>Ash Path</name><text>x</text></feature>${Array.from(
          { length: 20_000 },
          (_, i) =>
            `<feature optional="YES"><name>Ash Path: Order of the Ash ${i}</name><text>x</text></feature><feature optional="YES"><name>Ward (Ash ${i})</name><text>x</text></feature>`,
        ).join('')}</autolevel>`,
      ),
    ],
    [
      'features that each always prepare a spell of their own',
      cls(
        `<autolevel level="1">${Array.from({ length: 60_000 }, (_, i) => `<feature><name>F${i}</name><text>You always have the ${spellNamed(i)} spell prepared.</text></feature>`).join('')}</autolevel>`,
      ),
    ],
    [
      "a subclass's table cell of many spells",
      cls(
        `<autolevel level="3"><feature><name>Ash Path</name><text>x</text></feature><feature optional="YES"><name>Ash Path: Oath of Ash</name><text>x</text></feature><feature optional="YES"><name>Oath Spells (Oath of Ash)</name><text>You gain oath spells.\nPaladin Level | Spells\n3rd | ${Array.from({ length: 40_000 }, (_, i) => spellNamed(i)).join(', ')}</text></feature></autolevel>`,
      ),
    ],
    [
      "a subclass's feature of many captioned runs of spells",
      cls(
        `<autolevel level="3"><feature><name>Ash Path</name><text>x</text></feature><feature optional="YES"><name>Ash Path: Oath of Ash</name><text>x</text></feature><feature optional="YES"><name>Oath Spells (Oath of Ash)</name><text>You gain oath spells.\n${Array.from({ length: 100_000 }, (_, i) => `Land ${i}:\n1st ${String.fromCharCode(0x2014)} ${spellNamed(i)}\nLore.`).join('\n')}</text></feature></autolevel>`,
      ),
    ],
    [
      "a subclass's spell prose of repeated lead-ins",
      cls(
        `<autolevel level="3"><feature><name>Ash Path</name><text>x</text></feature><feature optional="YES"><name>Ash Path: Oath of Ash</name><text>x</text></feature><feature optional="YES"><name>Oath Spells (Oath of Ash)</name><text>1st ${String.fromCharCode(0x2014)} bless\n${'you always have the '.repeat(20_000)}${'you learn the '.repeat(20_000)}${'added to the '.repeat(20_000)}${'circle of '.repeat(20_000)}</text></feature></autolevel>`,
      ),
    ],
    [
      'choices named in nested brackets and colons',
      cls(
        `<autolevel level="3"><feature optional="YES"><name>A${': ('.repeat(50_000)}${')'.repeat(50_000)}</name><text>x</text></feature><feature optional="YES"><name>Ash Path: ${'(x) '.repeat(50_000)}</name><text>x</text></feature><feature optional="YES"><name>Ward (${'word '.repeat(100_000)})</name><text>x</text></feature></autolevel>`,
      ),
    ],
    [
      "a warlock's invocation count of repeated count words",
      named(
        'Warlock',
        `<autolevel level="2"><feature><name>Eldritch Invocations</name><text>${'you gain the '.repeat(60_000)}you gain two invocations. ${'two additional '.repeat(20_000)}${'two more at Warlock level '.repeat(20_000)}${'another at 5, '.repeat(20_000)}${'when you reach certain levels '.repeat(20_000)}</text></feature></autolevel>`,
      ),
    ],
    [
      'many features that each add a maneuver',
      named(
        'Fighter',
        `<autolevel level="3"><feature><name>Fighter Path</name><text>x</text></feature><feature optional="YES"><name>Fighter Path: Ash Master</name><text>x</text></feature><feature optional="YES"><name>Ash Superiority (Ash Master)</name><text>You learn three maneuvers.</text></feature></autolevel><autolevel level="7">${Array.from({ length: 30_000 }, (_, i) => `<feature optional="YES"><name>Additional Maneuvers ${i} (Ash Master)</name><text>You learn two additional maneuvers.</text></feature>`).join('')}</autolevel>`,
      ),
    ],
    [
      'an Expertise of many later paragraphs',
      named(
        'Ash Knight',
        `<autolevel level="1"><feature><name>Expertise</name><text>${'At 10th level, you can choose another two skill proficiencies.\n'.repeat(50_000)}${'At Ash Ash Ash '.repeat(20_000)}level 9, two more</text></feature></autolevel>`,
      ),
    ],
    [
      'a Weapon Mastery of many counts',
      named(
        'Ash Knight',
        `<autolevel level="1"><feature><name>Weapon Mastery</name><text>${'mastery properties of '.repeat(20_000)}the mastery properties of three kinds ${'2 at level 2, '.repeat(100_000)}</text></feature></autolevel>`,
      ),
    ],
  ])('converts %s in linear time', (_label, xml) => {
    expect(convert(xml).report.converted.class).toBe(1);
  });

  it('converts the subclasses of a class entry with no hit die in linear time', () => {
    const xml = `<compendium><class><name>Fighter</name><autolevel level="3">${Array.from(
      { length: 20_000 },
      (_, i) =>
        `<feature optional="YES"><name>Martial Archetype: Ash ${i}</name><text>x</text></feature><feature optional="YES"><name>Ward (Ash ${i})</name><text>x</text></feature>`,
    ).join('')}</autolevel></class></compendium>`;
    expect(convert(xml).report.converted.subclass).toBe(20_000);
  });

  it("reads a class feature's many modifiers beside long words in linear time", () => {
    const mods = '<modifier category="bonus">speed +5</modifier>'.repeat(20_000);
    const words = 'You move. '.repeat(200_000);
    const xml = `<compendium><class><name>Ash Knight</name><hd>10</hd><autolevel level="1"><feature><name>Swift</name><text>${words}</text>${mods}</feature></autolevel></class></compendium>`;
    const { json } = convert(xml);
    const swift = (json.classFeature as Record<string, unknown>[])[0];
    expect((swift?.castGuidance as { effects: unknown[] } | undefined)?.effects).toHaveLength(
      CAST_GUIDANCE_LIMITS.effectsPerEntry,
    );
  });
});
