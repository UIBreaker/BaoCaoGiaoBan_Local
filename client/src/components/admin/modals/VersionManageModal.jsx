import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  FaTimes,
  FaRocket,
  FaCodeBranch,
  FaPlus,
  FaTrash,
  FaEye,
  FaCheckCircle,
  FaExclamationCircle,
  FaInfoCircle,
  FaHistory,
  FaStar,
  FaMicrophoneAlt,
  FaTv,
  FaChartLine,
  FaWpforms,
  FaFilePdf,
  FaShieldAlt,
  FaSave,
  FaSpinner,
  FaCalendarAlt,
  FaUserTie,
  FaBug,
  FaBolt,
  FaPaintBrush,
  FaEdit,
  FaRobot,
  FaArrowUp,
  FaArrowDown,
  FaChevronDown,
  FaChevronUp,
  FaColumns,
  FaSearch,
  FaFileAlt,
  FaLayerGroup,
  FaSlidersH
} from 'react-icons/fa';
import changelogService, { DEFAULT_V2_CHANGELOG } from '../../../services/changelogService';
import VersionChangelogModal from '../../common/VersionChangelogModal';
import {
  SECTION_COLOR_THEMES,
  AVAILABLE_SECTION_ICONS,
  PATCH_TEMPLATE_SECTIONS,
  stripVersionPrefix,
  bumpSemver,
  getCurrentReleaseMonth,
  getThemeById,
  findThemeForSection,
  createEmptySection,
  sanitizeChangelogPayload,
  filterHistoryList
} from '../../../utils/changelogHelpers';
import './VersionManageModal.css';

const ICON_COMPONENTS = {
  FaStar,
  FaBug,
  FaBolt,
  FaPaintBrush,
  FaMicrophoneAlt,
  FaTv,
  FaChartLine,
  FaWpforms,
  FaFilePdf,
  FaShieldAlt,
  FaRocket,
  FaRobot
};

const renderSectionIcon = (iconName, style) => {
  const IconComp = ICON_COMPONENTS[iconName] || FaStar;
  return <IconComp style={style} />;
};

const cloneSections = (list) =>
  (Array.isArray(list) ? list : []).map(sec => ({
    ...sec,
    items: Array.isArray(sec.items) ? [...sec.items] : ['']
  }));

