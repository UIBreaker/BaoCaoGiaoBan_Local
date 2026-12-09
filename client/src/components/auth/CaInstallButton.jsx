import React, { useEffect, useState } from 'react';
import { FaCheckCircle, FaDownload, FaShieldAlt, FaTimes } from 'react-icons/fa';

function detectPlatform() {
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Windows/i.test(ua)) return 'windows';
  return null;
}

const isNonSafariIos = () => {
  const ua = navigator.userAgent || '';
  return /CriOS|FxiOS|EdgiOS|OPiOS|Zalo|FBAN|FBAV/i.test(ua) || !/Safari/i.test(ua);
};

function triggerDownload(url, filename, directNavigate = false) {
  if (directNavigate) {
    window.location.assign(url);
    return;
  }
  const link = document.createElement('a');
  link.href = url;
  if (filename) link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

const CaInstallButton = () => {
  const [platform] = useState(detectPlatform);
  const [caInfo, setCaInfo] = useState(null);
  const [showGuide, setShowGuide] = useState(false);

  // Show only on Windows / Android / iOS over HTTPS when the server CA is not yet trusted.
  useEffect(() => {
    if (!platform || window.location.protocol !== 'https:') return;
    let active = true;
    const controller = new AbortController();

    (async () => {
      try {
        const res = await fetch('/api/system/ca-status', { cache: 'no-store', signal: controller.signal });
        if (!res.ok) return;
        const data = await res.json();
        if (!active || !data?.available) return;

        if (data.probeUrl) {
          const probe = new AbortController();
          const timer = setTimeout(() => probe.abort(), 4000);
          try {
            await fetch(data.probeUrl, { mode: 'no-cors', cache: 'no-store', signal: probe.signal });
            return; // TLS succeeded on alternate port => device already trusts this CA.
          } catch {
            // TLS failed => CA is not trusted on this device yet.
          } finally {
            clearTimeout(timer);
          }
        } else {
          try {
            if (localStorage.getItem(`giaoban_ca_installed_${data.sha256}`)) return;
          } catch {}
        }

        if (active) setCaInfo(data);
      } catch {}
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [platform]);

  if (!caInfo) return null;

  const isIos = platform === 'ios';
  const isAndroid = platform === 'android';
  const actionUrl = isIos
    ? (caInfo.mobileProfileUrl || '/api/system/mobile-profile')
    : isAndroid
    ? (caInfo.certUrl || '/api/system/ca-cert')
    : caInfo.downloadUrl;
  const actionFilename = isIos
    ? 'giao-ban-lan.mobileconfig'
    : isAndroid
    ? 'giao-ban-lan-ca.cer'
    : caInfo.filename;
  const platformBadge = isIos ? 'iPhone / iPad' : isAndroid ? 'Android' : 'Windows';
  const titleText = `Cài chứng chỉ bảo mật (${platformBadge})`;

  const handleInstallClick = () => {
    triggerDownload(actionUrl, actionFilename, isIos);
    setShowGuide(true);
  };

  const handleMarkInstalled = () => {
    try { localStorage.setItem(`giaoban_ca_installed_${caInfo.sha256}`, '1'); } catch {}
    setShowGuide(false);
    setCaInfo(null);
  };

  return (
    <div className="auth-ca-floating">
      <button
        type="button"
        className="auth-ca-pill"
        onClick={handleInstallClick}
        title="Bấm để tải chứng chỉ CA và xóa cảnh báo Không bảo mật / Not secure"
      >
        <span className="auth-ca-dot" aria-hidden="true" />
        <FaShieldAlt />
        <span>Cài chứng chỉ bảo mật (CA)</span>
        <FaDownload style={{ fontSize: '0.72rem', opacity: 0.85 }} />
      </button>

      {showGuide && (
        <div className="auth-ca-popover" role="dialog" aria-label={titleText}>
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingBottom: '0.5rem',
            marginBottom: '0.55rem',
            borderBottom: '1px solid #E2E8F0'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <FaShieldAlt style={{ color: '#D97706', fontSize: '0.92rem' }} />
              <strong style={{ fontSize: '0.84rem', color: '#0F2C59' }}>{titleText}</strong>
            </div>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              aria-label="Đóng hướng dẫn"
              style={{
                background: 'none',
                border: 'none',
                color: '#64748B',
                cursor: 'pointer',
                padding: '4px',
                display: 'inline-flex',
                alignItems: 'center'
              }}
            >
              <FaTimes />
            </button>
          </div>

          <div style={{
            backgroundColor: '#F0F9FF',
            border: '1px solid #BAE6FD',
            borderRadius: '8px',
            padding: '0.42rem 0.6rem',
            marginBottom: '0.6rem',
            color: '#0369A1',
            fontSize: '0.75rem',
            fontWeight: '700'
          }}>
            Tệp <strong>{actionFilename}</strong> đã bắt đầu tải xuống. Làm theo 3 bước ngắn dưới đây:
          </div>

          {isIos ? (
            <>
              {isNonSafariIos() && (
                <div style={{
                  backgroundColor: '#FFFBEB',
                  border: '1px solid #FCD34D',
                  borderRadius: '8px',
                  padding: '0.4rem 0.55rem',
                  marginBottom: '0.55rem',
                  color: '#92400E',
                  fontSize: '0.74rem',
                  fontWeight: '700'
                }}>
                  Nên mở trang này bằng trình duyệt <strong>Safari</strong> để cài hồ sơ iPhone.
                </div>
              )}
              <ol className="auth-ca-steps">
                <li>Bấm <strong>Cho phép</strong> để tải hồ sơ cấu hình về máy.</li>
                <li>Mở <strong>Cài đặt → Hồ sơ đã tải về → Cài đặt</strong>.</li>
                <li>Vào <strong>Cài đặt chung → Giới thiệu → Cài đặt tin cậy chứng nhận</strong> và bật <strong>Giao Ban LAN CA</strong>.</li>
              </ol>
            </>
          ) : isAndroid ? (
            <ol className="auth-ca-steps">
              <li>Mở <strong>Cài đặt</strong> điện thoại → tìm <strong>Chứng chỉ CA</strong> (<em>Cài đặt chứng chỉ</em>).</li>
              <li>Chọn tệp <strong>{actionFilename}</strong> vừa tải và nhập mã khóa màn hình.</li>
              <li>Đóng hẳn Chrome rồi mở lại trang để xóa cảnh báo đỏ.</li>
            </ol>
          ) : caInfo.isInstaller ? (
            <ol className="auth-ca-steps">
              <li>Bấm đúp tệp <strong>{actionFilename}</strong> vừa tải (góc trên phải trình duyệt hoặc thư mục <em>Downloads</em>).</li>
              <li>Chọn <strong>Yes</strong> khi Windows hỏi xác nhận cài CA.</li>
              <li>Nhấn <strong>Enter</strong> khi màn hình cài hỏi khởi động lại trình duyệt để <strong>xóa hẳn chữ đỏ &ldquo;Not secure&rdquo;</strong>.</li>
            </ol>
          ) : (
            <ol className="auth-ca-steps">
              <li>Bấm đúp tệp <strong>{actionFilename}</strong> → <strong>Install Certificate</strong> → <strong>Current User</strong>.</li>
              <li>Chọn <strong>Place all certificates in the following store</strong> → <strong>Trusted Root Certification Authorities</strong> → <strong>Yes</strong>.</li>
              <li>Đóng hẳn Chrome/Edge rồi mở lại trang.</li>
            </ol>
          )}

          {caInfo.sha256 && (
            <div style={{
              fontSize: '0.68rem',
              color: '#64748B',
              marginBottom: '0.6rem',
              fontFamily: 'monospace'
            }}>
              Mã CA: {caInfo.sha256.slice(0, 12)}…{caInfo.sha256.slice(-6)}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
            <a
              href={actionUrl}
              {...(isIos ? {} : { download: actionFilename })}
              style={{
                color: '#0284C7',
                fontWeight: '700',
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.32rem',
                padding: '0.28rem 0'
              }}
            >
              <FaDownload /> Tải lại tệp
            </a>
            <button
              type="button"
              onClick={handleMarkInstalled}
              style={{
                backgroundColor: '#0284C7',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '8px',
                padding: '0.4rem 0.78rem',
                fontSize: '0.76rem',
                fontWeight: '700',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem'
              }}
            >
              <FaCheckCircle /> Đã cài xong
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default CaInstallButton;
