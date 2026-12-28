import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  FaTimes,
  FaRocket,
  FaTv,
  FaWpforms,
  FaRobot,
  FaShieldAlt,
  FaCheckCircle,
  FaStar,
  FaCodeBranch,
  FaCalendarAlt,
  FaUserTie,
  FaMicrophoneAlt,
  FaChartLine,
  FaFilePdf,
  FaHeartbeat,
  FaBullhorn,
  FaMagic,
  FaBolt,
  FaBug,
  FaPaintBrush
} from 'react-icons/fa';
import changelogService, { DEFAULT_V2_CHANGELOG } from '../../services/changelogService';

const ICON_MAP = {
  FaBug: <FaBug />,
  FaStar: <FaStar />,
  FaBolt: <FaBolt />,
  FaPaintBrush: <FaPaintBrush />,
  FaMicrophoneAlt: <FaMicrophoneAlt />,
  FaTv: <FaTv />,
  FaChartLine: <FaChartLine />,
  FaWpforms: <FaWpforms />,
  FaFilePdf: <FaFilePdf />,
  FaShieldAlt: <FaShieldAlt />,
  FaRocket: <FaRocket />,
  FaRobot: <FaRobot />,
  FaHeartbeat: <FaHeartbeat />,
  FaBullhorn: <FaBullhorn />,
  FaMagic: <FaMagic />
};

