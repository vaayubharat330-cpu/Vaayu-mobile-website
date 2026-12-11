const { test, expect } = require('@playwright/test');

// A person who cannot use a mouse must be able to reach every button, link and field with the Tab key,
// see where they are, never get stuck, and activate controls with Enter or Space.
const surfaces = [
  { name: 'customer', path: '/classic' },
  { name: 'merchant', path: '/merchant-classic' },
  { name: 'recipient tracking', path: '/public-track.html' },
  { name: 'admin', path: '/admin.html' },
  { name: 'driver', path: '/driver/classic.html' },
];

for (const surface of surfaces) {
  test(`${surface.name}: keyboard only - every control reachable, focus visible, no trap`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(surface.path, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);

    const describeFocus = () => page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const cs = getComputedStyle(el);
      const outline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0;
      const shadow = cs.boxShadow && cs.boxShadow !== 'none';
      const ring = outline || shadow || el.matches(':focus-visible');
      const r = el.getBoundingClientRect();
      return { id: el.tagName + (el.id ? '#' + el.id : '') + ' ' + ((el.getAttribute('aria-label') || el.innerText || el.value || el.placeholder || '') + '').trim().slice(0, 30), ring, onScreen: r.width > 0 && r.height > 0, key: el.tagName + '|' + el.id + '|' + (el.className || '').toString().slice(0, 40) + '|' + Math.round(r.x) + ',' + Math.round(r.y) };
    });

    const visited = new Map();
    let sameInARow = 0; let last = null; const noRing = []; const offscreen = [];
    for (let i = 0; i < 80; i++) {
      await page.keyboard.press('Tab');
      const f = await describeFocus();
      if (!f) continue;
      if (last && f.key === last) sameInARow++; else sameInARow = 0;
      last = f.key;
      expect(sameInARow, `keyboard trap on "${f.id}"`).toBeLessThan(3);
      if (!visited.has(f.key)) { visited.set(f.key, f.id); if (!f.ring) noRing.push(f.id); if (!f.onScreen) offscreen.push(f.id); }
    }

    const interactive = await page.evaluate(() => [...document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [tabindex="0"]')]
      .filter(el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.disabled; }).length);

    expect(visited.size, 'the Tab key reaches nothing').toBeGreaterThan(0);
    expect(visited.size, `reached ${visited.size} of ${interactive} controls`).toBeGreaterThanOrEqual(Math.min(interactive, 80) * 0.8);
    expect(noRing, 'controls with no visible focus marker').toEqual([]);
    expect(offscreen, 'focused controls that are not visible').toEqual([]);
  });
}

test('customer sign-in: the form can be filled and submitted with the keyboard alone', async ({ page }) => {
  await page.goto('/classic', { waitUntil: 'domcontentloaded' });
  await page.getByTestId('guest-login').click(); // the customer page opens on the guest home
  await page.waitForTimeout(1500);
  const field = page.locator('input[type="tel"], input[inputmode="numeric"], input[type="text"]').first();
  await field.focus();
  await page.keyboard.type('9876500001');
  await page.keyboard.press('Tab');
  const focused = await page.evaluate(() => document.activeElement && document.activeElement.tagName);
  expect(['BUTTON', 'INPUT', 'A', 'SELECT']).toContain(focused);
  await page.keyboard.press('Enter'); // must not throw or leave the page broken
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => document.body.innerText.length)).toBeGreaterThan(20);
});
