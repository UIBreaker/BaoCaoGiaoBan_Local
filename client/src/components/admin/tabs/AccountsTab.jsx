import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AuthContext } from '../../../contexts/AuthContext';
import { hasPermission } from '../../../utils/permissions';
import {
  FaCheck, FaClock, FaCopy, FaKey, FaLock, FaSearch, FaSync, FaTimes, FaTrashAlt,
  FaUnlockAlt, FaUserCircle, FaUsers, FaWifi
} from 'react-icons/fa';
import api from '../../../services/api';
import ChangePasswordModal from '../../auth/ChangePasswordModal';
import './accountsTab.css';

const statuses = {
  active: 'Hoạt động',
  pending: 'Chờ duyệt',
  suspended: 'Đã khóa',
  rejected: 'Đã từ chối'
};
const roles = { admin: 'Quản trị viên', department: 'Khoa phòng', staff: 'Nhân viên' };
const deleteConfirmation = 'XAC NHAN XOA';
const filters = [
  { key: 'all', label: 'Tất cả tài khoản', Icon: FaUsers, tone: 'blue' },
  { key: 'online', label: 'Đang trực tuyến', Icon: FaWifi, tone: 'green' },
  { key: 'pending', label: 'Chờ duyệt', Icon: FaClock, tone: 'amber' },
  { key: 'reset', label: 'Yêu cầu cấp lại mật khẩu', Icon: FaKey, tone: 'violet' }
];
const actions = {
  reset: { label: 'Cấp lại mật khẩu', Icon: FaKey, hint: 'Tạo mật khẩu tạm. Tài khoản sẽ phải đổi mật khẩu ở lần đăng nhập tiếp theo.', endpoint: 'reset-password', method: 'post' },
  suspend: { label: 'Khóa tài khoản', Icon: FaLock, hint: 'Tài khoản sẽ bị đăng xuất và chỉ đăng nhập lại được sau khi mở khóa.', endpoint: 'status', method: 'put', body: { status: 'suspended' } },
  unlock: { label: 'Mở khóa tài khoản', Icon: FaUnlockAlt, hint: 'Tài khoản sẽ trở về trạng thái trước khi bị khóa.', endpoint: 'status', method: 'put', body: { status: 'active' } },
  remove: { label: 'Xóa tài khoản', Icon: FaTrashAlt, hint: 'Tài khoản sẽ mất quyền đăng nhập và bị gỡ khỏi danh sách. Báo cáo đã nộp vẫn được lưu.', method: 'delete', danger: true },
  approve: { label: 'Duyệt tài khoản', Icon: FaCheck, hint: 'Cho phép tài khoản đăng nhập và sử dụng các chức năng được phân quyền.', endpoint: 'approve', method: 'put' },
  reject: { label: 'Từ chối đăng ký', Icon: FaTimes, hint: 'Tài khoản sẽ chuyển sang trạng thái đã từ chối.', endpoint: 'reject', method: 'put', danger: true }
};

const normalize = value => String(value || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
const dateText = value => {
  if (!value) return '—';
  const parts = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return parts ? [parts[3], parts[2], parts[1]].join('/') : '—';
};

function AccountActionDialog({ action, busy, error, secret, onCancel, onConfirm }) {
  const dialog = useRef(null);
  const secretField = useRef(null);
  const [copied, setCopied] = useState(false);
  const [adminPassword, setAdminPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const { label, Icon, hint, danger } = actions[action.type];
  const removing = action.type === 'remove';
  const ready = !removing || (adminPassword && confirmation === deleteConfirmation);

  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
  }, []);

  const copyPassword = async () => {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
    } catch {
      secretField.current.select();
    }
  };

  const submit = event => {
    event.preventDefault();
    if (busy || secret || !ready) return;
    if (removing) {
      onConfirm({ adminPassword, confirmation });
      setAdminPassword('');
    } else {
      onConfirm();
    }
  };

  return (
    <dialog ref={dialog} className="accounts-dialog" aria-labelledby="account-action-title" onCancel={event => {
      event.preventDefault();
      if (!busy) onCancel();
    }}>
      <form onSubmit={submit} autoComplete="off">
        <div className="accounts-dialog-icon"><Icon aria-hidden="true" /></div>
        <h3 id="account-action-title">{secret ? 'Mật khẩu tạm thời' : label}</h3>
        <p className="accounts-dialog-account">{action.account.username}</p>
        <p>{secret ? 'Gửi mật khẩu này cho người sử dụng qua kênh nội bộ của đơn vị.' : hint}</p>
        {error && <p className="accounts-error" role="alert">{error}</p>}
        {removing && (
          <fieldset className="accounts-confirmation" disabled={busy}>
            <label>
              Mật khẩu quản trị đang sử dụng
              <input type="password" required maxLength={256} autoComplete="off" autoFocus
                value={adminPassword} onChange={event => setAdminPassword(event.target.value)} />
            </label>
            <label>
              Gõ <code>{deleteConfirmation}</code> để xác nhận
              <input type="text" required maxLength={deleteConfirmation.length} spellCheck={false} autoCapitalize="characters"
                value={confirmation} onChange={event => setConfirmation(event.target.value)} />
            </label>
          </fieldset>
        )}
        {secret && (
          <div className="accounts-secret">
            <input ref={secretField} value={secret} readOnly aria-label="Mật khẩu tạm thời" />
            <button type="button" className="accounts-button" onClick={copyPassword}>
              <FaCopy aria-hidden="true" /> {copied ? 'Đã sao chép' : 'Sao chép'}
            </button>
          </div>
        )}
        <div className="accounts-dialog-footer">
          <button type="button" className="accounts-button" autoFocus={!removing} onClick={onCancel} disabled={busy}>{secret ? 'Đóng' : 'Hủy'}</button>
          {!secret && (
            <button type="submit" className={'accounts-button ' + (danger ? 'accounts-danger' : 'accounts-primary')} disabled={busy || !ready}>
              {busy ? 'Đang xử lý…' : label}
            </button>
          )}
        </div>
      </form>
    </dialog>
  );
}

