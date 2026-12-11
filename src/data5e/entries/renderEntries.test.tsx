// @vitest-environment jsdom
// Integration coverage (TEST-003) for the {@link} sanitizer (SEC-001) through
// the real entry renderer.
import { cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { rollLogStore } from '@/stores/rollLog';
import {
  DISPLAY_ARG,
  FORMATTING_TAGS,
  isRenderedTag,
  LINKED_TYPES,
  PLAIN_REF_TAGS,
} from './inlineTags';
import { InlineText } from './renderEntries';

afterEach(cleanup);

describe('InlineText {@link} sanitization', () => {
  it('renders a plain https link as an anchor', () => {
    const { container } = render(<InlineText text="See {@link the site|https://example.com}" />);
    const a = container.querySelector('a');
    expect(a).not.toBeNull();
    expect(a?.getAttribute('href')).toBe('https://example.com/');
    expect(a?.getAttribute('rel')).toContain('noopener');
  });

  it('renders a javascript: link as inert text, never an anchor', () => {
    const { container } = render(<InlineText text="Click {@link here|javascript:alert(1)}" />);
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toContain('here');
  });

  it('renders a data: link as inert text too', () => {
    const { container } = render(
      <InlineText text="{@link x|data:text/html,<script>alert(1)</script>}" />,
    );
    expect(container.querySelector('a')).toBeNull();
  });
});

describe('InlineText tag coverage agrees with inlineTags', () => {
  // The data audit treats every tag in these lists as rendered. Each must
  // therefore draw something other than the unknown-tag fallback, which shows
  // the bare body: a name listed without a renderer case fails here.
  const markup = (tag: string) => {
    const { container, unmount } = render(
      <MemoryRouter>
        <InlineText text={`{@${tag} 1d6|https://example.com|3}`} />
      </MemoryRouter>,
    );
    const html = container.innerHTML;
    unmount();
    return html;
  };

  it('falls back to the bare body for an unknown tag', () => {
    expect(markup('zzzUnknownTag')).toBe('1d6');
    expect(isRenderedTag('zzzUnknownTag')).toBe(false);
    // An inherited property name is not a tag the renderer knows.
    expect(isRenderedTag('constructor')).toBe(false);
  });

  it.each([...FORMATTING_TAGS])('renders the formatting tag {@%s}', (tag) => {
    expect(isRenderedTag(tag)).toBe(true);
    expect(markup(tag)).not.toBe(markup('zzzUnknownTag'));
  });

  it.each([...PLAIN_REF_TAGS, ...Object.keys(LINKED_TYPES)])(
    'renders the reference tag {@%s}',
    (tag) => {
      expect(isRenderedTag(tag)).toBe(true);
      expect(markup(tag)).not.toBe(markup('zzzUnknownTag'));
    },
  );
});

describe('InlineText reference tags show their display text, never their parameters', () => {
  const text = (s: string) => {
    const { container, unmount } = render(
      <MemoryRouter>
        <InlineText text={s} />
      </MemoryRouter>,
    );
    const shown = container.textContent;
    unmount();
    return shown;
  };

  it('shows a {@filter} by its first part, dropping key=value and !negated filters', () => {
    // The Cleric's Destroy Undead (PHB), as it is in the data.
    expect(
      text(
        'when an {@filter undead of CR 1/2 or lower|bestiary|challenge rating=[&0;&1/2]|type=undead|miscellaneous=!swarm} fails its saving throw',
      ),
    ).toBe('when an undead of CR 1/2 or lower fails its saving throw');
  });

  it.each([
    ['{@filter 1/4|bestiary|challenge rating=[&0;&1/4]|type=beast|speed type=!fly;!swim}', '1/4'],
    ['{@5etools feats|feats.html|blankhash}', 'feats'],
    ['{@book chapter 5|PHB|4}', 'chapter 5'],
    ['{@book Making an Attack|phb|9|making an attack}', 'Making an Attack'],
    ['{@adventure chapter 1|WBtW|1}', 'chapter 1'],
    ['{@classFeature Divine Sense|Paladin|PHB|1}', 'Divine Sense'],
    ['{@classFeature Flash of Genius|Artificer|EFA|7|EFA}', 'Flash of Genius'],
    ['{@classFeature Rage|Barbarian||1||raging}', 'raging'],
    ['{@subclassFeature Arcane Jolt|Artificer|EFA|Battle Smith|EFA|9|EFA}', 'Arcane Jolt'],
    ['{@subclass Alchemist|Artificer|EFA|EFA}', 'Alchemist'],
    ['{@deity Azuth|Faerûnian|SCAG}', 'Azuth'],
    ['{@card Aberration|Deck of Many More Things|BMT}', 'Aberration'],
    ['{@quickref difficult terrain||3}', 'difficult terrain'],
    ['{@quickref Cover||3||half cover}', 'half cover'],
    ['{@class Bard|PHB|College of Swords|Swords|XGE}', 'College of Swords'],
    ['{@class fighter|phb|Battle Master|Battle Master|phb|2-0}', 'Battle Master'],
    ['{@spell fire shield||fire shield (warm shield only)}', 'fire shield (warm shield only)'],
    ['{@creature commoner||commoners}', 'commoners'],
  ])('shows %s as "%s"', (tag, shown) => {
    expect(text(tag)).toBe(shown);
  });

  it('only moves the display text of tags the renderer draws as references', () => {
    const refTags = new Set([...PLAIN_REF_TAGS, ...Object.keys(LINKED_TYPES)]);
    for (const tag of DISPLAY_ARG.keys()) expect(refTags).toContain(tag);
  });
});

describe('InlineText reference tags link to the Library page that holds them', () => {
  const href = (s: string) => {
    const { container, unmount } = render(
      <MemoryRouter>
        <InlineText text={s} />
      </MemoryRouter>,
    );
    const to = container.querySelector('a')?.getAttribute('href');
    unmount();
    return to;
  };

  it.each([
    ['{@spell Fireball|PHB}', '/library/spell/fireball%7Cphb'],
    ['{@spell fire shield||fire shield (warm shield only)}', '/library/spell/fire%20shield'],
    ['{@optfeature Agonizing Blast|PHB}', '/library/optionalfeature/agonizing%20blast%7Cphb'],
    // A book by its id, whatever the display text: the book's name is
    // "Player's Handbook (2014)", and the chapter and section are dropped.
    ["{@book Player's Handbook|PHB}", '/library/book/phb'],
    ['{@book chapter 5|PHB|4}', '/library/book/phb'],
    ['{@book Making an Attack|phb|9|making an attack}', '/library/book/phb'],
    // An id is not always the source: this book's source is PSK.
    ['{@book Inventing and Manufacturing Devices|PS-K|1}', '/library/book/ps-k'],
    // A subclass by short name, class, class source and source, never by the
    // class name taken for a source.
    [
      '{@subclass Alchemist|Artificer|EFA|EFA}',
      '/library/subclass/alchemist%7Cartificer%7Cefa%7Cefa',
    ],
    // 5etools reads both sources as PHB when they are left empty, the
    // subclass's too, not the class's (`DataUtil.class.unpackUidSubclass`).
    ['{@subclass Berserker|Barbarian}', '/library/subclass/berserker%7Cbarbarian%7Cphb%7Cphb'],
    [
      '{@subclass Artillerist|Artificer|TCE}',
      '/library/subclass/artillerist%7Cartificer%7Ctce%7Cphb',
    ],
    [
      '{@subclass Champion|Fighter||XPHB|the Champion}',
      '/library/subclass/champion%7Cfighter%7Cphb%7Cxphb',
    ],
  ])('links %s to %s', (tag, to) => {
    expect(href(tag)).toBe(to);
  });
});

describe('InlineText roll chips and target size (A11Y-002)', () => {
  /** Whether the text's roll chip is marked as sized by its line. */
  const inlineChip = (text: string) => {
    const { container, unmount } = render(<InlineText text={text} />);
    const inline = container.querySelector('button')?.hasAttribute('data-inline-target');
    unmount();
    return inline;
  };

  it('keeps a chip in a sentence the size of its line', () => {
    expect(inlineChip('Deals {@damage 1d6} fire damage.')).toBe(true);
  });

  it('makes a chip with no words around it, as in a table cell, a full target', () => {
    expect(inlineChip('{@dice 1d6}')).toBe(false);
    expect(inlineChip(' {@dice 1d6} ')).toBe(false);
  });
});

describe('InlineText heal rolls (DS-001)', () => {
  /** The kind the text's first roll chip logs its roll with. */
  const kindRolled = (text: string) => {
    const { container, unmount } = render(
      <MemoryRouter>
        <InlineText text={text} />
      </MemoryRouter>,
    );
    container.querySelector('button')?.click();
    unmount();
    return rollLogStore.getState().rolls[0]?.kind;
  };

  afterEach(() => rollLogStore.getState().clear());

  it('logs dice that hit points are regained by as a heal', () => {
    expect(kindRolled('You regain {@dice 2d4 + 2} hit points when you drink this potion.')).toBe(
      'heal',
    );
    expect(kindRolled('A creature regains hit points equal to {@dice 1d8}.')).toBe('heal');
    expect(kindRolled('The healing increases by {@scaledice 1d8|1-9|1d8} per slot.')).toBe('heal');
  });

  it('leaves other dice alone, even after a sentence about regaining', () => {
    expect(kindRolled('You regain your breath. Roll {@dice 1d6}.')).toBeUndefined();
    expect(
      kindRolled('The wand regains {@dice 1d6 + 1} expended charges daily at dawn.'),
    ).toBeUndefined();
    expect(kindRolled('It regains {@dice 1d4} charges. You regain hit points.')).toBeUndefined();
    expect(kindRolled('Deals {@damage 1d6} fire damage.')).toBe('damage');
    expect(kindRolled('The damage increases by {@scaledamage 8d6|3-9|1d6}.')).toBe('damage');
  });

  /** The kinds every roll chip in the text logs, in order. */
  const kindsRolled = (text: string) => {
    rollLogStore.getState().clear();
    const { container, unmount } = render(
      <MemoryRouter>
        <InlineText text={text} />
      </MemoryRouter>,
    );
    for (const button of container.querySelectorAll('button')) button.click();
    unmount();
    return rollLogStore
      .getState()
      .rolls.map((roll) => roll.kind)
      .reverse();
  };

  it('reads hit points the 2024 books tag as a rules term', () => {
    // Cure Wounds, Healing Word and Aura of Vitality (XPHB), as in the data.
    expect(
      kindRolled(
        'A creature you touch regains a number of {@variantrule Hit Points|XPHB} equal to {@dice 2d8} plus your spellcasting ability modifier.',
      ),
    ).toBe('heal');
    expect(
      kindRolled(
        'A creature of your choice that you can see within range regains {@variantrule Hit Points|XPHB} equal to {@dice 2d4} plus your spellcasting ability modifier.',
      ),
    ).toBe('heal');
    expect(
      kindRolled(
        'When you create the aura and at the start of each of your turns while it persists, you can restore {@dice 2d6} {@variantrule Hit Points|XPHB} to one creature in it.',
      ),
    ).toBe('heal');
    expect(kindRolled('The target regains {@dice 2d6 + 2} {@variantrule Hit Points|XPHB}.')).toBe(
      'heal',
    );
  });

  it('reads "restore" with hit points just after it as a heal', () => {
    // The Healer feat (PHB) and the Moon Sickle (TCE).
    expect(
      kindRolled(
        "As an action, you can spend one use of a {@item healer's kit|phb} to tend to a creature and restore {@dice 1d6 + 4} hit points to it.",
      ),
    ).toBe('heal');
    expect(
      kindRolled(
        'When you cast a spell that restores hit points, you can roll a {@dice d4} and add the number rolled to the amount of hit points restored.',
      ),
    ).toBe('heal');
  });

  it('reads "restore" only ahead of the dice, with hit points close after it', () => {
    expect(kindRolled('Roll {@dice 1d6} to restore that many hit points.')).toBeUndefined();
    expect(
      kindRolled(
        `You restore ${'the shine on a weapon '.repeat(6)}for {@dice 1d6} days, but not its hit points.`,
      ),
    ).toBeUndefined();
    // "restoring" and "restored" are not read (Supreme Healing, PHB).
    expect(
      kindRolled(
        'For example, instead of restoring {@dice 2d6} hit points to a creature, you restore 12.',
      ),
    ).toBeUndefined();
  });

  it('reads a clause through the tagged hit points in it', () => {
    // Lightbringer's Aura (WoW), as in the data.
    expect(
      kindRolled(
        'Whenever you cast a spell or use {@classFeature Lay On Hands|Paladin|XPHB|1|XPHB} to restore {@variantrule Hit Points|XPHB} to a {@status Bloodied|XPHB} creature within your {@classFeature Aura of Protection|Paladin|XPHB|6|XPHB}, the creature regains an extra {@dice 1d6} {@variantrule Hit Points|XPHB}.',
      ),
    ).toBe('heal');
  });

  it('ends a clause at any other tag', () => {
    expect(
      kindRolled(
        'The staff regains {@dice 1d6 + 4} expended charges daily at dawn, and if you hold it with {@item holy water (flask)|phb}, you also lose 5 hit points.',
      ),
    ).toBeUndefined();
    expect(
      kindRolled(
        'If you drink a healing potion while {@condition poisoned}, roll {@dice 1d6}; on a 1 the potion has no effect.',
      ),
    ).toBeUndefined();
    expect(
      kindsRolled(
        'You regain {@b {@dice 2d6}} hit points, and the target loses {@dice 1d6} hit points.',
      ),
    ).toEqual([undefined, undefined]);
  });

  it('ends a clause at a full stop or another roll', () => {
    expect(
      kindsRolled(
        'You regain {@dice 1d4} {@variantrule Hit Points|XPHB}. You regain {@dice 1d4} charges.',
      ),
    ).toEqual(['heal', undefined]);
    expect(
      kindsRolled(
        'You regain {@dice 1d6} hit points and the target takes {@dice 1d6} necrotic damage.',
      ),
    ).toEqual(['heal', undefined]);
    expect(
      kindsRolled(
        'You regain hit points as the target takes {@damage 2d6} necrotic damage and rolls {@dice 1d4} for its next move.',
      ),
    ).toEqual(['damage', undefined]);
    expect(
      kindsRolled(
        'The wand regains {@dice 1d6 + 1} expended charges daily at dawn; if you expend the last charge, roll a {@dice d20}, and on a 1 you lose {@dice 2d6} hit points.',
      ),
    ).toEqual([undefined, undefined, undefined]);
  });

  it('leaves dice for a spell that deals damage or restores hit points plain', () => {
    // Spiritual Focus (VRGR), Enhanced Bond (TCE) and Empowered Channeling
    // (RHW), as in the data.
    expect(
      kindRolled(
        'Starting at 6th level, when you cast a bard spell that deals damage or restores hit points through the Spiritual Focus, roll a {@dice d6}, and you gain a bonus to one damage or healing roll of the spell equal to the number rolled.',
      ),
    ).toBeUndefined();
    expect(
      kindRolled(
        'Whenever you cast a spell that deals fire damage or restores hit points while your wildfire spirit is summoned, roll a {@dice d8}, and you gain a bonus equal to the number rolled to one damage or healing roll of the spell.',
      ),
    ).toBeUndefined();
    expect(
      kindRolled(
        'Once per turn, when you cast a Bard spell with a spell slot that deals damage or restores {@variantrule Hit Points|XPHB}, roll {@dice 1d6}.',
      ),
    ).toBeUndefined();
    // The same said other ways, and twice.
    for (const spell of [
      'deals damage, or restores a number of hit points',
      'damages or restore hit points',
      'deals damage to or restores hit points to a creature',
      'deals damage and restores hit points',
      'deals damage or restores hit points, or a potion that deals damage or restores hit points',
    ]) {
      expect(kindRolled(`When you cast a spell that ${spell}, roll {@dice d4}.`)).toBeUndefined();
    }
  });

  it('still reads a heal word after a spell that deals damage or restores hit points', () => {
    expect(
      kindRolled(
        'Whenever a spell you cast deals damage or restores hit points, you regain {@dice 1d6} hit points.',
      ),
    ).toBe('heal');
    // The die is what is restored, so it is a heal, as on the Play tab.
    expect(
      kindsRolled(
        'It deals {@damage 1d8} radiant damage and restores {@dice 1d8} hit points to you.',
      ),
    ).toEqual(['damage', 'heal']);
    expect(
      kindRolled(
        'If the target is below half its hit points, the spell deals fire damage or restores {@dice 2d6} hit points (your choice).',
      ),
    ).toBe('heal');
  });

  it('leaves dice that grow the damage and the healing both plain', () => {
    // Earthen (WoW), Land's Aid (XPHB), Improved Defender (EFA), Entropic
    // Embrace and Holy Nova upcasts (WoW), Cauterizing Flames (TCE), as in the
    // data: the owner's call, 2026-12-09.
    expect(
      kindsRolled(
        'Both the damage and the healing increase by {@dice 1d10} when you reach character levels 5 ({@dice 2d10}), 11 ({@dice 3d10}), and 17 ({@dice 4d10}).',
      ),
    ).toEqual([undefined, undefined, undefined, undefined]);
    expect(
      kindsRolled(
        'The damage and healing increase by {@dice 1d6} when you reach Druid levels 10 ({@dice 3d6}) and 14 ({@dice 4d6}).',
      ),
    ).toEqual([undefined, undefined, undefined]);
    for (const text of [
      'The extra damage and healing of your Arcane Jolt both increase to {@dice 4d6}.',
      'The extra damage or healing from the Touch of the Void effect increases by {@dice 1d4} for each spell slot level above 1.',
      'The damage and healing each increase by {@dice 1d6} for each spell slot level above 4.',
      'The healing or damage equals {@dice 2d10} + your Wisdom modifier.',
      // Made up: the other order with "the", and the phrase twice.
      'The healing and the damage each increase by {@dice 1d6}.',
      'The damage and healing of the spell, and the damage and healing of its aura, increase by {@dice 1d6}.',
    ]) {
      expect(kindRolled(text)).toBeUndefined();
    }
  });

  it('still reads healing apart from damage, or a regain or restore after both', () => {
    for (const text of [
      'The damage increases by 1, and the healing increases by {@dice 1d6}.',
      'This spell deals no damage and the healing it grants increases by {@dice 1d8} for each slot level above 1st.',
      'Undead take no damage and healing from this spell is {@dice 2d8}.',
      'The damage and healing increase, and you regain {@dice 1d6} hit points.',
      // "healing" is not read, but its length still keeps "damage" too far
      // from "and restores" for that guard.
      'The damage and healing increase, and restores {@variantrule Hit Points|XPHB} equal to {@dice 1d6}.',
    ]) {
      expect(kindRolled(text)).toBe('heal');
    }
  });

  it('takes no heal word from a name a tag shows', () => {
    // Greater Mark of Healing (EFA), as in the data.
    expect(
      kindRolled(
        'When you use the Medical Intuition benefit of your {@feat Mark of Healing|EFA} feat, you can roll {@dice 1d6} instead of {@dice 1d4}.',
      ),
    ).toBeUndefined();
  });
});

describe('upcast chips', () => {
  const titleOf = (text: string) => {
    const { container, unmount } = render(<InlineText text={text} />);
    const title = container.querySelector('button')?.getAttribute('title');
    unmount();
    return title;
  };

  it('says a step comes each slot level', () => {
    expect(titleOf('The damage increases by {@scaledamage 8d6|3-9|1d6} for each slot level.')).toBe(
      'scaling: +1d6 per slot level',
    );
  });

  it('names the slot levels of a step that comes every two', () => {
    expect(
      titleOf('The damage increases by {@scaledamage 3d6|2,4,6,8|1d6} for every two slot levels.'),
    ).toBe('scaling: +1d6 at slot levels 4, 6 and 8');
    expect(titleOf('It increases by {@scaledamage 1d8|3,5,7,9|1d8} for every two.')).toBe(
      'scaling: +1d8 at slot levels 5, 7 and 9',
    );
  });

  it('says dice set outright are the dice at the slots the sentence names', () => {
    expect(
      titleOf(
        'When you cast this spell using a spell slot of 5th or 6th level, the bonus to attack rolls increases to +2 and the extra damage increases to {@scaledamage 1d4|3-9|2d4}.',
      ),
    ).toBe('scaling: 2d4 at slot levels 5 and 6');
    expect(
      titleOf(
        'When you use a spell slot of 7th level or higher, the extra damage increases to {@scaledamage 1d4|3-9|3d4}.',
      ),
    ).toBe('scaling: 3d4 at slot levels 7 to 9');
    expect(titleOf('At higher slots the damage increases to {@scaledamage 1d4|3-9|2d4}.')).toBe(
      'scaling: 2d4 at a higher slot',
    );
    expect(
      titleOf(
        'When you use a spell slot of 9th level or higher, the damage increases to {@scaledamage 1d4|3-9|4d4}.',
      ),
    ).toBe('scaling: 4d4 at slot level 9');
  });

  it('reads the slots from the sentence the chip is in, not an earlier one', () => {
    expect(
      titleOf(
        'With a spell slot of 5th or 6th level, the bonus increases to +2. At higher slots the damage increases to {@scaledamage 1d4|3-9|2d4}.',
      ),
    ).toBe('scaling: 2d4 at a higher slot');
  });

  it('reads the slots its sentence names before an earlier tag in it', () => {
    const { container, unmount } = render(
      <InlineText text="When you use a spell slot of 7th level or higher, the damage increases to {@scaledamage 3d8|3-9|5d8} and the healing increases to {@scaledice 2d8|3-9|4d8}." />,
    );
    const titles = [...container.querySelectorAll('button')].map((b) => b.getAttribute('title'));
    unmount();
    expect(titles).toEqual([
      'scaling: 5d8 at slot levels 7 to 9',
      'scaling: 4d8 at slot levels 7 to 9',
    ]);
  });

  it('reads slots a clause names right after the tag', () => {
    expect(
      titleOf(
        'The damage increases to {@scaledamage 2d8|2-9|3d8} with a 3rd- or 4th-level spell slot.',
      ),
    ).toBe('scaling: 3d8 at slot levels 3 and 4');
  });

  it('labels a tag after "increases to" that says for each slot level as a step', () => {
    expect(
      titleOf('The damage increases to {@scaledamage 2d8|2-9|1d8} for each slot level above 2nd.'),
    ).toBe('scaling: +1d8 per slot level');
  });

  it('says level for a list that grows at one slot level', () => {
    expect(titleOf('It increases by {@scaledamage 1d8|3,5|1d8} at 5th level.')).toBe(
      'scaling: +1d8 at slot level 5',
    );
  });
});
