// Synthetic public CA for tests only. No private key or hospital certificate.
const ca = Buffer.from('MIIC8TCCAdmgAwIBAgIIFXZO4SGEZfswDQYJKoZIhvcNAQELBQAwLjEsMCoGA1UEAxMjU3ludGhldGljIGNlcnRpZmljYXRlIGRvd25sb2FkIHRlc3QwHhcNMjAwMTAxMDAwMDAwWhcNNDAwMTAxMDAwMDAwWjAuMSwwKgYDVQQDEyNTeW50aGV0aWMgY2VydGlmaWNhdGUgZG93bmxvYWQgdGVzdDCCASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBAK+Ep2sHJweDrk1VCzB/q2eYvuU6Qh+FCDxmr6CqKagKC6VeLndxzLWFeA/3xxOaWcsj4GzQ/rR3tkFc1M1YX6EEcISLOirYfnjvk50LZ81SVgWsjmGPJJo1KjAN903EDBC7CNwB3c4PjSgaDe6jkMPuL+D1MFL4vKtw4gD8010+QmRMmMAUCbrMthD3AJ3HrmHDW5UipJdttkA56OfRxkqbz/uG5m7vMU/sU+oNaKtkSYW1LcAvyXT3xu81Py3kP+KALZgU4G6WiKuNrmKJYS0ImrxJ3vGyxetQ3wLQ203cR2mz0U8FswDsIXvHTCVwK/sR194RTdLfjmP7tau23X0CAwEAAaMTMBEwDwYDVR0TAQH/BAUwAwEB/zANBgkqhkiG9w0BAQsFAAOCAQEALhqcU3nQLb4nEQsSOsonCUjRmCbd/b2tj+uFXy78uOuElOtUlxNIyaCMREhvhOuW4N3cJwR/5JndYn77OEuUXJe6Jf3Ro4xg/nHjrSaFtVH83CoRtzNgJVsZA8T3J3GbFeOf7p139RCp21NsVOMRbsui6WFccmMnt8IalPS+7lfmj8CMshK6ppZO9VdA1BL+gqzM8BjtO5L0Dz11ShACV020DupIvojr+TBy4UVb8IRNiR3Hn4U1lYoaih7L8HgH8y3uToIfJD10uX9K7+zsLB47bn67PKCFTMGS8lNbV76q19JzleozLueseUufNb8YTmuik0ifjgyT8BVvzl8MaQ==', 'base64');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { test } = require('node:test');
const { createCertificateServer, certificateUrl } = require('./certificates.cjs');
const ip = '192.168.254.240';
const authority = ip + ':3020';
const profile = Buffer.from('<plist><dict><key>PayloadType</key><string>com.apple.security.root</string><key>PayloadContent</key><data>' + ca.toString('base64') + '</data></dict></plist>');

function request(server, route, headers = {}, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port: server.address().port, path: route, method,
      headers: { Host: authority, ...headers } }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end();
  });
}

test('LAN certificate server exposes only matching public CA, profile, instructions and QR', async () => {
  const server = await createCertificateServer(ip, ca, profile);
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try {
    const page = await request(server, '/');
    assert.equal(page.status, 200);
    assert(page.body.toString().includes('Tải chứng chỉ Windows'));
    assert(page.body.toString().includes('Tải chứng chỉ Android'));
    assert(page.body.toString().includes('Tải hồ sơ iPhone'));
    assert(page.body.toString().includes('tin cậy hoàn toàn'));
    assert.equal(page.headers['cache-control'], 'no-store');
    assert.equal(page.headers['set-cookie'], undefined);
    assert(page.headers['content-security-policy'].includes("form-action 'none'"));
    const android = await request(server, '/giao-ban-lan-ca.cer');
    assert.equal(android.status, 200); assert.deepEqual(android.body, ca);
    assert.equal(android.headers['content-type'], 'application/pkix-cert');
    assert(android.headers['content-disposition'].includes('attachment'));
    const iphone = await request(server, '/giao-ban-lan.mobileconfig');
    assert.equal(iphone.status, 200); assert.deepEqual(iphone.body, profile);
    assert.equal(iphone.headers['content-type'], 'application/x-apple-aspen-config');
    const qr = await request(server, '/qr.svg');
    assert.equal(qr.status, 200); assert(qr.body.toString().startsWith('<svg'));
    assert.equal((await request(server, '/', {}, 'HEAD')).body.length, 0);
    for (const route of ['/api/reports', '/.lan-trial/config.json', '/server.pfx', '/../server.pfx',
      '/%2e%2e/office-tls/server.pfx', '/Cai%20chung%20chi%20Giao%20ban.cmd']) {
      assert.equal((await request(server, route)).status, 404, route);
    }
    assert.equal((await request(server, '/', {}, 'POST')).status, 405);
    assert.equal((await request(server, '/', { Host: 'untrusted.example' })).status, 403);
    assert.equal((await request(server, '/', { Origin: 'https://untrusted.example' })).status, 403);
    assert.equal((await request(server, '/', { Origin: certificateUrl(ip).slice(0, -1) })).status, 200);
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});

test('Zalo tracking parameters preserve the page, QR and exact public downloads', async () => {
  const server = await createCertificateServer(ip, ca, profile);
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try {
    const tracking = '?zarsrc=1303&utm_source=zalo&utm_medium=zalo&utm_campaign=zalo';
    for (const route of ['/', '/qr.svg', '/giao-ban-lan-ca.cer', '/giao-ban-lan.mobileconfig']) {
      const original = await request(server, route);
      for (const query of [tracking, '?file=../../office-tls/server.pfx']) {
        const decorated = await request(server, route + query);
        assert.equal(decorated.status, 200, route + query);
        assert.equal(decorated.headers['content-type'], original.headers['content-type']);
        assert.deepEqual(decorated.body, original.body);
      }
    }
    assert.equal((await request(server, '/server.pfx' + tracking)).status, 404);
    assert.equal((await request(server, '/.lan-trial/config.json' + tracking)).status, 404);
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});

test('refuses public bind addresses, invalid CA and mismatching iPhone payload', async () => {
  for (const address of ['0.0.0.0', '127.0.0.1', '8.8.8.8', 'example.com']) assert.throws(() => certificateUrl(address));
  await assert.rejects(createCertificateServer(ip, Buffer.from('not a certificate'), profile));
  await assert.rejects(createCertificateServer(ip, ca, Buffer.from(profile.toString().replace(ca.toString('base64'), 'AAAA'))));
  await assert.rejects(createCertificateServer(ip, ca, Buffer.from(profile.toString().replace('</dict>', '<data>AAAA</data></dict>'))));
});
