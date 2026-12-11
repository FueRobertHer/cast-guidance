// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { mergeHomebrew, normalizeDataset } from '@/data5e/normalize';
import { setRulesBooks } from '@/data5e/rulesVersion';
import { setHomebrewSourceNames } from '@/data5e/sourceNames';
import {
  printingName,
  SourceBadge,
  sourceBadgeLabel,
  sourceChipLabel,
  srdBadgeOf,
} from './SourceBadge';

/** A release whose `LATE` book marks only its background, as the later books do. */
const release = () =>
  normalizeDataset(
    new Map<string, unknown>([
      ['backgrounds.json', { background: [{ name: 'Bg', source: 'LATE', edition: 'one' }] }],
      ['feats.json', { feat: [{ name: 'Plain', source: 'OLD' }] }],
    ]),
  );

afterEach(() => {
  cleanup();
  setRulesBooks(new Set());
  setHomebrewSourceNames(new Map());
});

describe('sourceBadgeLabel', () => {
  it('spells out the edition of a book the data marks, with no book named in code', () => {
    expect(sourceBadgeLabel('LATE')).toBe('LATE');
    setRulesBooks(release().rulesBooks);
    expect(sourceBadgeLabel('LATE')).toBe('LATE (2024 rules)');
    expect(sourceBadgeLabel('OLD')).toBe('OLD');
  });

  it('adds it to the title when the book has one', () => {
    // Which book does not matter here; this one's title carries no year.
    expect(sourceBadgeLabel('XGE')).toBe("Xanathar's Guide to Everything");
    setRulesBooks(new Set(['XGE']));
    expect(sourceBadgeLabel('XGE')).toBe("Xanathar's Guide to Everything (2024 rules)");
  });

  it('adds nothing to a title that already carries a year', () => {
    setRulesBooks(new Set(['XPHB', 'PHB']));
    expect(sourceBadgeLabel('XPHB')).toBe("Player's Handbook (2024)");
    expect(sourceBadgeLabel('PHB')).toBe("Player's Handbook (2014)");
  });

  it('reads homebrew as before, whatever its rows mark', () => {
    const reg = release();
    mergeHomebrew(
      reg,
      new Map([
        [
          'brew',
          {
            feat: [
              { name: 'Own', source: 'MINE', edition: 'one' },
              { name: 'Claim', source: 'OLD', edition: 'one' },
            ],
          },
        ],
      ]),
    );
    setRulesBooks(reg.rulesBooks);
    setHomebrewSourceNames(new Map([['MINE', 'My Table Brew']]));
    expect(sourceBadgeLabel('MINE')).toBe('My Table Brew');
    expect(sourceBadgeLabel('OLD')).toBe('OLD');
  });

  it("keeps a brew's title as written when it shares a code with a marked book", () => {
    // A code the title table does not know yet, so the brew's title is what shows.
    setRulesBooks(release().rulesBooks);
    setHomebrewSourceNames(new Map([['LATE', 'My Table Brew']]));
    expect(sourceBadgeLabel('LATE')).toBe('My Table Brew');
  });

  it('labels a published title even when a brew claims the same code', () => {
    // The published title wins in `sourceName`, so the label is about that book.
    setRulesBooks(new Set(['XGE']));
    setHomebrewSourceNames(new Map([['XGE', 'My Table Brew']]));
    expect(sourceBadgeLabel('XGE')).toBe("Xanathar's Guide to Everything (2024 rules)");
  });
});