function ResetZaloContact({ phone, username }) {
  const field = useRef(null);
  const [copied, setCopied] = useState(false);
  const [manualCopy, setManualCopy] = useState(false);
  if (!phone) return <span className="accounts-zalo-missing">Yêu cầu cũ chưa có SĐT Zalo</span>;
  const copyPhone = async () => {
    try {
      await navigator.clipboard.writeText(phone);
      setCopied(true);
      setManualCopy(false);
    } catch {
      field.current.focus();
      field.current.select();
      setManualCopy(true);
    }
  };
  return (
    <div className="accounts-zalo-contact">
      <div className="accounts-zalo-copy">
        <input ref={field} type="text" readOnly value={phone} aria-label={`SĐT Zalo của ${username}`} />
        <button type="button" className="accounts-row-button" onClick={copyPhone} aria-label={`Sao chép SĐT Zalo của ${username}`}>
          {copied ? <FaCheck aria-hidden="true" /> : <FaCopy aria-hidden="true" />} {copied ? 'Đã chép' : 'Sao chép'}
        </button>
      </div>
      <small role="status">{manualCopy ? 'Đã chọn số. Nhấn Ctrl+C để sao chép.' : copied ? 'Đã sao chép SĐT Zalo.' : 'Số do người gửi yêu cầu cung cấp'}</small>
    </div>
  );
}

