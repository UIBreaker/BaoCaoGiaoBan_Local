import React, { useState, useEffect, useRef, useContext } from 'react';
import { useNavigate } from 'react-router-dom';
import { AuthContext } from '../contexts/AuthContext';
import {
  FaUserMd,
  FaHospital,
  FaIdCard,
  FaPhone,
  FaEnvelope,
  FaSignature,
  FaLock,
  FaKey,
  FaSave,
  FaCamera,
  FaCheckCircle,
  FaExclamationTriangle,
  FaChartLine,
  FaShieldAlt,
  FaCalendarAlt,
  FaTimes,
  FaEraser,
  FaCloudUploadAlt,
  FaProcedures,
  FaEye,
  FaEyeSlash,
  FaBriefcaseMedical,
  FaArrowRight,
  FaTrashAlt
} from 'react-icons/fa';
import profileService from '../services/profileService';
import authService from '../services/authService';
import { uploadSingleMedicalImage } from '../services/uploadService';
import { compressImageFile } from '../utils/imageUtils';
import { yesterdayInVietnam } from '../utils/vietnamDate';
import MedicalLoader from '../components/common/MedicalLoader';
import AccountHeader from '../components/common/AccountHeader';
import Footer from '../components/common/Footer';
import UserAvatar, { AVATAR_PRESETS } from '../components/common/UserAvatar';
import './profilePage.css';

const ROLE_BADGE_LABELS = {
  admin: 'Quản trị hệ thống',
  department: 'Tài khoản khoa phòng',
  staff: 'Cán bộ nhân viên'
};

