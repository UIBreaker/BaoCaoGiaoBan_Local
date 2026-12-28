import { yesterdayInVietnam } from '../utils/vietnamDate';
import React, { useState, useEffect, useRef, useContext, useCallback, lazy, Suspense } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AuthContext } from '../contexts/AuthContext';
import { 
  FaSignOutAlt, 
  FaTv, 
  FaChevronLeft,
  FaChevronRight,
  FaBars,
  FaClipboardList,
  FaClock,
  FaKey,
  FaUsers,
  FaDatabase,
  FaUserShield,
  FaChartLine,
  FaHistory,
  FaRocket,
  FaLock,
  FaFolderOpen,
  FaTrashAlt,
  FaHospital
} from 'react-icons/fa';
import { getAllowedAdminTabs, hasPermission } from '../utils/permissions';
import UserAvatar from '../components/common/UserAvatar';
import './adminDashboard.css';
import reportService from '../services/reportService';
import staffService from '../services/staffService';
import systemUserService from '../services/systemUserService';
import {
  hydrateOvertimeEntry,
  serializeOvertimeEntries,
  evaluateOvertimeRows
} from '../utils/overtimeUtils';
import MedicalPrintView from '../components/common/MedicalPrintView';
import Footer from '../components/common/Footer';
import AdminReportDetailModal from '../components/admin/modals/AdminReportDetailModal';
import SecurityLockModal from '../components/admin/modals/SecurityLockModal';
import { LockIcon } from '../components/admin/modals/LockFeedback';
import ReportCalendar from '../components/admin/ReportCalendar';
import VersionManageModal from '../components/admin/modals/VersionManageModal';
import MoveReportModal from '../components/admin/modals/MoveReportModal';
import MedicalLoader from '../components/common/MedicalLoader';
import { normalizeImages } from '../utils/medicalFormatters';
import { DEPARTMENT_ORDER } from '../constants/medicalDictionary';

// Lazy-loaded Tab components for performance and code splitting
const ReportsTab = lazy(() => import('../components/admin/tabs/ReportsTab'));
const SubmissionHistoryTab = lazy(() => import('../components/admin/tabs/SubmissionHistoryTab'));
const DataArchiveTab = lazy(() => import('../components/admin/tabs/DataArchiveTab'));
const ArchiveTrashTab = lazy(() => import('../components/admin/tabs/ArchiveTrashTab'));
const AnalyticsTab = lazy(() => import('../components/admin/tabs/AnalyticsTab'));
const StaffTab = lazy(() => import('../components/admin/tabs/StaffTab'));
const DatabaseTab = lazy(() => import('../components/admin/tabs/DatabaseTab'));
const AccountsTab = lazy(() => import('../components/admin/tabs/AccountsTab'));
const PermissionsTab = lazy(() => import('../components/admin/tabs/PermissionsTab'));
const OvertimePage = lazy(() => import('./OvertimePage'));

const DEPARTMENT_NAMES = {
  lck: 'Khoa Liên Chuyên Khoa',
  xn: 'Khoa Xét Nghiệm',
  cdha: 'Khoa Chẩn Đoán Hình Ảnh',
  hscc_tnt: 'Khoa Hồi Sức Cấp Cứu - Thận Nhân Tạo',
  noi: 'Khoa Nội Tổng Hợp',
  nhi: 'Khoa Nhi',
  nhiem: 'Khoa Nhiễm',
  san: 'Khoa Phụ Sản',
  yhct_phcn: 'Khoa Y Học Cổ Truyền - PHCN',
  ngoai_th: 'Khoa Ngoại Tổng Hợp',
  ctch: 'Khoa Chấn Thương Chỉnh Hình',
  gmhs: 'Khoa Gây Mê Hồi Sức'
};

const TabLoadingFallback = () => (
  <MedicalLoader
    text="Đang tải dữ liệu phân hệ quản trị..."
    subtext="Vui lòng chờ trong giây lát"
    minHeight="380px"
  />
);