function AccountRow({ account, onAction, onChangeOwnPassword, showResetContact, canEditAccounts, isAdmin }) {
  const suspended = account.status === 'suspended';
  const lock = suspended ? actions.unlock : actions.suspend;
  const LockIcon = lock.Icon;
  const displayName = account.full_name || account.department_name || account.username;
  const deleteLabel = account.deleteProtected ? 'Tài khoản cốt lõi được bảo vệ khỏi xóa'
    : account.current ? 'Bạn đang sử dụng tài khoản này' : 'Xóa tài khoản';
  return (
    <tr>
      <td className="accounts-person-cell">
        <div className="accounts-person">
          <span className={'accounts-avatar' + (account.role === 'admin' ? ' accounts-avatar-admin' : '')}>
            <FaUserCircle aria-hidden="true" />
          </span>
          <div>
            <strong>{displayName}</strong>
            <span className="accounts-username">@{account.username}{account.current ? ' · Bạn' : ''}</span>
          </div>
        </div>
      </td>
      {showResetContact && <td data-label="Liên hệ Zalo">
        <ResetZaloContact key={account.reset_zalo_phone || 'missing'} phone={account.reset_zalo_phone} username={account.username} />
      </td>}
      <td className="accounts-department" data-label="Vai trò / Khoa">
        <span>{roles[account.role] || 'Nhân viên'}</span>
        {account.department_name && <small>{account.department_name}</small>}
      </td>
      <td data-label="Trạng thái">
        <span className={`accounts-status accounts-status-${account.status}`}>{statuses[account.status] || '—'}</span>
        {Number(account.reset_requested) === 1 && <small className="accounts-reset"><FaKey aria-hidden="true" /> Cần cấp lại mật khẩu</small>}
      </td>
      <td data-label="Kết nối">
        <span className={`accounts-connection ${account.online ? 'accounts-connection-online' : ''}`}>
          {account.online ? 'Trực tuyến' : 'Ngoại tuyến'}
        </span>
      </td>
      <td className="accounts-date" data-label="Ngày tạo">{dateText(account.created_at)}</td>
      <td className="accounts-actions-cell" data-label="Thao tác">
        <div className="accounts-actions">
          {canEditAccounts && account.status === 'pending' && (
            <>
              <button type="button" className="accounts-row-button accounts-approve" onClick={() => onAction('approve', account)} title="Duyệt tài khoản">
                <FaCheck aria-hidden="true" /> Duyệt
              </button>
              <button type="button" className="accounts-row-button" aria-label="Từ chối đăng ký" title="Từ chối đăng ký" onClick={() => onAction('reject', account)}>
                <FaTimes aria-hidden="true" />
              </button>
            </>
          )}
          {(account.current || canEditAccounts) && (
            <button type="button" className="accounts-row-button" aria-label={account.current ? 'Đổi mật khẩu của tôi' : actions.reset.label}
              title={account.current ? 'Đổi mật khẩu của tôi' : actions.reset.label}
              onClick={() => account.current ? onChangeOwnPassword(account) : onAction('reset', account)}>
              <FaKey aria-hidden="true" />
            </button>
          )}
          {canEditAccounts && (
            <button type="button" className="accounts-row-button" aria-label={lock.label} title={account.current ? 'Bạn đang sử dụng tài khoản này' : lock.label}
              disabled={account.current} onClick={() => onAction(suspended ? 'unlock' : 'suspend', account)}>
              <LockIcon aria-hidden="true" />
            </button>
          )}
          {isAdmin && (
            <button type="button" className="accounts-row-button accounts-remove" aria-label={deleteLabel}
              title={deleteLabel} disabled={account.current || account.deleteProtected} onClick={() => onAction('remove', account)}>
              <FaTrashAlt aria-hidden="true" />
            </button>
          )}
          {!canEditAccounts && !account.current && (
            <span style={{ fontSize: '0.76rem', color: '#94A3B8', fontWeight: 600 }}>Chỉ xem</span>
          )}
        </div>
      </td>
    </tr>
  );
}

const matches = {
  all: () => true,
  online: account => account.online,
  pending: account => account.status === 'pending',
  reset: account => Number(account.reset_requested) === 1
};

const emptyMessages = {
  online: 'Chưa có tài khoản trực tuyến',
  pending: 'Không có tài khoản chờ duyệt',
  reset: 'Không có yêu cầu cấp lại mật khẩu'
};