const ProfilePage = () => {
  const { user, updateCurrentUser } = useContext(AuthContext);
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState('info');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const [profileData, setProfileData] = useState({
    full_name: '',
    phone: '',
    email: '',
    certificate: '',
    position: '',
    bio: '',
    avatar_url: '',
    signature_url: ''
  });

  const [stats, setStats] = useState(null);
  const [grantedPages, setGrantedPages] = useState([]);

  const [passwordData, setPasswordData] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: ''
  });
  const [showPw, setShowPw] = useState({ current: false, next: false, confirm: false });
  const [changingPassword, setChangingPassword] = useState(false);

  const [showAvatarModal, setShowAvatarModal] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const canvasRef = useRef(null);
  const [isDrawing, setIsDrawing] = useState(false);

  const flashSuccess = (msg, duration = 4000) => {
    setSuccessMsg(msg);
    window.setTimeout(() => setSuccessMsg(prev => (prev === msg ? '' : prev)), duration);
  };

  const loadProfile = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await profileService.getProfile();
      if (res && res.success) {
        const p = res.data.profile;
        setProfileData({
          full_name: p.full_name || '',
          phone: p.phone || '',
          email: p.email || '',
          certificate: p.certificate || '',
          position: p.position || '',
          bio: p.bio || '',
          avatar_url: p.avatar_url || '',
          signature_url: p.signature_url || ''
        });
        setStats(res.data.stats || null);
        setGrantedPages(res.data.grantedPages || []);
        updateCurrentUser(p);
      }
    } catch (err) {
      console.error('Error fetching profile:', err);
      setErrorMsg(err.response?.data?.error || 'Không thể tải thông tin hồ sơ.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProfile();
  }, []);

  useEffect(() => {
    if (activeTab === 'signature' && canvasRef.current) {
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#0F2C59';

      if (profileData.signature_url && profileData.signature_url.startsWith('data:image')) {
        const img = new window.Image();
        img.onload = () => {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0);
        };
        img.src = profileData.signature_url;
      }
    }
  }, [activeTab, profileData.signature_url]);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSaving(true);
    setSuccessMsg('');
    setErrorMsg('');
    try {
      const res = await profileService.updateProfile(profileData);
      if (res && res.success) {
        updateCurrentUser(profileData);
        flashSuccess('Đã lưu thông tin hồ sơ chuyên môn thành công.');
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Lỗi khi cập nhật thông tin.');
    } finally {
      setSaving(false);
    }
  };

  const handleSelectPresetAvatar = async (presetId) => {
    try {
      setUploadingAvatar(true);
      const res = await profileService.updateAvatar(presetId);
      if (res && res.success) {
        setProfileData(prev => ({ ...prev, avatar_url: presetId }));
        updateCurrentUser({ avatar_url: presetId });
        setShowAvatarModal(false);
        flashSuccess(presetId ? 'Đã cập nhật ảnh đại diện.' : 'Đã đặt lại ảnh đại diện mặc định.');
      }
    } catch (err) {
      setErrorMsg('Không thể lưu ảnh đại diện: ' + (err.response?.data?.error || err.message));
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleFileUploadAvatar = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const compressedAvatarDataUrl = await compressImageFile(file, {
        maxWidth: 280,
        maxHeight: 280,
        quality: 0.82,
        mimeType: 'image/jpeg'
      });

      let avatarFinalUrl = compressedAvatarDataUrl;
      try {
        const uploaded = await uploadSingleMedicalImage(file);
        if (uploaded && uploaded.url && uploaded.isCloud) {
          avatarFinalUrl = uploaded.url;
        }
      } catch {
        // Fallback to local compressed data URL (CSP-safe)
      }

      const res = await profileService.updateAvatar(avatarFinalUrl);
      if (res && res.success) {
        setProfileData(prev => ({ ...prev, avatar_url: avatarFinalUrl }));
        updateCurrentUser({ avatar_url: avatarFinalUrl });
        setShowAvatarModal(false);
        flashSuccess('Đã cập nhật ảnh đại diện thành công.');
      }
    } catch (err) {
      setErrorMsg('Lỗi tải ảnh: ' + (err.response?.data?.error || err.message));
    } finally {
      setUploadingAvatar(false);
    }
  };

  // Signature Pad Handlers (supports HiDPI scaling cleanly)
  const getCoordinates = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY
    };
  };

  const startDrawing = (e) => {
    setIsDrawing(true);
    const { x, y } = getCoordinates(e);
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const draw = (e) => {
    if (!isDrawing) return;
    const { x, y } = getCoordinates(e);
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const stopDrawing = () => {
    if (isDrawing) setIsDrawing(false);
  };

  const handleClearSignature = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
  };

  const handleSaveSignature = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    setSaving(true);
    setErrorMsg('');
    try {
      const res = await profileService.updateSignature(dataUrl);
      if (res && res.success) {
        setProfileData(prev => ({ ...prev, signature_url: dataUrl }));
        updateCurrentUser({ signature_url: dataUrl });
        flashSuccess('Đã lưu chữ ký điện tử mẫu thành công.');
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Lỗi khi lưu chữ ký.');
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (passwordData.newPassword !== passwordData.confirmPassword) {
      setErrorMsg('Mật khẩu xác nhận không khớp.');
      return;
    }
    if (passwordData.newPassword.length < 6) {
      setErrorMsg('Mật khẩu mới phải có ít nhất 6 ký tự.');
      return;
    }

    setChangingPassword(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await authService.changePassword({
        username: user?.username,
        currentPassword: passwordData.currentPassword,
        newPassword: passwordData.newPassword
      });

      if (res && res.success) {
        if (res.data?.token) localStorage.setItem('token', res.data.token);
        flashSuccess('Đổi mật khẩu thành công! Mật khẩu mới đã được áp dụng.', 5000);
        setPasswordData({ currentPassword: '', newPassword: '', confirmPassword: '' });
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Lỗi khi đổi mật khẩu.');
    } finally {
      setChangingPassword(false);
    }
  };

  const resolvePageTarget = (route) => {
    if (route === '/presentation') return `/presentation/${yesterdayInVietnam()}`;
    return route;
  };

  if (loading) {
    return (
      <MedicalLoader
        text="Đang tải hồ sơ cán bộ..."
        subtext="TTYT Khu Vực Bình Long • Hệ Thống Báo Cáo Giao Ban"
        minHeight="100vh"
      />
    );
  }

  const displayName = profileData.full_name || user?.username;
  const roleLabel = ROLE_BADGE_LABELS[user?.role] || 'Nhân sự y tế';

  return (
    <div className="prof-shell">
      <AccountHeader
        title="HỒ SƠ CÁ NHÂN & CHUYÊN MÔN"
        subtitle="TTYT Khu Vực Bình Long • Sở Y Tế Đồng Nai"
        activePage="profile"
        showBack={true}
      />

      <main className="prof-main">
        {/* 1. REWORKED EXECUTIVE HERO IDENTITY CARD */}
        <section className="prof-hero">
          <div className="prof-hero-cover">
            <span className="prof-cover-badge">
              <FaShieldAlt /> {roleLabel}
            </span>
          </div>

          <div className="prof-hero-body">
            <div className="prof-hero-identity">
              <button
                type="button"
                className="prof-avatar-trigger"
                onClick={() => setShowAvatarModal(true)}
                title="Nhấp để đổi ảnh đại diện"
                aria-label="Đổi ảnh đại diện"
              >
                <UserAvatar
                  avatarUrl={profileData.avatar_url}
                  name={displayName}
                  role={user?.role}
                  size={96}
                  ring={true}
                />
                <span className="prof-avatar-cam" aria-hidden="true">
                  <FaCamera />
                </span>
              </button>

              <div className="prof-identity-copy">
                <div className="prof-name-row">
                  <h2>{displayName}</h2>
                  <span className="prof-pill handle">@{user?.username}</span>
                  <span className="prof-pill active">Đang hoạt động</span>
                </div>

                <div className="prof-meta-row">
                  <span className="prof-meta-item" style={{ color: '#0F2C59', fontWeight: 750 }}>
                    <FaHospital style={{ color: '#2563EB' }} />
                    {user?.departmentName || 'Trung Tâm Y Tế Khu Vực Bình Long'}
                  </span>
                  {profileData.position && (
                    <span className="prof-meta-item">
                      <FaBriefcaseMedical style={{ color: '#0284C7' }} />
                      {profileData.position}
                    </span>
                  )}
                  {profileData.certificate && (
                    <span className="prof-pill cert">CCHN: {profileData.certificate}</span>
                  )}
                </div>
              </div>
            </div>

            <div className="prof-hero-actions">
              <button
                type="button"
                className="prof-btn"
                onClick={() => setShowAvatarModal(true)}
              >
                <FaCamera /> Đổi ảnh đại diện
              </button>
            </div>
          </div>

          {/* Integrated KPI Strip */}
          <div className="prof-mini-stats">
            <div className="prof-mini-stat">
              <span className="prof-mini-icon blue"><FaCalendarAlt /></span>
              <div>
                <strong>{stats?.totalReports || 0}</strong>
                <span>Báo cáo giao ban của đơn vị</span>
              </div>
            </div>
            <div className="prof-mini-stat">
              <span className="prof-mini-icon amber"><FaProcedures /></span>
              <div>
                <strong>{stats?.totalCases || 0}</strong>
                <span>Ca bệnh giao ban ghi nhận</span>
              </div>
            </div>
            <div className="prof-mini-stat">
              <span className="prof-mini-icon violet"><FaShieldAlt /></span>
              <div>
                <strong>{stats?.totalPagesAccessible || grantedPages.length || 0}</strong>
                <span>Phân hệ được cấp quyền</span>
              </div>
            </div>
          </div>
        </section>

        {/* Feedback Banners */}
        {successMsg && (
          <div className="prof-alert success" role="status">
            <FaCheckCircle /> {successMsg}
          </div>
        )}
        {errorMsg && (
          <div className="prof-alert error" role="alert">
            <FaExclamationTriangle /> {errorMsg}
          </div>
        )}

        {/* 2. SEGMENTED NAVIGATION TABS */}
        <nav className="prof-tabs" aria-label="Danh mục hồ sơ">
          {[
            { key: 'info', label: 'Hồ Sơ Chuyên Môn', Icon: FaUserMd },
            { key: 'stats', label: 'Quyền Truy Cập', count: grantedPages.length, Icon: FaChartLine },
            { key: 'signature', label: 'Chữ Ký Điện Tử', Icon: FaSignature },
            { key: 'security', label: 'Bảo Mật & Mật Khẩu', Icon: FaLock }
          ].map(({ key, label, count, Icon }) => {
            const isActive = activeTab === key;
            return (
              <button
                key={key}
                type="button"
                className={`prof-tab-btn${isActive ? ' is-active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => setActiveTab(key)}
              >
                <Icon />
                <span>{label}</span>
                {typeof count === 'number' && <span className="prof-tab-count">{count}</span>}
              </button>
            );
          })}
        </nav>

        {/* Active Profile Tab Stage with Smooth Cascade */}
        <div key={activeTab} className="tab-stage-enter">
        {/* TAB 1: HỒ SƠ CHUYÊN MÔN */}
        {activeTab === 'info' && (
          <form onSubmit={handleSaveProfile} className="prof-card">
            <div className="prof-card-head">
              <div>
                <h3>Thông Tin Định Danh & Chuyên Môn</h3>
                <p>Thông tin cá nhân giúp đồng bộ họ tên, chức danh và liên hệ trên các báo cáo ca trực của đơn vị.</p>
              </div>
            </div>

            <div className="prof-form-grid">
              <div className="prof-field">
                <label>
                  <FaUserMd /> Họ và tên đầy đủ <span style={{ color: '#DC2626' }}>*</span>
                </label>
                <input
                  type="text"
                  required
                  value={profileData.full_name}
                  onChange={(e) => setProfileData(prev => ({ ...prev, full_name: e.target.value }))}
                  placeholder="Ví dụ: BS.CKI Nguyễn Văn A"
                />
              </div>

              <div className="prof-field">
                <label><FaBriefcaseMedical /> Chức vụ / Vị trí chuyên môn</label>
                <input
                  type="text"
                  value={profileData.position}
                  onChange={(e) => setProfileData(prev => ({ ...prev, position: e.target.value }))}
                  placeholder="Ví dụ: Bác sĩ điều trị / Điều dưỡng trưởng"
                />
              </div>

              <div className="prof-field">
                <label><FaIdCard /> Số Chứng chỉ hành nghề (CCHN)</label>
                <input
                  type="text"
                  value={profileData.certificate}
                  onChange={(e) => setProfileData(prev => ({ ...prev, certificate: e.target.value }))}
                  placeholder="Ví dụ: 001234/ĐN-CCHN"
                />
              </div>

              <div className="prof-field">
                <label><FaPhone /> Số điện thoại liên hệ</label>
                <input
                  type="tel"
                  value={profileData.phone}
                  onChange={(e) => setProfileData(prev => ({ ...prev, phone: e.target.value }))}
                  placeholder="Ví dụ: 0912345678 hoặc máy nhánh nội bộ"
                />
              </div>

              <div className="prof-field">
                <label><FaEnvelope /> Email công vụ / liên hệ</label>
                <input
                  type="email"
                  value={profileData.email}
                  onChange={(e) => setProfileData(prev => ({ ...prev, email: e.target.value }))}
                  placeholder="Ví dụ: bacsi.nguyenvana@gmail.com"
                />
              </div>

              <div className="prof-field">
                <label><FaHospital /> Khoa / Phòng công tác (Cố định)</label>
                <input
                  type="text"
                  disabled
                  value={user?.departmentName || 'Trung Tâm Y Tế'}
                />
              </div>
            </div>

            <div className="prof-field">
              <label>Ghi chú chuyên môn / Quá trình công tác</label>
              <textarea
                rows={3}
                value={profileData.bio}
                onChange={(e) => setProfileData(prev => ({ ...prev, bio: e.target.value }))}
                placeholder="Ghi chú thêm về ca trực, lĩnh vực phụ trách hoặc thông tin liên lạc khẩn cấp..."
              />
            </div>

            <div className="prof-card-footer">
              <button type="submit" disabled={saving} className="prof-btn primary">
                <FaSave /> {saving ? 'Đang lưu...' : 'Lưu Thay Đổi Hồ Sơ'}
              </button>
            </div>
          </form>
        )}

        {/* TAB 2: PHÂN QUYỀN TRUY CẬP */}
        {activeTab === 'stats' && (
          <section className="prof-card">
            <div className="prof-card-head">
              <div>
                <h3>Phân Hệ & Quyền Thao Tác Được Cấp</h3>
                <p>Danh sách chính xác các chức năng và phạm vi khoa phòng mà tài khoản này đang được phép sử dụng.</p>
              </div>
            </div>

            {grantedPages.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '2.75rem 1rem', color: '#94A3B8' }}>
                <FaShieldAlt style={{ fontSize: '2.4rem', marginBottom: '0.65rem', opacity: 0.45 }} />
                <p style={{ margin: 0, fontWeight: 700, color: '#64748B' }}>
                  Tài khoản chưa được cấp quyền truy cập phân hệ nào.
                </p>
              </div>
            ) : (
              <div className="prof-grants-grid">
                {grantedPages.map(page => (
                  <article key={page.key} className="prof-grant-card">
                    <div>
                      <span className="prof-grant-group">{page.group}</span>
                      <h4 className="prof-grant-title">{page.label}</h4>
                      <p className="prof-grant-desc">{page.description}</p>
                      {page.departmentsLabel && (
                        <div className="prof-grant-scope">Phạm vi khoa: {page.departmentsLabel}</div>
                      )}
                    </div>

                    <div className="prof-grant-footer">
                      <div className="prof-grant-actions">
                        {(page.actions || []).map(label => (
                          <span key={label} className="prof-action-tag">{label}</span>
                        ))}
                      </div>
                      <button
                        type="button"
                        className="prof-btn primary"
                        style={{ padding: '0.38rem 0.78rem', fontSize: '0.76rem', borderRadius: 9 }}
                        onClick={() => navigate(resolvePageTarget(page.route))}
                      >
                        Mở trang <FaArrowRight size={10} />
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 3: CHỮ KÝ ĐIỆN TỬ MẪU */}
        {activeTab === 'signature' && (
          <section className="prof-card">
            <div className="prof-card-head">
              <div>
                <h3>Quản Lý Chữ Ký Điện Tử Mẫu</h3>
                <p>Ký trực tiếp trong khung bên dưới để sử dụng tự động trên phiếu in báo cáo giao ban.</p>
              </div>
              <button type="button" onClick={handleClearSignature} className="prof-btn danger-soft" style={{ padding: '0.45rem 0.85rem', fontSize: '0.8rem' }}>
                <FaEraser /> Xóa để ký lại
              </button>
            </div>

            <div className="prof-sig-stage">
              <div className="prof-sig-canvas-wrap">
                <canvas
                  ref={canvasRef}
                  width={580}
                  height={185}
                  className="prof-sig-canvas"
                  onMouseDown={startDrawing}
                  onMouseMove={draw}
                  onMouseUp={stopDrawing}
                  onMouseLeave={stopDrawing}
                  onTouchStart={startDrawing}
                  onTouchMove={draw}
                  onTouchEnd={stopDrawing}
                />
                <div className="prof-sig-guide">
                  <span>Ký tên tại đây</span>
                </div>
              </div>
              <span style={{ fontSize: '0.76rem', color: '#64748B' }}>
                Hỗ trợ ký bằng chuột, bút cảm ứng hoặc ngón tay trên điện thoại / máy tính bảng.
              </span>
            </div>

            <div className="prof-card-footer">
              <button type="button" onClick={handleSaveSignature} disabled={saving} className="prof-btn success">
                <FaSave /> {saving ? 'Đang lưu...' : 'Lưu Chữ Ký Điện Tử Mẫu'}
              </button>
            </div>
          </section>
        )}

        {/* TAB 4: BẢO MẬT & ĐỔI MẬT KHẨU */}
        {activeTab === 'security' && (
          <form onSubmit={handleChangePassword} className="prof-card">
            <div className="prof-card-head">
              <div>
                <h3>Bảo Mật & Đổi Mật Khẩu</h3>
                <p>Thay đổi mật khẩu định kỳ để đảm bảo an toàn dữ liệu báo cáo giao ban toàn viện.</p>
              </div>
            </div>

            <div className="prof-security-grid">
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div className="prof-field">
                  <label><FaLock /> Mật khẩu hiện tại <span style={{ color: '#DC2626' }}>*</span></label>
                  <div className="prof-pw-wrap">
                    <input
                      type={showPw.current ? 'text' : 'password'}
                      required
                      value={passwordData.currentPassword}
                      onChange={(e) => setPasswordData(prev => ({ ...prev, currentPassword: e.target.value }))}
                      placeholder="Nhập mật khẩu đang sử dụng"
                    />
                    <button
                      type="button"
                      className="prof-pw-eye"
                      aria-label="Hiện/ẩn mật khẩu hiện tại"
                      onClick={() => setShowPw(p => ({ ...p, current: !p.current }))}
                    >
                      {showPw.current ? <FaEyeSlash /> : <FaEye />}
                    </button>
                  </div>
                </div>

                <div className="prof-field">
                  <label><FaKey /> Mật khẩu mới <span style={{ color: '#DC2626' }}>*</span></label>
                  <div className="prof-pw-wrap">
                    <input
                      type={showPw.next ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={passwordData.newPassword}
                      onChange={(e) => setPasswordData(prev => ({ ...prev, newPassword: e.target.value }))}
                      placeholder="Tối thiểu 6 ký tự"
                    />
                    <button
                      type="button"
                      className="prof-pw-eye"
                      aria-label="Hiện/ẩn mật khẩu mới"
                      onClick={() => setShowPw(p => ({ ...p, next: !p.next }))}
                    >
                      {showPw.next ? <FaEyeSlash /> : <FaEye />}
                    </button>
                  </div>
                </div>

                <div className="prof-field">
                  <label><FaCheckCircle /> Xác nhận mật khẩu mới <span style={{ color: '#DC2626' }}>*</span></label>
                  <div className="prof-pw-wrap">
                    <input
                      type={showPw.confirm ? 'text' : 'password'}
                      required
                      value={passwordData.confirmPassword}
                      onChange={(e) => setPasswordData(prev => ({ ...prev, confirmPassword: e.target.value }))}
                      placeholder="Nhập lại mật khẩu mới"
                    />
                    <button
                      type="button"
                      className="prof-pw-eye"
                      aria-label="Hiện/ẩn xác nhận mật khẩu"
                      onClick={() => setShowPw(p => ({ ...p, confirm: !p.confirm }))}
                    >
                      {showPw.confirm ? <FaEyeSlash /> : <FaEye />}
                    </button>
                  </div>
                  {passwordData.confirmPassword && passwordData.confirmPassword !== passwordData.newPassword && (
                    <span style={{ display: 'block', marginTop: '0.35rem', fontSize: '0.76rem', color: '#DC2626', fontWeight: 700 }}>
                      Mật khẩu xác nhận chưa trùng khớp.
                    </span>
                  )}
                </div>
              </div>

              <aside className="prof-security-tips">
                <h4><FaShieldAlt style={{ color: '#2563EB' }} /> Khuyến nghị bảo mật</h4>
                <ul>
                  <li>Sử dụng tối thiểu 6 ký tự, kết hợp chữ cái và chữ số để tăng độ an toàn.</li>
                  <li>Không dùng lại mật khẩu mặc định ban đầu hoặc chia sẻ tài khoản cho người khác.</li>
                  <li>Nếu quên mật khẩu, có thể gửi yêu cầu cấp lại trực tiếp tại màn hình đăng nhập.</li>
                </ul>
              </aside>
            </div>

            <div className="prof-card-footer" style={{ justifyContent: 'flex-start' }}>
              <button type="submit" disabled={changingPassword} className="prof-btn navy">
                <FaKey /> {changingPassword ? 'Đang cập nhật...' : 'Đổi Mật Khẩu Ngay'}
              </button>
            </div>
          </form>
        )}
        </div>
      </main>

      <Footer />

      {/* AVATAR PICKER MODAL */}
      {showAvatarModal && (
        <div className="prof-modal-backdrop" onClick={() => setShowAvatarModal(false)}>
          <div className="prof-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Chọn ảnh đại diện">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #EDF2F7', paddingBottom: '0.85rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 900, color: '#0F2C59', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <FaCamera style={{ color: '#2563EB' }} /> Cập Nhật Ảnh Đại Diện
              </h3>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setShowAvatarModal(false)}
                style={{ backgroundColor: '#F1F5F9', border: 'none', borderRadius: '50%', width: 32, height: 32, display: 'grid', placeItems: 'center', cursor: 'pointer', color: '#64748B' }}
              >
                <FaTimes />
              </button>
            </div>

            <div>
              <div style={{ fontSize: '0.83rem', fontWeight: 800, color: '#0F2C59', marginBottom: '0.65rem' }}>
                1. Biểu tượng y tế có sẵn (tải nhanh, 0 KB dữ liệu)
              </div>
              <div className="prof-preset-grid">
                {AVATAR_PRESETS.map(preset => {
                  const selected = profileData.avatar_url === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={uploadingAvatar}
                      className="prof-preset-btn"
                      onClick={() => handleSelectPresetAvatar(preset.id)}
                      style={{
                        backgroundColor: preset.bg,
                        border: selected ? `2.5px solid ${preset.color}` : '1.5px solid #E2E8F0'
                      }}
                    >
                      <span style={{ fontSize: '1.75rem', lineHeight: 1 }}>{preset.icon}</span>
                      <span style={{ fontSize: '0.71rem', fontWeight: 800, color: preset.color, textAlign: 'center' }}>
                        {preset.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ borderTop: '1px solid #EDF2F7', paddingTop: '1rem' }}>
              <div style={{ fontSize: '0.83rem', fontWeight: 800, color: '#0F2C59', marginBottom: '0.55rem' }}>
                2. Tải ảnh từ thiết bị (tự động nén gọn 280×280px)
              </div>
              <label style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.6rem',
                backgroundColor: '#EFF6FF',
                color: '#1D4ED8',
                border: '1.5px dashed #93C5FD',
                borderRadius: '12px',
                padding: '0.9rem 1rem',
                cursor: uploadingAvatar ? 'not-allowed' : 'pointer',
                fontWeight: 800,
                fontSize: '0.85rem'
              }}>
                <FaCloudUploadAlt style={{ fontSize: '1.25rem' }} />
                {uploadingAvatar ? 'Đang xử lý ảnh...' : 'Chọn ảnh từ máy tính / điện thoại'}
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleFileUploadAvatar}
                  disabled={uploadingAvatar}
                  style={{ display: 'none' }}
                />
              </label>
            </div>

            {profileData.avatar_url && (
              <div style={{ borderTop: '1px solid #EDF2F7', paddingTop: '0.9rem', display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="prof-btn danger-soft"
                  disabled={uploadingAvatar}
                  onClick={() => handleSelectPresetAvatar('')}
                  style={{ padding: '0.48rem 0.9rem', fontSize: '0.8rem' }}
                >
                  <FaTrashAlt /> Đặt lại chữ cái mặc định
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default ProfilePage;
