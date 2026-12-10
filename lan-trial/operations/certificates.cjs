const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { X509Certificate, createHash } = require('node:crypto');
const QRCode = require('qrcode');

const port = 3020;
const reportUrl = 'https://giaoban-ttytbinhlong.local/';

function certificateUrl(ip) {
  assert(net.isIPv4(ip) && /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(ip), 'Certificate downloads require a private LAN IPv4 address.');
  return `http://${ip}:${port}/`;
}

async function createCertificateServer(ip, caBytes, profileBytes) {
  const url = certificateUrl(ip);
  const certificate = new X509Certificate(caBytes);
  assert(certificate.ca && certificate.subject === certificate.issuer && certificate.verify(certificate.publicKey) &&
    Date.parse(certificate.validFrom) <= Date.now() && Date.parse(certificate.validTo) > Date.now(), 'Invalid public LAN CA.');
  const raw = certificate.raw;
  const fingerprint = createHash('sha256').update(raw).digest('hex').toUpperCase();
  const profile = profileBytes.toString('utf8');
  const payloads = [...profile.matchAll(/<data>\s*([A-Za-z0-9+/=\s]+)\s*<\/data>/g)];
  assert(payloads.length === 1 && Buffer.from(payloads[0][1], 'base64').equals(raw) &&
    profile.includes('<string>com.apple.security.root</string>'), 'iPhone profile does not match the LAN CA.');
  const qr = await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 4 });
  const html = `<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Cài chứng chỉ Giao ban Bình Long</title><style>
*{box-sizing:border-box}body{margin:0;background:#f3f7fc;color:#102c52;font:16px/1.65 system-ui,sans-serif}
main{max-width:960px;margin:40px auto;padding:24px}header{padding:28px;border-radius:22px;background:#102c52;color:white}h1{font-size:28px;line-height:1.3;margin:10px 0}h2{font-size:21px;margin-top:0}
.label{font-size:13px;letter-spacing:.08em;color:#a5ddff}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;margin:20px 0}section,.note{padding:24px;background:white;border:1px solid #dce6f3;border-radius:18px}
a.button{display:block;background:#245cf0;color:white;text-align:center;text-decoration:none;font-weight:700;padding:13px;border-radius:12px}a.win{background:#0f5cc0}a.apple{background:#087c69}ol{padding-left:22px}li{margin:10px 0}code{overflow-wrap:anywhere;font-size:12px}.qr{display:block;width:240px;max-width:100%;margin:10px auto}.note p{margin:8px 0}footer{text-align:center;margin:24px 0}
@media(max-width:780px){main{margin:0;padding:16px}.grid{grid-template-columns:1fr}h1{font-size:25px}}</style>
<main><header><div class="label">TRUNG TÂM Y TẾ KHU VỰC BÌNH LONG</div><h1>Cài chứng chỉ Giao ban</h1><p>Chọn thiết bị của bạn. Tệp được tải trực tiếp từ máy chủ trong mạng cơ quan.</p></header>
<div class="grid"><section><h2>Windows</h2><a class="button win" href="/giao-ban-lan-ca.cer" download>Tải chứng chỉ Windows</a>
<ol><li>Tải tệp <b>giao-ban-lan-ca.cer</b> và bấm đúp để mở (hoặc mở trang Giao ban và bấm nút <b>Cài chứng chỉ bảo mật (CA)</b> ở góc trên trái để cài tự động 1 chạm).</li><li>Bấm <b>Install Certificate</b> → <b>Current User</b> → <b>Next</b>.</li><li>Chọn <b>Place all certificates in the following store</b> → <b>Browse</b> → <b>Trusted Root Certification Authorities</b> → <b>OK</b> → <b>Finish</b> → <b>Yes</b>.</li><li>Đóng hẳn Chrome/Edge rồi mở lại Giao ban.</li></ol></section>
<section><h2>Android</h2><a class="button" href="/giao-ban-lan-ca.cer" download>Tải chứng chỉ Android</a>
<ol><li>Lưu tệp <b>giao-ban-lan-ca.cer</b> vào điện thoại.</li><li>Trong Cài đặt, tìm <b>Cài đặt chứng chỉ → Chứng chỉ CA</b>. Tên mục có thể khác theo hãng.</li><li>Nhập mã khóa màn hình, chọn tệp vừa tải và xác nhận cài CA của cơ quan.</li><li>Đóng rồi mở lại Chrome và vào Giao ban.</li></ol></section>
<section><h2>iPhone / iPad</h2><a class="button apple" href="/giao-ban-lan.mobileconfig">Tải hồ sơ iPhone</a>
<ol><li>Mở trang này bằng <b>Safari</b>, bấm tải hồ sơ và chọn Cho phép.</li><li>Vào <b>Cài đặt → Hồ sơ đã tải về → Cài đặt</b>, nhập mật mã iPhone.</li><li>Vào <b>Cài đặt → Cài đặt chung → Giới thiệu → Cài đặt tin cậy chứng nhận</b>.</li><li>Bật <b>tin cậy hoàn toàn</b> cho Giao Ban LAN CA, rồi mở Giao ban bằng Safari.</li></ol></section></div>
<div class="note"><h2>Đối chiếu với màn hình máy chủ</h2><p>Trang HTTP này chỉ cấp chứng chỉ công khai, không dùng để đăng nhập hoặc nhập báo cáo. Chỉ cài CA do IT cơ quan xác nhận. Đối chiếu mã dưới đây với mục [2] trên máy chủ.</p><code>SHA-256: ${fingerprint}</code><p>CA có hiệu lực đến ${new Date(certificate.validTo).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}.</p><img class="qr" src="/qr.svg" alt="Mã QR mở trang cài chứng chỉ"><p>Điện thoại cần kết nối cùng LAN. Cài CA một lần; khi thay máy chủ hoặc CA, lấy lại chứng chỉ từ IT.</p></div>
<footer><a class="button" href="${reportUrl}">Đã cài xong — mở Giao ban</a></footer></main></html>`;
  const routes = new Map([
    ['/', { type: 'text/html; charset=utf-8', body: Buffer.from(html) }],
    ['/qr.svg', { type: 'image/svg+xml', body: Buffer.from(qr) }],
    ['/giao-ban-lan-ca.cer', { type: 'application/pkix-cert', body: raw, filename: 'giao-ban-lan-ca.cer' }],
    ['/giao-ban-lan.mobileconfig', { type: 'application/x-apple-aspen-config', body: Buffer.from(profile), filename: 'giao-ban-lan.mobileconfig' }],
  ]);
  return http.createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    if (req.headers.host !== new URL(url).host || (req.headers.origin && req.headers.origin !== new URL(url).origin)) {
      res.writeHead(403).end(); return;
    }
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405, { Allow: 'GET, HEAD' }).end(); return; }
    // QR scanners and messaging apps can append tracking parameters.
    const route = routes.get(req.url.split('?', 1)[0]);
    if (!route) { res.writeHead(404).end(); return; }
    res.setHeader('Content-Type', route.type);
    res.setHeader('Content-Length', route.body.length);
    if (route.filename) res.setHeader('Content-Disposition', `attachment; filename="${route.filename}"`);
    res.writeHead(200).end(req.method === 'HEAD' ? undefined : route.body);
  });
}

