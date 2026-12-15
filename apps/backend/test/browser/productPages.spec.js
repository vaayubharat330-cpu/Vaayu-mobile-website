// Product pages shown before sign-in: they open, say what Vaayu offers, link to the right places,
// fit a small phone, and have no script errors. Screenshots go to scratch/claude_transfer/pages when SHOTS=1.
const { test, expect } = require('@playwright/test');
const path = require('path');
const shots = process.env.SHOTS ? path.resolve(__dirname, '../../../../scratch/claude_transfer/pages') : null;

const pages = [
  { url: '/for-business', h1: /Deliveries for your business/, cta: '/business', name: 'business' },
  { url: '/drive', h1: /Drive with Vaayu/, cta: '/register', name: 'drive' },
];

for (const p of pages) {
  test(`product page ${p.url}: content, links, small phone`, async ({ page, request }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto(p.url);
    await expect(page.locator('h1')).toContainText(p.h1);
    // Nothing sideways on a small phone.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    // Main call to action points to the right place, and so do the three top links.
    await expect(page.locator(`main a.btn[href="${p.cta}"]`).first()).toBeVisible();
    for (const href of ['/', '/for-business', '/drive']) await expect(page.locator(`header a[href="${href}"]`).first()).toBeVisible();
    // Every internal link on the page answers.
    const hrefs = await page.$$eval('a[href^="/"]', (as) => [...new Set(as.map((a) => a.getAttribute('href')))]);
    for (const h of hrefs) { const r = await request.get(h); expect(r.status(), h).toBeLessThan(400); }
    // Things not built yet are labelled as such, never sold as live.
    if (p.name === 'business') { await expect(page.getByText('Coming soon').first()).toBeVisible(); }
    if (shots) { await page.screenshot({ path: path.join(shots, p.name + '-phone.png'), fullPage: true }); await page.setViewportSize({ width: 1280, height: 800 }); await page.goto(p.url); await page.screenshot({ path: path.join(shots, p.name + '-desktop.png'), fullPage: true }); }
    expect(errors).toEqual([]);
  });
}