const VersionChangelogModal = ({ isOpen, onClose, customChangelog }) => {
  const [changelog, setChangelog] = useState(customChangelog || DEFAULT_V2_CHANGELOG);

  useEffect(() => {
    if (customChangelog) {
      setChangelog(customChangelog);
      return;
    }
    if (!isOpen) return;
    let isMounted = true;
    changelogService.getLatestChangelog().then(data => {
      if (isMounted && data) {
        setChangelog(data);
      }
    });
    return () => { isMounted = false; };
  }, [isOpen, customChangelog]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const sections = Array.isArray(changelog.sections) && changelog.sections.length > 0
    ? changelog.sections
    : DEFAULT_V2_CHANGELOG.sections;

  const isMajor = changelog.is_major !== false;
  const cleanVersion = String(changelog.version || '2.0.0').trim().replace(/^v+/i, '');

  const dialog = (
    <div
      className="version-modal-backdrop"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(8, 20, 42, 0.72)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
        zIndex: 999999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
        animation: 'fadeIn 0.2s ease-out'
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={changelog.title || `Nhật ký phiên bản v${cleanVersion}`}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '680px',
          maxHeight: '90vh',
          backgroundColor: '#FFFFFF',
          borderRadius: '22px',
          boxShadow: '0 28px 64px rgba(10, 28, 60, 0.42)',
          border: '1px solid rgba(203, 213, 225, 0.85)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          animation: 'scaleUp 0.24s cubic-bezier(0.16, 1, 0.3, 1)',
          fontFamily: "var(--font-main, 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif)"
        }}
      >
        <style>{`
          @keyframes fadeIn {
            from { opacity: 0; }
            to { opacity: 1; }
          }
          @keyframes scaleUp {
            from { transform: scale(0.95) translateY(10px); opacity: 0; }
            to { transform: scale(1) translateY(0); opacity: 1; }
          }
        `}</style>

        {/* Modal Header */}
        <div style={{
          background: isMajor
            ? 'linear-gradient(135deg, #0B1F42 0%, #0F2C59 48%, #0284C7 100%)'
            : 'linear-gradient(135deg, #1E293B 0%, #334155 60%, #0F172A 100%)',
          padding: '1.2rem 1.5rem',
          color: '#FFFFFF',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '1rem',
          flexShrink: 0,
          position: 'relative'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', minWidth: 0 }}>
            <div style={{
              width: '46px',
              height: '46px',
              borderRadius: '14px',
              backgroundColor: 'rgba(255, 255, 255, 0.14)',
              border: '1px solid rgba(255, 255, 255, 0.28)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '1.3rem',
              color: isMajor ? '#7DD3FC' : '#CBD5E1',
              flexShrink: 0,
              boxShadow: '0 6px 16px rgba(0, 0, 0, 0.18)'
            }}>
              {isMajor ? <FaRocket /> : <FaCodeBranch />}
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '1.12rem', fontWeight: '800', letterSpacing: '0.01em', lineHeight: 1.25 }}>
                  {changelog.title || `NHẬT KÝ PHIÊN BẢN v${cleanVersion}`}
                </span>
                <span style={{
                  backgroundColor: isMajor ? 'rgba(254, 240, 138, 0.96)' : 'rgba(226, 232, 240, 0.92)',
                  color: isMajor ? '#854D0E' : '#1E293B',
                  fontSize: '0.67rem',
                  fontWeight: '800',
                  padding: '0.16rem 0.58rem',
                  borderRadius: '999px',
                  letterSpacing: '0.02em',
                  whiteSpace: 'nowrap'
                }}>
                  {isMajor ? `Bản lớn • v${cleanVersion}` : `Bản vá • v${cleanVersion}`}
                </span>
              </div>
              <div style={{ fontSize: '0.76rem', color: 'rgba(224, 242, 254, 0.9)', marginTop: '3px' }}>
                Hệ Thống Báo Cáo Giao Ban Trực Tuyến — TTYT Khu Vực Bình Long
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            style={{
              width: '34px',
              height: '34px',
              borderRadius: '10px',
              backgroundColor: 'rgba(255, 255, 255, 0.14)',
              border: '1px solid rgba(255, 255, 255, 0.22)',
              color: '#FFFFFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              fontSize: '0.95rem',
              flexShrink: 0,
              transition: 'background-color 0.15s ease'
            }}
            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.28)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.14)'; }}
          >
            <FaTimes />
          </button>
        </div>

        {/* Info Meta Bar */}
        <div style={{
          backgroundColor: '#F8FAFC',
          borderBottom: '1px solid #E2E8F0',
          padding: '0.62rem 1.5rem',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.75rem',
          fontSize: '0.78rem',
          color: '#475569',
          fontWeight: '600'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem' }}>
            <FaCalendarAlt style={{ color: '#0284C7' }} />
            <span>Phát hành: <strong style={{ color: '#0F2C59' }}>{changelog.release_date || 'Tháng 08/2026'}</strong></span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem' }}>
            <FaUserTie style={{ color: '#059669' }} />
            <span>Tác giả: <strong style={{ color: '#0F2C59' }}>{changelog.author || 'Nguyễn Vũ Nhật Nam (Phòng KHNV)'}</strong></span>
          </div>
        </div>

        {/* Scrollable Changelog Content */}
        <div style={{
          padding: '1.15rem 1.5rem',
          overflowY: 'auto',
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          gap: '0.9rem',
          backgroundColor: '#F8FAFC'
        }}>
          {changelog.summary && (
            <div style={{
              background: isMajor
                ? 'linear-gradient(135deg, #F0F9FF 0%, #E0F2FE 100%)'
                : '#FFFFFF',
              border: `1px solid ${isMajor ? '#BAE6FD' : '#E2E8F0'}`,
              borderLeft: `4px solid ${isMajor ? '#0284C7' : '#475569'}`,
              borderRadius: '12px',
              padding: '0.82rem 1.05rem',
              fontSize: '0.83rem',
              color: isMajor ? '#0C4A6E' : '#334155',
              lineHeight: 1.55,
              fontWeight: '600'
            }}>
              {changelog.summary}
            </div>
          )}

          {sections.map((sec, idx) => {
            const accentColor = sec.iconColor || '#0284C7';
            const iconElement = (sec.iconName && ICON_MAP[sec.iconName])
              ? React.cloneElement(ICON_MAP[sec.iconName], { style: { color: accentColor } })
              : (sec.icon || <FaRocket style={{ color: accentColor }} />);

            return (
              <div
                key={idx}
                style={{
                  backgroundColor: '#FFFFFF',
                  border: `1px solid ${sec.border || '#E2E8F0'}`,
                  borderLeft: `4px solid ${accentColor}`,
                  borderRadius: '14px',
                  padding: '0.95rem 1.1rem',
                  boxShadow: '0 2px 8px rgba(15, 44, 89, 0.04)'
                }}
              >
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '0.65rem',
                  flexWrap: 'wrap',
                  gap: '0.5rem'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0 }}>
                    <div style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '9px',
                      backgroundColor: sec.bg || '#EFF6FF',
                      border: `1px solid ${sec.border || '#BFDBFE'}`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '0.95rem',
                      flexShrink: 0
                    }}>
                      {iconElement}
                    </div>
                    <h4 style={{ margin: 0, fontSize: '0.92rem', fontWeight: '800', color: '#0F2C59', lineHeight: 1.3 }}>
                      {sec.title}
                    </h4>
                  </div>
                  {sec.badge && (
                    <span style={{
                      backgroundColor: sec.badgeBg || accentColor,
                      color: '#FFFFFF',
                      fontSize: '0.64rem',
                      fontWeight: '800',
                      padding: '0.16rem 0.56rem',
                      borderRadius: '999px',
                      textTransform: 'uppercase',
                      letterSpacing: '0.03em',
                      whiteSpace: 'nowrap'
                    }}>
                      {sec.badge}
                    </span>
                  )}
                </div>

                <ul style={{
                  margin: 0,
                  paddingLeft: '1.25rem',
                  color: '#334155',
                  fontSize: '0.83rem',
                  lineHeight: '1.58'
                }}>
                  {Array.isArray(sec.items) && sec.items.map((item, iIdx) => (
                    <li key={iIdx} style={{ marginBottom: iIdx < sec.items.length - 1 ? '0.35rem' : 0 }}>
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>

        {/* Modal Footer */}
        <div style={{
          padding: '0.85rem 1.5rem',
          backgroundColor: '#FFFFFF',
          borderTop: '1px solid #E2E8F0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
          flexShrink: 0
        }}>
          <div style={{ fontSize: '0.76rem', color: '#64748B', display: 'flex', alignItems: 'center', gap: '0.38rem', fontWeight: 600 }}>
            <FaCheckCircle style={{ color: '#10B981' }} />
            <span>Hệ thống hoạt động ổn định 24/7</span>
          </div>

          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '0.52rem 1.35rem',
              background: isMajor
                ? 'linear-gradient(135deg, #0284C7 0%, #0F4C97 100%)'
                : 'linear-gradient(135deg, #334155 0%, #1E293B 100%)',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: '10px',
              fontWeight: '800',
              fontSize: '0.84rem',
              cursor: 'pointer',
              boxShadow: isMajor ? '0 4px 12px rgba(2, 132, 199, 0.3)' : '0 4px 10px rgba(30, 41, 59, 0.22)',
              transition: 'filter 0.15s ease, transform 0.15s ease'
            }}
            onMouseEnter={(e) => { e.currentTarget.style.filter = 'brightness(1.07)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.filter = 'none'; }}
          >
            Đã hiểu &amp; Đóng
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(dialog, document.body);
};

export default VersionChangelogModal;
