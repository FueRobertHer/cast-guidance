import { describe, expect, it } from 'vitest';
import { headingSticks } from './PlaySection';

describe('headingSticks', () => {
  it('sticks a heading no taller than a third of the screen under the header', () => {
    // A 375 by 740 phone: a 101px header leaves 639px, a third of it 213px.
    expect(headingSticks(44, 740, 101)).toBe(true);
    expect(headingSticks(213, 740, 101)).toBe(true);
    expect(headingSticks(214, 740, 101)).toBe(false);
  });

  it("leaves Spellcasting's wrapped heading in the flow at 320 by 640 with text at 200%", () => {
    // Measured: a 297px header, the other headings 88px, Spellcasting's 200px.
    expect(headingSticks(88, 640, 297)).toBe(true);
    expect(headingSticks(200, 640, 297)).toBe(false);
  });

  it('counts a header that scrolls away (0px) as no header', () => {
    // A phone on its side: 375px high, the header static.
    expect(headingSticks(44, 375, 0)).toBe(true);
    expect(headingSticks(126, 375, 0)).toBe(false);
  });
});
