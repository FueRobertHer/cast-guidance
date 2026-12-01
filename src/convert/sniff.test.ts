import { describe, expect, it } from 'vitest';
import { looksLikeJsonObject, looksLikeXml } from './sniff';

describe('format tests on a file start', () => {
  const BOM = '﻿';

  it('take XML by its first mark, after a BOM, space, a declaration or a comment', () => {
    for (const xml of [
      '<compendium/>',
      `${BOM}<compendium/>`,
      ' \r\n\t<compendium/>',
      '<?xml version="1.0"?><compendium/>',
      '<!-- made by hand --><compendium/>',
      '<!DOCTYPE html><html></html>',
      '<elements/>',
    ]) {
      expect(looksLikeXml(xml)).toBe(true);
      expect(looksLikeJsonObject(xml)).toBe(false);
    }
  });

  it('take homebrew JSON as one object, after a BOM or space', () => {
    for (const json of ['{}', `${BOM}{"_meta":{}}`, '\n  {"spell":[]}', ' {']) {
      expect(looksLikeJsonObject(json)).toBe(true);
      expect(looksLikeXml(json)).toBe(false);
    }
  });

  it('take neither for other text, nothing, or space alone', () => {
    for (const text of ['', ' \t\r\n', BOM, '[1, 2]', '"x"', '42', 'notes <compendium/> {}']) {
      expect(looksLikeXml(text)).toBe(false);
      expect(looksLikeJsonObject(text)).toBe(false);
    }
  });

  it('look only as far as the first mark, however much space leads it', () => {
    const lead = ' '.repeat(200_000);
    expect(looksLikeXml(`${lead}<compendium/>`)).toBe(true);
    expect(looksLikeJsonObject(`${lead}{}`)).toBe(true);
  });
});
