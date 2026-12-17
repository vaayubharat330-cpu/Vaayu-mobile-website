const { test, expect } = require('@playwright/test');

// These pages deliberately share one disposable backend while remaining
// independent browser contexts. This is the foundation for cross-role flow
// certification: a defect in one surface must not be hidden by another.
const roles = [
  { role: 'customer', path: '/customer-v2.html', root: '#root', bundle: /^\/assets\/customer-v2-[\w-]+\.js$/ },
  { role: 'driver', path: '/driver/', root: '#app', bundle: /^\/assets\/driver\/index-[\w-]+\.js$/ },
  // Business screens are part of the customer app: signed out, they send you to the one sign-in (#root).
  { role: 'merchant', path: '/merchant-v2.html', root: '#root', bundle: /^\/assets\/merchant-v2-[\w-]+\.js$/ },
  { role: 'admin', path: '/admin.html', root: '#admin-root', bundle: /^\/assets\/admin-[\w-]+\.js$/ },
];

function unexpectedFailures(url) {
  return url.filter(value =>
    !value.includes('favicon') &&
    !value.includes('/assets/fa-') &&
    !value.includes('google-analytics') &&
    !value.includes('fonts.googleapis.com') &&
    !value.includes('fonts.gstatic.com')
  );
}

test('customer, driver, merchant and admin surfaces operate in parallel', async ({ browser, baseURL }) => {
  const contexts = await Promise.all(roles.map(() => browser.newContext()));
  const pages = await Promise.all(contexts.map(context => context.newPage()));

  try {
    const observations = await Promise.all(pages.map(async (page, index) => {
      const role = roles[index];
      const consoleErrors = [];
      const pageErrors = [];
      const failedRequests = [];
      page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
      page.on('pageerror', error => pageErrors.push(error.message));
      page.on('requestfailed', request => failedRequests.push(`${request.method()} ${request.url()}`));

      const response = await page.goto(role.path, { waitUntil: 'domcontentloaded' });
      const root = page.locator(role.root);
      await expect(root, `${role.role} root ${role.root} must be attached`).toBeAttached();
      await expect(root, `${role.role} root ${role.root} must become visible`).toBeVisible();

      let bundlePath = role.bundle;
      if (bundlePath instanceof RegExp) {
        const html = await (await page.request.get(role.path)).text();
        bundlePath = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map(m => m[1]).find(src => role.bundle.test(src)) || '/missing-bundle';
      }
      const bundle = await page.request.get(bundlePath);
      const health = await page.request.get('/api/health');
      await page.waitForTimeout(750);

      return {
        role: role.role,
        status: response?.status() ?? null,
        bundleStatus: bundle.status(),
        healthStatus: health.status(),
        consoleErrors,
        pageErrors,
        failedRequests: unexpectedFailures(failedRequests),
      };
    }));

    for (const observation of observations) {
      expect(observation.status, `${observation.role} document failed`).toBe(200);
      expect(observation.bundleStatus, `${observation.role} bundle failed`).toBe(200);
      expect(observation.healthStatus, `${observation.role} cannot reach backend health`).toBe(200);
      expect(observation.pageErrors, `${observation.role} emitted page errors`).toEqual([]);
      expect(observation.consoleErrors, `${observation.role} emitted console errors`).toEqual([]);
      expect(observation.failedRequests, `${observation.role} emitted failed requests`).toEqual([]);
    }

    expect(observations.map(x => x.role)).toEqual(['customer', 'driver', 'merchant', 'admin']);
    expect(baseURL).toMatch(/^http/);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});