async function printCertificateQr(ip, json = false) {
  const url = certificateUrl(ip);
  const expected = new X509Certificate(fs.readFileSync(path.join(__dirname, '..', 'giao-ban-lan-ca.cer'))).raw;
  await new Promise((resolve, reject) => {
    const request = http.get(url + 'giao-ban-lan-ca.cer', { agent: false, timeout: 4000 }, response => {
      const chunks = []; let bytes = 0;
      response.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > 16384) { response.destroy(new Error('Certificate response too large.')); return; }
        chunks.push(chunk);
      });
      response.on('end', () => {
        if (response.statusCode !== 200 || !Buffer.concat(chunks).equals(expected)) reject(new Error('Certificate download does not match this server CA.'));
        else resolve();
      });
      response.on('error', reject);
    });
    request.on('timeout', () => request.destroy(new Error('Certificate download timeout.')));
    request.on('error', reject);
  });
  const { modules } = QRCode.create(url, { errorCorrectionLevel: 'M' });
  const black = (x, y) => x >= 0 && y >= 0 && x < modules.size && y < modules.size && modules.data[y * modules.size + x];
  const rows = [];
  // Four white modules around the code keep it readable on dark terminals.
  for (let y = -4; y < modules.size + 4; y += 2) {
    let line = '';
    for (let x = -4; x < modules.size + 4; x++) {
      line += black(x, y) ? (black(x, y + 1) ? '█' : '▀') : (black(x, y + 1) ? '▄' : ' ');
    }
    rows.push(line);
  }
  const fingerprint = createHash('sha256').update(expected).digest('hex').toUpperCase();
  if (json) { console.log(JSON.stringify({ url, fingerprint, rows })); return; }
  console.log('\n  QUET QR DE CAI CHUNG CHI DIEN THOAI\n');
  for (const line of rows) console.log('\x1b[30;47m' + line + '\x1b[0m');
  console.log('Link: ' + url);
  console.log('SHA-256 CA: ' + fingerprint);
}

if (require.main === module) {
  printCertificateQr(process.argv[2], process.argv[3] === '--json').catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { port, certificateUrl, createCertificateServer };
