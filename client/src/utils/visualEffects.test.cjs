const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Pure logic self-check matching client/src/utils/visualEffects.js
const src = fs.readFileSync(path.join(__dirname, 'visualEffects.js'), 'utf8');

test('visualEffects defines all 3 modes (full, reduced, off) and defaults safely to full', () => {
  assert.match(src, /id:\s*'full'/);
  assert.match(src, /id:\s*'reduced'/);
  assert.match(src, /id:\s*'off'/);
  assert.match(src, /VALID_MODES\.has\(value\)\s*\?\s*value\s*:\s*'full'/);
  assert.match(src, /dataset\.effectsMode\s*=\s*safeMode/);
});
