const express = require('express');
const cors = require('cors');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { X509Certificate, createHash } = require('node:crypto');
const authRoutes = require('./routes/authRoutes');
const reportRoutes = require('./routes/reportRoutes');
const adminRoutes = require('./routes/adminRoutes');
const staffRoutes = require('./routes/staffRoutes');
const permissionRoutes = require('./routes/permissionRoutes');
const overtimeRoutes = require('./routes/overtimeRoutes');
const { auth } = require('./middleware/auth');
const { getStaffByDepartment } = require('./controllers/staffController');
const errorHandler = require('./middleware/errorHandler');
const pool = require('./config/db');
const { healthcheck } = require('./controllers/healthController');

const app = express();

// High performance Gzip compression for all JSON / API responses (with safe fallback)
try {
  const compression = require('compression');
  app.use(compression({
    threshold: 1024,
    level: 6
  }));
} catch (e) {
  // Gracefully fallback if compression is not installed
}

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

const isPrivateIpv4 = ip => net.isIPv4(ip) && /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(ip);

function readLanCa() {
  const config = require('../../lan-trial/config.cjs');
  const caPath = path.join(config.logs ? config.state : path.resolve(__dirname, '../..'), 'giao-ban-lan-ca.cer');
  if (!fs.existsSync(caPath)) return null;
  try {
    const cert = new X509Certificate(fs.readFileSync(caPath));
    if (!cert.ca || cert.subject !== cert.issuer || !cert.verify(cert.publicKey) ||
        Date.parse(cert.validFrom) > Date.now() || Date.parse(cert.validTo) <= Date.now()) {
      return null;
    }
    const sha256 = createHash('sha256').update(cert.raw).digest('hex').toUpperCase();
    return { raw: cert.raw, sha256, root: path.dirname(caPath) };
  } catch {
    return null;
  }
}

function readWindowsCaInstaller(ca) {
  const templatePath = path.resolve(__dirname, '../../lan-trial/windows-ca-installer.cmd');
  if (fs.existsSync(templatePath)) {
    return fs.readFileSync(templatePath, 'utf8')
      .replace(/__GIAOBAN_CA_BASE64__/g, ca.raw.toString('base64'))
      .replace(/__GIAOBAN_CA_SHA256__/g, ca.sha256)
      .replace(/\r?\n/g, '\r\n');
  }
  const prebuilt = path.join(ca.root, `chung-chi-thiet-bi-${ca.sha256.slice(0, 12)}`, 'Cai chung chi Giao ban.cmd');
  if (fs.existsSync(prebuilt)) return fs.readFileSync(prebuilt, 'utf8');
  return null;
}

function readMobileProfile(ca) {
  const profilePath = path.join(ca.root, 'giao-ban-lan.mobileconfig');
  if (fs.existsSync(profilePath)) {
    const profile = fs.readFileSync(profilePath, 'utf8');
    const payloads = [...profile.matchAll(/<data>\s*([A-Za-z0-9+/=\s]+)\s*<\/data>/g)];
    if (payloads.length === 1 && Buffer.from(payloads[0][1], 'base64').equals(ca.raw) &&
        profile.includes('<string>com.apple.security.root</string>')) {
      return profile;
    }
  }
  const caBase64 = ca.raw.toString('base64');
  const suffix = ca.sha256.slice(0, 12).toLowerCase();
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadType</key><string>Configuration</string>
<key>PayloadVersion</key><integer>1</integer>
<key>PayloadIdentifier</key><string>vn.giaoban.lan.${suffix}</string>
<key>PayloadUUID</key><string>${suffix}-0000-4000-8000-000000000001</string>
<key>PayloadDisplayName</key><string>Giao Ban LAN</string>
<key>PayloadContent</key><array><dict>
<key>PayloadType</key><string>com.apple.security.root</string>
<key>PayloadVersion</key><integer>1</integer>
<key>PayloadIdentifier</key><string>vn.giaoban.lan.${suffix}.root</string>
<key>PayloadUUID</key><string>${suffix}-0000-4000-8000-000000000002</string>
<key>PayloadDisplayName</key><string>Giao Ban LAN CA</string>
<key>PayloadCertificateFileName</key><string>giao-ban-lan-ca.cer</string>
<key>PayloadContent</key><data>${caBase64}</data>
</dict></array></dict></plist>`;
}

app.use((req, res, next) => {
  const localIp = (req.socket?.localAddress || '').replace(/^::ffff:/, '');
  const connectSrc = isPrivateIpv4(localIp) ? `'self' https://${localIp}:3019` : "'self'";
  res.setHeader('Content-Security-Policy', `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src ${connectSrc}; media-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'`);
  next();
});

