import { yesterdayInVietnam } from '../utils/vietnamDate';
import React, { useState, useEffect, useContext, useRef, useCallback } from 'react';
import { useNavigate, Navigate } from 'react-router-dom';
import { AuthContext } from '../contexts/AuthContext';
import { hasPermission, hasAnyAdminPanelAccess, getAllowedDepartments } from '../utils/permissions';
import { DEPARTMENT_NAMES } from '../constants/medicalDictionary';
import AccountHeader from '../components/common/AccountHeader';
import { 
  FaCalendarAlt, 
  FaUserMd, 
  FaUserNurse, 
  FaChevronRight, 
  FaChevronLeft,
  FaSignOutAlt, 
  FaSpinner, 
  FaPaperPlane, 
  FaCheckCircle, 
  FaPlus, 
  FaTrash, 
  FaClock, 
  FaUsers,
  FaFilePdf,
  FaDownload,
  FaNotesMedical,
  FaCheck,
  FaLock,
  FaHospital,
  FaEdit,
  FaExclamationCircle,
  FaDoorOpen,
  FaClipboardList,
  FaShieldAlt,
  FaArrowRight,
  FaInfoCircle
} from 'react-icons/fa';
import reportService from '../services/reportService';
import staffService from '../services/staffService';
import { Button, Modal, Notice, Badge, Card, FormField } from '../components/ui';

import HoiSucCapCuuForm from '../components/forms/departments/HoiSucCapCuuForm';
import ChuanDoanHinhAnhForm from '../components/forms/departments/ChuanDoanHinhAnhForm';
import YHocCoTruyenForm from '../components/forms/departments/YHocCoTruyenForm';
import NgoaiTongHopForm from '../components/forms/departments/NgoaiTongHopForm';
import ChanThuongChinhHinhForm from '../components/forms/departments/ChanThuongChinhHinhForm';
import NhiForm from '../components/forms/departments/NhiForm';
import NhiemForm from '../components/forms/departments/NhiemForm';
import GayMeHoiSucForm from '../components/forms/departments/GayMeHoiSucForm';
import SanForm from '../components/forms/departments/SanForm';
import XetNghiemForm from '../components/forms/departments/XetNghiemForm';
import NoiForm from '../components/forms/departments/NoiForm';
import LienChuyenKhoaForm from '../components/forms/departments/LienChuyenKhoaForm';
import SurgeryCaseForm from '../components/forms/SurgeryCaseForm';
import DeathCaseForm from '../components/forms/DeathCaseForm';
import CriticalCaseForm from '../components/forms/CriticalCaseForm';
import StaffSelectCombobox from '../components/common/StaffSelectCombobox';
import OvertimeStaffTable from '../components/common/OvertimeStaffTable';
import OvertimeMonthlyDrawer from '../components/common/OvertimeMonthlyDrawer';
import {
  hydrateOvertimeEntry,
  serializeOvertimeEntries,
  evaluateOvertimeRows
} from '../utils/overtimeUtils';
import DepartmentPrintView from '../components/common/DepartmentPrintView';
import SubmitReportButton from '../components/common/SubmitReportButton';
import ReportSuccessHub from '../components/common/ReportSuccessHub';
import Footer from '../components/common/Footer';
import MedicalLoader from '../components/common/MedicalLoader';

const formatDateDDMMYYYY = (dateStr) => {
  if (!dateStr) return '';
  const parts = String(dateStr).split('-');
  if (parts.length === 3) {
    const [y, m, d] = parts;
    return `${d.padStart(2, '0')}-${m.padStart(2, '0')}-${y}`;
  }
  return dateStr;
};

const getVietnameseFullDate = (dateStr) => {
  if (!dateStr) return '';
  const dateObj = new Date(dateStr + 'T00:00:00');
  if (isNaN(dateObj.getTime())) return dateStr;
  const days = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
  const dayName = days[dateObj.getDay()];
  const d = dateObj.getDate();
  const m = dateObj.getMonth() + 1;
  const y = dateObj.getFullYear();
  return `${dayName}, ngày ${d < 10 ? '0' + d : d} tháng ${m < 10 ? '0' + m : m} năm ${y}`;
};

const DEPARTMENT_FORMS = {
  lck: LienChuyenKhoaForm,
  xn: XetNghiemForm,
  cdha: ChuanDoanHinhAnhForm,
  hscc_tnt: HoiSucCapCuuForm,
  noi: NoiForm,
  nhi: NhiForm,
  nhiem: NhiemForm,
  san: SanForm,
  yhct_phcn: YHocCoTruyenForm,
  ngoai_th: NgoaiTongHopForm,
  ctch: ChanThuongChinhHinhForm,
  gmhs: GayMeHoiSucForm,
};

