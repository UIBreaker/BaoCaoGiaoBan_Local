import React, { useEffect, useState } from 'react';
import {
  FaCodeBranch,
  FaExternalLinkAlt,
  FaGithub,
  FaShieldAlt
} from 'react-icons/fa';
import { APP_RELEASE_DATE, APP_VERSION } from '../../config/version';
import changelogService, { CHANGELOG_UPDATED_EVENT } from '../../services/changelogService';
import { stripVersionPrefix } from '../../utils/changelogHelpers';
import VersionChangelogModal from './VersionChangelogModal';
import './Footer.css';

const Footer = () => {
  const [latestChangelog, setLatestChangelog] = useState(null);
  const [showVersionModal, setShowVersionModal] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const loadVersion = () => {
      changelogService.getLatestChangelog().then((data) => {
        if (isMounted && data) {
          setLatestChangelog(data);
        }
      });
    };

    const handleUpdated = (event) => {
      if (event?.detail?.version) {
        setLatestChangelog(event.detail);
      } else {
        loadVersion();
      }
    };

    loadVersion();
    window.addEventListener(CHANGELOG_UPDATED_EVENT, handleUpdated);
    return () => {
      isMounted = false;
      window.removeEventListener(CHANGELOG_UPDATED_EVENT, handleUpdated);
    };
  }, []);

  const displayVersion = stripVersionPrefix(latestChangelog?.version) || APP_VERSION;
  const releaseDate = latestChangelog?.release_date || APP_RELEASE_DATE;
  const isMajor = Boolean(latestChangelog?.is_major);
  const currentYear = Math.max(2026, new Date().getFullYear());

  return (
    <>
      <footer className="app-footer" aria-label="Thông tin hệ thống">
        <div className="app-footer-inner">
          <div className="app-footer-grid">
            {/* Column 1: Unit Branding */}
            <div className="app-footer-brand">
              <div className="app-footer-crest">
                <img
                  src="/logo.png"
                  alt="Logo Trung Tâm Y Tế Khu Vực Bình Long"
                  className="app-footer-logo"
                />
              </div>
              <div className="app-footer-brand-text">
                <div className="app-footer-unit">Trung Tâm Y Tế Khu Vực Bình Long</div>
                <div className="app-footer-sub">
                  Sở Y Tế Thành Phố Đồng Nai • Phòng Kế Hoạch - Nghiệp Vụ
                </div>
                <p className="app-footer-desc">
                  Hệ thống Báo cáo Giao ban Trực, Tổng hợp Số liệu &amp; Quản lý Ca trực nội bộ.
                </p>
              </div>
            </div>

            {/* Column 2: Synced Version & System Status */}
            <div className="app-footer-col">
              <div className="app-footer-col-title">Phiên bản &amp; Trạng thái</div>
              <button
                type="button"
                className="app-footer-version-btn"
                onClick={() => setShowVersionModal(true)}
                title={`Xem nhật ký cập nhật phiên bản v${displayVersion}`}
                aria-label={`Phiên bản hiện tại v${displayVersion}. Nhấn để xem nhật ký cập nhật`}
              >
                <span className="app-footer-version-main">
                  <span className="app-footer-version-icon" aria-hidden="true">
                    <FaCodeBranch />
                  </span>
                  <span className="app-footer-version-meta">
                    <span className="app-footer-version-row">
                      <span className="app-footer-version-tag">Phiên bản v{displayVersion}</span>
                      <span className={`app-footer-version-pill ${isMajor ? 'is-major' : ''}`}>
                        {isMajor ? 'Mới' : 'Ổn định'}
                      </span>
                    </span>
                    <span className="app-footer-version-date">Cập nhật: {releaseDate}</span>
                  </span>
                </span>
                <span className="app-footer-version-hint">Chi tiết →</span>
              </button>

              <div className="app-footer-status">
                <span className="app-footer-status-dot" aria-hidden="true" />
                <span>MySQL 8.4 Local • Máy chủ nội bộ</span>
              </div>
            </div>

            {/* Column 3: Technical Support & Author */}
            <div className="app-footer-col">
              <div className="app-footer-col-title">Hỗ trợ kỹ thuật</div>
              <div className="app-footer-links">
                <a
                  href="https://zalo.me/0916337266"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="app-footer-link"
                  title="Nhắn tin Zalo hỗ trợ kỹ thuật"
                >
                  <span className="app-footer-link-zalo-badge">Zalo</span>
                  <span>
                    Hỗ trợ trực tiếp: <strong>0916.337.266</strong>
                  </span>
                  <FaExternalLinkAlt className="app-footer-link-ext" aria-hidden="true" />
                </a>

                <a
                  href="https://github.com/UIBreaker"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="app-footer-link"
                  title="Xem mã nguồn & GitHub của tác giả Nguyễn Vũ Nhật Nam"
                >
                  <FaGithub className="app-footer-link-icon" aria-hidden="true" />
                  <span>
                    Phát triển: <strong>Nguyễn Vũ Nhật Nam</strong>
                  </span>
                  <FaExternalLinkAlt className="app-footer-link-ext" aria-hidden="true" />
                </a>
              </div>
            </div>
          </div>

          {/* Bottom Copyright & Platform Meta */}
          <div className="app-footer-bottom">
            <div className="app-footer-copyright">
              &copy; {currentYear} <strong>Trung Tâm Y Tế Khu Vực Bình Long</strong> — Sở Y Tế Thành Phố Đồng Nai.
            </div>
            <div className="app-footer-platform">
              <FaShieldAlt className="app-footer-platform-icon" aria-hidden="true" />
              <span>React • Vite • Node.js • Express • MySQL</span>
            </div>
          </div>
        </div>
      </footer>

      <VersionChangelogModal
        isOpen={showVersionModal}
        onClose={() => setShowVersionModal(false)}
      />
    </>
  );
};

export default Footer;
