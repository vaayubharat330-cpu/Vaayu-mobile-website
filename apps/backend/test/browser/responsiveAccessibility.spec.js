const { test, expect } = require('@playwright/test');

// Every public page must fit a small phone, a tablet and a laptop without sideways scrolling, and its
// images, buttons and fields must have names a screen reader can read.
const surfaces = [
  { name: 'customer', path: '/classic' },
  { name: 'merchant', path: '/merchant-classic' },
  { name: 'recipient tracking', path: '/public-track.html' },
  { name: 'admin', path: '/admin.html' },
  { name: 'driver', path: '/driver/classic.html' },
];
const viewports = [
  { name: 'small phone', width: 360, height: 640 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'laptop', width: 1440, height: 900 },
];

for (const surface of surfaces) {
  for (const vp of viewports) {
    test(`${surface.name} fits a ${vp.name} (${vp.width}px) and is readable by a screen reader`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const pageErrors = [];
      page.on('pageerror', e => pageErrors.push(e.message));
      await page.goto(surface.path, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1500);
      const report = await page.evaluate(() => {
        const name = (el) => (el.getAttribute('aria-label') || el.getAttribute('title') || el.innerText || el.value || '').trim()
          || (el.getAttribute('aria-labelledby') ? (document.getElementById(el.getAttribute('aria-labelledby')) || {}).innerText : '')
          || (el.querySelector && el.querySelector('img[alt]:not([alt=""])') ? 'img' : '');
        const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
        const labelled = (el) => {
          if (name(el)) return true;
          if (el.id && document.querySelector(`label[for="${el.id}"]`)) return true;
          if (el.closest('label')) return true;
          return Boolean(el.getAttribute('placeholder'));
        };
        return {
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          imagesWithoutAlt: [...document.images].filter(i => visible(i) && !i.hasAttribute('alt')).map(i => i.src.slice(-60)),
          unnamedButtons: [...document.querySelectorAll('button, a[href], [role=button]')].filter(visible).filter(b => !name(b)).map(b => b.outerHTML.slice(0, 100)),
          unlabelledFields: [...document.querySelectorAll('input:not([type=hidden]), select, textarea')].filter(visible).filter(f => !labelled(f)).map(f => f.outerHTML.slice(0, 100)),
          hasLang: Boolean(document.documentElement.lang),
        };
      });
      expect(pageErrors, 'page errors').toEqual([]);
      expect(report.overflow, 'sideways scroll (px)').toBeLessThanOrEqual(1);
      expect(report.imagesWithoutAlt, 'images without alt').toEqual([]);
      expect(report.unnamedButtons, 'buttons or links without a name').toEqual([]);
      expect(report.unlabelledFields, 'fields without a label').toEqual([]);
      expect(report.hasLang, 'html lang attribute').toBe(true);
    });
  }
}
