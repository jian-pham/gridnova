import { expect, test } from '@playwright/test';
import { box, openContent, watchErrors } from './support';

// The event calendar (createCalendar) in a real browser: the layout the unit tests cannot see.
// tests/a11y.spec.ts audits its stories.

const TITLE = 'Event/Event calendar';

for (const view of ['week', 'day']) {
  test(`the ${view} view shows its day names and the all-day row in full`, async ({ page }) => {
    const errors = watchErrors(page);
    const cal = await openContent(page, { id: `event-event-calendar--${view}`, title: TITLE });
    // both rows were squashed to half a line by the time grid under them
    for (const row of ['.gn-ec-tg-head', '.gn-ec-allday']) {
      const cut = await cal
        .locator(row)
        .evaluate((el) => el.scrollHeight - el.getBoundingClientRect().height);
      expect(cut, `${row} cuts its content`).toBeLessThanOrEqual(1);
    }
    const head = await box(cal.locator('.gn-ec-colhead').first());
    const allDay = await box(cal.locator('.gn-ec-allday'));
    const times = await box(cal.locator('.gn-ec-scroll'));
    expect(head.height).toBeGreaterThanOrEqual(24);
    expect(allDay.y).toBeGreaterThanOrEqual(head.y + head.height - 1);
    expect(times.y).toBeGreaterThanOrEqual(allDay.y + allDay.height - 1);
    expect(errors).toEqual([]);
  });
}

test('the week view opens at scrollToHour, and keeps the place it is scrolled to', async ({
  page,
}) => {
  // Storybook moves the story's element once the calendar is made, which resets its scroll
  const cal = await openContent(page, { id: 'event-event-calendar--week', title: TITLE });
  const times = cal.locator('.gn-ec-scroll');
  const top = () => times.evaluate((el) => el.scrollTop);
  // 8:00, in half hours of 24px
  await expect.poll(top).toBe(8 * 2 * 24);
  await times.evaluate((el) => (el.scrollTop = 100));
  // a new size does not scroll it back
  await page.setViewportSize({ width: 900, height: 600 });
  await page.waitForTimeout(200);
  expect(await top()).toBe(100);
});
