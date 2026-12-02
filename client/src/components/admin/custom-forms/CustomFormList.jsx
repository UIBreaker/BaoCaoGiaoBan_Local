import React, { useEffect, useState } from 'react';
import {
  FaChartLine, FaCheckCircle, FaClipboardList, FaEdit, FaEye, FaFileAlt,
  FaLayerGroup, FaPlus, FaSync, FaTrash, FaWpforms
} from 'react-icons/fa';
import customFormService from '../../../services/customFormService';
import { clearApiCache } from '../../../services/api';
import { Badge, Button, Notice } from '../../ui';
import './customFormList.css';

const isTrackerForm = form => form.form_type === 'tracker' || (
  Array.isArray(form.schema_json) &&
  form.schema_json.some(field => typeof field?.type === 'string' && field.type.startsWith('tracker'))
);

const CustomFormList = ({
  onSelectForm,
  onCreateForm,
  onEditForm,
  onViewTracker,
  onViewSubmissions
}) => {
  const [forms, setForms] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchForms = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await customFormService.getAllForms();
      if (!res?.success) throw new Error(res?.error || 'Không tải được danh sách biểu mẫu.');
      setForms(res.data || []);
    } catch (err) {
      const reason = err.response?.data?.error || err.response?.data?.message || err.message;
      setError(typeof reason === 'string' ? reason : (reason?.message || 'Không tải được danh sách biểu mẫu.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchForms();
  }, []);

  const refresh = () => {
    clearApiCache('/custom-forms_');
    fetchForms();
  };

  const handleDelete = async form => {
    if (!window.confirm(`Bạn có chắc chắn muốn xóa biểu mẫu "${form.title}"?\nToàn bộ cấu hình và dữ liệu nộp liên quan sẽ bị xóa.`)) return;
    try {
      const res = await customFormService.deleteForm(form.id);
      if (res?.success) setForms(prev => prev.filter(item => item.id !== form.id));
    } catch (err) {
      window.alert('Không thể xóa biểu mẫu: ' + (err.response?.data?.error || err.message));
    }
  };

  const metrics = [
    { label: 'Tổng số biểu mẫu', value: forms?.length, icon: FaLayerGroup },
    { label: 'Đang hoạt động', value: forms?.filter(form => form.is_active).length, icon: FaCheckCircle, tone: 'green' },
    { label: 'Bảng theo dõi', value: forms?.filter(isTrackerForm).length, icon: FaChartLine, tone: 'amber' },
    { label: 'Tổng lượt nộp', value: forms?.reduce((sum, form) => sum + (Number(form.total_submissions) || 0), 0), icon: FaClipboardList, tone: 'violet' }
  ];

  return (
    <div className="custom-form-catalog">
      <header className="cf-catalog-header">
        <div className="cf-catalog-heading">
          <span className="cf-catalog-icon"><FaWpforms aria-hidden="true" /></span>
          <div>
            <h2>Biểu mẫu tùy chỉnh</h2>
            <p>Quản lý biểu mẫu nhập liệu và bảng theo dõi của các khoa.</p>
          </div>
        </div>
        <div className="cf-catalog-toolbar">
          <Button variant="secondary" size="sm" icon={FaSync} loading={loading} onClick={refresh}>Làm mới</Button>
          <Button className="cf-catalog-create" size="sm" icon={FaPlus} onClick={onCreateForm}>Tạo biểu mẫu</Button>
        </div>
      </header>

      <ul className="cf-catalog-metrics" aria-label="Tổng quan biểu mẫu">
        {metrics.map(({ label, value, icon: Icon, tone }) => (
          <li key={label} className={`cf-catalog-metric${tone ? ` cf-metric-${tone}` : ''}`}>
            <span className="cf-catalog-icon"><Icon aria-hidden="true" /></span>
            <div><span>{label}</span><strong>{value?.toLocaleString('vi-VN') ?? '—'}</strong></div>
          </li>
        ))}
      </ul>

      {error && <Notice tone="danger" title="Không tải được danh sách biểu mẫu">{error}</Notice>}

      <section className="cf-catalog-panel" aria-labelledby="custom-form-list-title" aria-busy={loading}>
        <header className="cf-catalog-panel-heading">
          <h3 id="custom-form-list-title">Danh sách biểu mẫu</h3>
          {forms && <Badge tone="info">{forms.length} biểu mẫu</Badge>}
        </header>
        {loading && !forms && <p className="cf-catalog-message" role="status">Đang tải danh sách biểu mẫu…</p>}
        {!loading && !error && forms?.length === 0 && (
          <div className="cf-catalog-message">
            <span className="cf-catalog-icon"><FaClipboardList aria-hidden="true" /></span>
            <h4>Chưa có biểu mẫu</h4>
            <p>Tạo biểu mẫu đầu tiên để các khoa có thể nhập dữ liệu.</p>
            <Button size="sm" icon={FaPlus} onClick={onCreateForm}>Tạo biểu mẫu đầu tiên</Button>
          </div>
        )}

        {forms?.length > 0 && (
          <ul className="cf-catalog-list">
            {forms.map(form => {
              const tracker = isTrackerForm(form);
              const FormIcon = tracker ? FaChartLine : FaFileAlt;
              const fieldCount = Array.isArray(form.schema_json) ? form.schema_json.length : 0;
              const submissions = Number(form.total_submissions) || 0;
              const accent = /^#[a-f0-9]{6}$/i.test(form.theme_color) ? form.theme_color : undefined;

              return (
                <li key={form.id} className={`cf-catalog-row${tracker ? ' cf-catalog-tracker' : ''}`} style={{ '--cf-form-accent': accent }}>
                  <div className="cf-catalog-identity">
                    <span className="cf-catalog-icon"><FormIcon aria-hidden="true" /></span>
                    <div>
                      <div className="cf-catalog-labels">
                        <Badge tone={tracker ? 'warning' : 'info'}>{tracker ? 'Bảng theo dõi' : 'Nhập liệu'}</Badge>
                        <Badge tone={form.is_active ? 'success' : 'neutral'} dot>{form.is_active ? 'Hoạt động' : 'Tạm dừng'}</Badge>
                      </div>
                      <h4>{form.title}</h4>
                      <code>{form.code}</code>
                      {form.description && <p>{form.description}</p>}
                    </div>
                  </div>

                  <dl className="cf-catalog-counts">
                    <div><dt>Số trường</dt><dd>{fieldCount}</dd></div>
                    <div><dt>Lượt nộp</dt><dd>{submissions.toLocaleString('vi-VN')}</dd></div>
                  </dl>

                  <div className="cf-catalog-actions">
                    <Button size="sm" icon={FaEdit} onClick={() => onSelectForm(form.code)}>Nhập biểu mẫu</Button>
                    <Button size="sm" variant="secondary" icon={FaEye}
                      onClick={() => tracker && onViewTracker ? onViewTracker(form.code) : onViewSubmissions(form.code, true)}>
                      Xem dữ liệu
                    </Button>
                    <Button size="sm" variant="ghost" icon={FaWpforms} onClick={() => onEditForm(form)}>Cấu hình</Button>
                    <Button size="sm" variant="ghost" className="cf-catalog-delete" icon={FaTrash}
                      onClick={() => handleDelete(form)} title="Xóa biểu mẫu">Xóa</Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};

export default CustomFormList;