app.get('/api', (req, res) => {
  res.json({
    status: 'success',
    message: 'Hệ thống API Báo cáo Giao ban đang hoạt động bình thường',
    timestamp: new Date().toISOString()
  });
});

app.get('/api/health', healthcheck(pool));

app.get('/api/system/ca-status', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const ca = readLanCa();
  if (!ca) return res.json({ available: false });
  const installer = readWindowsCaInstaller(ca);
  const localIp = (req.socket?.localAddress || '').replace(/^::ffff:/, '');
  const hostHeader = String(req.headers.host || '').toLowerCase();
  const altAuthority = isPrivateIpv4(localIp) ? `${localIp}:3019` : null;
  const probeUrl = altAuthority && hostHeader !== altAuthority ? `https://${altAuthority}/api` : null;
  res.json({
    available: true,
    sha256: ca.sha256,
    probeUrl,
    downloadUrl: installer ? '/api/system/windows-ca-installer' : '/api/system/ca-cert',
    filename: installer ? 'Cai chung chi Giao ban.cmd' : 'giao-ban-lan-ca.cer',
    isInstaller: Boolean(installer),
    certUrl: '/api/system/ca-cert',
    mobileProfileUrl: '/api/system/mobile-profile',
  });
});

app.get('/api/system/windows-ca-installer', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const ca = readLanCa();
  const installer = ca && readWindowsCaInstaller(ca);
  if (!installer) return res.status(404).json({ success: false, error: 'Không tìm thấy trình cài CA Windows.' });
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="Cai chung chi Giao ban.cmd"');
  res.send(installer);
});

app.get('/api/system/ca-cert', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const ca = readLanCa();
  if (!ca) return res.status(404).json({ success: false, error: 'Không tìm thấy chứng chỉ CA.' });
  res.setHeader('Content-Type', 'application/pkix-cert');
  res.setHeader('Content-Disposition', 'attachment; filename="giao-ban-lan-ca.cer"');
  res.send(ca.raw);
});

app.get('/api/system/mobile-profile', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const ca = readLanCa();
  if (!ca) return res.status(404).json({ success: false, error: 'Không tìm thấy hồ sơ CA cho iPhone/iPad.' });
  res.setHeader('Content-Type', 'application/x-apple-aspen-config');
  res.setHeader('Content-Disposition', 'attachment; filename="giao-ban-lan.mobileconfig"');
  res.send(readMobileProfile(ca));
});

const { getLatestChangelog } = require('./controllers/changelogController');

// Public System Changelog API
app.get('/api/system/changelog/latest', getLatestChangelog);

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/permissions', permissionRoutes);
app.use('/api/overtime', overtimeRoutes);
app.get('/api/staff-by-department', auth, getStaffByDepartment);

app.use('/api', (req, res) => res.status(404).json({ success: false, error: 'API route not found.' }));
const frontend = path.resolve(__dirname, '../../client/dist');
app.use(express.static(frontend));
app.get('/{*route}', (req, res) => res.sendFile(path.join(frontend, 'index.html')));

// Error Handler
app.use(errorHandler);

module.exports = app;
