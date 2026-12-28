import React, { useState, useEffect, useMemo, useCallback, useContext } from 'react';
import {
  FaKey,
  FaSync,
  FaSearch,
  FaSave,
  FaUndo,
  FaCheckCircle,
  FaExclamationCircle,
  FaShieldAlt,
  FaBuilding,
  FaCheck,
  FaLock
} from 'react-icons/fa';
import { AuthContext } from '../../../contexts/AuthContext';
import { hasPermission } from '../../../utils/permissions';
import permissionService from '../../../services/permissionService';
import MedicalLoader from '../../common/MedicalLoader';
import UserAvatar from '../../common/UserAvatar';
import './permissionsTab.css';

const ROLE_LABELS = {
  admin: 'Quản trị viên',
  department: 'Tài khoản khoa',
  staff: 'Cán bộ / Nhân viên'
};

function clonePermissions(perms = {}) {
  const copy = {};
  for (const [key, grant] of Object.entries(perms || {})) {
    if (!grant || !Array.isArray(grant.actions) || grant.actions.length === 0) continue;
    copy[key] = {
      actions: [...grant.actions],
      departments: grant.departments === 'all'
        ? 'all'
        : Array.isArray(grant.departments)
          ? [...grant.departments]
          : 'all'
    };
  }
  return copy;
}

function serializePermissions(perms = {}) {
  const keys = Object.keys(perms || {}).sort();
  const normalized = {};
  for (const k of keys) {
    const g = perms[k];
    if (!g || !Array.isArray(g.actions) || g.actions.length === 0) continue;
    normalized[k] = {
      actions: [...g.actions].sort(),
      departments: g.departments === 'all'
        ? 'all'
        : [...(g.departments || [])].sort()
    };
  }
  return JSON.stringify(normalized);
}