const AdminDashboard = () => {
  const { user, logout } = useContext(AuthContext);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  
  const allowedTabs = getAllowedAdminTabs(user);
  const canTab = (tabKey) => user?.role === 'admin' || allowedTabs.includes(tabKey);
  const isAdminUser = user?.role === 'admin';
  const canLockReports = hasPermission(user, 'admin_reports', 'edit');
  const canPresent = hasPermission(user, 'admin_presentation', 'view');
  const canOpenDeptReport = hasPermission(user, 'department_report', 'view');

  // Active Tab State (respects ?tab=... deep link when permitted)
  const [activeTab, setActiveTab] = useState(() => {
    const requested = searchParams.get('tab');
    if (requested && (user?.role === 'admin' || allowedTabs.includes(requested))) {
      return requested;
    }
    return user?.role === 'admin' || allowedTabs.includes('reports')
      ? 'reports'
      : (allowedTabs[0] || 'reports');
  });
  const [accountRequestCount, setAccountRequestCount] = useState(0);
  const accountRequestSequence = useRef(0);

  useEffect(() => {
    const requested = searchParams.get('tab');
    if (requested && requested !== activeTab && (user?.role === 'admin' || allowedTabs.includes(requested))) {
      setActiveTab(requested);
    }
  }, [searchParams, allowedTabs, user?.role]);

  useEffect(() => {
    if (user?.role !== 'admin' && allowedTabs.length > 0 && !allowedTabs.includes(activeTab)) {
      setActiveTab(allowedTabs[0]);
    }
  }, [activeTab, allowedTabs, user?.role]);

  const selectTab = useCallback((tabKey) => {
    setActiveTab(tabKey);
    setMobileDrawerOpen(false);
    if (searchParams.get('tab')) {
      setSearchParams({ tab: tabKey }, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const refreshAccountRequests = useCallback(async (signal) => {
    if (!hasPermission(user, 'admin_accounts', 'view')) return;
    const request = ++accountRequestSequence.current;
    try {
      const count = await systemUserService.getAccountRequestCount(signal);
      if (!signal?.aborted && request === accountRequestSequence.current) {
        setAccountRequestCount(count);
      }
    } catch {
      // Keep the last known status until the next refresh.
    }
  }, [user]);

  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => {
      if (!document.hidden) refreshAccountRequests(controller.signal);
    };
    refresh();
    const interval = window.setInterval(refresh, 10000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [refreshAccountRequests]);

  // Mobile Drawer State
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  // Collapsible Sidebar State (persisted in localStorage)
  const [desktopCollapsed, setIsSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem('admin_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const [mobileActionsOpen, setMobileActionsOpen] = useState(false);
  const isSidebarCollapsed = desktopCollapsed && !mobileDrawerOpen;
  const menuButton = useRef(null);
  const closeMenuButton = useRef(null);

  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeMenuButton.current?.focus();
    const closeOnEscape = event => {
      if (event.key === 'Escape') setMobileDrawerOpen(false);
    };
    const desktop = window.matchMedia('(min-width: 961px)');
    const closeOnDesktop = () => { if (desktop.matches) setMobileDrawerOpen(false); };
    window.addEventListener('keydown', closeOnEscape);
    desktop.addEventListener('change', closeOnDesktop);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
      desktop.removeEventListener('change', closeOnDesktop);
      menuButton.current?.focus();
    };
  }, [mobileDrawerOpen]);

  const toggleSidebar = () => {
    setIsSidebarCollapsed(prev => {
      const next = !prev;
      try {
        localStorage.setItem('admin_sidebar_collapsed', String(next));
      } catch {}
      return next;
    });
  };

  // Report Date State
  const [date, setDate] = useState(() => {
    return yesterdayInVietnam();
  });
  
  const [statusList, setStatusList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [securityModal, setSecurityModal] = useState({
    isOpen: false,
    mode: 'confirm',
    targetType: 'all',
    targetName: 'Toàn Viện',
    targetDeptCode: '',
    willLock: true,
    loading: false
  });

  // Print Modal State (used by history and archive tabs)
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [printReports, setPrintReports] = useState([]);

  // Report Detail Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [modalDept, setModalDept] = useState(null);
  const [modalReportDate, setModalReportDate] = useState(date);
  const [loadingReport, setLoadingReport] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [hasReport, setHasReport] = useState(false);
  const [modalReportLocked, setModalReportLocked] = useState(false);
  const [lockedAction, setLockedAction] = useState('');
  const [togglingModalLock, setTogglingModalLock] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showVersionManageModal, setShowVersionManageModal] = useState(false);
  const [hospitalStaff, setHospitalStaff] = useState([]);
  const [modalOvertimeUsage, setModalOvertimeUsage] = useState({});

  // Move Report Modal State
  const [dashboardMoveModal, setDashboardMoveModal] = useState({
    isOpen: false,
    departmentCode: '',
    departmentName: '',
    currentDate: '',
    doctorName: '',
    nurseName: ''
  });

  // Form State inside Modal
  const [editHeader, setEditHeader] = useState({
    reportDate: '',
    doctorName: '',
    nurseName: '',
    overtimeStaff: [],
    room: '',
    shiftTime: ''
  });
  const [editReportData, setEditReportData] = useState({});
  const [editTransferCases, setEditTransferCases] = useState([]);
  const [editSurgeryCases, setEditSurgeryCases] = useState([]);
  const [editDeathCases, setEditDeathCases] = useState([]);
  const [editCriticalCases, setEditCriticalCases] = useState([]);

  // Fetch Report Status for Active Date
  const fetchStatus = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await reportService.getDepartmentStatus(date);
      if (res && res.data) {
        setStatusList(res.data);
      }
    } catch (err) {
      console.error('Lỗi khi tải trạng thái báo cáo:', err);
      const rawErr = err.response?.data?.error || err.response?.data?.message || err.message;
      const errMsg = typeof rawErr === 'string' ? rawErr : (rawErr?.message || 'Không thể kết nối đến máy chủ để tải danh sách báo cáo.');
      setError(errMsg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'reports') {
      fetchStatus();
    }
  }, [date, activeTab]);

  // Handle Toggle Lock All Reports for Current Date
  const handleToggleLockAll = () => {
    const submittedDepts = statusList.filter(s => s.status === 'submitted');
    if (submittedDepts.length === 0) {
      alert(`Ngày ${date} chưa có khoa phòng nào nộp báo cáo.`);
      return;
    }
    if (submittedDepts.every(s => s.isLocked)) return;
    setSecurityModal({
      isOpen: true,
      mode: 'confirm',
      targetType: 'all',
      targetName: 'Toàn Viện',
      targetDeptCode: '',
      willLock: true,
      loading: false
    });
  };

  // Normalization Helpers for 4 Clinical Case Categories
  const normalizeTransferCase = (c) => ({
    _id: c._id || c.id || `tc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    id: c.id,
    patientName: c.patientName || c.patient_name || '',
    patient_name: c.patientName || c.patient_name || '',
    age: c.age || '',
    address: c.address || '',
    admissionTime: c.admissionTime || c.admission_time || '',
    admission_time: c.admissionTime || c.admission_time || '',
    reason: c.reason || '',
    clinicalSymptoms: c.clinicalSymptoms || c.clinical_symptoms || '',
    clinical_symptoms: c.clinicalSymptoms || c.clinical_symptoms || '',
    clinicalTests: c.clinicalTests || c.clinical_tests || '',
    clinical_tests: c.clinicalTests || c.clinical_tests || '',
    diagnosis: c.diagnosis || '',
    initialTreatment: c.initialTreatment || c.initial_treatment || '',
    initial_treatment: c.initialTreatment || c.initial_treatment || '',
    progressNotes: c.progressNotes || c.progress_notes || '',
    progress_notes: c.progressNotes || c.progress_notes || '',
    images: normalizeImages(c.images || c.image_url || c.imageUrl || c.image)
  });

  const normalizeSurgeryCase = (sc) => ({
    _id: sc._id || sc.id || `sc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    id: sc.id,
    patientName: sc.patientName || sc.patient_name || '',
    patient_name: sc.patientName || sc.patient_name || '',
    birthYear: sc.birthYear || sc.birth_year || sc.age || '',
    birth_year: sc.birthYear || sc.birth_year || sc.age || '',
    address: sc.address || '',
    admissionTime: sc.admissionTime || sc.admission_time || '',
    admission_time: sc.admissionTime || sc.admission_time || '',
    reason: sc.reason || '',
    clinicalSymptoms: sc.clinicalSymptoms || sc.clinical_symptoms || '',
    clinical_symptoms: sc.clinicalSymptoms || sc.clinical_symptoms || '',
    clinicalTests: sc.clinicalTests || sc.clinical_tests || '',
    clinical_tests: sc.clinicalTests || sc.clinical_tests || '',
    preoperativeDiagnosis: sc.preoperativeDiagnosis || sc.preoperative_diagnosis || '',
    preoperative_diagnosis: sc.preoperativeDiagnosis || sc.preoperative_diagnosis || '',
    consultationOrder: sc.consultationOrder || sc.consultation_order || '',
    consultation_order: sc.consultationOrder || sc.consultation_order || '',
    postoperativeDiagnosis: sc.postoperativeDiagnosis || sc.postoperative_diagnosis || '',
    postoperative_diagnosis: sc.postoperativeDiagnosis || sc.postoperative_diagnosis || '',
    currentStatus: sc.currentStatus || sc.current_status || '',
    current_status: sc.currentStatus || sc.current_status || '',
    images: normalizeImages(sc.images || sc.image_url || sc.imageUrl || sc.image)
  });

  const normalizeDeathCase = (dc) => ({
    _id: dc._id || dc.id || `dc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    id: dc.id,
    patientName: dc.patientName || dc.patient_name || '',
    patient_name: dc.patientName || dc.patient_name || '',
    age: dc.age || '',
    address: dc.address || '',
    admissionTime: dc.admissionTime || dc.admission_time || '',
    admission_time: dc.admissionTime || dc.admission_time || '',
    reason: dc.reason || '',
    admissionStatus: dc.admissionStatus || dc.admission_status || '',
    admission_status: dc.admissionStatus || dc.admission_status || '',
    clinicalSymptoms: dc.clinicalSymptoms || dc.clinical_symptoms || '',
    clinical_symptoms: dc.clinicalSymptoms || dc.clinical_symptoms || '',
    medicalHistory: dc.medicalHistory || dc.medical_history || '',
    medical_history: dc.medicalHistory || dc.medical_history || '',
    clinicalTests: dc.clinicalTests || dc.clinical_tests || '',
    clinical_tests: dc.clinicalTests || dc.clinical_tests || '',
    diagnosis: dc.diagnosis || '',
    emergencyTreatment: dc.emergencyTreatment || dc.emergency_treatment || '',
    emergency_treatment: dc.emergencyTreatment || dc.emergency_treatment || '',
    finalOutcome: dc.finalOutcome || dc.final_outcome || '',
    final_outcome: dc.finalOutcome || dc.final_outcome || '',
    images: normalizeImages(dc.images || dc.image_url || dc.imageUrl || dc.image)
  });

  const normalizeCriticalCase = (cc) => ({
    _id: cc._id || cc.id || `cc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    id: cc.id,
    patientName: cc.patientName || cc.patient_name || '',
    patient_name: cc.patientName || cc.patient_name || '',
    age: cc.age || '',
    address: cc.address || '',
    admissionTime: cc.admissionTime || cc.admission_time || '',
    admission_time: cc.admissionTime || cc.admission_time || '',
    medicalHistory: cc.medicalHistory || cc.medical_history || '',
    medical_history: cc.medicalHistory || cc.medical_history || '',
    clinicalSymptoms: cc.clinicalSymptoms || cc.clinical_symptoms || '',
    clinical_symptoms: cc.clinicalSymptoms || cc.clinical_symptoms || '',
    clinicalTests: cc.clinicalTests || cc.clinical_tests || '',
    clinical_tests: cc.clinicalTests || cc.clinical_tests || '',
    diagnosis: cc.diagnosis || '',
    conditionSummary: cc.conditionSummary || cc.condition_summary || '',
    condition_summary: cc.conditionSummary || cc.condition_summary || '',
    treatment: cc.treatment || '',
    notes: cc.notes || '',
    images: normalizeImages(cc.images || cc.image_url || cc.imageUrl || cc.image)
  });

  // Open Detail Modal for Department Report
  const handleOpenDetailModal = async (dept, specificDate) => {
    const deptCode = typeof dept === 'string' ? dept : dept?.departmentCode;
    const deptName = typeof dept === 'string' ? (DEPARTMENT_NAMES[dept] || dept) : (dept?.departmentName || DEPARTMENT_NAMES[deptCode] || deptCode);
    const resolvedDept = { departmentCode: deptCode, departmentName: deptName };
    const targetDate = specificDate || date;

    setModalDept(resolvedDept);
    setModalReportDate(targetDate);
    setModalOpen(true);
    setLockedAction('');
    setLoadingReport(true);
    setIsEditing(false);
    setSaveSuccess('');
    setShowDeleteConfirm(false);

    try {
      const [res, staffRes, usageRes] = await Promise.all([
        reportService.getReport(deptCode, targetDate),
        staffService.getAllStaff().catch(() => null),
        reportService.getOvertimeUsage(targetDate, deptCode, targetDate).catch(() => null)
      ]);
      const staffDir = (staffRes?.success && Array.isArray(staffRes.data)) ? staffRes.data : hospitalStaff;
      if (staffRes?.success && Array.isArray(staffRes.data)) setHospitalStaff(staffRes.data);
      setModalOvertimeUsage(usageRes?.success ? (usageRes.data?.usageByPersonKey || {}) : {});
      if (res && res.data) {
        const r = res.data;
        setHasReport(true);
        setModalReportLocked(Number(r.is_locked) === 1);

        let overtime = [];
        if (r.overtime_staff) {
          try {
            overtime = typeof r.overtime_staff === 'string' ? JSON.parse(r.overtime_staff) : r.overtime_staff;
          } catch (e) {
            overtime = [];
          }
        }
        const hydratedOvertime = Array.isArray(overtime)
          ? overtime.map(item => hydrateOvertimeEntry(item, {
              reportDate: r.report_date || targetDate,
              defaultDepartmentCode: deptCode,
              defaultDepartmentName: DEPARTMENT_NAMES[deptCode] || deptCode,
              staffDirectory: staffDir
            }))
          : [];

        let rawData = {};
        if (r.report_data) {
          try {
            rawData = typeof r.report_data === 'string' ? JSON.parse(r.report_data) : r.report_data;
          } catch (e) {
            rawData = {};
          }
        }

        setEditHeader({
          reportDate: r.report_date || targetDate,
          doctorName: r.doctor_name || '',
          nurseName: r.nurse_name || '',
          overtimeStaff: hydratedOvertime,
          room: r.room || '',
          shiftTime: r.shift_time || '24/24'
        });

        setEditReportData(rawData || {});

        const safeCaseArray = (val) => {
          if (Array.isArray(val)) return val;
          if (typeof val === 'string') {
            try {
              const parsed = JSON.parse(val);
              return Array.isArray(parsed) ? parsed : [];
            } catch {
              return [];
            }
          }
          return [];
        };

        const rawTransfers = safeCaseArray(r.transferCases || r.transfer_cases || rawData.transferCases || rawData.transfer_cases);
        const rawSurgeries = safeCaseArray(r.surgeryCases || r.surgery_cases || rawData.surgeryCases || rawData.surgery_cases);
        const rawDeaths = safeCaseArray(r.deathCases || r.death_cases || rawData.deathCases || rawData.death_cases);
        const rawCriticals = safeCaseArray(r.criticalCases || r.critical_cases || rawData.criticalCases || rawData.critical_cases);

        setEditTransferCases(rawTransfers.map(normalizeTransferCase));
        setEditSurgeryCases(rawSurgeries.map(normalizeSurgeryCase));
        setEditDeathCases(rawDeaths.map(normalizeDeathCase));
        setEditCriticalCases(rawCriticals.map(normalizeCriticalCase));
      } else {
        setHasReport(false);
        setModalReportLocked(false);
        setEditHeader({
          reportDate: targetDate,
          doctorName: '',
          nurseName: '',
          overtimeStaff: [],
          room: '',
          shiftTime: '24/24'
        });
        setEditReportData({});
        setEditTransferCases([]);
        setEditSurgeryCases([]);
        setEditDeathCases([]);
        setEditCriticalCases([]);
      }
    } catch (err) {
      console.error('Error loading report detail modal:', err);
      setHasReport(false);
    } finally {
      setLoadingReport(false);
    }
  };

  // Toggle Lock inside Modal
  const handleToggleModalLock = () => {
    if (!modalDept) return;
    setLockedAction('');
    const nextLocked = !modalReportLocked;
    setSecurityModal({
      isOpen: true,
      mode: 'confirm',
      targetType: 'single',
      targetName: modalDept.departmentName || modalDept.departmentCode,
      targetDeptCode: modalDept.departmentCode,
      willLock: nextLocked,
      loading: false
    });
  };

  const handleConfirmSecurityAction = async () => {
    setSecurityModal(prev => ({ ...prev, loading: true }));
    try {
      if (securityModal.targetType === 'all') {
        const res = await reportService.toggleLockAllReports(date, securityModal.willLock);
        if (res && res.success) {
          await fetchStatus();
          setSecurityModal(prev => ({
            ...prev,
            mode: 'animating',
            loading: false
          }));
        }
      } else {
        const res = await reportService.toggleReportLock(
          securityModal.targetDeptCode,
          modalReportDate || date,
          securityModal.willLock
        );
        if (res && res.success) {
          setModalReportLocked(securityModal.willLock);
          setLockedAction('');
          if (securityModal.willLock) {
            setIsEditing(false);
            setShowDeleteConfirm(false);
          }
          await fetchStatus();
          setSecurityModal(prev => ({
            ...prev,
            mode: 'animating',
            loading: false
          }));
        }
      }
    } catch (err) {
      alert('Không thể thực hiện tác vụ bảo mật: ' + (err.response?.data?.error || err.message));
      setSecurityModal(prev => ({ ...prev, isOpen: false, loading: false }));
    }
  };

  const handleCloseSecurityModal = () => {
    setSecurityModal({
      isOpen: false,
      mode: 'confirm',
      targetType: 'all',
      targetName: 'Toàn Viện',
      targetDeptCode: '',
      willLock: true,
      loading: false
    });
  };

  // Form Field Change Handlers
  const handleDataChange = (field, value) => {
    setEditReportData((prev) => ({ ...prev, [field]: value }));
  };

  const handleAddTransferCase = () => {
    setEditTransferCases((prev) => [
      ...prev,
      normalizeTransferCase({
        patientName: '',
        age: '',
        address: '',
        admissionTime: '',
        reason: '',
        clinicalSymptoms: '',
        clinicalTests: '',
        diagnosis: '',
        initialTreatment: '',
        progressNotes: '',
        images: []
      })
    ]);
  };

  const handleTransferCaseChange = (index, field, value) => {
    setEditTransferCases((prev) => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      return updated;
    });
  };

  const handleRemoveTransferCase = (index) => {
    setEditTransferCases((prev) => prev.filter((_, i) => i !== index));
  };

  const handleAddSurgeryCase = () => {
    setEditSurgeryCases((prev) => [
      ...prev,
      normalizeSurgeryCase({
        patientName: '',
        birthYear: '',
        address: '',
        admissionTime: '',
        reason: '',
        clinicalSymptoms: '',
        clinicalTests: '',
        preoperativeDiagnosis: '',
        consultationOrder: '',
        postoperativeDiagnosis: '',
        currentStatus: '',
        images: []
      })
    ]);
  };

  const handleSurgeryCaseChange = (index, field, value) => {
    setEditSurgeryCases((prev) => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      return updated;
    });
  };

  const handleRemoveSurgeryCase = (index) => {
    setEditSurgeryCases((prev) => prev.filter((_, i) => i !== index));
  };

  const handleAddDeathCase = () => {
    setEditDeathCases((prev) => [
      ...prev,
      normalizeDeathCase({
        patientName: '',
        age: '',
        address: '',
        admissionTime: '',
        reason: '',
        admissionStatus: '',
        clinicalSymptoms: '',
        medicalHistory: '',
        clinicalTests: '',
        diagnosis: '',
        emergencyTreatment: '',
        finalOutcome: '',
        images: []
      })
    ]);
  };

  const handleDeathCaseChange = (index, field, value) => {
    setEditDeathCases((prev) => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      return updated;
    });
  };

  const handleRemoveDeathCase = (index) => {
    setEditDeathCases((prev) => prev.filter((_, i) => i !== index));
  };

  const handleAddCriticalCase = () => {
    setEditCriticalCases((prev) => [
      ...prev,
      normalizeCriticalCase({
        patientName: '',
        age: '',
        address: '',
        admissionTime: '',
        medicalHistory: '',
        clinicalSymptoms: '',
        clinicalTests: '',
        diagnosis: '',
        conditionSummary: '',
        treatment: '',
        notes: '',
        images: []
      })
    ]);
  };

  const handleCriticalCaseChange = (index, field, value) => {
    setEditCriticalCases((prev) => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      return updated;
    });
  };

  const handleRemoveCriticalCase = (index) => {
    setEditCriticalCases((prev) => prev.filter((_, i) => i !== index));
  };

  // Save Report on Behalf of Department
  const handleSaveReport = async () => {
    if (!modalDept) return;
    if (modalReportLocked) {
      setLockedAction('sửa số liệu');
      return;
    }
    const targetSaveDate = modalReportDate || date;
    const overtimeCheck = evaluateOvertimeRows(
      editHeader.overtimeStaff || [],
      modalOvertimeUsage,
      hospitalStaff,
      { reportDate: targetSaveDate }
    );
    if (overtimeCheck.fieldErrors.length > 0) {
      alert(overtimeCheck.fieldErrors.join('\n'));
      return;
    }

    setSaving(true);
    setSaveSuccess('');

    try {
      const serializedOvertime = serializeOvertimeEntries(editHeader.overtimeStaff || [], {
        reportDate: targetSaveDate,
        defaultDepartmentCode: modalDept.departmentCode,
        defaultDepartmentName: modalDept.departmentName || DEPARTMENT_NAMES[modalDept.departmentCode] || modalDept.departmentCode,
        staffDirectory: hospitalStaff
      });
      const payload = {
        departmentCode: modalDept.departmentCode,
        reportDate: targetSaveDate,
        doctorName: editHeader.doctorName,
        nurseName: editHeader.nurseName,
        overtimeStaff: serializedOvertime,
        room: editHeader.room,
        shiftTime: editHeader.shiftTime || '24/24',
        reportData: editReportData,
        status: 'submitted',
        transferCases: editTransferCases,
        surgeryCases: editSurgeryCases,
        deathCases: editDeathCases,
        criticalCases: editCriticalCases
      };

      const res = await reportService.saveReport(payload);
      if (res && res.success) {
        setSaveSuccess('Lưu báo cáo thành công!');
        setIsEditing(false);
        setHasReport(true);
        await fetchStatus();
        setTimeout(() => setSaveSuccess(''), 3000);
      }
    } catch (err) {
      alert('Lưu báo cáo thất bại: ' + (err.response?.data?.error || err.message));
    } finally {
      setSaving(false);
    }
  };

  // Delete Report
  const handleDeleteReport = async () => {
    if (!modalDept) return;
    if (modalReportLocked) {
      setLockedAction('xóa báo cáo');
      return;
    }
    setDeleting(true);
    try {
      const res = await reportService.deleteReport(modalDept.departmentCode, modalReportDate || date);
      if (res && res.success) {
        setShowDeleteConfirm(false);
        setModalOpen(false);
        await fetchStatus();
      }
    } catch (err) {
      alert('Xóa báo cáo thất bại: ' + (err.response?.data?.error || err.message));
    } finally {
      setDeleting(false);
    }
  };

  // Presentation Navigation
  const handlePresentation = () => {
    try {
      if (!document.fullscreenElement) {
        document.documentElement?.requestFullscreen?.().catch(() => {});
      }
    } catch (e) {}
    navigate(`/presentation/${date}`);
  };

  const submittedCount = statusList.filter(s => s.status === 'submitted').length;
  const allLocked = submittedCount > 0 && statusList.filter(s => s.status === 'submitted').every(s => s.isLocked);
  const departmentSequence = DEPARTMENT_ORDER.map(code => {
    const report = statusList.find(item => item.departmentCode === code);
    return { code, name: DEPARTMENT_NAMES[code], submitted: report?.status === 'submitted' };
  });

  const navSections = [
    {
      label: 'Giao ban & Báo cáo',
      items: [
        { key: 'reports', label: 'Báo Cáo Giao Ban', Icon: FaClipboardList, badge: `${submittedCount}/12` },
        { key: 'history', label: 'Lịch Sử Nộp Báo Cáo', Icon: FaHistory },
        { key: 'overtime', label: 'Trực Thêm Giờ / Tăng Cường', Icon: FaClock },
        { key: 'analytics', label: 'Số Liệu Thống Kê', Icon: FaChartLine },
        { key: 'data_archive', label: 'Tổng Hợp Dữ Liệu', Icon: FaFolderOpen },
        { key: 'archive_trash', label: 'Thùng Rác Dữ Liệu', Icon: FaTrashAlt }
      ]
    },
    {
      label: 'Hệ thống & Quản trị',
      items: [
        { key: 'permissions', label: 'Phân Quyền Chi Tiết', Icon: FaKey },
        { key: 'staff', label: 'Quản Lý Nhân Sự', Icon: FaUsers },
        { key: 'database', label: 'Quản Trị CSDL & Logs', Icon: FaDatabase },
        { key: 'accounts', label: 'Quản Lý Tài Khoản', Icon: FaUserShield, alertDot: accountRequestCount > 0 }
      ]
    }
  ]
    .map(section => ({ ...section, items: section.items.filter(item => canTab(item.key)) }))
    .filter(section => section.items.length > 0);

  return (
    <div className={`admin-shell${isSidebarCollapsed ? ' is-collapsed' : ''}`}>
      {/* Mobile Backdrop Overlay */}
      {mobileDrawerOpen && (
        <div className="admin-backdrop-overlay" onClick={() => setMobileDrawerOpen(false)} />
      )}
      
      {/* ================= 1. LEFT SIDEBAR (Smooth Collapsible Navy) ================= */}
      <aside
        id="admin-navigation"
        aria-label="Điều hướng quản trị"
        className={`admin-sidebar admin-sidebar-drawer ${mobileDrawerOpen ? 'open' : ''}`}
      >
        {/* Top: Hospital Crest & Smooth Collapse Toggle */}
        <div className="admin-sidebar-top">
          <div className="admin-sidebar-brand">
            <div className="admin-sidebar-crest">
              <img src="/logo.png" alt="Logo TTYT Bình Long" />
            </div>
            <div className="admin-sidebar-brand-copy">
              <div className="admin-sidebar-brand-title">TTYT BÌNH LONG</div>
              <div className="admin-sidebar-brand-sub">Cổng Quản Trị Giao Ban</div>
            </div>
          </div>

          <button
            type="button"
            className="drawer-close"
            ref={closeMenuButton}
            onClick={() => setMobileDrawerOpen(false)}
            aria-label="Đóng menu điều hướng"
          >
            ×
          </button>

          <button
            type="button"
            className="desktop-sidebar-toggle admin-collapse-btn"
            onClick={toggleSidebar}
            aria-label={isSidebarCollapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}
            aria-expanded={!isSidebarCollapsed}
            title={isSidebarCollapsed ? 'Mở rộng menu điều hướng' : 'Thu gọn menu điều hướng'}
          >
            <FaChevronLeft />
          </button>
        </div>

        {/* Navigation Menu List (Scrollbar hidden, smooth overflow) */}
        <nav className="admin-sidebar-nav">
          {navSections.map(section => (
            <React.Fragment key={section.label}>
              <div className="admin-nav-section-label">{section.label}</div>
              {section.items.map(({ key, label, Icon, badge, alertDot }) => {
                const isActive = activeTab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => selectTab(key)}
                    className={`admin-nav-item${isActive ? ' is-active' : ''}`}
                    aria-current={isActive ? 'page' : undefined}
                    aria-label={alertDot ? `${label}, có yêu cầu cần xử lý` : label}
                    title={isSidebarCollapsed ? label : undefined}
                  >
                    <span className="admin-nav-icon" aria-hidden="true">
                      <Icon />
                    </span>
                    <span className="admin-nav-label">{label}</span>
                    {badge && <span className="admin-nav-badge">{badge}</span>}
                    {alertDot && (
                      <span className="admin-nav-dot" aria-hidden="true" title="Có yêu cầu cần xử lý" />
                    )}
                  </button>
                );
              })}
            </React.Fragment>
          ))}
        </nav>

        {/* Bottom: Polished Profile Widget */}
        <div className="admin-sidebar-footer">
          <button
            type="button"
            className="admin-profile-card"
            onClick={() => navigate('/profile')}
            title="Xem và quản lý Hồ Sơ Cá Nhân"
          >
            <span className="admin-profile-avatar-wrap">
              <UserAvatar
                avatarUrl={user?.avatar_url}
                name={user?.full_name || user?.username}
                role={user?.role}
                size={36}
              />
              <span className="admin-profile-online" aria-hidden="true" />
            </span>
            <span className="admin-profile-meta">
              <div className="admin-profile-name">{user?.full_name || user?.username || 'Admin'}</div>
              <div className="admin-profile-role">
                {isAdminUser ? 'Quản trị hệ thống' : (user?.departmentName || 'Hồ sơ cá nhân')}
              </div>
            </span>
            <FaChevronRight className="admin-profile-chevron" aria-hidden="true" />
          </button>
        </div>
      </aside>

      {/* ================= 2. MAIN CONTENT WRAPPER ================= */}
      <div inert={mobileDrawerOpen || undefined} className="admin-main-wrapper">
        
        {/* Top Header Bar */}
        <header className="admin-topbar">
          <div className="admin-topbar-brand">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="drawer-trigger"
              ref={menuButton}
              aria-expanded={mobileDrawerOpen}
              aria-controls="admin-navigation"
              style={{
                backgroundColor: '#0F2C59',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '10px',
                width: '38px',
                height: '38px',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                fontSize: '1rem',
                flexShrink: 0
              }}
              title="Mở menu điều hướng"
            >
              <FaBars />
            </button>
            <span className="admin-topbar-accent" aria-hidden="true" />
            <div>
              <h1 className="admin-topbar-title">
                TRUNG TÂM Y TẾ KHU VỰC BÌNH LONG
              </h1>
              <p className="admin-topbar-sub">
                Hệ Thống Quản Trị Báo Cáo Giao Ban Trực Toàn Viện
              </p>
            </div>
          </div>

          {/* Action Controls */}
          <div className="admin-tools" data-expanded={mobileActionsOpen} style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
            {activeTab === 'reports' && <ReportCalendar value={date} onChange={setDate} />}
            <button
              type="button"
              className="admin-tools-toggle"
              aria-expanded={mobileActionsOpen}
              onClick={() => setMobileActionsOpen(open => !open)}
            >
              Tác vụ <span aria-hidden="true">{mobileActionsOpen ? '▴' : '▾'}</span>
            </button>
            {activeTab === 'reports' && (
              <>
                {canLockReports && (
                  <button
                    type="button"
                    className="admin-header-action admin-topbar-btn"
                    onClick={handleToggleLockAll}
                    disabled={submittedCount === 0 || allLocked}
                    title={allLocked ? 'Muốn mở khóa, vào chi tiết từng khoa' : 'Khóa các báo cáo đã nộp trong ngày'}
                  >
                    <LockIcon locked={allLocked} size={24} /> {allLocked ? 'Đã Khóa Sổ Toàn Viện' : 'Khóa Sổ Toàn Viện'}
                  </button>
                )}

                {canPresent && (
                  <button
                    type="button"
                    className="admin-header-action admin-topbar-btn primary"
                    onClick={handlePresentation}
                  >
                    <FaTv /> Trình Chiếu Giao Ban
                  </button>
                )}
              </>
            )}

            {!isAdminUser && canOpenDeptReport && (
              <button
                type="button"
                className="admin-header-action admin-topbar-btn soft-green"
                onClick={() => navigate('/report')}
              >
                <FaHospital /> Báo Cáo Khoa
              </button>
            )}

            {isAdminUser && (
              <button
                type="button"
                className="admin-header-action admin-topbar-btn soft-blue"
                onClick={() => setShowVersionManageModal(true)}
                title="Soạn thảo thông tin phiên bản mới và kiểm soát chế độ nổi bật ngoài trang đăng nhập"
              >
                <FaRocket style={{ color: '#0284C7' }} /> Quản Lý Phiên Bản
              </button>
            )}

            <button
              type="button"
              className="admin-header-action admin-topbar-btn danger"
              onClick={logout}
              title="Đăng xuất khỏi hệ thống"
            >
              <FaSignOutAlt /> Đăng xuất
            </button>
          </div>
        </header>

        {/* Main Content Body Area */}
        <main className="admin-main-body">
          <Suspense fallback={<TabLoadingFallback />}>
            <div key={activeTab} className="tab-stage-enter">
              {activeTab === 'reports' && (
                <ReportsTab
                  statusList={statusList}
                  date={date}
                  loading={loading}
                  error={error}
                  onClearError={() => setError('')}
                  onOpenDetailModal={handleOpenDetailModal}
                />
              )}
              {activeTab === 'history' && (
                <SubmissionHistoryTab
                  onViewReportDetail={(deptCode, reportDate) => {
                    handleOpenDetailModal(deptCode, reportDate);
                  }}
                  onPrintReport={(deptCode, reportDate) => {
                    if (reportDate && reportDate !== date) {
                      setDate(reportDate);
                    }
                    setShowPrintModal(true);
                  }}
                />
              )}
              {activeTab === 'data_archive' && (
                <DataArchiveTab
                  onOpenPresentation={handlePresentation}
                  onNavigateToTrash={() => { setActiveTab('archive_trash'); setMobileDrawerOpen(false); }}
                  onOpenPrintView={() => {
                    fetchStatus(date);
                    setShowPrintModal(true);
                  }}
                  onOpenReportDetail={(r) => {
                    handleOpenDetailModal(r.department_code, r.report_date || date);
                  }}
                />
              )}
              {activeTab === 'archive_trash' && <ArchiveTrashTab />}
              {activeTab === 'analytics' && <AnalyticsTab initialDate={date} />}
              {activeTab === 'overtime' && <OvertimePage embedded={true} />}
              {activeTab === 'permissions' && <PermissionsTab />}
              {activeTab === 'staff' && <StaffTab />}
              {activeTab === 'database' && <DatabaseTab date={date} />}
              {activeTab === 'accounts' && <AccountsTab requestCount={accountRequestCount} onRequestsChanged={refreshAccountRequests} />}
            </div>
          </Suspense>
        </main>

        {/* Footer */}
        <Footer />
      </div>

      {/* Admin Report Detail Modal */}
      <AdminReportDetailModal
        isOpen={modalOpen}
        onClose={() => { setModalOpen(false); setLockedAction(''); }}
        modalDept={modalDept}
        date={modalReportDate || date}
        editHeader={editHeader}
        setEditHeader={setEditHeader}
        allStaff={hospitalStaff}
        overtimeUsage={modalOvertimeUsage}
        editReportData={editReportData}
        setEditReportData={setEditReportData}
        editTransferCases={editTransferCases}
        setEditTransferCases={setEditTransferCases}
        editSurgeryCases={editSurgeryCases}
        setEditSurgeryCases={setEditSurgeryCases}
        editDeathCases={editDeathCases}
        setEditDeathCases={setEditDeathCases}
        editCriticalCases={editCriticalCases}
        setEditCriticalCases={setEditCriticalCases}
        hasReport={hasReport}
        isEditing={isEditing}
        setIsEditing={setIsEditing}
        loadingReport={loadingReport}
        saving={saving}
        saveSuccess={saveSuccess}
        modalReportLocked={modalReportLocked}
        togglingModalLock={togglingModalLock}
        handleToggleModalLock={handleToggleModalLock}
        onLockedAction={setLockedAction}
        showDeleteConfirm={showDeleteConfirm}
        setShowDeleteConfirm={setShowDeleteConfirm}
        deleting={deleting}
        handleDeleteReport={handleDeleteReport}
        handleSaveReport={handleSaveReport}
        handleDataChange={handleDataChange}
        handleAddTransferCase={handleAddTransferCase}
        handleTransferCaseChange={handleTransferCaseChange}
        handleRemoveTransferCase={handleRemoveTransferCase}
        handleAddSurgeryCase={handleAddSurgeryCase}
        handleSurgeryCaseChange={handleSurgeryCaseChange}
        handleRemoveSurgeryCase={handleRemoveSurgeryCase}
        handleAddDeathCase={handleAddDeathCase}
        handleDeathCaseChange={handleDeathCaseChange}
        handleRemoveDeathCase={handleRemoveDeathCase}
        handleAddCriticalCase={handleAddCriticalCase}
        handleCriticalCaseChange={handleCriticalCaseChange}
        handleRemoveCriticalCase={handleRemoveCriticalCase}
        canLock={canLockReports}
        canMove={canLockReports}
        canEdit={isAdminUser || (modalDept?.departmentCode ? hasPermission(user, 'department_report', 'edit', modalDept.departmentCode) : false)}
        canDelete={isAdminUser || (modalDept?.departmentCode ? hasPermission(user, 'department_report', 'delete', modalDept.departmentCode) : false)}
        onOpenMoveReportModal={(dept) => {
          if (modalReportLocked) {
            setLockedAction('chuyển ngày');
            return;
          }
          setDashboardMoveModal({
            isOpen: true,
            departmentCode: dept.departmentCode,
            departmentName: dept.departmentName || DEPARTMENT_NAMES[dept.departmentCode] || dept.departmentCode,
            currentDate: modalReportDate || date,
            doctorName: editHeader?.doctorName || dept.doctorName || '',
            nurseName: editHeader?.nurseName || dept.nurseName || ''
          });
        }}
      />

      {lockedAction && modalOpen && modalReportLocked && (
        <div className="locked-action-notice" role="alert">
          <span className="locked-action-notice-icon" aria-hidden="true"><FaLock /></span>
          <div className="locked-action-notice-copy">
            <strong>Cần mở khóa sổ để thực hiện thao tác</strong>
            <span>Báo cáo {modalDept?.departmentName || 'của khoa'} đang khóa sổ; chưa thể {lockedAction}.</span>
          </div>
          <button type="button" className="locked-action-notice-close" aria-label="Đóng thông báo" onClick={() => setLockedAction('')}>×</button>
        </div>
      )}

      {/* High-Tech Security Lockdown & Unlock Modal */}
      <SecurityLockModal
        isOpen={securityModal.isOpen}
        mode={securityModal.mode}
        targetType={securityModal.targetType}
        targetName={securityModal.targetName}
        departments={departmentSequence}
        date={securityModal.targetType === 'single' ? (modalReportDate || date) : date}
        willLock={securityModal.willLock}
        loading={securityModal.loading}
        onConfirm={handleConfirmSecurityAction}
        onCancel={handleCloseSecurityModal}
        onClose={handleCloseSecurityModal}
      />

      {/* Medical Print View Modal */}
      {showPrintModal && (
        <MedicalPrintView
          date={date}
          reports={printReports}
          onClose={() => setShowPrintModal(false)}
        />
      )}

      {/* Dynamic Version Changelog Manager Modal */}
      <VersionManageModal
        isOpen={showVersionManageModal}
        onClose={() => setShowVersionManageModal(false)}
      />

      {/* Move Report Date Modal */}
      <MoveReportModal
        isOpen={dashboardMoveModal.isOpen}
        onClose={() => setDashboardMoveModal(prev => ({ ...prev, isOpen: false }))}
        departmentCode={dashboardMoveModal.departmentCode}
        departmentName={dashboardMoveModal.departmentName}
        currentDate={dashboardMoveModal.currentDate}
        doctorName={dashboardMoveModal.doctorName}
        nurseName={dashboardMoveModal.nurseName}
        onSuccess={() => {
          fetchStatus();
          setModalOpen(false);
        }}
      />
    </div>
  );
};

export default AdminDashboard;
