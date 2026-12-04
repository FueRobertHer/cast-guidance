import { describe, expect, it } from 'vitest';
import { columnFits, columnShift } from './stickyColumn';

describe('columnFits', () => {
  // A 101px header, the 4px under it and the 16px over the screen's foot.
  it('fits when the column and its gaps are no taller than the screen', () => {
    expect(columnFits(599, 720, 101, 16)).toBe(true);
    expect(columnFits(600, 720, 101, 16)).toBe(false);
    expect(columnFits(884, 720, 101, 16)).toBe(false);
  });

  it('counts a header that scrolls away (0px) as no header', () => {
    expect(columnFits(700, 720, 0, 16)).toBe(true);
  });

  it('takes its gaps in rem, as the CSS does: at 200% text they are 8px and 32px', () => {
    expect(columnFits(579, 720, 101, 32)).toBe(true);
    expect(columnFits(580, 720, 101, 32)).toBe(false);
  });
});

describe('columnShift', () => {
  const at = { cellTop: -1000, height: 884, room: 2700 };

  it('turning up from stuck by its foot: its place is where it was, moved down with the page', () => {
    // Stuck at -180 while the page scrolled up 150px: it carries on from -30.
    expect(columnShift({ ...at, from: -180, dy: -150 })).toBe(-30 - at.cellTop);
  });

  it('turning down from stuck by its top: its place moves up with the page', () => {
    expect(columnShift({ ...at, from: 105, dy: 100 })).toBe(5 - at.cellTop);
  });

  it('a jump to a focused control carries the column the whole way', () => {
    // Shift+Tab to the HP card scrolled the page up 1,200px in one go.
    expect(columnShift({ ...at, from: -180, dy: -1200, room: 4000 })).toBe(1020 - at.cellTop);
  });

  it('never above the top of its cell', () => {
    expect(columnShift({ ...at, from: 105, dy: 100, cellTop: 200 })).toBe(0);
  });

  it('never so low that the column reaches past the other one', () => {
    expect(columnShift({ ...at, from: 2000, dy: -500 })).toBe(at.room - at.height);
    // A first column taller than the second never moves off the cell's top.
    expect(columnShift({ ...at, from: -180, dy: -150, room: 800 })).toBe(0);
  });

  it('whole pixels, rounded down, so the column never pokes past the row', () => {
    expect(columnShift({ ...at, from: -180.6, dy: -150 })).toBe(Math.floor(-30.6 - at.cellTop));
  });
});
