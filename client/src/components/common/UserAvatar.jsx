import React, { useState, useEffect } from 'react';
import { FaShieldAlt, FaUserMd } from 'react-icons/fa';

export const AVATAR_PRESETS = [
  { id: 'preset_doc_m', label: 'Bác Sĩ Nam', icon: '👨‍⚕️', bg: '#DBEAFE', color: '#1D4ED8' },
  { id: 'preset_doc_f', label: 'Bác Sĩ Nữ', icon: '👩‍⚕️', bg: '#FCE7F3', color: '#BE185D' },
  { id: 'preset_nurse_m', label: 'Điều Dưỡng Nam', icon: '🧑‍⚕️', bg: '#DCFCE7', color: '#15803D' },
  { id: 'preset_nurse_f', label: 'Điều Dưỡng Nữ', icon: '👩‍⚕️', bg: '#FEF3C7', color: '#B45309' },
  { id: 'preset_surgeon', label: 'Phẫu Thuật Viên', icon: '😷', bg: '#EDE9FE', color: '#6D28D9' },
  { id: 'preset_admin', label: 'Ban Quản Trị', icon: '🏛️', bg: '#E0E7FF', color: '#1E3A8A' },
  { id: 'preset_tech', label: 'Kỹ Thuật Viên', icon: '🔬', bg: '#E0F2FE', color: '#0369A1' },
  { id: 'preset_hospital', label: 'Logo Bệnh Viện', icon: '🏥', bg: '#EFF6FF', color: '#2563EB' }
];

const PRESET_MAP = Object.fromEntries(AVATAR_PRESETS.map(p => [p.id, p]));

function getInitials(name) {
  const cleaned = String(name || '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const UserAvatar = ({
  avatarUrl,
  name = '',
  role = 'staff',
  size = 36,
  ring = false,
  className = '',
  style = {}
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const trimmed = typeof avatarUrl === 'string' ? avatarUrl.trim() : '';
  const preset = trimmed ? PRESET_MAP[trimmed] : null;
  const isAdmin = String(role || '').toLowerCase() === 'admin';

  const baseStyle = {
    width: `${size}px`,
    height: `${size}px`,
    minWidth: `${size}px`,
    borderRadius: '50%',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    flexShrink: 0,
    userSelect: 'none',
    position: 'relative',
    boxSizing: 'border-box',
    ...(ring ? { boxShadow: '0 0 0 2.5px rgba(255, 255, 255, 0.92), 0 6px 16px rgba(15, 44, 89, 0.22)' } : {}),
    ...style
  };

  if (preset) {
    return (
      <span
        className={className}
        style={{
          ...baseStyle,
          backgroundColor: preset.bg,
          color: preset.color,
          fontSize: `${Math.round(size * 0.5)}px`,
          lineHeight: 1
        }}
        aria-hidden="true"
      >
        {preset.icon}
      </span>
    );
  }

  if (trimmed && !imgFailed) {
    return (
      <span
        className={className}
        style={{
          ...baseStyle,
          backgroundColor: '#EFF6FF'
        }}
      >
        <img
          src={trimmed}
          alt={name || 'Ảnh đại diện'}
          onError={() => setImgFailed(true)}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            display: 'block'
          }}
        />
      </span>
    );
  }

  const initials = getInitials(name);
  return (
    <span
      className={className}
      style={{
        ...baseStyle,
        background: isAdmin
          ? 'linear-gradient(135deg, #2563EB 0%, #1D4ED8 100%)'
          : 'linear-gradient(135deg, #1E40AF 0%, #0284C7 100%)',
        color: '#FFFFFF',
        fontSize: initials ? `${Math.max(11, Math.round(size * 0.37))}px` : `${Math.round(size * 0.44)}px`,
        fontWeight: 800,
        letterSpacing: '0.02em'
      }}
      aria-hidden="true"
    >
      {initials || (isAdmin ? <FaShieldAlt /> : <FaUserMd />)}
    </span>
  );
};

export default UserAvatar;
