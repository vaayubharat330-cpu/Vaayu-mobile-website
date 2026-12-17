const { test, expect } = require('@playwright/test');

const surfaces = [
  { name: 'customer', path: '/customer-v2.html', root: '#root', script: /^\/assets\/customer-v2-[\w-]+\.js$/ },
  // Business screens are part of the customer app: signed out, they send you to the one sign-in (#root).
  { name: 'merchant', path: '/merchant-v2.html', root: '#root', script: /^\/assets\/merchant-v2-[\w-]+\.js$/ },
  { name: 'recipient tracking', path: '/public-track.html', root: '#public-track-root', script: /^\/assets\/public-track-[\w-]+\.js$/ },
  { name: 'admin', path: '/admin.html', root: '#admin-root', script: /^\/assets\/admin-[\w-]+\.js$/ },
  { name: 'driver', path: '/driver/', root: '#app', script: '/driver/core.js' },
  { name: 'OTP console', path: '/otp-console.html', root: null, script: /^\/assets\/otp-console-[\w-]+\.js$/ },
];

// The website is built by Vite, so bundle names carry a hash. Find the real script path in the page.
async function bundleUrl(request, surface, baseURL) {
  const html = await (await request.get(surface.path)).text();
  const sources = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map(m => new URL(m[1], new URL(surface.path, baseURL)).pathname);
  return sources.find(src => (surface.script instanceof RegExp ? surface.script.test(src) : src === surface.script)) || null;
}

const EXPECTED_UNAUTHENTICATED_DRIVER_ERROR = 'Failed to load resource: the server responded with a status of 401 (Unauthorized)';

async function captureBrowserHealth(page) {
  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];

  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('requestfailed', request => {
    failedRequests.push(`${request.method()} ${request.url()} :: ${request.failure()?.errorText || 'unknown'}`);
  });

  return { consoleErrors, pageErrors, failedRequests };
}

function unexpectedConsoleErrors(surface, consoleErrors) {
  return consoleErrors.filter(message =>
    !(surface.name === 'driver' && message === EXPECTED_UNAUTHENTICATED_DRIVER_ERROR)
  );
}

for (const surface of surfaces) {
  test(`${surface.name} surface boots without application errors`, async ({ page, baseURL }) => {
    const health = await captureBrowserHealth(page);
    const response = await page.goto(surface.path, { waitUntil: 'domcontentloaded' });

    expect(response, `${surface.name} did not return an HTTP response`).not.toBeNull();
    expect(response.status(), `${surface.name} returned an unexpected HTTP status`).toBe(200);

    await expect(page).toHaveTitle(/VAAYU/i);

    if (surface.root) {
      await expect(page.locator(surface.root)).toBeAttached();
    }

    const scriptUrl = await bundleUrl(page.request, surface, baseURL);
    expect(scriptUrl, `${surface.name} page does not reference its bundle ${surface.script}`).not.toBeNull();
    const scriptResponse = await page.request.get(scriptUrl);
    expect(scriptResponse.status(), `${surface.name} bundle ${scriptUrl} is unavailable`).toBe(200);

    // The driver website has its own stylesheet (/driver/driver.css) and does not use Tailwind.
    // The other pages load one compiled stylesheet from /assets/.
    const stylesheets = surface.name === 'driver' ? 1 : await page.locator('link[rel="stylesheet"][href^="/assets/"]').count();
    expect(stylesheets, `${surface.name} should expose its compiled stylesheet`).toBeGreaterThan(0);

    await page.waitForTimeout(750);

    expect(health.pageErrors, `${surface.name} emitted uncaught page errors`).toEqual([]);
    expect(unexpectedConsoleErrors(surface, health.consoleErrors), `${surface.name} emitted unexpected console errors`).toEqual([]);

    const unexpectedFailures = health.failedRequests.filter(url =>
      !url.includes('favicon') &&
      !url.includes('google-analytics') &&
      !url.includes('fonts.googleapis.com') &&
      !url.includes('fonts.gstatic.com')
    );
    expect(unexpectedFailures, `${surface.name} has failed browser requests`).toEqual([]);
  });
}

test('customer portal uses compiled Tailwind instead of the Tailwind CDN', async ({ page }) => {
  await page.goto('/customer-v2.html', { waitUntil: 'domcontentloaded' });

  const cssHref = await page.locator('link[rel="stylesheet"][href^="/assets/"]').first().getAttribute('href');
  expect(cssHref).toMatch(/^\/assets\/.+\.css$/);

  const cdnTailwindScripts = await page.locator('script[src*="cdn.tailwindcss.com"]').count();
  expect(cdnTailwindScripts).toBe(0);

  const bodyBackground = await page.locator('body').evaluate(element => getComputedStyle(element).backgroundColor);
  expect(bodyBackground).not.toBe('rgba(0, 0, 0, 0)');
});

test('all core portal documents expose their expected local bundles', async ({ request, baseURL }) => {
  for (const surface of surfaces) {
    const documentResponse = await request.get(surface.path);
    expect(documentResponse.status(), `${surface.name} document is unavailable`).toBe(200);

    const html = await documentResponse.text();
    expect(await bundleUrl(request, surface, baseURL), `${surface.name} document should reference ${surface.script}`).not.toBeNull();

    if (surface.name === 'driver') {
      expect(html).toContain('/driver/driver.css');
    } else if (surface.name !== 'OTP console') {
      expect(html).toMatch(/href="\/assets\/[^"]+\.css"/);
    }
  }
});