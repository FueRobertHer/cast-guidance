import { expect, test } from '../support/test.ts';

// Earlier builds kept Quick Roll under `cg.quickRoll`, where no backup and no
// Reset reached it. The app moves it at startup, from `main.tsx`, which no unit
// test loads; `src/lib/quickRoll.test.ts` holds the move's own cases.
test('a Quick Roll turned on by an earlier build is still on, under its current key', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('cg.quickRoll', '1'));
  await page.goto('/settings');
  await expect(page.getByRole('switch', { name: 'Quick roll', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  const stored = await page.evaluate(() => ({
    current: localStorage.getItem('cast-guidance:quick-roll'),
    old: localStorage.getItem('cg.quickRoll'),
  }));
  expect(stored).toEqual({ current: '1', old: null });
});
