'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// The speed-filter bypass must be gated on server configuration, never on the request alone.
test('bypassSpeedFilter is only honoured on non-production servers with test endpoints enabled', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'services', 'driverLocationService.js'), 'utf8');
  assert.match(src, /speedFilterBypassAllowed = Boolean\(telemetryData\.bypassSpeedFilter\) && process\.env\.NODE_ENV !== 'production' && process\.env\.ENABLE_TEST_ENDPOINTS === 'true'/);
  assert.doesNotMatch(src, /if \(!telemetryData\.bypassSpeedFilter/);
});