// Helper: Trích xuất tên sạch của nhân sự (bỏ số thứ tự và chức vụ trong datalist)
const extractCleanStaffName = (inputVal, allStaff = []) => {
  if (!inputVal || typeof inputVal !== 'string') return '';
  const trimmed = inputVal.trim();
  if (!trimmed) return '';

  // Khớp mẫu: "1. Lý Thị An - Bác sĩ (3939/BP-CCHN)" hoặc "1. Lý Thị An (3939/BP-CCHN)"
  const match = trimmed.match(/^\d+\.\s*([^\-(]+?)(?:\s*-\s*[^\(]+)?(?:\s*\([^)]*\))?$/);
  if (match && match[1] && match[1].trim()) {
    return match[1].trim();
  }

  // Khớp trực tiếp với danh sách nhân sự nếu có tên trong database
  const found = allStaff.find(s => 
    s.full_name.toLowerCase() === trimmed.toLowerCase()
  );
  if (found) return found.full_name;

  // Trường hợp nhập có số thứ tự đơn giản "1. Lý Thị An"
  const simple = trimmed.replace(/^\d+\.\s*/, '').trim();
  return simple || trimmed;
};

const splitStaffNames = value => {
  const names = value?.split(',').map(name => name.trim()).filter(Boolean);
  return names?.length ? names : [''];
};

function readSavedJson(value, fallback) {
  try {
    return (typeof value === 'string' ? JSON.parse(value) : value) ?? fallback;
  } catch {
    return fallback;
  }
}

function readSavedCases(value, prefix) {
  const cases = readSavedJson(value, []);
  return Array.isArray(cases) ? cases.map((item, index) => ({
    ...item,
    _id: item._id || (item.id ? String(item.id) : prefix + '_' + index)
  })) : [];
}

const ReportPage = () => {
  const { user, logout } = useContext(AuthContext);
  const navigate = useNavigate();
  const allowedReportDepts = getAllowedDepartments(user, 'department_report', 'view');
  const [selectedDeptCode, setSelectedDeptCode] = useState(() => (
    allowedReportDepts.includes(user?.departmentCode)
      ? user.departmentCode
      : (allowedReportDepts[0] || user?.departmentCode || '')
  ));

  useEffect(() => {
    if (allowedReportDepts.length > 0 && !allowedReportDepts.includes(selectedDeptCode)) {
      setSelectedDeptCode(
        allowedReportDepts.includes(user?.departmentCode)
          ? user.departmentCode
          : allowedReportDepts[0]
      );
    }
  }, [allowedReportDepts.join(','), user?.departmentCode, selectedDeptCode]);

  const activeDeptCode = selectedDeptCode || user?.departmentCode || '';
  const activeDeptName = (activeDeptCode === user?.departmentCode && user?.departmentName)
    ? user.departmentName
    : (DEPARTMENT_NAMES[activeDeptCode] || user?.departmentName || 'Khoa Phòng');
  const canEditReport = hasPermission(user, 'department_report', 'edit', activeDeptCode);

  const [step, setStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const submittingRequest = useRef(false);
  const [receipt, setReceipt] = useState(null);
  const [submitError, setSubmitError] = useState('');
  const [submitConflict, setSubmitConflict] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  // Danh sách nhân sự của khoa & toàn viện (dùng cho trực tăng cường/2 chuyên khoa)
  const [staffList, setStaffList] = useState({
    doctors: [],
    nurses: [],
    allStaff: []
  });
  const [hospitalStaff, setHospitalStaff] = useState([]);
  const [overtimeUsage, setOvertimeUsage] = useState({});
  const [overtimeDaySlots, setOvertimeDaySlots] = useState({});
  const [showOvertimeDrawer, setShowOvertimeDrawer] = useState(false);
  const [overtimeRefreshTick, setOvertimeRefreshTick] = useState(0);
  const [loadingStaff, setLoadingStaff] = useState(false);

  // Get yesterday's date
  const formattedYesterday = yesterdayInVietnam();

  const [headerData, setHeaderData] = useState({
    reportDate: formattedYesterday,
    selectedDoctors: [''], // Hỗ trợ nhiều Bác sĩ trực
    selectedDoctor: '',
    selectedNurses: [''], // Hỗ trợ nhiều điều dưỡng trực
    overtimeStaff: [], // Danh sách: [{ id, staffName, time }]
    room: '',
    shiftTime: ''
  });

  const [formData, setFormData] = useState({});
  const [transferCases, setTransferCases] = useState([]);
  const [surgeryCases, setSurgeryCases] = useState([]);
  const [deathCases, setDeathCases] = useState([]);
  const [criticalCases, setCriticalCases] = useState([]);
  const [loadingExistingReport, setLoadingExistingReport] = useState(false);
  const [loadedReport, setLoadedReport] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [reloadCount, setReloadCount] = useState(0);
  const [showPdfModal, setShowPdfModal] = useState(false);
  const [exportingOvertime, setExportingOvertime] = useState(false);
  const [overtimeExportNotice, setOvertimeExportNotice] = useState('');
  const [overtimeExportError, setOvertimeExportError] = useState('');
  const [isLocked, setIsLocked] = useState(false);
  const [lockInfo, setLockInfo] = useState({ lockedAt: null, lockedBy: null });

  // Fetch danh sách nhân sự của khoa & toàn viện khi đăng nhập / đổi khoa
  useEffect(() => {
    const fetchStaff = async () => {
      if (!activeDeptCode || activeDeptCode === 'personal') return;
      setLoadingStaff(true);
      try {
        const [deptRes, allRes] = await Promise.all([
          staffService.getStaffByDepartment(activeDeptCode),
          staffService.getAllStaff().catch(() => null)
        ]);
        if (deptRes?.success) {
          setStaffList({
            doctors: deptRes.doctors || [],
            nurses: deptRes.nurses || [],
            allStaff: deptRes.allStaff || []
          });
        }
        if (allRes?.success && Array.isArray(allRes.data)) {
          setHospitalStaff(allRes.data);
        } else if (deptRes?.allStaff) {
          setHospitalStaff(deptRes.allStaff);
        }
      } catch (err) {
        console.error('Không thể tải danh sách nhân sự khoa:', err);
      } finally {
        setLoadingStaff(false);
      }
    };
    fetchStaff();
  }, [activeDeptCode]);

  const applySavedReport = useCallback((report, department, reportDate) => {
    const savedForm = readSavedJson(report?.report_data, {});
    const overtime = readSavedJson(report?.overtime_staff, []);
    const doctors = splitStaffNames(report?.doctor_name);
    const hydratedOvertime = Array.isArray(overtime)
      ? overtime.map(item => hydrateOvertimeEntry(item, {
          reportDate,
          defaultDepartmentCode: department,
          defaultDepartmentName: DEPARTMENT_NAMES[department] || activeDeptName || department
        }))
      : [];
    setHeaderData({
      reportDate,
      selectedDoctors: doctors,
      selectedDoctor: doctors[0],
      selectedNurses: splitStaffNames(report?.nurse_name),
      overtimeStaff: hydratedOvertime,
      room: report?.room || '',
      shiftTime: report?.shift_time || ''
    });
    setFormData(savedForm);
    setTransferCases(readSavedCases(report?.transferCases || report?.transfer_cases || savedForm.transferCases || savedForm.transfer_cases, 'tc'));
    setSurgeryCases(readSavedCases(report?.surgeryCases || report?.surgery_cases || savedForm.surgeryCases || savedForm.surgery_cases, 'sc'));
    setDeathCases(readSavedCases(report?.deathCases || report?.death_cases || savedForm.deathCases || savedForm.death_cases, 'dc'));
    setCriticalCases(readSavedCases(report?.criticalCases || report?.critical_cases || savedForm.criticalCases || savedForm.critical_cases, 'cc'));
    setLoadedReport({ department, reportDate, hasReport: Boolean(report), version: report?.version ?? null });
    setIsLocked(Number(report?.is_locked) === 1);
    setLockInfo({ lockedAt: report?.locked_at ?? null, lockedBy: report?.locked_by ?? null });
  }, [activeDeptName]);

  // Load monthly overtime hours used hospital-wide (excluding this report) for live 20h validation.
  useEffect(() => {
    const department = activeDeptCode;
    const reportDate = headerData.reportDate;
    if (!department || department === 'personal' || !reportDate) return;
    let active = true;
    reportService.getOvertimeUsage(reportDate, department, reportDate)
      .then(res => {
        if (active && res?.success) {
          setOvertimeUsage(res.data?.usageByPersonKey || {});
          setOvertimeDaySlots(res.data?.daySlotsByPersonKey || {});
        }
      })
      .catch(() => {
        if (active) {
          setOvertimeUsage({});
          setOvertimeDaySlots({});
        }
      });
    return () => { active = false; };
  }, [activeDeptCode, headerData.reportDate, reloadCount, overtimeRefreshTick]);

  // Load the selected date and keep its version with the fields being edited.
  useEffect(() => {
    const department = activeDeptCode;
    const reportDate = headerData.reportDate;
    if (!department || department === 'personal' || !reportDate) return;
    let active = true;
    setLoadingExistingReport(true);
    setLoadedReport(null);
    setLoadError('');
    setSubmitConflict(false);
    setSubmitError('');
    reportService.getReport(department, reportDate)
      .then(response => {
        if (active) applySavedReport(response.data, department, reportDate);
      })
      .catch(() => {
        if (active) setLoadError('Chưa tải được báo cáo của ngày này.');
      })
      .finally(() => {
        if (active) setLoadingExistingReport(false);
      });
    return () => { active = false; };
  }, [applySavedReport, activeDeptCode, headerData.reportDate, reloadCount]);

  const reportReady = loadedReport?.reportDate === headerData.reportDate &&
    loadedReport.department === activeDeptCode && !loadingExistingReport;
  const existingReportLoaded = reportReady && loadedReport.hasReport;

  // Tính toán tên bác sĩ và điều dưỡng thực tế (chuẩn hóa tên sạch)
  const cleanDoctorNames = (headerData.selectedDoctors || [headerData.selectedDoctor || ''])
    .map(d => extractCleanStaffName(d, staffList.allStaff))
    .filter(Boolean);
  const finalDoctorNameStr = cleanDoctorNames.join(', ');
  const cleanDoctorName = cleanDoctorNames[0] || '';

  const cleanNurseNames = (headerData.selectedNurses || [])
    .map(n => extractCleanStaffName(n, staffList.allStaff))
    .filter(Boolean);
  const finalNurseNameStr = cleanNurseNames.join(', ');

  const goToStep = (nextStep) => {
    setStep(nextStep);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const overtimeDirectory = hospitalStaff.length > 0 ? hospitalStaff : staffList.allStaff;
  const overtimeCheck = evaluateOvertimeRows(
    headerData.overtimeStaff || [],
    overtimeUsage,
    overtimeDirectory,
    { reportDate: headerData.reportDate, daySlotsByPersonKey: overtimeDaySlots }
  );
  // Mode B: only malformed/incomplete time fields block morning submit; >20h shows warning and blocks C08-HD export.
  const overtimeHasFieldErrors = overtimeCheck.fieldErrors.length > 0;

  const handleNext = () => {
    if (reportReady && cleanDoctorNames.length > 0 && !overtimeHasFieldErrors) {
      goToStep(2);
    }
  };

  const reloadSelectedReport = () => {
    setShowConfirm(false);
    goToStep(1);
    setReloadCount(count => count + 1);
  };

  // Thêm dòng Bác sĩ trực
  const handleAddDoctor = () => {
    setHeaderData({
      ...headerData,
      selectedDoctors: [...(headerData.selectedDoctors || ['']), '']
    });
  };

  // Cập nhật Bác sĩ trực
  const handleDoctorChange = (index, value) => {
    const updated = [...(headerData.selectedDoctors || [''])];
    updated[index] = value;
    setHeaderData({ 
      ...headerData, 
      selectedDoctors: updated,
      selectedDoctor: updated[0] || ''
    });
  };

  // Xóa Bác sĩ trực
  const handleRemoveDoctor = (index) => {
    const updated = (headerData.selectedDoctors || ['']).filter((_, i) => i !== index);
    const finalDocs = updated.length > 0 ? updated : [''];
    setHeaderData({
      ...headerData,
      selectedDoctors: finalDocs,
      selectedDoctor: finalDocs[0] || ''
    });
  };

  // Thêm dòng điều dưỡng trực
  const handleAddNurse = () => {
    setHeaderData({
      ...headerData,
      selectedNurses: [...(headerData.selectedNurses || ['']), '']
    });
  };

  // Cập nhật điều dưỡng trực
  const handleNurseChange = (index, value) => {
    const updated = [...(headerData.selectedNurses || [''])];
    updated[index] = value;
    setHeaderData({ ...headerData, selectedNurses: updated });
  };

  // Xóa điều dưỡng trực
  const handleRemoveNurse = (index) => {
    const updated = (headerData.selectedNurses || []).filter((_, i) => i !== index);
    setHeaderData({
      ...headerData,
      selectedNurses: updated.length > 0 ? updated : ['']
    });
  };

  const validateClinicalCases = () => {
    const groups = [
      { items: transferCases, label: 'Ca chuyển viện', sectionId: 'shift-metrics' },
      { items: surgeryCases, label: 'Ca phẫu thuật', sectionId: 'shift-surgery' },
      { items: deathCases, label: 'Hồ sơ tử vong', sectionId: 'shift-death' },
      { items: criticalCases, label: 'Bệnh nhân nặng', sectionId: 'shift-critical' }
    ];
    for (const { items, label, sectionId } of groups) {
      for (let i = 0; i < (items || []).length; i++) {
        const name = String(items[i]?.patientName || items[i]?.patient_name || '').trim();
        if (!name) {
          return {
            message: `${label} #${i + 1}: Vui lòng nhập Họ và tên bệnh nhân (hoặc xóa ca trống trước khi nộp).`,
            sectionId
          };
        }
      }
    }
    return null;
  };

  const handleOpenConfirm = () => {
    const caseError = validateClinicalCases();
    if (caseError) {
      setSubmitError(caseError.message);
      document.getElementById(caseError.sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    setSubmitError('');
    setShowConfirm(true);
  };

  const handleSubmit = async () => {
    if (submittingRequest.current || !reportReady || isLocked || !canEditReport || submitConflict) return;
    if (overtimeHasFieldErrors) {
      setSubmitError(overtimeCheck.fieldErrors.join(' '));
      return;
    }
    const caseError = validateClinicalCases();
    if (caseError) {
      setShowConfirm(false);
      setSubmitError(caseError.message);
      return;
    }
    submittingRequest.current = true;
    setSubmitting(true);
    setSubmitError('');

    // Chuẩn hóa danh sách nhân sự thêm giờ (7 cột chuẩn + giữ trường time tương thích ngược)
    const formattedOvertime = serializeOvertimeEntries(headerData.overtimeStaff || [], {
      reportDate: headerData.reportDate,
      defaultDepartmentCode: activeDeptCode,
      defaultDepartmentName: activeDeptName,
      staffDirectory: overtimeDirectory
    });

    try {
      const { data } = await reportService.createOrUpdateReport({
        departmentCode: activeDeptCode,
        reportDate: headerData.reportDate,
        expectedVersion: loadedReport.version,
        doctorName: finalDoctorNameStr || cleanDoctorName,
        nurseName: finalNurseNameStr || null,
        overtimeStaff: formattedOvertime.length > 0 ? formattedOvertime : null,
        room: headerData.room,
        shiftTime: headerData.shiftTime,
        reportData: formData,
        transferCases: transferCases,
        surgeryCases: surgeryCases,
        deathCases: deathCases,
        criticalCases: criticalCases
      });
      applySavedReport(data.report, activeDeptCode, data.report.report_date);
      setOvertimeExportNotice('');
      setOvertimeExportError('');
      setReceipt({ ...data.receipt, doctorName: data.report.doctor_name, nurseName: data.report.nurse_name });
      setShowConfirm(false);
      window.scrollTo({ top: 0, behavior: 'instant' });
    } catch (err) {
      setSubmitError(err.response?.data?.error || 'Gửi báo cáo thất bại. Vui lòng thử lại.');
      setSubmitConflict(err.response?.status === 409);
      if (err.response?.data?.isLocked) setIsLocked(true);
    } finally {
      submittingRequest.current = false;
      setSubmitting(false);
    }
  };

  const handleExportDailyOvertime = async () => {
    if (exportingOvertime || !activeDeptCode || !headerData.reportDate) return;
    setExportingOvertime(true);
    setOvertimeExportNotice('');
    setOvertimeExportError('');
    try {
      const filename = await reportService.exportDailyOvertimeExcel(activeDeptCode, headerData.reportDate);
      setOvertimeExportNotice(`Đã tải xuống Giấy báo làm thêm giờ Mẫu C08-HD (${filename}).`);
    } catch (err) {
      setOvertimeExportError(err?.message || 'Không thể xuất file Thêm Giờ Mẫu C08-HD.');
    } finally {
      setExportingOvertime(false);
    }
  };

  // Redirect accounts without department report access (e.g. personal accounts)
  if (!hasPermission(user, 'department_report', 'view')) {
    if (hasPermission(user, 'overtime', 'view')) {
      return <Navigate to="/overtime" replace />;
    }
    if (hasAnyAdminPanelAccess(user)) {
      return <Navigate to="/admin" replace />;
    }
    return (
      <div style={{ minHeight: '100vh', background: '#F8FAFC', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1.5rem' }}>
        <div style={{ maxWidth: 500, width: '100%', background: '#FFFFFF', borderRadius: 20, border: '1px solid #DBE5F0', padding: '2rem', textAlign: 'center', boxShadow: '0 10px 30px rgba(15,44,89,0.06)' }}>
          <FaShieldAlt size={36} style={{ color: '#2563EB', marginBottom: '0.75rem' }} />
          <h2 style={{ margin: '0 0 0.5rem', color: '#0F2C59', fontSize: '1.25rem', fontWeight: 900 }}>
            Tài khoản chưa được phân quyền trang truy cập
          </h2>
          <p style={{ margin: '0 0 1.4rem', color: '#64748B', fontSize: '0.9rem', lineHeight: 1.5 }}>
            Xin chào <strong>{user?.full_name || user?.username}</strong>. Tài khoản cá nhân của bạn hiện chưa được cấp quyền truy cập phân hệ nào. Vui lòng liên hệ Phòng Kế Hoạch Nghiệp Vụ (Admin) để cấu hình tại mục <strong>Phân Quyền Chi Tiết</strong>.
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button type="button" onClick={() => navigate('/profile')} style={{ padding: '0.55rem 1.1rem', borderRadius: 10, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F2C59', fontWeight: 800, cursor: 'pointer' }}>
              Hồ sơ cá nhân
            </button>
            <button type="button" onClick={logout} style={{ padding: '0.55rem 1.1rem', borderRadius: 10, border: 'none', background: '#EF4444', color: '#FFFFFF', fontWeight: 800, cursor: 'pointer' }}>
              <FaSignOutAlt style={{ marginRight: 6 }} /> Đăng xuất
            </button>
          </div>
        </div>
      </div>
    );
  }

  const FormComponent = DEPARTMENT_FORMS[activeDeptCode];

  // ==========================================
  // SUCCESS SCREEN (NỘP BÁO CÁO THÀNH CÔNG - HỘI TỤ DỮ LIỆU ĐẨY LÊN CỔNG GIAO BAN)
  // ==========================================
  if (receipt) {
    return (
      <div style={{ width: '100%' }}>
        <ReportSuccessHub
          departmentName={activeDeptName}
          reportDate={headerData.reportDate}
          doctorName={receipt.doctorName}
          nurseName={receipt.nurseName}
          receipt={receipt}
          transferCases={transferCases}
          surgeryCases={surgeryCases}
          deathCases={deathCases}
          criticalCases={criticalCases}
          overtimeStaff={headerData.overtimeStaff || []}
          onExportPdf={() => setShowPdfModal(true)}
          onExportOvertime={handleExportDailyOvertime}
          exportingOvertime={exportingOvertime}
          overtimeExportNotice={overtimeExportNotice}
          overtimeExportError={overtimeExportError}
          onEdit={() => {
            setOvertimeExportNotice('');
            setOvertimeExportError('');
            setReceipt(null);
            goToStep(2);
          }}
          onLogout={logout}
        />

        {/* Modal Xem & Xuất File PDF Chuyên Môn */}
        {showPdfModal && (
          <DepartmentPrintView
            reportDate={headerData.reportDate}
            departmentName={activeDeptName}
            departmentCode={activeDeptCode}
            doctorName={receipt.doctorName}
            nurseName={receipt.nurseName}
            overtimeStaff={headerData.overtimeStaff || []}
            room={headerData.room || ''}
            shiftTime={headerData.shiftTime || ''}
            formData={formData}
            transferCases={transferCases}
            surgeryCases={surgeryCases}
            deathCases={deathCases}
            criticalCases={criticalCases}
            onClose={() => setShowPdfModal(false)}
          />
        )}
      </div>
    );
  }

  // ==========================================
  // MAIN FORM INTERFACE
  // ==========================================
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      {/* 1. Unified Executive Account Header */}
      <AccountHeader
        title="TRUNG TÂM Y TẾ KHU VỰC BÌNH LONG"
        subtitle="Hệ Thống Báo Cáo Giao Ban Ca Trực Khoa Phòng"
        activePage="report"
        departmentBadge={allowedReportDepts.length <= 1 ? activeDeptName : null}
        departmentSelector={allowedReportDepts.length > 1 ? (
          <select
            aria-label="Chọn khoa phòng báo cáo"
            className="acct-dept-select"
            value={activeDeptCode}
            onChange={(e) => {
              setSelectedDeptCode(e.target.value);
              setStep(1);
            }}
          >
            {allowedReportDepts.map(code => (
              <option key={code} value={code}>{DEPARTMENT_NAMES[code] || code}</option>
            ))}
          </select>
        ) : null}
      />

      <div className="report-page-wrapper app-page" style={{ width: '100%', maxWidth: '1200px', margin: '0 auto', padding: '1.35rem 1rem 2.5rem', flex: 1 }}>
      {!canEditReport && (
        <div role="status" style={{
          backgroundColor: '#EFF6FF',
          border: '1.5px solid #BFDBFE',
          borderLeft: '5px solid #2563EB',
          borderRadius: '14px',
          padding: '0.9rem 1.2rem',
          marginBottom: '1.25rem',
          color: '#1E3A8A',
          fontSize: '0.88rem',
          fontWeight: 700,
          display: 'flex',
          alignItems: 'center',
          gap: '0.6rem'
        }}>
          <FaInfoCircle style={{ flexShrink: 0, color: '#2563EB' }} />
          Tài khoản đang ở chế độ Chỉ xem báo cáo cho {activeDeptName} (chưa được cấp quyền nhập / nộp báo cáo).
        </div>
      )}

      {/* 2. Lock Notification Banner */}
      {isLocked && (
        <div style={{
          backgroundColor: '#FEF3C7',
          border: '1.5px solid #F59E0B',
          borderLeft: '6px solid #D97706',
          borderRadius: '14px',
          padding: '1rem 1.35rem',
          marginBottom: '1.5rem',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '1rem',
          boxShadow: '0 4px 14px rgba(217, 119, 6, 0.12)',
          flexWrap: 'wrap'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
            <span style={{ fontSize: '2rem', lineHeight: 1 }}>🔒</span>
            <div>
              <h4 style={{ margin: 0, color: '#92400E', fontSize: '1rem', fontWeight: '800', textTransform: 'uppercase', letterSpacing: '0.3px' }}>
                Báo Cáo Đã Khóa Sổ Giao Ban (Chế độ xem chỉ đọc)
              </h4>
              <p style={{ margin: '0.2rem 0 0 0', color: '#B45309', fontSize: '0.86rem', lineHeight: 1.4 }}>
                Báo cáo ngày <strong>{formatDateDDMMYYYY(headerData.reportDate)}</strong> đã khóa sổ (sau 08:30 sáng hoặc do Ban Giám Đốc/Admin khóa). Mọi số liệu được bảo lưu pháp lý. Nếu cần chỉnh sửa, vui lòng liên hệ <strong>Phòng Kế Hoạch Nghiệp Vụ (Admin)</strong> để mở khóa.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowPdfModal(true)}
            style={{
              backgroundColor: '#0284C7',
              color: '#FFFFFF',
              border: 'none',
              padding: '0.55rem 1.2rem',
              fontSize: '0.88rem',
              fontWeight: '700',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              borderRadius: '8px',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              flexShrink: 0,
              boxShadow: '0 2px 8px rgba(2, 132, 199, 0.3)'
            }}
          >
            <FaFilePdf /> Xuất File PDF
          </button>
        </div>
      )}

      {/* 3. Modern Connected Stepper Progress Bar */}
      <div className="shift-progress" style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: '1.75rem',
        flexWrap: 'wrap',
        gap: '0.85rem'
      }}>
        {/* Step Navigation Bar */}
        <div className="shift-steps" role="group" aria-label="Các bước nhập báo cáo" style={{
          display: 'flex',
          alignItems: 'center',
          backgroundColor: '#FFFFFF',
          padding: '0.4rem',
          borderRadius: '16px',
          border: '1.5px solid #E2E8F0',
          boxShadow: '0 2px 8px rgba(15, 44, 89, 0.04)',
          gap: '0.4rem'
        }}>
          {/* Step 1 Pill */}
          <button
            type="button"
            aria-current={step === 1 ? 'step' : undefined}
            onClick={() => goToStep(1)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.6rem',
              padding: '0.65rem 1.35rem',
              borderRadius: '12px',
              border: 'none',
              cursor: 'pointer',
              fontWeight: '800',
              fontSize: '0.9rem',
              transition: 'all 0.2s',
              background: step === 1 
                ? 'linear-gradient(135deg, #2563EB, #1D4ED8)' 
                : '#FFFFFF',
              color: step === 1 ? '#FFFFFF' : '#475569',
              boxShadow: step === 1 ? '0 4px 14px rgba(37, 99, 235, 0.3)' : 'none'
            }}
          >
            <span style={{
              width: '24px',
              height: '24px',
              borderRadius: '50%',
              backgroundColor: step === 1 ? '#FFFFFF' : '#EFF6FF',
              color: step === 1 ? '#2563EB' : '#1E40AF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '0.78rem',
              fontWeight: '900'
            }}>
              {step > 1 ? '✓' : '1'}
            </span>
            <span>Ca trực</span>
          </button>

          {/* Step 2 Pill */}
          <button
            type="button"
            aria-current={step === 2 ? 'step' : undefined}
            onClick={handleNext}
            disabled={!cleanDoctorName}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.6rem',
              padding: '0.65rem 1.35rem',
              borderRadius: '12px',
              border: 'none',
              cursor: cleanDoctorName ? 'pointer' : 'not-allowed',
              fontWeight: '800',
              fontSize: '0.9rem',
              transition: 'all 0.2s',
              background: step === 2 
                ? 'linear-gradient(135deg, #2563EB, #1D4ED8)' 
                : '#FFFFFF',
              color: step === 2 ? '#FFFFFF' : (cleanDoctorName ? '#475569' : '#94A3B8'),
              boxShadow: step === 2 ? '0 4px 14px rgba(37, 99, 235, 0.3)' : 'none'
            }}
          >
            <span style={{
              width: '24px',
              height: '24px',
              borderRadius: '50%',
              backgroundColor: step === 2 ? '#FFFFFF' : (cleanDoctorName ? '#EFF6FF' : '#F1F5F9'),
              color: step === 2 ? '#2563EB' : (cleanDoctorName ? '#1E40AF' : '#94A3B8'),
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '0.78rem',
              fontWeight: '900'
            }}>
              2
            </span>
            <span>Số liệu khoa</span>
          </button>
        </div>

        {/* Status Indicators */}
        <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
          {isLocked && (
            <span style={{ backgroundColor: '#FEF3C7', color: '#92400E', border: '1px solid #FDE68A', padding: '0.35rem 0.85rem', borderRadius: '20px', fontWeight: '800', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
              🔒 Đã Khóa Sổ
            </span>
          )}
          <span style={{
            backgroundColor: existingReportLoaded ? '#EFF6FF' : '#FFFBEB',
            color: existingReportLoaded ? '#1E40AF' : '#B45309',
            border: `1.5px solid ${existingReportLoaded ? '#BFDBFE' : '#FDE68A'}`,
            padding: '0.35rem 0.85rem',
            borderRadius: '20px',
            fontWeight: '800',
            fontSize: '0.8rem',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.4rem'
          }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: existingReportLoaded ? '#2563EB' : '#F59E0B' }} />
            {existingReportLoaded ? 'Đã có báo cáo' : 'Bản nháp chưa gửi'}
          </span>
        </div>
      </div>

      {/* ======================================================== */}
      {/* 4. STEP 1: HÀNH CHÍNH CA TRỰC (THIẾT KẾ RÕ RÀNG, HIỆN ĐẠI) */}
      {/* ======================================================== */}
      {step === 1 ? (
        <div key="step-1" className="shift-intake tab-stage-enter" style={{
          maxWidth: '940px',
          margin: '0 auto',
          backgroundColor: '#FFFFFF',
          borderRadius: '20px',
          border: '1.5px solid #E2E8F0',
          padding: '2rem 2.25rem',
          boxShadow: '0 6px 24px rgba(15, 44, 89, 0.05)'
        }}>
          {/* Card Header */}
          <div className="shift-intake-heading" style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '1.75rem',
            borderBottom: '2px solid #EFF6FF',
            paddingBottom: '1rem'
          }}>
            <div>
              <h2 style={{
                fontSize: '1.3rem',
                fontWeight: '900',
                color: '#0F2C59',
                margin: 0,
                display: 'flex',
                alignItems: 'center',
                gap: '0.6rem'
              }}>
                <FaUserMd style={{ color: '#2563EB' }} />
                Thông Tin Hành Chính Ca Trực
              </h2>
              <p style={{ margin: '4px 0 0 0', color: '#64748B', fontSize: '0.85rem' }}>
                Chọn ngày trực, thành phần Bác sĩ và Điều dưỡng để tiến hành nộp báo cáo
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setShowOvertimeDrawer(true)}
                style={{
                  backgroundColor: '#FFFBEB',
                  color: '#92400E',
                  border: '1.5px solid #FDE68A',
                  padding: '0.35rem 0.8rem',
                  borderRadius: '10px',
                  fontSize: '0.78rem',
                  fontWeight: '800',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem'
                }}
                title="Sớt phần giờ thêm vượt trần 20h sang đồng nghiệp cùng khoa (hoạt động cả sau khi khóa sổ 08:30)"
              >
                <FaClock style={{ color: '#D97706' }} />
                Điều tiết thêm giờ T{(headerData.reportDate || '').slice(5, 7)}
              </button>
              <span style={{
                backgroundColor: '#EFF6FF',
                color: '#1E40AF',
                border: '1px solid #BFDBFE',
                padding: '0.3rem 0.75rem',
                borderRadius: '20px',
                fontSize: '0.78rem',
                fontWeight: '800'
              }}>
                Bước 1 / 2
              </span>
            </div>
          </div>
          
          {/* Status Notice of Selected Date */}
          <div style={{ marginBottom: '1.75rem' }}>
            {loadError ? (
              <div role="alert">
                <p>{loadError}</p>
                <Button variant="secondary" onClick={() => setReloadCount(count => count + 1)}>Thử tải lại</Button>
              </div>
            ) : !reportReady ? (
              <div style={{
                backgroundColor: '#EFF6FF',
                border: '1.5px solid #BFDBFE',
                borderRadius: '12px',
                padding: '1rem 1.25rem',
                display: 'flex',
                alignItems: 'center',
                gap: '0.85rem',
                color: '#1E40AF',
                fontSize: '0.9rem',
                fontWeight: '600'
              }}>
                <FaSpinner className="spinner" />
                <span>Đang kiểm tra dữ liệu ngày <strong>{formatDateDDMMYYYY(headerData.reportDate)}</strong>...</span>
              </div>
            ) : existingReportLoaded ? (
              <div style={{
                backgroundColor: '#F0FDF4',
                border: '1.5px solid #BBF7D0',
                borderRadius: '14px',
                padding: '1rem 1.25rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.65rem'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', color: '#166534', fontWeight: '800', fontSize: '0.95rem' }}>
                  <FaCheckCircle style={{ color: '#16A34A', fontSize: '1.2rem' }} />
                  <span>Đã nạp dữ liệu báo cáo ngày {formatDateDDMMYYYY(headerData.reportDate)}</span>
                </div>
                <p style={{ margin: 0, color: '#15803D', fontSize: '0.86rem', lineHeight: '1.5' }}>
                  Thông tin ca trực và số liệu đã lưu được tải sẵn. Bấm <strong>"Tiếp tục nhập số liệu chuyên môn"</strong> để xem hoặc chỉnh sửa.
                </p>
                <div style={{ display: 'flex', justifyContent: 'flex-start', marginTop: '0.25rem' }}>
                  <button
                    type="button"
                    onClick={() => setShowPdfModal(true)}
                    style={{
                      backgroundColor: '#0284C7',
                      color: '#FFFFFF',
                      border: 'none',
                      padding: '0.5rem 1rem',
                      fontSize: '0.84rem',
                      fontWeight: '700',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                      borderRadius: '8px',
                      cursor: 'pointer',
                      boxShadow: '0 2px 6px rgba(2, 132, 199, 0.25)'
                    }}
                  >
                    <FaFilePdf /> Xuất File PDF
                  </button>
                </div>
              </div>
            ) : (
              <div style={{
                backgroundColor: '#EFF6FF',
                border: '1.5px solid #BFDBFE',
                borderRadius: '12px',
                padding: '1rem 1.25rem',
                color: '#1E40AF',
                fontSize: '0.88rem',
                lineHeight: '1.5'
              }}>
                💡 <strong>Ngày {formatDateDDMMYYYY(headerData.reportDate)} chưa có báo cáo:</strong> Vui lòng chọn Bác sĩ, Điều dưỡng trực bên dưới và bấm <em>"Tiếp tục nhập số liệu chuyên môn ➔"</em> để nộp số liệu giao ban.
              </div>
            )}
          </div>

          {/* Form Fields Cards */}
          <div className="shift-fields" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', marginBottom: '2rem' }}>
            
            {/* 1. Ngày báo cáo Card */}
            <div style={{
              backgroundColor: '#F8FAFC',
              borderRadius: '14px',
              border: '1.5px solid #E2E8F0',
              borderLeft: '5px solid #2563EB',
              padding: '1.25rem'
            }}>
              <label style={{ fontWeight: '800', color: '#0F2C59', fontSize: '0.92rem', marginBottom: '0.4rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <FaCalendarAlt style={{ color: '#2563EB' }} /> Ngày Trực Giao Ban <span style={{ color: '#DC2626' }}>*</span>
              </label>
              <div className="shift-date" style={{ display: 'flex', gap: '0.85rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', minWidth: '220px', flex: 1 }}>
                  <input 
                    type="date" 
                    value={headerData.reportDate}
                    onChange={(e) => setHeaderData({...headerData, reportDate: e.target.value})}
                    style={{
                      height: '46px',
                      borderRadius: '10px',
                      border: '1.5px solid #CBD5E1',
                      fontWeight: '700',
                      fontSize: '0.95rem',
                      padding: '0.5rem 0.85rem'
                    }}
                  />
                </div>
                <div style={{
                  backgroundColor: '#EFF6FF',
                  border: '1px solid #BFDBFE',
                  color: '#1E40AF',
                  padding: '0.65rem 1rem',
                  borderRadius: '10px',
                  fontWeight: '700',
                  fontSize: '0.88rem',
                  flex: 2,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem'
                }}>
                  📅 <span>{getVietnameseFullDate(headerData.reportDate)}</span>
                </div>
              </div>
            </div>

            {/* 2. Bác sĩ trực ca Card */}
            <div style={{
              backgroundColor: '#F8FAFC',
              borderRadius: '14px',
              border: '1.5px solid #E2E8F0',
              borderLeft: '5px solid #2563EB',
              padding: '1.25rem'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                <label style={{ margin: 0, fontWeight: '800', fontSize: '0.92rem', color: '#0F2C59', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <FaUserMd style={{ color: '#2563EB' }} /> Bác Sĩ Trực Ca ({cleanDoctorNames.length || 0}) <span style={{ color: '#DC2626' }}>*</span>
                </label>
                <button
                  type="button"
                  onClick={handleAddDoctor}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    fontSize: '0.82rem',
                    padding: '0.35rem 0.85rem',
                    border: '1px solid #BFDBFE',
                    borderRadius: '8px',
                    color: '#1E40AF',
                    backgroundColor: '#EFF6FF',
                    fontWeight: '800',
                    cursor: 'pointer',
                    transition: 'all 0.2s'
                  }}
                >
                  <FaPlus /> Thêm Bác sĩ
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {(headerData.selectedDoctors || ['']).map((docVal, idx) => (
                  <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <div style={{
                      width: '42px',
                      height: '42px',
                      borderRadius: '8px',
                      backgroundColor: '#EFF6FF',
                      border: '1px solid #BFDBFE',
                      color: '#1E40AF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '0.82rem',
                      fontWeight: '900',
                      flexShrink: 0
                    }}>
                      BS {idx + 1}
                    </div>
                    <div style={{ flex: 1 }}>
                      <StaffSelectCombobox
                        placeholder={idx === 0 ? "Gõ số (1, 2...) hoặc tên Bác sĩ trực chính..." : `Gõ số hoặc tên Bác sĩ ${idx + 1}...`}
                        value={docVal}
                        onChange={(val) => handleDoctorChange(idx, val)}
                        doctors={staffList.doctors}
                        nurses={staffList.nurses}
                        allStaff={staffList.allStaff}
                        type="doctor"
                        loading={loadingStaff}
                      />
                    </div>
                    {(headerData.selectedDoctors || []).length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveDoctor(idx)}
                        style={{
                          padding: '0.45rem 0.75rem',
                          height: '42px',
                          borderRadius: '8px',
                          border: '1px solid #FECACA',
                          backgroundColor: '#FFF5F5',
                          color: '#DC2626',
                          cursor: 'pointer',
                          flexShrink: 0
                        }}
                        title="Xóa Bác sĩ này"
                      >
                        <FaTrash />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <small style={{ fontSize: '0.78rem', color: '#64748B', marginTop: '6px', display: 'block' }}>
                💡 Gợi ý: Bấm nút <strong>"+ Thêm Bác sĩ"</strong> nếu ca trực có từ 2 Bác sĩ trở lên.
              </small>
            </div>

            {/* 3. Điều dưỡng trực ca Card */}
            <div style={{
              backgroundColor: '#F8FAFC',
              borderRadius: '14px',
              border: '1.5px solid #E2E8F0',
              borderLeft: '5px solid #059669',
              padding: '1.25rem'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                <label style={{ margin: 0, fontWeight: '800', fontSize: '0.92rem', color: '#0F2C59', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <FaUserNurse style={{ color: '#059669' }} /> Điều Dưỡng Trực Ca ({(headerData.selectedNurses || []).length || 0})
                </label>
                <button
                  type="button"
                  onClick={handleAddNurse}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    fontSize: '0.82rem',
                    padding: '0.35rem 0.85rem',
                    border: '1px solid #BBF7D0',
                    borderRadius: '8px',
                    color: '#166534',
                    backgroundColor: '#F0FDF4',
                    fontWeight: '800',
                    cursor: 'pointer',
                    transition: 'all 0.2s'
                  }}
                >
                  <FaPlus /> Thêm điều dưỡng
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {(headerData.selectedNurses || ['']).map((nurseVal, idx) => (
                  <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <div style={{
                      width: '42px',
                      height: '42px',
                      borderRadius: '8px',
                      backgroundColor: '#F0FDF4',
                      border: '1px solid #BBF7D0',
                      color: '#166534',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '0.82rem',
                      fontWeight: '900',
                      flexShrink: 0
                    }}>
                      ĐD {idx + 1}
                    </div>
                    <div style={{ flex: 1 }}>
                      <StaffSelectCombobox
                        placeholder={idx === 0 ? "Gõ số (1, 2...) hoặc tên Điều dưỡng 1..." : `Gõ số hoặc tên Điều dưỡng ${idx + 1}...`}
                        value={nurseVal}
                        onChange={(val) => handleNurseChange(idx, val)}
                        doctors={staffList.doctors}
                        nurses={staffList.nurses}
                        allStaff={staffList.allStaff}
                        type="nurse"
                        loading={loadingStaff}
                      />
                    </div>
                    {(headerData.selectedNurses || []).length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveNurse(idx)}
                        style={{
                          padding: '0.45rem 0.75rem',
                          height: '42px',
                          borderRadius: '8px',
                          border: '1px solid #FECACA',
                          backgroundColor: '#FFF5F5',
                          color: '#DC2626',
                          cursor: 'pointer',
                          flexShrink: 0
                        }}
                        title="Xóa điều dưỡng này"
                      >
                        <FaTrash />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <small style={{ fontSize: '0.78rem', color: '#64748B', marginTop: '6px', display: 'block' }}>
                💡 Gợi ý: Bấm nút <strong>"+ Thêm điều dưỡng"</strong> nếu ca trực có từ 2 điều dưỡng trở lên.
              </small>
            </div>

            {/* 4. Nhân sự trực thêm giờ / Tăng cường Card (7 cột chuẩn) */}
            <OvertimeStaffTable
              rows={headerData.overtimeStaff || []}
              onChange={(nextRows) => setHeaderData(prev => ({ ...prev, overtimeStaff: nextRows }))}
              reportDate={headerData.reportDate}
              allStaff={overtimeDirectory}
              currentDepartmentCode={activeDeptCode || user?.departmentCode || ''}
              currentDepartmentName={activeDeptName || user?.departmentName || ''}
              usageByPersonKey={overtimeUsage}
              daySlotsByPersonKey={overtimeDaySlots}
            />

            {/* 5. Phòng buồng & Thời gian trực Card */}
            <div style={{
              backgroundColor: '#F8FAFC',
              borderRadius: '14px',
              border: '1.5px solid #E2E8F0',
              borderLeft: '5px solid #64748B',
              padding: '1.25rem',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))',
              gap: '1rem'
            }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label style={{ fontWeight: '800', color: '#0F2C59', fontSize: '0.9rem', marginBottom: '0.4rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <FaDoorOpen style={{ color: '#2563EB' }} /> Phòng / Buồng Trực <span style={{ fontWeight: 'normal', color: '#94A3B8', fontSize: '0.8rem' }}>(Tùy chọn)</span>
                </label>
                <input 
                  type="text" 
                  placeholder="VD: Phòng cấp cứu, Khu điều trị..."
                  value={headerData.room || ''}
                  onChange={(e) => setHeaderData({...headerData, room: e.target.value})}
                  style={{ height: '44px', borderRadius: '10px', backgroundColor: '#FFFFFF' }}
                />
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label style={{ fontWeight: '800', color: '#0F2C59', fontSize: '0.9rem', marginBottom: '0.4rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <FaClock style={{ color: '#2563EB' }} /> Thời Gian Ca Trực <span style={{ fontWeight: 'normal', color: '#94A3B8', fontSize: '0.8rem' }}>(Tùy chọn)</span>
                </label>
                <input 
                  type="text" 
                  placeholder="VD: 07h00 - 07h00 (24/24)"
                  value={headerData.shiftTime || ''}
                  onChange={(e) => setHeaderData({...headerData, shiftTime: e.target.value})}
                  style={{ height: '44px', borderRadius: '10px', backgroundColor: '#FFFFFF' }}
                />
              </div>
            </div>
          </div>

          {/* Bottom Action Button */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', borderTop: '2px solid #F1F5F9', paddingTop: '1.5rem' }}>
            {overtimeHasFieldErrors && (
              <span style={{ color: '#DC2626', fontSize: '0.84rem', fontWeight: '700' }}>
                ⚠️ {overtimeCheck.fieldErrors[0] || 'Vui lòng điền đủ Họ tên và khung Từ giờ – Đến giờ ở bảng Trực thêm giờ.'}
              </span>
            )}
            <button 
              type="button"
              onClick={handleNext}
              disabled={!reportReady || cleanDoctorNames.length === 0 || overtimeHasFieldErrors}
              style={{
                background: (cleanDoctorNames.length === 0 || overtimeHasFieldErrors) 
                  ? '#CBD5E1' 
                  : 'linear-gradient(135deg, #2563EB, #1D4ED8)',
                color: '#FFFFFF',
                border: 'none',
                padding: '0.95rem 2.5rem',
                fontSize: '1.05rem',
                fontWeight: '900',
                borderRadius: '12px',
                cursor: (cleanDoctorNames.length === 0 || overtimeHasFieldErrors) ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.65rem',
                boxShadow: (cleanDoctorNames.length === 0 || overtimeHasFieldErrors) ? 'none' : '0 8px 24px rgba(37, 99, 235, 0.35)',
                transition: 'all 0.2s'
              }}
            >
              Tiếp Tục Nhập Số Liệu Chuyên Môn <FaArrowRight />
            </button>
          </div>
        </div>
      ) : (
        /* ======================================================== */
        /* 5. STEP 2: SỐ LIỆU & CA BỆNH (BANNER KHOA RÕ RÀNG, CHUYÊN NGHIỆP) */
        /* ======================================================== */
        <div key="step-2" className="tab-stage-enter">
          {/* Department Hero Banner */}
          <div className="shift-summary" style={{
            backgroundColor: '#FFFFFF',
            borderRadius: '18px',
            border: '1.5px solid #BFDBFE',
            padding: '1.25rem 1.75rem',
            marginBottom: '1.5rem',
            boxShadow: '0 4px 20px rgba(37, 99, 235, 0.08)',
            background: 'linear-gradient(135deg, #FFFFFF 0%, #F0F7FF 100%)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '1rem'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
              <div style={{
                width: '52px',
                height: '52px',
                borderRadius: '14px',
                background: 'linear-gradient(135deg, #2563EB, #1D4ED8)',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '1.6rem',
                boxShadow: '0 4px 14px rgba(37, 99, 235, 0.3)',
                flexShrink: 0
              }}>
                <FaClipboardList />
              </div>
              <div>
                <div style={{ fontSize: '0.8rem', color: '#2563EB', fontWeight: '800', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                  BIỂU MẪU BÁO CÁO GIAO BAN CHUYÊN MÔN
                </div>
                <h2 style={{ fontSize: '1.35rem', fontWeight: '900', color: '#0F2C59', margin: '2px 0 0 0' }}>
                  {user?.departmentName}
                </h2>
              </div>
            </div>

            {/* Shift Context Badges & Switch Button */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
              <div style={{
                backgroundColor: '#FFFFFF',
                border: '1px solid #CBD5E1',
                padding: '0.45rem 0.85rem',
                borderRadius: '10px',
                fontSize: '0.85rem',
                color: '#334155',
                display: 'flex',
                gap: '0.85rem',
                flexWrap: 'wrap',
                fontWeight: '600'
              }}>
                <span>📅 <strong>Ngày:</strong> {formatDateDDMMYYYY(headerData.reportDate)}</span>
                <span>👨‍⚕️ <strong>BS:</strong> <span style={{ color: '#1E40AF' }}>{finalDoctorNameStr || cleanDoctorName}</span></span>
                {finalNurseNameStr && <span>👩‍⚕️ <strong>ĐD:</strong> <span style={{ color: '#065F46' }}>{finalNurseNameStr}</span></span>}
              </div>

              <button 
                type="button"
                onClick={() => goToStep(1)}
                style={{
                  backgroundColor: '#EFF6FF',
                  color: '#1E40AF',
                  border: '1.5px solid #BFDBFE',
                  borderRadius: '10px',
                  padding: '0.5rem 0.95rem',
                  fontSize: '0.85rem',
                  fontWeight: '800',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  transition: 'all 0.2s'
                }}
              >
                <FaEdit /> Sửa hành chính
              </button>
            </div>
          </div>

          <select className="shift-section-picker" aria-label="Đi tới mục trong báo cáo" value=""
            onChange={event => {
              const section = document.getElementById(event.target.value);
              section?.focus({ preventScroll: true });
              section?.scrollIntoView({ block: 'start', behavior: 'instant' });
            }}>
            <option value="" disabled>Đi tới mục trong báo cáo…</option>
            <option value="shift-metrics">Số liệu của khoa</option>
            <option value="shift-surgery">Ca phẫu thuật</option>
            <option value="shift-death">Ca tử vong</option>
            <option value="shift-critical">Bệnh nặng theo dõi</option>
            <option value="shift-submit">Xem trước và nộp báo cáo</option>
          </select>

          {/* Dynamic Department Form Card */}
          <div id="shift-metrics" tabIndex={-1} className="shift-clinical" style={{
            backgroundColor: '#FFFFFF',
            borderRadius: '20px',
            border: '1.5px solid #E2E8F0',
            padding: '1.75rem 2rem',
            marginBottom: '1.5rem',
            boxShadow: '0 6px 24px rgba(15, 44, 89, 0.04)'
          }}>
            {FormComponent ? (
              <FormComponent 
                reportDate={headerData.reportDate}
                doctorName={finalDoctorNameStr || cleanDoctorName}
                room={headerData.room}
                shiftTime={headerData.shiftTime}
                formData={formData}
                setFormData={setFormData}
                transferCases={transferCases}
                setTransferCases={setTransferCases}
              />
            ) : (
              <div style={{ textAlign: 'center', padding: '3rem', color: '#94A3B8', fontStyle: 'italic' }}>
                Không tìm thấy biểu mẫu cho khoa: {user?.departmentCode}
              </div>
            )}

            {/* Module Bệnh Phẫu Thuật (Bệnh Mổ) */}
            <SurgeryCaseForm id="shift-surgery" surgeryCases={surgeryCases} setSurgeryCases={setSurgeryCases} />

            {/* Module Bệnh Tử Vong */}
            <DeathCaseForm id="shift-death" deathCases={deathCases} setDeathCases={setDeathCases} />

            {/* Module Bệnh Nặng Theo Dõi */}
            <CriticalCaseForm id="shift-critical"
              criticalCases={criticalCases} 
              setCriticalCases={setCriticalCases} 
              departmentName={user?.departmentName}
              reportDate={headerData.reportDate}
            />
          </div>

          {/* Submit Error Notice */}
          {submitError && (
            <div style={{
              backgroundColor: '#FEF2F2',
              border: '1.5px solid #FECACA',
              borderRadius: '12px',
              padding: '1rem 1.35rem',
              color: '#991B1B',
              fontSize: '0.92rem',
              marginBottom: '1.5rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <FaExclamationCircle style={{ fontSize: '1.2rem' }} />
                <span>{submitError}</span>
              </div>
              {submitConflict ? (
                <Button variant="secondary" onClick={reloadSelectedReport}>Tải lại báo cáo ngày này</Button>
              ) : (
                <button type="button" aria-label="Đóng thông báo" onClick={() => setSubmitError('')} style={{ background: 'none', border: 'none', color: '#991B1B', cursor: 'pointer', fontWeight: 'bold', fontSize: '1.1rem' }}>✕</button>
              )}
            </div>
          )}

          {/* Report actions */}
          <div id="shift-submit" tabIndex={-1} className="shift-actions" style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '1rem',
            padding: '1.5rem 0 3rem',
            flexWrap: 'wrap'
          }}>
            {/* Back Button */}
            <button
              type="button"
              onClick={() => goToStep(1)}
              style={{
                backgroundColor: '#FFFFFF',
                color: '#475569',
                border: '1.5px solid #CBD5E1',
                padding: '0.95rem 1.65rem',
                fontSize: '1rem',
                fontWeight: '800',
                borderRadius: '12px',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.5rem',
                boxShadow: '0 2px 6px rgba(0,0,0,0.04)'
              }}
            >
              <FaChevronLeft /> Quay lại Bước 1
            </button>

            {/* Preview PDF */}
            <button
              type="button"
              onClick={() => setShowPdfModal(true)}
              style={{
                backgroundColor: '#0284C7',
                color: '#FFFFFF',
                border: 'none',
                padding: '0.95rem 1.85rem',
                fontSize: '1rem',
                fontWeight: '800',
                borderRadius: '12px',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.55rem',
                boxShadow: '0 4px 14px rgba(2, 132, 199, 0.3)'
              }}
            >
              <FaFilePdf style={{ fontSize: '1.15rem' }} /> Xem Trước & Xuất PDF
            </button>

            {/* Main Submit Button with Aerodynamic Paper Plane Flight Physics */}
            {canEditReport && (
              <SubmitReportButton
                onClick={handleOpenConfirm}
                disabled={!reportReady || submitConflict}
                isLocked={isLocked}
                isSubmitting={submitting}
                text="NỘP BÁO CÁO GIAO BAN NGAY"
                size="large"
              />
            )}
          </div>

          {/* Confirm Submission Modal */}
          <Modal
            isOpen={showConfirm}
            onClose={() => { if (!submitting) setShowConfirm(false); }}
            title="Xác Nhận Nộp Báo Cáo Giao Ban"
            description={`Khoa: ${activeDeptName} • Ngày báo cáo: ${formatDateDDMMYYYY(headerData.reportDate)}`}
            footer={(
              <>
                <Button variant="secondary" onClick={() => setShowConfirm(false)} disabled={submitting}>
                  Hủy Bỏ
                </Button>
                <Button variant="success" loading={submitting} disabled={!reportReady || isLocked || !canEditReport || submitConflict} onClick={handleSubmit}>
                  ✅ Đồng Ý & Nộp Báo Cáo
                </Button>
              </>
            )}
          >
            <div style={{ fontSize: '0.94rem', color: '#334155', lineHeight: '1.6' }}>
              {submitError && <p role="alert" style={{ color: '#B91C1C' }}>{submitError}</p>}
              {submitConflict && (
                <Button variant="secondary" onClick={reloadSelectedReport}>Tải lại báo cáo ngày này</Button>
              )}
              <p style={{ margin: '0 0 0.85rem' }}>
                Báo cáo của khoa sẽ được lưu vào hệ thống dữ liệu toàn viện và đưa vào <strong>Trình Chiếu Giao Ban Sáng</strong> phục vụ Ban Giám Đốc.
              </p>
              <div style={{ backgroundColor: '#F8FAFC', padding: '1rem 1.15rem', borderRadius: '12px', border: '1.5px solid #E2E8F0', fontSize: '0.88rem' }}>
                <div>👨‍⚕️ <strong>Bác sĩ trực:</strong> {finalDoctorNameStr || cleanDoctorName}</div>
                {cleanNurseNames.length > 0 && <div style={{ marginTop: '4px' }}>👩‍⚕️ <strong>Điều dưỡng:</strong> {cleanNurseNames.join(', ')}</div>}
                <div style={{ marginTop: '4px' }}>📋 <strong>Số ca lâm sàng:</strong> {transferCases.length} chuyển viện • {surgeryCases.length} ca mổ • {deathCases.length} tử vong • {criticalCases.length} bệnh nặng</div>
              </div>
            </div>
          </Modal>
        </div>
      )}

      {/* Modal Xem & Xuất File PDF Chuyên Môn */}
      {showPdfModal && (
        <DepartmentPrintView
          reportDate={headerData.reportDate}
          departmentName={activeDeptName}
          departmentCode={activeDeptCode}
          doctorName={finalDoctorNameStr || cleanDoctorName}
          nurseName={finalNurseNameStr}
          overtimeStaff={headerData.overtimeStaff || []}
          room={headerData.room || ''}
          shiftTime={headerData.shiftTime || ''}
          formData={formData}
          transferCases={transferCases}
          surgeryCases={surgeryCases}
          deathCases={deathCases}
          criticalCases={criticalCases}
          onClose={() => setShowPdfModal(false)}
        />
      )}

      {/* Self-service Monthly Overtime Reallocation Drawer (works after 08:30 lock) */}
      <OvertimeMonthlyDrawer
        isOpen={showOvertimeDrawer}
        onClose={() => setShowOvertimeDrawer(false)}
        departmentCode={activeDeptCode}
        departmentName={activeDeptName}
        initialMonth={(headerData.reportDate || '').slice(0, 7)}
        onChanged={() => setOvertimeRefreshTick(t => t + 1)}
      />

      </div>

      {/* Hospital System Footer Section */}
      <Footer />
    </div>
  );
};

export default ReportPage;