export default function AccountsTab({ requestCount, onRequestsChanged }) {
  const { user, isAdmin } = useContext(AuthContext);
  const canEditAccounts = hasPermission(user, 'admin_accounts', 'edit');
  const newest = useRef(0);
  const [accounts, setAccounts] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [filter, setFilter] = useState('all');
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [action, setAction] = useState(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [secret, setSecret] = useState('');
  const [ownPassword, setOwnPassword] = useState(null);

  const fetchAccounts = useCallback(async ({ signal, showProgress = false } = {}) => {
    const request = ++newest.current;
    if (showProgress) setRefreshing(true);
    try {
      const { data } = await api.get('/admin/account-directory', { useCache: false, signal });
      if (signal?.aborted || request !== newest.current) return;
      setAccounts(data.data);
      setError('');
    } catch {
      if (!signal?.aborted && request === newest.current) setError('Không tải được danh sách tài khoản. Hãy thử làm mới.');
    } finally {
      if (!signal?.aborted && request === newest.current) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => {
      if (!document.hidden) fetchAccounts({ signal: controller.signal });
    };
    refresh();
    const timer = window.setInterval(refresh, 8000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [fetchAccounts, requestCount]);

  const selectFilter = next => {
    setFilter(next);
    setStatus('all');
  };

  const closeDialog = () => {
    setAction(null);
    setSecret('');
    setActionError('');
  };

  const confirmAction = async credentials => {
    const { account, type } = action;
    const { method, endpoint, body } = actions[type];
    const path = `/admin/${account.source === 'core' ? 'accounts' : 'system-users'}/${account.id}`;
    setBusy(true);
    setActionError('');
    setMessage('');
    try {
      const { data } = await api.request({ url: endpoint ? path + '/' + endpoint : path, method, data: credentials || body });
      setMessage(data.message);
      if (data.data?.temporaryPassword) setSecret(data.data.temporaryPassword);
      else closeDialog();
      await Promise.all([fetchAccounts(), onRequestsChanged?.()]);
    } catch (err) {
      setActionError(err.response?.data?.error || 'Thao tác chưa hoàn tất. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  };

  const query = normalize(search.trim());
  const rows = accounts || [];
  const visible = rows.filter(account => (
    matches[filter](account) && (status === 'all' || account.status === status) &&
    (!query || normalize([account.username, account.full_name, account.department_name, account.reset_zalo_phone].join(' ')).includes(query))
  ));
  const isFiltered = Boolean(query) || status !== 'all';
  const emptyLabel = isFiltered ? 'Không tìm thấy tài khoản phù hợp' : emptyMessages[filter] || 'Chưa có tài khoản';

  return (
    <section className="accounts-page" aria-labelledby="accounts-heading">
      <header className="accounts-header">
        <div className="accounts-title">
          <span className="accounts-title-icon"><FaUsers aria-hidden="true" /></span>
          <div>
            <h2 id="accounts-heading">Quản lý tài khoản</h2>
            <p>Tra cứu tài khoản, duyệt đăng ký và quản lý quyền truy cập.</p>
          </div>
        </div>
        <button type="button" className="accounts-button accounts-refresh" onClick={() => {
          fetchAccounts({ showProgress: true });
          onRequestsChanged?.();
        }} disabled={refreshing}>
          <FaSync aria-hidden="true" className={refreshing ? 'accounts-spin' : ''} /> Làm mới
        </button>
      </header>

      <div className="accounts-summary" role="group" aria-label="Lọc nhanh tài khoản">
        {filters.map(({ key, label, Icon, tone }) => (
          <button type="button" key={key} className={`accounts-stat accounts-stat-${tone}`}
            aria-pressed={filter === key} onClick={() => selectFilter(key)}>
            <span className="accounts-stat-icon"><Icon aria-hidden="true" /></span>
            <span><strong>{accounts ? rows.filter(matches[key]).length : '—'}</strong><span>{label}</span></span>
          </button>
        ))}
      </div>

      {error && <div className="accounts-error" role="alert">{error}</div>}
      {message && <div className="accounts-message" role="status"><FaCheck aria-hidden="true" /> {message}</div>}

      <div className="accounts-panel">
        <div className="accounts-toolbar">
          <label className="accounts-search">
            <FaSearch aria-hidden="true" />
            <input type="search" placeholder="Tìm tên, tài khoản, khoa hoặc SĐT…" aria-label="Tìm tài khoản"
              value={search} onChange={event => setSearch(event.target.value)} />
          </label>
          <select className="accounts-select" aria-label="Lọc theo trạng thái" value={status} onChange={event => setStatus(event.target.value)}>
            <option value="all">Mọi trạng thái</option>
            {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        <div className="accounts-table-info">
          <strong>{accounts ? `${visible.length} tài khoản` : 'Danh sách tài khoản'}</strong>
          <span>Mới nhất trước</span>
        </div>

        {accounts === null ? (
          <div className="accounts-empty" role="status">{error ? 'Danh sách chưa được tải.' : 'Đang tải danh sách…'}</div>
        ) : visible.length === 0 ? (
          <div className="accounts-empty" role="status">
            <span className="accounts-empty-icon"><FaUsers aria-hidden="true" /></span>
            <strong>{emptyLabel}</strong>
            {isFiltered && <button type="button" className="accounts-button" onClick={() => { setSearch(''); setStatus('all'); }}>Xóa bộ lọc</button>}
          </div>
        ) : (
          <div className="accounts-table-wrap">
            <table className="accounts-table" aria-label="Danh sách tài khoản">
              <thead><tr>
                <th scope="col">Tài khoản</th>{filter === 'reset' && <th scope="col">Liên hệ Zalo</th>}<th scope="col">Vai trò / Khoa</th><th scope="col">Trạng thái</th>
                <th scope="col">Kết nối</th><th scope="col" aria-sort="descending">Ngày tạo ↓</th><th scope="col">Thao tác</th>
              </tr></thead>
              <tbody>
                {visible.map(account => <AccountRow key={`${account.source}:${account.id}`} account={account}
                  showResetContact={filter === 'reset'} canEditAccounts={canEditAccounts} isAdmin={isAdmin}
                  onAction={(type, target) => setAction({ type, account: target })} onChangeOwnPassword={setOwnPassword} />)}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {action && <AccountActionDialog action={action} busy={busy} error={actionError} secret={secret} onCancel={closeDialog} onConfirm={confirmAction} />}
      {ownPassword && <ChangePasswordModal isOpen username={ownPassword.username} fullName={ownPassword.full_name}
        onClose={() => setOwnPassword(null)} onSuccess={data => {
          if (data?.token) localStorage.setItem('token', data.token);
          setOwnPassword(null);
          setMessage('Đã đổi mật khẩu của bạn.');
          fetchAccounts();
          onRequestsChanged?.();
        }} />}
    </section>
  );
}
