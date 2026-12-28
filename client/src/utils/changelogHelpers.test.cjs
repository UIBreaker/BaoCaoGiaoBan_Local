const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

async function loadHelpers() {
  const fileUrl = pathToFileURL(path.resolve(__dirname, './changelogHelpers.js')).href;
  return import(fileUrl);
}

test('bumpSemver increments patch, minor, major and handles prefixes/fallbacks', async () => {
  const { bumpSemver, stripVersionPrefix } = await loadHelpers();

  assert.equal(stripVersionPrefix('  v2.1.3 '), '2.1.3');
  assert.equal(bumpSemver('2.0.0', 'patch'), '2.0.1');
  assert.equal(bumpSemver('v2.0.5', 'minor'), '2.1.0');
  assert.equal(bumpSemver('2.3.4', 'major'), '3.0.0');
  assert.equal(bumpSemver('2.4', 'patch'), '2.4.1');
  assert.equal(bumpSemver('invalid', 'patch'), '1.0.1');
  assert.equal(bumpSemver('', 'major'), '2.0.0');
});

test('sanitizeChangelogPayload validates inputs and strips blank items', async () => {
  const { sanitizeChangelogPayload } = await loadHelpers();

  const missingVersion = sanitizeChangelogPayload({
    version: '   ',
    title: 'Test',
    sections: []
  });
  assert.equal(missingVersion.valid, false);

  const missingItems = sanitizeChangelogPayload({
    version: '2.0.1',
    title: 'Patch',
    sections: [{ title: 'Fix', items: ['   ', ''] }]
  });
  assert.equal(missingItems.valid, false);

  const valid = sanitizeChangelogPayload({
    version: ' v2.1.0 ',
    title: '  Bản cập nhật mới  ',
    releaseDate: 'Tháng 12/2026',
    author: 'Admin',
    isMajor: true,
    summary: '  Tóm tắt  ',
    sections: [
      {
        iconName: 'FaBug',
        iconColor: '#DC2626',
        title: '  Sửa lỗi  ',
        badge: ' Bản vá ',
        items: ['  Mục 1  ', '   ', 'Mục 2']
      }
    ]
  });

  assert.equal(valid.valid, true);
  assert.equal(valid.payload.version, '2.1.0');
  assert.equal(valid.payload.title, 'Bản cập nhật mới');
  assert.equal(valid.payload.summary, 'Tóm tắt');
  assert.deepEqual(valid.payload.sections[0].items, ['Mục 1', 'Mục 2']);
  assert.equal(valid.payload.sections[0].bg, '#FEF2F2');
});

test('filterHistoryList filters by type and keyword cleanly', async () => {
  const { filterHistoryList } = await loadHelpers();
  const sample = [
    { id: 3, version: '2.1.0', title: 'Nâng cấp AI', author: 'Nam', release_date: 'Tháng 12/2026', is_major: true },
    { id: 2, version: '2.0.1', title: 'Sửa lỗi PDF', author: 'Lan', release_date: 'Tháng 11/2026', is_major: false },
    { id: 1, version: '2.0.0', title: 'Ra mắt v2', author: 'Nam', release_date: 'Tháng 08/2026', is_major: true }
  ];

  assert.equal(filterHistoryList(sample, { typeFilter: 'major' }).length, 2);
  assert.equal(filterHistoryList(sample, { typeFilter: 'patch' }).length, 1);
  assert.equal(filterHistoryList(sample, { query: 'v2.0.1' }).length, 1);
  assert.equal(filterHistoryList(sample, { query: 'pdf', typeFilter: 'patch' })[0].id, 2);
  assert.equal(filterHistoryList(sample, { query: 'pdf', typeFilter: 'major' }).length, 0);
});

test('project version stays synced between root package.json and client/package.json', () => {
  const rootPkg = require('../../../package.json');
  const clientPkg = require('../../package.json');
  assert.ok(rootPkg.version, 'root package.json must define version');
  assert.equal(clientPkg.version, rootPkg.version);
});