describe('SourceBadge', () => {
  it('shows the code and carries the label for hover and for a screen reader', () => {
    setRulesBooks(release().rulesBooks);
    const { container } = render(<SourceBadge source="LATE" />);
    expect(screen.getByTitle('LATE (2024 rules)')).toBeTruthy();
    expect(container.querySelector('.sr-only')?.textContent).toBe('LATE (2024 rules)');
    expect(container.querySelector('[aria-hidden="true"]')?.textContent).toBe('LATE');
  });

  it("shows a homebrew book's short name, its title still on hover and for a screen reader", () => {
    setHomebrewSourceNames(
      new Map([['FCValdasSpireOfSecrets', "Valda's Spire of Secrets"]]),
      new Set(['FCValdasSpireOfSecrets']),
      new Map([['FCValdasSpireOfSecrets', 'VSoS']]),
    );
    const { container } = render(<SourceBadge source="FCValdasSpireOfSecrets" />);
    expect(screen.getByTitle("Valda's Spire of Secrets")).toBeTruthy();
    expect(container.querySelector('.sr-only')?.textContent).toBe("Valda's Spire of Secrets");
    expect(container.querySelector('[aria-hidden="true"]')?.textContent).toBe('VSoS');
    cleanup();
    const quiet = render(<SourceBadge source="FCValdasSpireOfSecrets" titleShownNearby />);
    expect(quiet.container.textContent).toBe('VSoS');
  });
});

describe('sourceChipLabel', () => {
  it('says the short name, then the title', () => {
    expect(sourceChipLabel('XGE')).toBe("XGE, Xanathar's Guide to Everything");
    setHomebrewSourceNames(
      new Map([['FCValda', "Valda's Spire of Secrets"]]),
      new Set(['FCValda']),
      new Map([['FCValda', 'VSoS']]),
    );
    expect(sourceChipLabel('FCValda')).toBe("VSoS, Valda's Spire of Secrets");
  });

  it('says it once when a file gives its book a short name and no title', () => {
    setHomebrewSourceNames(
      new Map([['FCValda', 'VSoS']]),
      new Set(['FCValda']),
      new Map([['FCValda', 'VSoS']]),
    );
    expect(sourceChipLabel('FCValda')).toBe('VSoS');
  });
});

describe('under the free rules, a badge names the SRD', () => {
  it('reads "SRD 5.1" or "SRD 5.2", the document in words for hover and a screen reader', () => {
    const { container } = render(<SourceBadge source="PHB" srd="5.1" />);
    expect(container.querySelector('[aria-hidden="true"]')?.textContent).toBe('SRD 5.1');
    expect(screen.getByTitle('System Reference Document 5.1')).toBeTruthy();
    expect(container.querySelector('.sr-only')?.textContent).toBe('System Reference Document 5.1');
    cleanup();
    const quiet = render(<SourceBadge source="XPHB" srd="5.2" titleShownNearby />);
    expect(quiet.container.textContent).toBe('SRD 5.2');
  });

  it('names a printing by its SRD, or by its book without one', () => {
    expect(printingName('XDMG', '5.2')).toEqual({
      short: 'SRD 5.2',
      title: 'System Reference Document 5.2',
      name: 'System Reference Document 5.2',
      spoken: 'SRD 5.2, System Reference Document 5.2',
    });
    expect(printingName('XGE')).toEqual({
      short: 'XGE',
      title: "Xanathar's Guide to Everything",
      name: "Xanathar's Guide to Everything",
      spoken: "XGE, Xanathar's Guide to Everything",
    });
    // A page spells a book out by its name; the badge's hover adds the rules it is for.
    setRulesBooks(new Set(['XGE']));
    expect(printingName('XGE').name).toBe("Xanathar's Guide to Everything");
    expect(printingName('XGE').title).toBe("Xanathar's Guide to Everything (2024 rules)");
  });

  it('srdBadgeOf: the SRD of an official entry under the free rules, never of homebrew', () => {
    const fireball = { name: 'Fireball', source: 'PHB', srd: true };
    const orb = { name: 'Orb of Dragonkind', source: 'XDMG', srd52: 'Dragon Orb' };
    expect(srdBadgeOf(fireball, true)).toBe('5.1');
    expect(srdBadgeOf(orb, true)).toBe('5.2');
    expect(srdBadgeOf(fireball, false)).toBe(undefined);
    expect(srdBadgeOf({ name: 'Toll the Dead', source: 'XGE' }, true)).toBe(undefined);
    setHomebrewSourceNames(new Map([['MyBrew', 'My Brew']]), new Set(['MyBrew']));
    expect(srdBadgeOf({ name: 'Copied', source: 'MyBrew', srd: true }, true)).toBe(undefined);
  });
});