const PermissionsTab = () => {
  const { user } = useContext(AuthContext);
  const canEdit = hasPermission(user, 'admin_permissions', 'edit');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [pages, setPages] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [accounts, setAccounts] = useState([]);

  const [filterMode, setFilterMode] = useState('all'); // 'all' | 'custom' | 'overtime' | 'personal'
  const [search, setSearch] = useState('');
  const [selectedKey, setSelectedKey] = useState('');
  const [draft, setDraft] = useState({});
  const [activeGroup, setActiveGroup] = useState('all');
  const [onlyEnabled, setOnlyEnabled] = useState(false);
  const [expandedScopes, setExpandedScopes] = useState({});

  const loadMatrix = useCallback(async (preserveSelection = true) => {
    setLoading(true);
    setError('');
    try {
      const res = await permissionService.getMatrix();
      const payload = res.data || {};
      const list = payload.accounts || [];
      setPages(payload.pages || []);
      setDepartments(payload.departments || []);
      setAccounts(list);

      setSelectedKey(prev => {
        if (preserveSelection && prev && list.some(a => `${a.source}:${a.id}` === prev)) {
          return prev;
        }
        const preferred = list.find(a => a.username === 'mai90')
          || list.find(a => a.role !== 'admin')
          || list[0];
        return preferred ? `${preferred.source}:${preferred.id}` : '';
      });
    } catch (err) {
      setError(err.response?.data?.error || 'Không thể tải ma trận phân quyền.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMatrix(false);
  }, [loadMatrix]);

  const selectedAccount = useMemo(
    () => accounts.find(a => `${a.source}:${a.id}` === selectedKey) || null,
    [accounts, selectedKey]
  );

  useEffect(() => {
    if (selectedAccount) {
      setDraft(clonePermissions(selectedAccount.permissions));
      setExpandedScopes({});
    } else {
      setDraft({});
    }
  }, [selectedAccount]);

  const isDirty = useMemo(() => {
    if (!canEdit || !selectedAccount || selectedAccount.role === 'admin') return false;
    return serializePermissions(draft) !== serializePermissions(selectedAccount.permissions);
  }, [canEdit, draft, selectedAccount]);

  const stats = useMemo(() => {
    const customCount = accounts.filter(a => a.hasCustomOverrides).length;
    const overtimeCount = accounts.filter(a => a.role === 'admin' || Boolean(a.permissions?.overtime?.actions?.includes('view'))).length;
    const personalCount = accounts.filter(a => a.department_code === 'personal').length;
    return {
      total: accounts.length,
      customCount,
      overtimeCount,
      personalCount
    };
  }, [accounts]);

  const filteredAccounts = useMemo(() => {
    const term = search.trim().toLowerCase();
    return accounts.filter(acc => {
      if (filterMode === 'custom' && !acc.hasCustomOverrides) return false;
      if (filterMode === 'overtime' && !(acc.role === 'admin' || acc.permissions?.overtime?.actions?.includes('view'))) return false;
      if (filterMode === 'personal' && acc.department_code !== 'personal') return false;
      if (!term) return true;
      const hay = `${acc.username} ${acc.full_name} ${acc.department_name} ${acc.department_code}`.toLowerCase();
      return hay.includes(term);
    });
  }, [accounts, filterMode, search]);

  const groupedPages = useMemo(() => {
    const map = new Map();
    for (const page of pages) {
      const group = page.group || 'Khác';
      if (!map.has(group)) map.set(group, []);
      map.get(group).push(page);
    }
    return [...map.entries()];
  }, [pages]);

  const visibleGroups = useMemo(() => {
    return groupedPages
      .filter(([groupName]) => activeGroup === 'all' || groupName === activeGroup)
      .map(([groupName, items]) => [
        groupName,
        onlyEnabled
          ? items.filter(p => Boolean(draft[p.key]?.actions?.length))
          : items
      ])
      .filter(([, items]) => items.length > 0);
  }, [groupedPages, activeGroup, onlyEnabled, draft]);

  const enabledPageCount = useMemo(
    () => Object.values(draft).filter(g => g && Array.isArray(g.actions) && g.actions.length > 0).length,
    [draft]
  );

  const showNotice = (msg) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(prev => (prev === msg ? '' : prev)), 4000);
  };

  const handleSelectAccount = (key) => {
    if (key === selectedKey) return;
    if (isDirty) {
      const proceed = window.confirm('Bạn có thay đổi phân quyền chưa lưu. Bỏ thay đổi và chuyển sang tài khoản khác?');
      if (!proceed) return;
    }
    setSelectedKey(key);
  };

  const togglePage = (page, enabled) => {
    if (!canEdit || !selectedAccount || selectedAccount.role === 'admin') return;
    setDraft(prev => {
      const next = clonePermissions(prev);
      if (!enabled) {
        delete next[page.key];
        return next;
      }
      const defaultDept = page.key === 'department_report' && selectedAccount.department_code && selectedAccount.department_code !== 'personal'
        ? [selectedAccount.department_code]
        : 'all';
      next[page.key] = {
        actions: page.actions.some(a => a.key === 'view') ? ['view'] : [page.actions[0]?.key].filter(Boolean),
        departments: page.supportsDepartmentScope ? defaultDept : 'all'
      };
      return next;
    });
  };

  const toggleAction = (page, actionKey) => {
    if (!canEdit || !selectedAccount || selectedAccount.role === 'admin') return;
    setDraft(prev => {
      const next = clonePermissions(prev);
      const defaultDept = page.key === 'department_report' && selectedAccount.department_code && selectedAccount.department_code !== 'personal'
        ? [selectedAccount.department_code]
        : 'all';
      const current = next[page.key] || {
        actions: [],
        departments: page.supportsDepartmentScope ? defaultDept : 'all'
      };
      const has = current.actions.includes(actionKey);
      let updatedActions;
      if (has) {
        updatedActions = current.actions.filter(a => a !== actionKey);
        if (actionKey === 'view') updatedActions = [];
      } else {
        updatedActions = [...new Set([...current.actions, actionKey, ...(page.actions.some(a => a.key === 'view') ? ['view'] : [])])];
      }

      if (updatedActions.length === 0) {
        delete next[page.key];
      } else {
        next[page.key] = {
          actions: updatedActions,
          departments: current.departments
        };
      }
      return next;
    });
  };

  const setDepartmentScopeMode = (page, mode) => {
    if (!canEdit || !selectedAccount || selectedAccount.role === 'admin') return;
    setDraft(prev => {
      const next = clonePermissions(prev);
      const current = next[page.key];
      if (!current) return prev;
      if (mode === 'all') {
        next[page.key] = { ...current, departments: 'all' };
      } else {
        const initial = selectedAccount.department_code && selectedAccount.department_code !== 'personal'
          ? [selectedAccount.department_code]
          : departments.slice(0, 1).map(d => d.code);
        next[page.key] = {
          ...current,
          departments: Array.isArray(current.departments) && current.departments.length > 0
            ? current.departments
            : initial
        };
      }
      return next;
    });
    if (mode === 'custom') {
      setExpandedScopes(prev => ({ ...prev, [page.key]: true }));
    }
  };

  const toggleDepartmentCode = (page, deptCode) => {
    if (!canEdit || !selectedAccount || selectedAccount.role === 'admin') return;
    setDraft(prev => {
      const next = clonePermissions(prev);
      const current = next[page.key];
      if (!current) return prev;
      const base = current.departments === 'all'
        ? departments.map(d => d.code)
        : [...(current.departments || [])];
      const exists = base.includes(deptCode);
      const updated = exists ? base.filter(c => c !== deptCode) : [...base, deptCode];
      next[page.key] = {
        ...current,
        departments: updated.length === departments.length ? 'all' : updated
      };
      return next;
    });
  };

  const applyPreset = (presetName) => {
    if (!canEdit || !selectedAccount || selectedAccount.role === 'admin') return;
    if (presetName === 'clear_all') {
      setDraft({});
      return;
    }
    setDraft(prev => {
      const next = clonePermissions(prev);
      if (presetName === 'overtime_export') {
        next.overtime = { actions: ['view', 'export'], departments: 'all' };
      } else if (presetName === 'overtime_view') {
        next.overtime = { actions: ['view'], departments: 'all' };
      } else if (presetName === 'observer') {
        next.overtime = { actions: ['view', 'export'], departments: 'all' };
        next.admin_reports = { actions: ['view'], departments: 'all' };
        next.admin_analytics = { actions: ['view'], departments: 'all' };
      }
      return next;
    });
  };

  const handleSave = async () => {
    if (!canEdit || !selectedAccount || selectedAccount.role === 'admin' || saving) return;
    setSaving(true);
    setError('');
    try {
      const res = await permissionService.updateAccountPermissions(
        selectedAccount.source,
        selectedAccount.id,
        draft
      );
      setAccounts(prev => prev.map(acc => {
        if (acc.source === selectedAccount.source && acc.id === selectedAccount.id) {
          return {
            ...acc,
            hasCustomOverrides: res.data.hasCustomOverrides,
            permissions: res.data.permissions
          };
        }
        return acc;
      }));
      showNotice(res.message || 'Đã lưu phân quyền thành công.');
    } catch (err) {
      setError(err.response?.data?.error || 'Không thể lưu phân quyền.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefault = async () => {
    if (!canEdit || !selectedAccount || selectedAccount.role === 'admin' || saving) return;
    setSaving(true);
    setError('');
    try {
      const res = await permissionService.resetAccountPermissions(
        selectedAccount.source,
        selectedAccount.id
      );
      setAccounts(prev => prev.map(acc => {
        if (acc.source === selectedAccount.source && acc.id === selectedAccount.id) {
          return {
            ...acc,
            hasCustomOverrides: false,
            permissions: res.data.permissions
          };
        }
        return acc;
      }));
      showNotice(res.message || 'Đã đặt lại phân quyền mặc định.');
    } catch (err) {
      setError(err.response?.data?.error || 'Không thể đặt lại phân quyền mặc định.');
    } finally {
      setSaving(false);
    }
  };

  if (loading && accounts.length === 0) {
    return (
      <MedicalLoader
        text="Đang nạp hệ thống phân quyền chi tiết..."
        subtext="TTYT Khu Vực Bình Long"
        minHeight="360px"
      />
    );
  }

  return (
    <div className="perm-page">
      {/* Compact Header */}
      <header className="perm-header">
        <div className="perm-title">
          <div className="perm-title-icon"><FaKey /></div>
          <div>
            <h2>Phân Quyền Chi Tiết Theo Tài Khoản</h2>
            <p>
              Chọn tài khoản bên trái rồi bật/tắt nhanh phân hệ, quyền thao tác và phạm vi khoa phòng bên phải.
            </p>
          </div>
        </div>
        <div className="perm-header-actions">
          {!canEdit && (
            <span className="perm-pill amber"><FaLock size={10} /> Chế độ chỉ xem</span>
          )}
          <button type="button" className="perm-btn" onClick={() => loadMatrix(true)} disabled={loading || saving}>
            <FaSync /> Làm mới
          </button>
        </div>
      </header>

      {/* Clean Filter Strip */}
      <div className="perm-filter-strip" role="group" aria-label="Lọc danh sách tài khoản">
        {[
          { key: 'all', label: 'Tất cả tài khoản', count: stats.total },
          { key: 'custom', label: 'Đã phân quyền riêng', count: stats.customCount },
          { key: 'overtime', label: 'Có quyền tăng cường', count: stats.overtimeCount },
          { key: 'personal', label: 'Tài khoản cá nhân', count: stats.personalCount }
        ].map(f => (
          <button
            key={f.key}
            type="button"
            className="perm-filter-chip"
            aria-pressed={filterMode === f.key}
            onClick={() => setFilterMode(f.key)}
          >
            <span>{f.label}</span>
            <span className="perm-filter-count">{f.count}</span>
          </button>
        ))}
      </div>

      {notice && (
        <div className="perm-alert success" role="status">
          <FaCheckCircle /> {notice}
        </div>
      )}
      {error && (
        <div className="perm-alert error" role="alert">
          <FaExclamationCircle /> {error}
        </div>
      )}

      {/* Workspace Split */}
      <div className="perm-workspace">
        {/* Left: Clean Account Directory */}
        <aside className="perm-panel">
          <div className="perm-list-head">
            <div className="perm-search">
              <FaSearch size={13} />
              <input
                type="search"
                aria-label="Tìm kiếm tài khoản"
                placeholder="Tìm tên, @username, khoa..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="perm-list-meta">
              <span>{filteredAccounts.length} tài khoản</span>
              <span>Chấm xanh = đang hoạt động</span>
            </div>
          </div>

          <div className="perm-account-list">
            {filteredAccounts.length === 0 ? (
              <div style={{ padding: '2rem 1rem', textAlign: 'center', color: '#64748B', fontSize: '0.84rem' }}>
                Không tìm thấy tài khoản phù hợp.
              </div>
            ) : filteredAccounts.map(acc => {
              const key = `${acc.source}:${acc.id}`;
              const isSelected = key === selectedKey;
              const pageCount = Object.keys(acc.permissions || {}).length;

              return (
                <button
                  key={key}
                  type="button"
                  className={`perm-account-item${isSelected ? ' is-selected' : ''}`}
                  onClick={() => handleSelectAccount(key)}
                >
                  <span className="perm-acct-avatar-wrap">
                    <UserAvatar name={acc.full_name || acc.username} role={acc.role} size={34} />
                    <span className={`perm-status-dot ${acc.status || 'active'}`} aria-hidden="true" />
                  </span>

                  <span className="perm-account-body">
                    <div className="perm-account-name">{acc.full_name}</div>
                    <div className="perm-account-meta">
                      @{acc.username} · {acc.department_name || acc.department_code}
                    </div>
                  </span>

                  <span className="perm-account-right">
                    {acc.role === 'admin' ? (
                      <span className="perm-count-badge admin">Toàn quyền</span>
                    ) : (
                      <span className={`perm-count-badge${pageCount > 0 ? ' active' : ''}`}>
                        {pageCount}/{pages.length || 10}
                      </span>
                    )}
                    {acc.hasCustomOverrides && <span className="perm-custom-tag">• Tùy chỉnh</span>}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Right: Scannable Permission Matrix */}
        <section className="perm-panel">
          {!selectedAccount ? (
            <div style={{ padding: '3rem 1.5rem', textAlign: 'center', color: '#64748B' }}>
              Chọn một tài khoản ở danh sách bên trái để cấu hình phân quyền.
            </div>
          ) : (
            <>
              {/* Account Summary Header */}
              <div className="perm-editor-head">
                <div className="perm-editor-person">
                  <UserAvatar name={selectedAccount.full_name || selectedAccount.username} role={selectedAccount.role} size={42} />
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                      <h3>{selectedAccount.full_name}</h3>
                      <span className="perm-pill blue">@{selectedAccount.username}</span>
                      {selectedAccount.hasCustomOverrides && (
                        <span className="perm-pill violet">Phân quyền riêng</span>
                      )}
                    </div>
                    <div className="perm-editor-sub">
                      <span>{ROLE_LABELS[selectedAccount.role] || selectedAccount.role}</span>
                      <span>•</span>
                      <span>{selectedAccount.department_name || selectedAccount.department_code}</span>
                      {selectedAccount.role !== 'admin' && (
                        <>
                          <span>•</span>
                          <strong style={{ color: '#0F2C59' }}>{enabledPageCount}/{pages.length} phân hệ đang bật</strong>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {selectedAccount.role !== 'admin' && canEdit && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="perm-btn perm-btn-sm"
                      onClick={handleResetDefault}
                      disabled={saving || !selectedAccount.hasCustomOverrides}
                      title="Đưa quyền tài khoản về mặc định theo khoa/vai trò"
                    >
                      <FaUndo /> Mặc định
                    </button>
                    {isDirty && (
                      <button
                        type="button"
                        className="perm-btn perm-btn-primary perm-btn-sm"
                        disabled={saving}
                        onClick={handleSave}
                      >
                        <FaSave /> {saving ? 'Đang lưu...' : 'Lưu phân quyền'}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {selectedAccount.role === 'admin' ? (
                <div style={{ padding: '1.1rem 1.25rem', display: 'grid', gap: '0.9rem' }}>
                  <div className="perm-alert success">
                    <FaShieldAlt /> Tài khoản Quản trị viên (Admin) luôn có toàn quyền truy cập tất cả {pages.length} phân hệ và 12 khoa phòng.
                  </div>
                  <div className="perm-admin-grid">
                    {pages.map(page => (
                      <div key={page.key} className="perm-admin-card">
                        <div>
                          <strong>{page.label}</strong>
                          <small>{page.group}</small>
                        </div>
                        <span className="perm-pill green"><FaCheck size={9} /> Toàn quyền</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  {/* Toolbar: Quick Templates + Category Filter */}
                  <div className="perm-toolbar">
                    {canEdit && (
                      <div className="perm-presets">
                        <span className="perm-presets-label">Mẫu nhanh:</span>
                        <button type="button" className="perm-preset-chip" onClick={() => applyPreset('overtime_view')}>
                          + Xem tăng cường
                        </button>
                        <button type="button" className="perm-preset-chip" onClick={() => applyPreset('overtime_export')}>
                          + Xem & Xuất C08-HD
                        </button>
                        <button type="button" className="perm-preset-chip" onClick={() => applyPreset('observer')}>
                          + Giám sát giao ban
                        </button>
                        {enabledPageCount > 0 && (
                          <button type="button" className="perm-preset-chip danger" onClick={() => applyPreset('clear_all')}>
                            Tắt tất cả
                          </button>
                        )}
                      </div>
                    )}

                    <div className="perm-group-tabs">
                      <div className="perm-seg" role="group" aria-label="Lọc nhóm phân hệ">
                        <button
                          type="button"
                          aria-pressed={activeGroup === 'all'}
                          onClick={() => setActiveGroup('all')}
                        >
                          Tất cả ({pages.length})
                        </button>
                        {groupedPages.map(([groupName, items]) => (
                          <button
                            key={groupName}
                            type="button"
                            aria-pressed={activeGroup === groupName}
                            onClick={() => setActiveGroup(groupName)}
                          >
                            {groupName} ({items.length})
                          </button>
                        ))}
                      </div>

                      <label className="perm-only-active-toggle">
                        <input
                          type="checkbox"
                          checked={onlyEnabled}
                          onChange={(e) => setOnlyEnabled(e.target.checked)}
                        />
                        <span>Chỉ hiện quyền đang bật ({enabledPageCount})</span>
                      </label>
                    </div>
                  </div>

                  {/* Clean Compact Permission Matrix */}
                  <div className="perm-matrix">
                    {visibleGroups.length === 0 ? (
                      <div style={{ textAlign: 'center', padding: '2.25rem 1rem', color: '#64748B', fontSize: '0.85rem' }}>
                        Không có phân hệ nào đang bật trong nhóm này. Bỏ chọn bộ lọc để thêm quyền.
                      </div>
                    ) : visibleGroups.map(([groupName, groupItems]) => (
                      <React.Fragment key={groupName}>
                        {activeGroup === 'all' && (
                          <h4 className="perm-section-heading">{groupName}</h4>
                        )}
                        {groupItems.map(page => {
                          const grant = draft[page.key];
                          const enabled = Boolean(grant && grant.actions?.length > 0);
                          const isAllDepts = grant?.departments === 'all';
                          const selectedDepts = Array.isArray(grant?.departments) ? grant.departments : [];
                          const scopeExpanded = !isAllDepts || Boolean(expandedScopes[page.key]);

                          return (
                            <div key={page.key} className={`perm-row${enabled ? ' is-enabled' : ''}`}>
                              <div className="perm-row-main">
                                <div className="perm-row-left">
                                  <label className="perm-toggle" title={enabled ? 'Tắt quyền phân hệ này' : 'Bật quyền phân hệ này'}>
                                    <input
                                      type="checkbox"
                                      role="switch"
                                      aria-label={`Quyền truy cập ${page.label}`}
                                      checked={enabled}
                                      disabled={!canEdit}
                                      onChange={(e) => togglePage(page, e.target.checked)}
                                    />
                                    <span className="perm-toggle-track" aria-hidden="true" />
                                  </label>

                                  <div className="perm-row-info">
                                    <h5 className="perm-row-title">{page.label}</h5>
                                    <p className="perm-row-desc">{page.description}</p>
                                  </div>
                                </div>

                                <div className="perm-row-actions">
                                  {page.actions.map(act => {
                                    const checked = enabled && grant.actions.includes(act.key);
                                    return (
                                      <button
                                        key={act.key}
                                        type="button"
                                        disabled={!canEdit}
                                        aria-pressed={checked}
                                        className={`perm-act-pill${checked ? ' is-on' : ''}`}
                                        onClick={() => toggleAction(page, act.key)}
                                      >
                                        {checked && <FaCheck size={10} />}
                                        <span>{act.label}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              {enabled && page.supportsDepartmentScope && (
                                <div className="perm-scope-bar">
                                  <div className="perm-scope-top">
                                    <span className="perm-scope-label">
                                      <FaBuilding style={{ color: '#2563EB' }} />
                                      Phạm vi khoa:
                                      <strong style={{ color: isAllDepts ? '#047857' : '#1D4ED8' }}>
                                        {isAllDepts
                                          ? `Tất cả ${departments.length} khoa`
                                          : selectedDepts.length === 0
                                            ? 'Chưa chọn khoa (quyền sẽ bị tắt khi lưu)'
                                            : `${selectedDepts.length}/${departments.length} khoa đã chọn`}
                                      </strong>
                                    </span>

                                    <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }}>
                                      <button
                                        type="button"
                                        disabled={!canEdit}
                                        className={`perm-btn perm-btn-sm${isAllDepts ? ' perm-btn-primary' : ''}`}
                                        onClick={() => setDepartmentScopeMode(page, 'all')}
                                      >
                                        Tất cả 12 khoa
                                      </button>
                                      <button
                                        type="button"
                                        disabled={!canEdit}
                                        className={`perm-btn perm-btn-sm${!isAllDepts ? ' perm-btn-primary' : ''}`}
                                        onClick={() => setDepartmentScopeMode(page, 'custom')}
                                      >
                                        Chọn khoa cụ thể
                                      </button>
                                    </div>
                                  </div>

                                  {scopeExpanded && !isAllDepts && (
                                    <div className="perm-dept-grid">
                                      {departments.map(dept => {
                                        const active = selectedDepts.includes(dept.code);
                                        return (
                                          <button
                                            key={dept.code}
                                            type="button"
                                            disabled={!canEdit}
                                            className={`perm-dept-pill${active ? ' is-active' : ''}`}
                                            onClick={() => toggleDepartmentCode(page, dept.code)}
                                          >
                                            {active && <FaCheck size={10} />}
                                            <span>{dept.name}</span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </React.Fragment>
                    ))}
                  </div>

                  {/* Sticky Save Bar */}
                  {isDirty && (
                    <div className="perm-save-bar">
                      <div style={{ fontSize: '0.84rem', fontWeight: 700 }}>
                        Thay đổi chưa lưu cho <strong>@{selectedAccount.username}</strong> ({enabledPageCount}/{pages.length} phân hệ đang bật)
                      </div>
                      <div style={{ display: 'flex', gap: '0.5rem' }}>
                        <button
                          type="button"
                          className="perm-btn perm-btn-sm"
                          disabled={saving}
                          onClick={() => setDraft(clonePermissions(selectedAccount.permissions))}
                        >
                          Hủy bỏ
                        </button>
                        <button
                          type="button"
                          className="perm-btn perm-btn-primary perm-btn-sm"
                          disabled={saving}
                          onClick={handleSave}
                        >
                          <FaSave /> {saving ? 'Đang lưu...' : 'Lưu phân quyền'}
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
};

export default PermissionsTab;
