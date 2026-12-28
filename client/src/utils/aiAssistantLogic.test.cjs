const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

async function loadLogic() {
  const fileUrl = pathToFileURL(path.resolve(__dirname, './aiAssistantLogic.js')).href;
  return import(fileUrl);
}

const SAMPLE_DEPARTMENTS = [
  { key: 'noi', code: 'noi.bvbl', name: 'Khoa Nội' },
  { key: 'hscc_tnt', code: 'hscc.bvbl', name: 'Hồi sức cấp cứu – Thận nhân tạo' },
  { key: 'cdha', code: 'cdha.bvbl', name: 'Chẩn đoán hình ảnh' },
  { key: 'san', code: '', name: 'Sản' }
];

test('QUICK_QUESTIONS puts "Tìm tên đăng nhập của khoa" first as featured priority', async () => {
  const { QUICK_QUESTIONS } = await loadLogic();
  assert.ok(QUICK_QUESTIONS.length >= 5);
  assert.equal(QUICK_QUESTIONS[0].id, 'dept_account');
  assert.equal(QUICK_QUESTIONS[0].featured, true);
  assert.match(QUICK_QUESTIONS[0].label.toLowerCase(), /tìm tên đăng nhập của khoa/);
});

test('matchDepartmentFromQuery matches by code, key, and unaccented Vietnamese name', async () => {
  const { matchDepartmentFromQuery } = await loadLogic();
  assert.equal(matchDepartmentFromQuery('tài khoản noi.bvbl', SAMPLE_DEPARTMENTS)?.key, 'noi');
  assert.equal(matchDepartmentFromQuery('cho tôi xin tài khoản khoa nội', SAMPLE_DEPARTMENTS)?.key, 'noi');
  assert.equal(matchDepartmentFromQuery('chan doan hinh anh', SAMPLE_DEPARTMENTS)?.key, 'cdha');
  assert.equal(matchDepartmentFromQuery('hscc_tnt', SAMPLE_DEPARTMENTS)?.key, 'hscc_tnt');
  assert.equal(matchDepartmentFromQuery('xin chào', SAMPLE_DEPARTMENTS), null);
});

test('resolveUserMessage routes visual effects, forgot password, department login, and fallback cleanly', async () => {
  const { resolveUserMessage } = await loadLogic();
  const ctx = { departments: SAMPLE_DEPARTMENTS, currentModeInfo: { label: 'Mở hiệu ứng' } };

  const offRes = resolveUserMessage('tắt hiệu ứng giùm tôi', ctx);
  assert.equal(offRes.nextEffectsMode, 'off');
  assert.equal(offRes.showEffectsPicker, true);

  const forgotRes = resolveUserMessage('tôi bị quên mật khẩu rồi', ctx);
  assert.equal(forgotRes.showForgotAction, true);

  const deptRes = resolveUserMessage('tên đăng nhập khoa nội', ctx);
  assert.equal(deptRes.deptData?.code, 'noi.bvbl');
  assert.match(deptRes.text, /`noi\.bvbl`/);

  const inactiveDeptRes = resolveUserMessage('khoa sản', ctx);
  assert.equal(inactiveDeptRes.deptData?.key, 'san');
  assert.match(inactiveDeptRes.text, /chưa có tài khoản/);

  const fallbackRes = resolveUserMessage('hello abc xyz', ctx);
  assert.equal(fallbackRes.showDeptPicker, true);
});

test('getStreamConfig streams progressively in full/reduced mode and renders instantly in off mode', async () => {
  const { getStreamConfig } = await loadLogic();

  const offCfg = getStreamConfig('Xin chào bác sĩ', 'off');
  assert.equal(offCfg.instant, true);

  const shortCfg = getStreamConfig('Chọn khoa phòng bên dưới nhé.', 'full');
  assert.equal(shortCfg.instant, false);
  assert.ok(shortCfg.thinkingMs >= 200);
  assert.ok(shortCfg.stepSize >= 2);

  const longText = 'Hướng dẫn chi tiết '.repeat(40);
  const longCfg = getStreamConfig(longText, 'full');
  const totalTicks = Math.ceil(Array.from(longText).length / longCfg.stepSize);
  assert.ok(totalTicks * longCfg.intervalMs <= 2200, 'Long replies should finish smoothly within ~2s');
});

test('parseFormattedSegments hides partial markers while streaming and formats bold/code cleanly', async () => {
  const { parseFormattedSegments } = await loadLogic();

  assert.deepEqual(parseFormattedSegments('Xin chào **Khoa Nội** (`noi.bvbl`)', false), [
    { type: 'text', value: 'Xin chào ' },
    { type: 'bold', value: 'Khoa Nội' },
    { type: 'text', value: ' (' },
    { type: 'code', value: 'noi.bvbl' },
    { type: 'text', value: ')' }
  ]);

  assert.deepEqual(parseFormattedSegments('Xin chào **Khoa N', true), [
    { type: 'text', value: 'Xin chào ' },
    { type: 'bold', value: 'Khoa N' }
  ]);

  assert.deepEqual(parseFormattedSegments('Xin chào *', true), [
    { type: 'text', value: 'Xin chào ' }
  ]);

  assert.deepEqual(parseFormattedSegments('Mã: `noi.bv', true), [
    { type: 'text', value: 'Mã: ' },
    { type: 'code', value: 'noi.bv' }
  ]);
});
