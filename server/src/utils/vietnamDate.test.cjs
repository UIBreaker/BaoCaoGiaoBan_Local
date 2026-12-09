const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { test } = require('node:test');

test('04: frontend and backend calendar dates are independent of host timezone', () => {
  const frontend = pathToFileURL(path.resolve('client/src/utils/vietnamDate.js')).href;
  const backend = path.resolve(__dirname, 'vietnamDate.js');
  for (const TZ of ['UTC', 'Asia/Ho_Chi_Minh', 'America/Los_Angeles']) {
    execFileSync(process.execPath, ['--input-type=module', '-e', `
      import assert from 'node:assert/strict';
      import backend from ${JSON.stringify(pathToFileURL(backend).href)};
      import * as browser from ${JSON.stringify(frontend)};
      for (const helpers of [backend, browser]) {
        for (const time of ['00:00:00', '06:30:00', '06:59:59', '07:00:00', '23:59:59']) {
          const now = new Date('2026-12-09T' + time + '+07:00');
          assert.equal(helpers.todayInVietnam(now), '2026-12-09');
          assert.equal(helpers.yesterdayInVietnam(now), '2026-12-08');
        }
        assert.equal(helpers.yesterdayInVietnam(new Date('2027-01-01T06:30:00+07:00')), '2026-12-31');
        assert.equal(helpers.yesterdayInVietnam(new Date('2028-03-01T06:30:00+07:00')), '2028-02-29');
        assert.equal(helpers.shiftDate('2026-12-31', 1), '2027-01-01');
        assert.equal(helpers.shiftDate('2026-03-08', 1), '2026-03-09');
      }
    `], { env: { ...process.env, TZ }, stdio: 'pipe' });
  }
});
