import React, { useContext } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FaArrowLeft,
  FaClipboardList,
  FaClock,
  FaShieldAlt,
  FaSignOutAlt,
  FaHospital
} from 'react-icons/fa';
import { AuthContext } from '../../contexts/AuthContext';
import { hasPermission, hasAnyAdminPanelAccess } from '../../utils/permissions';
import UserAvatar from './UserAvatar';
import './accountHeader.css';

const AccountHeader = ({
  title = 'TRUNG TÂM Y TẾ KHU VỰC BÌNH LONG',
  subtitle = 'Hệ Thống Báo Cáo Giao Ban Trực Toàn Viện',
  activePage = '', // 'report' | 'overtime' | 'profile' | 'admin'
  showBack = false,
  onBack,
  departmentBadge = null,
  departmentSelector = null,
  className = ''
}) => {
  const { user, logout } = useContext(AuthContext);
  const navigate = useNavigate();

  const canOpenReport = hasPermission(user, 'department_report', 'view');
  const canOpenOvertime = hasPermission(user, 'overtime', 'view');
  const canOpenAdmin = hasAnyAdminPanelAccess(user);

  const navItems = [
    canOpenReport && activePage !== 'report' && {
      key: 'report',
      label: 'Báo Cáo Khoa',
      Icon: FaClipboardList,
      to: '/report'
    },
    canOpenOvertime && activePage !== 'overtime' && {
      key: 'overtime',
      label: 'Trực Tăng Cường',
      Icon: FaClock,
      to: '/overtime'
    },
    canOpenAdmin && activePage !== 'admin' && {
      key: 'admin',
      label: 'Quản Trị',
      Icon: FaShieldAlt,
      to: '/admin'
    }
  ].filter(Boolean);

  return (
    <header className={`acct-header ${className}`.trim()}>
      <div className="acct-header-inner">
        <div className="acct-header-left">
          {showBack && (
            <button
              type="button"
              className="acct-back-btn"
              onClick={onBack || (() => navigate(-1))}
            >
              <FaArrowLeft /> Quay lại
            </button>
          )}

          <div className="acct-brand">
            <div className="acct-crest">
              <img src="/logo.png" alt="Logo TTYT Bình Long" />
            </div>
            <div className="acct-brand-text">
              <h1 className="acct-brand-title">{title}</h1>
              <p className="acct-brand-sub">{subtitle}</p>
            </div>
          </div>
        </div>

        <div className="acct-header-right">
          {departmentSelector}
          {!departmentSelector && departmentBadge && (
            <span className="acct-dept-pill">
              <FaHospital /> {departmentBadge}
            </span>
          )}

          {navItems.map(({ key, label, Icon, to }) => (
            <button
              key={key}
              type="button"
              className={`acct-nav-pill${activePage === key ? ' is-active' : ''}`}
              onClick={() => navigate(to)}
            >
              <Icon /> {label}
            </button>
          ))}

          {(navItems.length > 0 || departmentBadge || departmentSelector) && (
            <span className="acct-divider" aria-hidden="true" />
          )}

          <button
            type="button"
            aria-label="Hồ sơ cá nhân"
            className={`acct-user-chip${activePage === 'profile' ? ' is-active' : ''}`}
            onClick={() => navigate('/profile')}
            title="Xem và chỉnh sửa Hồ Sơ Cá Nhân"
          >
            <span className="acct-user-avatar-box">
              <UserAvatar
                avatarUrl={user?.avatar_url}
                name={user?.full_name || user?.username}
                role={user?.role}
                size={30}
              />
              <span className="acct-user-online" aria-hidden="true" />
            </span>
            <span className="acct-user-copy">
              <span className="acct-user-name">{user?.full_name || user?.username}</span>
              <span className="acct-user-handle">@{user?.username}</span>
            </span>
          </button>

          <button
            type="button"
            aria-label="Đăng xuất"
            className="acct-logout-btn"
            onClick={logout}
            title="Đăng xuất khỏi hệ thống"
          >
            <FaSignOutAlt /> <span>Đăng xuất</span>
          </button>
        </div>
      </div>
    </header>
  );
};

export default AccountHeader;
