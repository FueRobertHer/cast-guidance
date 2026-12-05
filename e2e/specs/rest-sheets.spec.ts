import {
  animationsSettled,
  createBlankCharacter,
  gotoRosterSettled,
  gotoSheetTab,
} from '../support/app.ts';
import { expect, test } from '../support/test.ts';

// A rest's sheet shows the table rules it follows, each opening the rule's
// own sheet over it: two sheets open at once. The keyboard side (Escape, the
// trap, focus back on the chip) is in a11y/keyboard.spec.ts.
test("a tap on a rule's scrim closes the rule alone, and the page takes taps once both go", async ({
  page,
}) => {
  await gotoRosterSettled(page);
  const id = await createBlankCharacter(page);
  await gotoSheetTab(page, id, 'Play');
  const bodyStyle = () => page.evaluate(() => document.body.getAttribute('style') ?? '');
  const before = await bodyStyle();

  await page.getByRole('button', { name: 'Long rest', exact: true }).click();
  const rest = page.getByRole('dialog', { name: 'Long rest', exact: true });
  await expect(rest).toBeVisible();
  await animationsSettled(page);
  await rest.getByRole('button', { name: /^Long rest HP:/ }).click();
  const rule = page.getByRole('dialog', { name: 'HP on a long rest' });
  await expect(rule).toBeVisible();
  await animationsSettled(page);

  // Above both panels: the scrim on top is the rule's.
  const width = page.viewportSize()?.width ?? 0;
  await page.mouse.click(width / 2, 10);
  await expect(rule).toBeHidden();
  await expect(rest).toBeVisible();
  await animationsSettled(page);
  await page.mouse.click(width / 2, 10);
  await expect(rest).toBeHidden();

  // Nothing either sheet put on the page stays behind it.
  await expect.poll(bodyStyle, { message: 'the body as it was' }).toBe(before);
  await page.getByRole('button', { name: 'Short rest', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Short rest', exact: true })).toBeVisible();
});