const VersionManageModal = ({ isOpen, onClose, onVersionPublished }) => {
  const [activeSubTab, setActiveSubTab] = useState('editor'); // 'editor' | 'history'
  const [showSplitPreview, setShowSplitPreview] = useState(true);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [historyList, setHistoryList] = useState([]);
  const [liveVersion, setLiveVersion] = useState(null);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [previewCustomData, setPreviewCustomData] = useState(null);
  const [notice, setNotice] = useState(null); // { tone: 'success' | 'error' | 'info', text: string }
  const [loadedFromVersion, setLoadedFromVersion] = useState(null);
  const [collapsedSections, setCollapsedSections] = useState({});

  // History filters
  const [historyQuery, setHistoryQuery] = useState('');
  const [historyTypeFilter, setHistoryTypeFilter] = useState('all');

  // Form State
  const [version, setVersion] = useState('2.0.0');
  const [title, setTitle] = useState('NHẬT KÝ PHIÊN BẢN v2.0.0');
  const [releaseDate, setReleaseDate] = useState(getCurrentReleaseMonth());
  const [author, setAuthor] = useState('Nguyễn Vũ Nhật Nam (Phòng KHNV)');
  const [isMajor, setIsMajor] = useState(true);
  const [summary, setSummary] = useState(DEFAULT_V2_CHANGELOG.summary);
  const [sections, setSections] = useState(() => cloneSections(DEFAULT_V2_CHANGELOG.sections));

  const itemInputRefs = useRef({});
  const noticeTimerRef = useRef(null);

  const showNotice = (tone, text, autoDismissMs = tone === 'error' ? 0 : 4500) => {
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    setNotice({ tone, text });
    if (autoDismissMs > 0) {
      noticeTimerRef.current = setTimeout(() => setNotice(null), autoDismissMs);
    }
  };

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setNotice(null);
    setConfirmDeleteId(null);
    setLoadedFromVersion(null);
    loadLatestData();
    loadHistory();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !showPreviewModal) {
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose, showPreviewModal]);

  const loadLatestData = async () => {
    try {
      setLoading(true);
      const data = await changelogService.getLatestChangelog();
      if (data) {
        const cleanVer = stripVersionPrefix(data.version || '2.0.0');
        setLiveVersion(cleanVer);
        setVersion(cleanVer);
        setTitle(data.title || `NHẬT KÝ PHIÊN BẢN v${cleanVer}`);
        setReleaseDate(data.release_date || getCurrentReleaseMonth());
        setAuthor(data.author || 'Nguyễn Vũ Nhật Nam (Phòng KHNV)');
        setIsMajor(data.is_major !== false);
        setSummary(data.summary || '');
        if (Array.isArray(data.sections) && data.sections.length > 0) {
          setSections(cloneSections(data.sections));
        }
      }
    } catch (err) {
      console.warn('Lỗi tải dữ liệu phiên bản mới nhất:', err);
      showNotice('error', 'Không thể tải dữ liệu phiên bản hiện tại. Đang hiển thị mẫu mặc định.');
    } finally {
      setLoading(false);
    }
  };

  const loadHistory = async () => {
    try {
      const res = await changelogService.getChangelogHistory();
      if (res?.success && Array.isArray(res.data)) {
        setHistoryList(res.data);
        if (res.data[0]?.version) {
          setLiveVersion(stripVersionPrefix(res.data[0].version));
        }
      }
    } catch (err) {
      console.warn('Lỗi tải lịch sử phiên bản:', err);
    }
  };

  const syncStandardTitleVersion = (nextVersion, nextIsMajor) => {
    const clean = stripVersionPrefix(nextVersion);
    if (!clean) return;
    if (/^(NHẬT KÝ PHIÊN BẢN|BẢN VÁ & TỐI ƯU HỆ THỐNG|CẬP NHẬT HỆ THỐNG)\s+v[\d.]+/i.test(title.trim())) {
      setTitle(nextIsMajor ? `NHẬT KÝ PHIÊN BẢN v${clean}` : `BẢN VÁ & TỐI ƯU HỆ THỐNG v${clean}`);
    }
  };

  const handleBumpVersion = (level) => {
    const base = version.trim() || liveVersion || '2.0.0';
    const next = bumpSemver(base, level);
    const nextMajor = level === 'major' ? true : level === 'patch' ? false : isMajor;
    setVersion(next);
    setIsMajor(nextMajor);
    setReleaseDate(getCurrentReleaseMonth());
    syncStandardTitleVersion(next, nextMajor);
    setLoadedFromVersion(null);
  };

  const handleCreateBlankDraft = () => {
    const nextVer = bumpSemver(liveVersion || version, 'patch');
    setVersion(nextVer);
    setIsMajor(false);
    setTitle(`BẢN VÁ & TỐI ƯU HỆ THỐNG v${nextVer}`);
    setReleaseDate(getCurrentReleaseMonth());
    setSummary('');
    setSections([createEmptySection(false)]);
    setCollapsedSections({});
    setLoadedFromVersion(null);
    showNotice('info', `Đã tạo bản nháp mới v${nextVer}. Hãy điền nội dung thay đổi và công bố.`);
  };

  const handleApplyMajorTemplate = () => {
    const targetVer = stripVersionPrefix(version) || bumpSemver(liveVersion || '2.0.0', 'major');
    setIsMajor(true);
    setVersion(targetVer);
    setTitle(`NHẬT KÝ PHIÊN BẢN v${targetVer}`);
    setReleaseDate(getCurrentReleaseMonth());
    setSummary('Chào mừng đến với bản cập nhật lớn với nhiều tính năng và cải tiến toàn diện cho hệ thống giao ban.');
    setSections(cloneSections(DEFAULT_V2_CHANGELOG.sections));
    setCollapsedSections({});
    setLoadedFromVersion(null);
    showNotice('info', 'Đã áp dụng cấu trúc mẫu Bản Cập Nhật Lớn.');
  };

  const handleApplyPatchTemplate = () => {
    const targetVer = stripVersionPrefix(version) || bumpSemver(liveVersion || '2.0.0', 'patch');
    setIsMajor(false);
    setVersion(targetVer);
    setTitle(`BẢN VÁ & TỐI ƯU HỆ THỐNG v${targetVer}`);
    setReleaseDate(getCurrentReleaseMonth());
    setSummary('Bản cập nhật định kỳ tập trung sửa lỗi, tối ưu tốc độ xử lý và nâng cao độ ổn định hệ thống.');
    setSections(cloneSections(PATCH_TEMPLATE_SECTIONS));
    setCollapsedSections({});
    setLoadedFromVersion(null);
    showNotice('info', 'Đã áp dụng cấu trúc mẫu Bản Vá Lỗi & Tối Ưu.');
  };

  const handleAddSection = () => {
    const nextIdx = sections.length;
    setSections(prev => [...prev, createEmptySection(isMajor)]);
    setCollapsedSections(prev => ({ ...prev, [nextIdx]: false }));
  };

  const handleUpdateSection = (idx, field, val) => {
    setSections(prev => {
      const copy = [...prev];
      copy[idx] = { ...copy[idx], [field]: val };
      return copy;
    });
  };

  const handleUpdateSectionTheme = (idx, themeId) => {
    const theme = getThemeById(themeId);
    setSections(prev => {
      const copy = [...prev];
      copy[idx] = {
        ...copy[idx],
        iconColor: theme.iconColor,
        bg: theme.bg,
        border: theme.border,
        badgeBg: theme.badgeBg
      };
      return copy;
    });
  };

  const handleMoveSection = (idx, direction) => {
    const target = idx + direction;
    if (target < 0 || target >= sections.length) return;
    setSections(prev => {
      const copy = [...prev];
      [copy[idx], copy[target]] = [copy[target], copy[idx]];
      return copy;
    });
    setCollapsedSections(prev => ({
      ...prev,
      [idx]: prev[target],
      [target]: prev[idx]
    }));
  };

  const handleRemoveSection = (idx) => {
    if (sections.length <= 1) {
      showNotice('error', 'Bản cập nhật cần tối thiểu 1 nhóm nội dung.');
      return;
    }
    setSections(prev => prev.filter((_, i) => i !== idx));
    setCollapsedSections({});
  };

  const toggleAllSections = () => {
    const allCollapsed = sections.every((_, idx) => collapsedSections[idx]);
    const next = {};
    sections.forEach((_, idx) => {
      next[idx] = !allCollapsed;
    });
    setCollapsedSections(next);
  };

  const focusItemInput = (secIdx, itemIdx) => {
    requestAnimationFrame(() => {
      const el = itemInputRefs.current[`${secIdx}-${itemIdx}`];
      if (el) el.focus();
    });
  };

  const handleAddItemToSection = (secIdx, insertAt = null) => {
    const currentLen = sections[secIdx]?.items?.length || 0;
    const targetIdx = insertAt === null ? currentLen : insertAt;
    setSections(prev => {
      const copy = [...prev];
      const items = [...(copy[secIdx].items || [])];
      items.splice(targetIdx, 0, '');
      copy[secIdx] = { ...copy[secIdx], items };
      return copy;
    });
    focusItemInput(secIdx, targetIdx);
  };

  const handleUpdateItem = (secIdx, itemIdx, val) => {
    setSections(prev => {
      const copy = [...prev];
      const itemsCopy = [...(copy[secIdx].items || [])];
      itemsCopy[itemIdx] = val;
      copy[secIdx] = { ...copy[secIdx], items: itemsCopy };
      return copy;
    });
  };

  const handleRemoveItem = (secIdx, itemIdx) => {
    const currentItems = sections[secIdx]?.items || [];
    if (currentItems.length <= 1) {
      handleUpdateItem(secIdx, 0, '');
      return;
    }
    setSections(prev => {
      const copy = [...prev];
      copy[secIdx] = {
        ...copy[secIdx],
        items: copy[secIdx].items.filter((_, i) => i !== itemIdx)
      };
      return copy;
    });
  };

  const handleItemKeyDown = (e, secIdx, itemIdx) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAddItemToSection(secIdx, itemIdx + 1);
    } else if (e.key === 'Backspace' && !sections[secIdx].items[itemIdx] && sections[secIdx].items.length > 1) {
      e.preventDefault();
      handleRemoveItem(secIdx, itemIdx);
      focusItemInput(secIdx, Math.max(0, itemIdx - 1));
    }
  };

  const handleApplyHistoryToEditor = (item) => {
    const cleanVer = stripVersionPrefix(item.version);
    setVersion(cleanVer);
    setTitle(item.title || `NHẬT KÝ PHIÊN BẢN v${cleanVer}`);
    setReleaseDate(item.release_date || getCurrentReleaseMonth());
    setAuthor(item.author || 'Nguyễn Vũ Nhật Nam (Phòng KHNV)');
    setIsMajor(Boolean(item.is_major));
    setSummary(item.summary || '');
    if (Array.isArray(item.sections) && item.sections.length > 0) {
      setSections(cloneSections(item.sections));
    } else {
      setSections([createEmptySection(Boolean(item.is_major))]);
    }
    setCollapsedSections({});
    setLoadedFromVersion(cleanVer);
    setActiveSubTab('editor');
    showNotice('info', `Đã nạp dữ liệu phiên bản v${cleanVer} vào trình soạn thảo.`);
  };

  const handlePreviewHistoryItem = (item) => {
    setPreviewCustomData(item);
    setShowPreviewModal(true);
  };

  const handleDeleteHistoryItem = async (item) => {
    try {
      setDeletingId(item.id);
      const res = await changelogService.deleteChangelog(item.id);
      if (res?.success) {
        const remaining = historyList.filter(h => h.id !== item.id);
        setHistoryList(remaining);
        setConfirmDeleteId(null);
        setLiveVersion(remaining[0]?.version ? stripVersionPrefix(remaining[0].version) : null);
        showNotice('success', `Đã xóa bản ghi phiên bản v${stripVersionPrefix(item.version)} khỏi CSDL.`);
        if (onVersionPublished) onVersionPublished();
      } else {
        showNotice('error', res?.error || 'Không thể xóa bản ghi phiên bản.');
      }
    } catch (err) {
      console.error('Lỗi khi xóa bản ghi phiên bản:', err);
      showNotice('error', 'Lỗi máy chủ khi xóa bản ghi phiên bản.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleSaveAndPublish = async () => {
    const check = sanitizeChangelogPayload({
      version,
      title,
      releaseDate,
      author,
      isMajor,
      summary,
      sections
    });

    if (!check.valid) {
      showNotice('error', check.error);
      return;
    }

    try {
      setSaving(true);
      const res = await changelogService.publishChangelog(check.payload);
      if (res?.success) {
        setVersion(check.payload.version);
        setLiveVersion(check.payload.version);
        setLoadedFromVersion(null);
        showNotice('success', `Đã công bố thành công phiên bản v${check.payload.version}! Người dùng đã có thể xem ngay ngoài trang đăng nhập.`);
        loadHistory();
        if (onVersionPublished) onVersionPublished(res.data);
      } else {
        showNotice('error', res?.error || 'Không thể lưu phiên bản cập nhật.');
      }
    } catch (err) {
      console.error('Lỗi khi lưu phiên bản:', err);
      showNotice('error', 'Lỗi máy chủ khi lưu phiên bản cập nhật.');
    } finally {
      setSaving(false);
    }
  };

  const filteredHistory = useMemo(
    () => filterHistoryList(historyList, { query: historyQuery, typeFilter: historyTypeFilter }),
    [historyList, historyQuery, historyTypeFilter]
  );

  const totalItemsCount = useMemo(
    () => sections.reduce((sum, s) => sum + (Array.isArray(s.items) ? s.items.filter(i => i.trim()).length : 0), 0),
    [sections]
  );

  const allSectionsCollapsed = sections.length > 0 && sections.every((_, idx) => collapsedSections[idx]);
  const liveRecordId = historyList[0]?.id ?? null;

  if (!isOpen) return null;

  const cleanVersionDisplay = stripVersionPrefix(version) || '2.0.0';
  const currentEditorPreviewData = {
    version: cleanVersionDisplay,
    title: title.trim() || `NHẬT KÝ PHIÊN BẢN v${cleanVersionDisplay}`,
    release_date: releaseDate.trim() || getCurrentReleaseMonth(),
    author: author.trim() || 'Nguyễn Vũ Nhật Nam (Phòng KHNV)',
    is_major: isMajor,
    summary: summary.trim(),
    sections: sections.map(sec => ({
      ...sec,
      items: (sec.items || []).filter(i => i.trim())
    }))
  };

  const modalNode = (
    <div
      className="vm-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose?.();
      }}
    >
      <div
        className={`vm-dialog ${activeSubTab === 'editor' && showSplitPreview ? 'is-split' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="Quản lý phiên bản và nhật ký cập nhật"
      >
        {/* Header */}
        <header className="vm-header">
          <div className="vm-header-left">
            <div className="vm-header-icon">
              <FaRocket />
            </div>
            <div className="vm-header-titles">
              <div className="vm-header-title-row">
                <h3>QUẢN LÝ PHIÊN BẢN & NHẬT KÝ CẬP NHẬT</h3>
                {liveVersion && (
                  <span className="vm-live-pill" title="Phiên bản đang hiển thị ngoài trang đăng nhập">
                    <span className="vm-live-dot" />
                    Đang phát hành: v{liveVersion}
                  </span>
                )}
              </div>
              <p>Soạn thảo nhật ký cập nhật, kiểm soát hiển thị trang đăng nhập và quản lý lịch sử phát hành</p>
            </div>
          </div>

          <button
            type="button"
            className="vm-close-btn"
            onClick={onClose}
            aria-label="Đóng cửa sổ quản lý phiên bản"
          >
            <FaTimes />
          </button>
        </header>

        {/* Subtabs & Quick Actions Toolbar */}
        <div className="vm-toolbar">
          <div className="vm-segmented" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'editor'}
              className={`vm-seg-btn ${activeSubTab === 'editor' ? 'is-active' : ''}`}
              onClick={() => setActiveSubTab('editor')}
            >
              <FaEdit /> Soạn thảo phiên bản
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'history'}
              className={`vm-seg-btn ${activeSubTab === 'history' ? 'is-active' : ''}`}
              onClick={() => {
                setActiveSubTab('history');
                loadHistory();
              }}
            >
              <FaHistory /> Lịch sử phát hành
              <span className="vm-count-badge">{historyList.length}</span>
            </button>
          </div>

          {activeSubTab === 'editor' && (
            <div className="vm-toolbar-actions">
              <button
                type="button"
                className="vm-chip-btn"
                onClick={handleCreateBlankDraft}
                title="Tạo bản nháp mới với số phiên bản tự tăng"
              >
                <FaFileAlt /> Bản mới
              </button>
              <button
                type="button"
                className="vm-chip-btn is-major"
                onClick={handleApplyMajorTemplate}
                title="Áp dụng mẫu cấu trúc Bản Cập Nhật Lớn"
              >
                <FaStar /> Mẫu Bản Lớn
              </button>
              <button
                type="button"
                className="vm-chip-btn is-patch"
                onClick={handleApplyPatchTemplate}
                title="Áp dụng mẫu cấu trúc Bản Vá Lỗi & Tối Ưu"
              >
                <FaBug /> Mẫu Bản Vá
              </button>
              <button
                type="button"
                className={`vm-chip-btn vm-split-toggle-btn ${showSplitPreview ? 'is-active' : ''}`}
                aria-pressed={showSplitPreview}
                onClick={() => setShowSplitPreview(v => !v)}
                title="Bật hoặc tắt khung xem trước trực tiếp bên phải"
              >
                <FaColumns /> Xem trực tiếp
              </button>
            </div>
          )}
        </div>

        {/* Inline Status Notice */}
        {notice && (
          <div className={`vm-notice tone-${notice.tone}`} role="status">
            <div className="vm-notice-left">
              {notice.tone === 'success' && <FaCheckCircle />}
              {notice.tone === 'error' && <FaExclamationCircle />}
              {notice.tone === 'info' && <FaInfoCircle />}
              <span>{notice.text}</span>
            </div>
            <button
              type="button"
              className="vm-notice-close"
              onClick={() => setNotice(null)}
              aria-label="Đóng thông báo"
            >
              <FaTimes />
            </button>
          </div>
        )}

        {/* Main Workspace Body */}
        <div className="vm-body">
          {activeSubTab === 'editor' ? (
            <>
              <div className="vm-editor-pane">
                {loading ? (
                  <div className="vm-skeleton-stack" aria-busy="true">
                    <div className="vm-skeleton-box" style={{ height: '120px' }} />
                    <div className="vm-skeleton-box" style={{ height: '95px' }} />
                    <div className="vm-skeleton-box" style={{ height: '190px' }} />
                  </div>
                ) : (
                  <>
                    {loadedFromVersion && (
                      <div className="vm-source-banner">
                        <span>
                          Đang chỉnh sửa dựa trên bản <strong>v{loadedFromVersion}</strong> — khi nhấn Công bố sẽ lưu thành bản phát hành mới nhất.
                        </span>
                        <button type="button" onClick={handleCreateBlankDraft}>
                          Tạo bản mới từ đầu
                        </button>
                      </div>
                    )}

                    {/* Card 1: Release Metadata */}
                    <section className="vm-card">
                      <div className="vm-card-header">
                        <div className="vm-card-title">
                          <FaCodeBranch /> Thông tin phiên bản
                        </div>
                      </div>

                      <div className="vm-grid-meta">
                        <div className="vm-field">
                          <label className="vm-label" htmlFor="vm-version-input">
                            Số phiên bản <span className="req">*</span>
                          </label>
                          <div className="vm-version-wrap">
                            <span className="vm-version-prefix">v</span>
                            <input
                              id="vm-version-input"
                              type="text"
                              value={version}
                              onChange={(e) => setVersion(e.target.value)}
                              placeholder="2.0.1"
                            />
                          </div>
                          <div className="vm-bump-row" title="Tăng nhanh số phiên bản theo chuẩn SemVer">
                            <button type="button" className="vm-bump-chip" onClick={() => handleBumpVersion('patch')}>
                              +Patch
                            </button>
                            <button type="button" className="vm-bump-chip" onClick={() => handleBumpVersion('minor')}>
                              +Minor
                            </button>
                            <button type="button" className="vm-bump-chip" onClick={() => handleBumpVersion('major')}>
                              +Major
                            </button>
                          </div>
                        </div>

                        <div className="vm-field">
                          <div className="vm-field-head">
                            <label className="vm-label" htmlFor="vm-date-input">Ngày phát hành</label>
                            <button
                              type="button"
                              className="vm-inline-link"
                              onClick={() => setReleaseDate(getCurrentReleaseMonth())}
                            >
                              Tháng này
                            </button>
                          </div>
                          <input
                            id="vm-date-input"
                            className="vm-input"
                            type="text"
                            value={releaseDate}
                            onChange={(e) => setReleaseDate(e.target.value)}
                            placeholder="Tháng 12/2026"
                          />
                        </div>

                        <div className="vm-field">
                          <label className="vm-label" htmlFor="vm-author-input">Tác giả / Đơn vị</label>
                          <input
                            id="vm-author-input"
                            className="vm-input"
                            type="text"
                            value={author}
                            onChange={(e) => setAuthor(e.target.value)}
                            placeholder="Nguyễn Vũ Nhật Nam (Phòng KHNV)"
                          />
                        </div>
                      </div>

                      <div className="vm-stack-md">
                        <div className="vm-field">
                          <label className="vm-label" htmlFor="vm-title-input">
                            Tiêu đề bản cập nhật <span className="req">*</span>
                          </label>
                          <input
                            id="vm-title-input"
                            className="vm-input"
                            type="text"
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            placeholder="Ví dụ: NHẬT KÝ PHIÊN BẢN v2.1.0"
                            style={{ fontWeight: 700 }}
                          />
                        </div>

                        <div className="vm-field">
                          <label className="vm-label" htmlFor="vm-summary-input">
                            Lời tựa / Tóm tắt ngắn
                          </label>
                          <textarea
                            id="vm-summary-input"
                            className="vm-textarea"
                            rows={2}
                            value={summary}
                            onChange={(e) => setSummary(e.target.value)}
                            placeholder="Mô tả ngắn gọn điểm nổi bật hoặc mục tiêu chính của bản cập nhật này..."
                          />
                        </div>
                      </div>
                    </section>

                    {/* Card 2: Login Display Mode */}
                    <section className="vm-card">
                      <div className="vm-card-header">
                        <div className="vm-card-title">
                          <FaSlidersH /> Chế độ hiển thị ngoài Trang Đăng Nhập
                        </div>
                      </div>

                      <div className="vm-mode-grid" role="radiogroup" aria-label="Loại bản cập nhật">
                        <button
                          type="button"
                          role="radio"
                          aria-checked={isMajor}
                          className={`vm-mode-card mode-major ${isMajor ? 'is-selected' : ''}`}
                          onClick={() => setIsMajor(true)}
                        >
                          <div className="vm-mode-icon"><FaRocket /></div>
                          <div>
                            <div className="vm-mode-title">Bản cập nhật lớn (Major)</div>
                            <p className="vm-mode-desc">
                              Bật hiệu ứng nổi bật, huy hiệu &ldquo;MỚI&rdquo; và nhấn mạnh ngoài trang đăng nhập để mọi khoa phòng chú ý.
                            </p>
                          </div>
                        </button>

                        <button
                          type="button"
                          role="radio"
                          aria-checked={!isMajor}
                          className={`vm-mode-card mode-patch ${!isMajor ? 'is-selected' : ''}`}
                          onClick={() => setIsMajor(false)}
                        >
                          <div className="vm-mode-icon"><FaCodeBranch /></div>
                          <div>
                            <div className="vm-mode-title">Bản vá hệ thống (Patch)</div>
                            <p className="vm-mode-desc">
                              Hiển thị phẳng, tinh gọn và không nhấp nháy — phù hợp cho các bản sửa lỗi, tối ưu định kỳ.
                            </p>
                          </div>
                        </button>
                      </div>
                    </section>

                    {/* Card 3: Changelog Sections Builder */}
                    <section className="vm-card">
                      <div className="vm-card-header">
                        <div className="vm-card-title">
                          <FaLayerGroup /> Nhóm nội dung thay đổi ({sections.length})
                        </div>
                        <div className="vm-sections-actions">
                          {sections.length > 1 && (
                            <button
                              type="button"
                              className="vm-chip-btn"
                              onClick={toggleAllSections}
                            >
                              {allSectionsCollapsed ? <FaChevronDown /> : <FaChevronUp />}
                              {allSectionsCollapsed ? 'Mở rộng tất cả' : 'Thu gọn tất cả'}
                            </button>
                          )}
                          <button
                            type="button"
                            className="vm-btn-add-section"
                            onClick={handleAddSection}
                          >
                            <FaPlus /> Thêm nhóm mới
                          </button>
                        </div>
                      </div>

                      <div className="vm-sections-list">
                        {sections.map((sec, sIdx) => {
                          const isCollapsed = Boolean(collapsedSections[sIdx]);
                          const activeThemeId = findThemeForSection(sec);
                          const accentColor = sec.iconColor || '#0284C7';
                          const filledItemsCount = (sec.items || []).filter(i => i.trim()).length;

                          return (
                            <div
                              key={sIdx}
                              className={`vm-sec-card ${isCollapsed ? 'is-collapsed' : ''}`}
                              style={{ borderLeftColor: accentColor }}
                            >
                              {/* Section Header Row */}
                              <div className="vm-sec-head">
                                <div className="vm-sec-head-left">
                                  <div
                                    className="vm-sec-icon-box"
                                    style={{
                                      backgroundColor: sec.bg || '#EFF6FF',
                                      borderColor: sec.border || '#BFDBFE',
                                      color: accentColor
                                    }}
                                  >
                                    {renderSectionIcon(sec.iconName)}
                                  </div>
                                  <input
                                    type="text"
                                    className="vm-sec-title-input"
                                    value={sec.title}
                                    onChange={(e) => handleUpdateSection(sIdx, 'title', e.target.value)}
                                    placeholder="Nhập tiêu đề nhóm tính năng / bản vá..."
                                    aria-label={`Tiêu đề nhóm ${sIdx + 1}`}
                                  />
                                  <span className="vm-sec-pill-count">{filledItemsCount} mục</span>
                                </div>

                                <div className="vm-sec-controls">
                                  <button
                                    type="button"
                                    className="vm-icon-btn"
                                    disabled={sIdx === 0}
                                    onClick={() => handleMoveSection(sIdx, -1)}
                                    title="Di chuyển lên"
                                    aria-label="Di chuyển nhóm lên"
                                  >
                                    <FaArrowUp />
                                  </button>
                                  <button
                                    type="button"
                                    className="vm-icon-btn"
                                    disabled={sIdx === sections.length - 1}
                                    onClick={() => handleMoveSection(sIdx, 1)}
                                    title="Di chuyển xuống"
                                    aria-label="Di chuyển nhóm xuống"
                                  >
                                    <FaArrowDown />
                                  </button>
                                  <button
                                    type="button"
                                    className="vm-icon-btn"
                                    onClick={() => setCollapsedSections(prev => ({ ...prev, [sIdx]: !prev[sIdx] }))}
                                    title={isCollapsed ? 'Mở rộng nhóm' : 'Thu gọn nhóm'}
                                    aria-label={isCollapsed ? 'Mở rộng nhóm' : 'Thu gọn nhóm'}
                                  >
                                    {isCollapsed ? <FaChevronDown /> : <FaChevronUp />}
                                  </button>
                                  <button
                                    type="button"
                                    className="vm-icon-btn is-danger"
                                    onClick={() => handleRemoveSection(sIdx)}
                                    title="Xóa nhóm này"
                                    aria-label="Xóa nhóm"
                                  >
                                    <FaTrash />
                                  </button>
                                </div>
                              </div>

                              {/* Section Expandable Body */}
                              {!isCollapsed && (
                                <div className="vm-sec-body">
                                  <div className="vm-sec-config-row">
                                    <div className="vm-field">
                                      <label className="vm-label">Biểu tượng</label>
                                      <select
                                        className="vm-select"
                                        value={sec.iconName || 'FaStar'}
                                        onChange={(e) => handleUpdateSection(sIdx, 'iconName', e.target.value)}
                                      >
                                        {AVAILABLE_SECTION_ICONS.map(ic => (
                                          <option key={ic.id} value={ic.id}>{ic.label}</option>
                                        ))}
                                      </select>
                                    </div>

                                    <div className="vm-field">
                                      <label className="vm-label">Nhãn huy hiệu (Badge)</label>
                                      <input
                                        type="text"
                                        className="vm-input"
                                        value={sec.badge || ''}
                                        onChange={(e) => handleUpdateSection(sIdx, 'badge', e.target.value)}
                                        placeholder="Nổi bật, Bản vá, Tối ưu..."
                                      />
                                    </div>

                                    <div className="vm-field">
                                      <label className="vm-label">Màu sắc</label>
                                      <div className="vm-swatches" role="radiogroup" aria-label="Chọn màu nhóm">
                                        {SECTION_COLOR_THEMES.map(theme => (
                                          <button
                                            key={theme.id}
                                            type="button"
                                            className={`vm-swatch ${activeThemeId === theme.id ? 'is-active' : ''}`}
                                            style={{ backgroundColor: theme.iconColor, color: theme.iconColor }}
                                            onClick={() => handleUpdateSectionTheme(sIdx, theme.id)}
                                            title={theme.label}
                                            aria-label={theme.label}
                                            aria-checked={activeThemeId === theme.id}
                                            role="radio"
                                          />
                                        ))}
                                      </div>
                                    </div>
                                  </div>

                                  <div className="vm-items-label-row">
                                    <span>Chi tiết thay đổi ({filledItemsCount})</span>
                                    <span className="vm-items-hint">Nhấn Enter để thêm dòng nhanh</span>
                                  </div>

                                  <div className="vm-items-list">
                                    {Array.isArray(sec.items) && sec.items.map((item, iIdx) => (
                                      <div key={iIdx} className="vm-item-row">
                                        <span className="vm-item-bullet">{iIdx + 1}</span>
                                        <input
                                          ref={(el) => { itemInputRefs.current[`${sIdx}-${iIdx}`] = el; }}
                                          type="text"
                                          className="vm-item-input"
                                          value={item}
                                          onChange={(e) => handleUpdateItem(sIdx, iIdx, e.target.value)}
                                          onKeyDown={(e) => handleItemKeyDown(e, sIdx, iIdx)}
                                          placeholder="Mô tả cụ thể tính năng mới hoặc lỗi đã khắc phục..."
                                        />
                                        <button
                                          type="button"
                                          className="vm-icon-btn is-danger"
                                          onClick={() => handleRemoveItem(sIdx, iIdx)}
                                          title="Xóa dòng này"
                                          aria-label="Xóa dòng"
                                        >
                                          <FaTimes />
                                        </button>
                                      </div>
                                    ))}
                                  </div>

                                  <button
                                    type="button"
                                    className="vm-btn-add-item"
                                    onClick={() => handleAddItemToSection(sIdx)}
                                  >
                                    <FaPlus style={{ fontSize: '0.68rem' }} /> Thêm mục thay đổi
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  </>
                )}
              </div>

              {/* Live Split Preview Pane (Desktop) */}
              {showSplitPreview && (
                <aside className="vm-preview-pane" aria-label="Xem trước trực tiếp">
                  <div>
                    <div className="vm-preview-block-label">
                      <span>Thẻ ngoài Trang Đăng Nhập</span>
                      <span>{isMajor ? 'Chế độ Nổi bật' : 'Chế độ Thanh lịch'}</span>
                    </div>
                    <div className="vm-login-badge-stage">
                      <div className={`vm-mini-login-badge ${isMajor ? 'is-major' : 'is-patch'}`}>
                        <div
                          className="vm-mini-badge-kicker"
                          style={{ color: isMajor ? '#1E40AF' : '#475569' }}
                        >
                          <FaCodeBranch style={{ color: isMajor ? '#0284C7' : '#64748B' }} /> Phiên bản
                        </div>
                        <div
                          className="vm-mini-badge-ver"
                          style={{ color: isMajor ? '#0F2C59' : '#334155' }}
                        >
                          v{cleanVersionDisplay}
                          {isMajor ? (
                            <span className="vm-mini-badge-tag-major">MỚI</span>
                          ) : (
                            <span className="vm-mini-badge-tag-patch">Bản vá</span>
                          )}
                        </div>
                        <div
                          className="vm-mini-badge-cta"
                          style={{ color: isMajor ? '#0284C7' : '#64748B' }}
                        >
                          {isMajor ? 'Xem có gì mới →' : 'Xem chi tiết →'}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="vm-preview-block-label">
                      <span>Xem trước Nhật ký cập nhật</span>
                      <button
                        type="button"
                        className="vm-inline-link"
                        onClick={() => {
                          setPreviewCustomData(currentEditorPreviewData);
                          setShowPreviewModal(true);
                        }}
                      >
                        Mở lớn ↗
                      </button>
                    </div>

                    <div className="vm-preview-sheet">
                      <div className={`vm-preview-sheet-head ${isMajor ? 'is-major' : 'is-patch'}`}>
                        <div className="vm-preview-sheet-title">{currentEditorPreviewData.title}</div>
                        <div style={{ fontSize: '0.68rem', opacity: 0.85, marginTop: '3px' }}>
                          {isMajor ? 'Bản cập nhật lớn' : 'Bản vá hệ thống'} • v{cleanVersionDisplay}
                        </div>
                      </div>

                      <div className="vm-preview-sheet-meta">
                        <span><FaCalendarAlt style={{ color: '#0284C7', marginRight: 4 }} />{currentEditorPreviewData.release_date}</span>
                        <span><FaUserTie style={{ color: '#059669', marginRight: 4 }} />{currentEditorPreviewData.author}</span>
                      </div>

                      <div className="vm-preview-sheet-body">
                        {currentEditorPreviewData.summary && (
                          <div
                            className="vm-preview-summary"
                            style={{
                              background: isMajor ? '#F0F9FF' : '#F8FAFC',
                              border: `1px solid ${isMajor ? '#BAE6FD' : '#E2E8F0'}`,
                              color: isMajor ? '#0369A1' : '#334155'
                            }}
                          >
                            {currentEditorPreviewData.summary}
                          </div>
                        )}

                        {sections.map((sec, idx) => {
                          const visibleItems = (sec.items || []).filter(i => i.trim());
                          return (
                            <div
                              key={idx}
                              className="vm-preview-sec"
                              style={{
                                backgroundColor: sec.bg || '#F8FAFC',
                                borderColor: sec.border || '#E2E8F0'
                              }}
                            >
                              <div className="vm-preview-sec-head">
                                <div className="vm-preview-sec-title">
                                  {renderSectionIcon(sec.iconName, { color: sec.iconColor || '#0284C7', flexShrink: 0 })}
                                  <span>{sec.title || `Nhóm #${idx + 1}`}</span>
                                </div>
                                {sec.badge && (
                                  <span
                                    className="vm-preview-sec-badge"
                                    style={{ backgroundColor: sec.badgeBg || sec.iconColor || '#0284C7' }}
                                  >
                                    {sec.badge}
                                  </span>
                                )}
                              </div>
                              {visibleItems.length > 0 ? (
                                <ul>
                                  {visibleItems.map((it, iIdx) => (
                                    <li key={iIdx}>{it}</li>
                                  ))}
                                </ul>
                              ) : (
                                <div style={{ fontSize: '0.72rem', color: '#94A3B8', fontStyle: 'italic' }}>
                                  Chưa có mục chi tiết...
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </aside>
              )}
            </>
          ) : (
            /* History Timeline Subtab */
            <div className="vm-history-pane">
              <div className="vm-history-bar">
                <div className="vm-search-box">
                  <FaSearch />
                  <input
                    type="text"
                    value={historyQuery}
                    onChange={(e) => setHistoryQuery(e.target.value)}
                    placeholder="Tìm phiên bản, tiêu đề, tác giả..."
                    aria-label="Tìm trong lịch sử phiên bản"
                  />
                </div>

                <div className="vm-filter-pills" role="group" aria-label="Lọc loại bản cập nhật">
                  {[
                    { id: 'all', label: `Tất cả (${historyList.length})` },
                    { id: 'major', label: 'Bản lớn' },
                    { id: 'patch', label: 'Bản vá' }
                  ].map(f => (
                    <button
                      key={f.id}
                      type="button"
                      className={`vm-chip-btn ${historyTypeFilter === f.id ? 'is-active' : ''}`}
                      aria-pressed={historyTypeFilter === f.id}
                      onClick={() => setHistoryTypeFilter(f.id)}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredHistory.length === 0 ? (
                <div className="vm-empty">
                  <div className="vm-empty-icon"><FaHistory /></div>
                  <h4>{historyList.length === 0 ? 'Chưa có lịch sử phiên bản nào' : 'Không tìm thấy phiên bản phù hợp'}</h4>
                  <p>
                    {historyList.length === 0
                      ? 'Hãy soạn thảo và công bố phiên bản đầu tiên ở tab Soạn thảo phiên bản.'
                      : 'Thử thay đổi từ khóa hoặc bộ lọc loại bản cập nhật.'}
                  </p>
                </div>
              ) : (
                <div className="vm-timeline">
                  {filteredHistory.map(h => {
                    const isLive = h.id === liveRecordId;
                    const isConfirming = confirmDeleteId === h.id;
                    const secList = Array.isArray(h.sections) ? h.sections : [];

                    return (
                      <article
                        key={h.id}
                        className={`vm-history-item ${h.is_major ? 'is-major' : ''} ${isLive ? 'is-live' : ''}`}
                      >
                        <span className="vm-timeline-node" aria-hidden="true" />

                        <div className="vm-history-main">
                          <div className="vm-history-top">
                            <span className="vm-history-ver">v{stripVersionPrefix(h.version)}</span>
                            {isLive && (
                              <span className="vm-badge live">
                                <span className="vm-live-dot" /> Đang phát hành
                              </span>
                            )}
                            <span className={`vm-badge ${h.is_major ? 'major' : 'patch'}`}>
                              {h.is_major ? 'Bản lớn' : 'Bản vá'}
                            </span>
                          </div>

                          <div className="vm-history-title">{h.title}</div>
                          {h.summary && <p className="vm-history-summary">{h.summary}</p>}

                          <div className="vm-history-meta">
                            <span><FaCalendarAlt /> {h.release_date}</span>
                            <span><FaUserTie /> {h.author}</span>
                            <span><FaLayerGroup /> {secList.length} nhóm nội dung</span>
                          </div>

                          {secList.length > 0 && (
                            <div className="vm-history-tags">
                              {secList.slice(0, 4).map((s, idx) => (
                                <span
                                  key={idx}
                                  className="vm-history-tag"
                                  style={{
                                    backgroundColor: s.bg || '#F1F5F9',
                                    borderColor: s.border || '#E2E8F0',
                                    color: s.iconColor || '#334155'
                                  }}
                                >
                                  {s.badge || s.title}
                                </span>
                              ))}
                              {secList.length > 4 && (
                                <span className="vm-history-tag" style={{ backgroundColor: '#F1F5F9', color: '#64748B' }}>
                                  +{secList.length - 4} nhóm khác
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="vm-history-actions">
                          <button
                            type="button"
                            className="vm-action-btn view"
                            onClick={() => handlePreviewHistoryItem(h)}
                            title="Xem giao diện nhật ký của bản ghi này"
                          >
                            <FaEye /> Xem
                          </button>

                          <button
                            type="button"
                            className="vm-action-btn edit"
                            onClick={() => handleApplyHistoryToEditor(h)}
                            title="Nạp dữ liệu bản ghi này vào trình soạn thảo"
                          >
                            <FaEdit /> Dùng làm mẫu
                          </button>

                          {isConfirming ? (
                            <div className="vm-confirm-strip">
                              <button
                                type="button"
                                className="vm-action-btn danger-solid"
                                disabled={deletingId === h.id}
                                onClick={() => handleDeleteHistoryItem(h)}
                                title={isLive ? 'Xóa bản đang phát hành sẽ quay về bản trước đó' : 'Xác nhận xóa vĩnh viễn'}
                              >
                                {deletingId === h.id ? <FaSpinner className="spinner" /> : <FaTrash />}
                                {isLive ? 'Xác nhận xóa bản Live?' : 'Xác nhận xóa'}
                              </button>
                              <button
                                type="button"
                                className="vm-action-btn"
                                disabled={deletingId === h.id}
                                onClick={() => setConfirmDeleteId(null)}
                              >
                                Hủy
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="vm-action-btn danger"
                              disabled={deletingId === h.id}
                              onClick={() => setConfirmDeleteId(h.id)}
                              title="Xóa bản ghi này khỏi CSDL"
                            >
                              <FaTrash /> Xóa
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <footer className="vm-footer">
          <div className="vm-footer-left">
            <button
              type="button"
              className="vm-btn vm-btn-secondary"
              onClick={() => {
                setPreviewCustomData(currentEditorPreviewData);
                setShowPreviewModal(true);
              }}
            >
              <FaEye /> Xem toàn màn hình
            </button>
            <span className="vm-telemetry">
              <strong>v{cleanVersionDisplay}</strong> • {sections.length} nhóm • {totalItemsCount} mục thay đổi
            </span>
          </div>

          <div className="vm-footer-right">
            <button type="button" className="vm-btn vm-btn-ghost" onClick={onClose}>
              Đóng
            </button>
            {activeSubTab === 'editor' && (
              <button
                type="button"
                className="vm-btn vm-btn-primary"
                onClick={handleSaveAndPublish}
                disabled={saving || loading}
              >
                {saving ? (
                  <><FaSpinner className="spinner" /> Đang công bố...</>
                ) : (
                  <><FaSave /> Công bố v{cleanVersionDisplay}</>
                )}
              </button>
            )}
          </div>
        </footer>
      </div>

      {/* Fullscreen Preview Modal */}
      {showPreviewModal && (
        <VersionChangelogModal
          isOpen={true}
          onClose={() => {
            setShowPreviewModal(false);
            setPreviewCustomData(null);
          }}
          customChangelog={previewCustomData || currentEditorPreviewData}
        />
      )}
    </div>
  );

  return createPortal(modalNode, document.body);
};

export default VersionManageModal;
