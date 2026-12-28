// Pure helpers for version management & changelog authoring.

export const SECTION_COLOR_THEMES = [
  { id: 'blue', label: 'Xanh dương', iconColor: '#0284C7', bg: '#EFF6FF', border: '#BFDBFE', badgeBg: '#0284C7' },
  { id: 'red', label: 'Đỏ bản vá', iconColor: '#DC2626', bg: '#FEF2F2', border: '#FECACA', badgeBg: '#DC2626' },
  { id: 'amber', label: 'Vàng tối ưu', iconColor: '#D97706', bg: '#FFFBEB', border: '#FDE68A', badgeBg: '#D97706' },
  { id: 'emerald', label: 'Xanh lá', iconColor: '#059669', bg: '#F0FDF4', border: '#BBF7D0', badgeBg: '#059669' },
  { id: 'violet', label: 'Tím hiện đại', iconColor: '#7C3AED', bg: '#FAF5FF', border: '#DDD6FE', badgeBg: '#7C3AED' },
  { id: 'indigo', label: 'Chàm bảo mật', iconColor: '#4F46E5', bg: '#EEF2FF', border: '#C7D2FE', badgeBg: '#4F46E5' }
];

export const AVAILABLE_SECTION_ICONS = [
  { id: 'FaStar', label: 'Tính năng nổi bật', defaultTheme: 'blue' },
  { id: 'FaBug', label: 'Sửa lỗi & Bản vá', defaultTheme: 'red' },
  { id: 'FaBolt', label: 'Hiệu năng & Tốc độ', defaultTheme: 'amber' },
  { id: 'FaPaintBrush', label: 'Giao diện & UX', defaultTheme: 'blue' },
  { id: 'FaMicrophoneAlt', label: 'Giọng đọc AI', defaultTheme: 'amber' },
  { id: 'FaTv', label: 'Trình chiếu 4K', defaultTheme: 'blue' },
  { id: 'FaChartLine', label: 'Biểu đồ & Thống kê', defaultTheme: 'violet' },
  { id: 'FaWpforms', label: 'Biểu mẫu & Nhập liệu', defaultTheme: 'emerald' },
  { id: 'FaFilePdf', label: 'Báo cáo & PDF A4', defaultTheme: 'red' },
  { id: 'FaShieldAlt', label: 'Bảo mật & CSDL', defaultTheme: 'indigo' },
  { id: 'FaRocket', label: 'Đột phá công nghệ', defaultTheme: 'blue' },
  { id: 'FaRobot', label: 'Trợ lý thông minh', defaultTheme: 'violet' }
];

export const PATCH_TEMPLATE_SECTIONS = [
  {
    iconName: 'FaBug',
    iconColor: '#DC2626',
    bg: '#FEF2F2',
    border: '#FECACA',
    title: 'Sửa lỗi & Khắc phục sự cố',
    badge: 'Bản vá',
    badgeBg: '#DC2626',
    items: [
      'Sửa lỗi hiển thị dữ liệu và tối ưu hóa thời gian phản hồi của hệ thống.',
      'Khắc phục sự cố đồng bộ trạng thái ca trực giữa các khoa phòng.'
    ]
  },
  {
    iconName: 'FaBolt',
    iconColor: '#D97706',
    bg: '#FFFBEB',
    border: '#FDE68A',
    title: 'Tối ưu hiệu năng & Tốc độ tải trang',
    badge: 'Tối ưu',
    badgeBg: '#D97706',
    items: [
      'Giảm dung lượng tải ban đầu, thao tác chuyển trang mượt mà hơn.',
      'Tối ưu hóa các truy vấn CSDL giúp tải lịch sử nộp báo cáo nhanh chóng.'
    ]
  },
  {
    iconName: 'FaPaintBrush',
    iconColor: '#0284C7',
    bg: '#EFF6FF',
    border: '#BFDBFE',
    title: 'Tinh chỉnh giao diện & Trải nghiệm người dùng',
    badge: 'Cải tiến',
    badgeBg: '#0284C7',
    items: [
      'Cải thiện độ tương phản màu sắc giúp nhân viên y tế dễ đọc trong ca trực.',
      'Căn chỉnh bố cục bảng biểu gọn gàng và chuẩn xác trên mọi thiết bị.'
    ]
  }
];

export function stripVersionPrefix(raw) {
  return String(raw || '').trim().replace(/^v+/i, '');
}

export function bumpSemver(rawVersion, level = 'patch') {
  const clean = stripVersionPrefix(rawVersion);
  const match = clean.match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!match) {
    if (level === 'major') return '2.0.0';
    if (level === 'minor') return '1.1.0';
    return '1.0.1';
  }
  const major = Number(match[1]) || 0;
  const minor = Number(match[2]) || 0;
  const patch = Number(match[3]) || 0;

  if (level === 'major') return `${major + 1}.0.0`;
  if (level === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

export function getCurrentReleaseMonth(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `Tháng ${month}/${year}`;
}

export function getThemeById(themeId) {
  return SECTION_COLOR_THEMES.find(t => t.id === themeId) || SECTION_COLOR_THEMES[0];
}

export function findThemeForSection(section) {
  const match = SECTION_COLOR_THEMES.find(
    t => t.iconColor.toLowerCase() === String(section?.iconColor || '').toLowerCase()
  );
  return match ? match.id : 'blue';
}

export function createEmptySection(isMajor = false) {
  const theme = getThemeById(isMajor ? 'blue' : 'red');
  return {
    iconName: isMajor ? 'FaStar' : 'FaBug',
    iconColor: theme.iconColor,
    bg: theme.bg,
    border: theme.border,
    title: isMajor ? 'Tính năng nổi bật mới' : 'Sửa lỗi & Tối ưu hóa',
    badge: isMajor ? 'Nổi bật' : 'Bản vá',
    badgeBg: theme.badgeBg,
    items: ['']
  };
}

export function sanitizeChangelogPayload({
  version,
  title,
  releaseDate,
  author,
  isMajor,
  summary,
  sections
}) {
  const cleanVersion = stripVersionPrefix(version);
  const cleanTitle = String(title || '').trim();

  if (!cleanVersion) {
    return { valid: false, error: 'Vui lòng nhập số phiên bản (ví dụ: 2.0.1).' };
  }
  if (!cleanTitle) {
    return { valid: false, error: 'Vui lòng nhập tiêu đề bản cập nhật.' };
  }

  const normalizedSections = (Array.isArray(sections) ? sections : [])
    .map(sec => {
      const theme = getThemeById(findThemeForSection(sec));
      const cleanItems = (Array.isArray(sec?.items) ? sec.items : [])
        .map(item => String(item || '').trim())
        .filter(Boolean);
      return {
        iconName: sec?.iconName || 'FaStar',
        iconColor: sec?.iconColor || theme.iconColor,
        bg: sec?.bg || theme.bg,
        border: sec?.border || theme.border,
        title: String(sec?.title || '').trim(),
        badge: String(sec?.badge || '').trim(),
        badgeBg: sec?.badgeBg || sec?.iconColor || theme.badgeBg,
        items: cleanItems
      };
    })
    .filter(sec => sec.title || sec.items.length > 0);

  if (normalizedSections.length === 0) {
    return { valid: false, error: 'Cần có tối thiểu 1 nhóm nội dung có tiêu đề hoặc chi tiết thay đổi.' };
  }

  const missingTitleIdx = normalizedSections.findIndex(sec => !sec.title);
  if (missingTitleIdx !== -1) {
    return { valid: false, error: `Nhóm nội dung #${missingTitleIdx + 1} đang thiếu tiêu đề.` };
  }

  const missingItemsIdx = normalizedSections.findIndex(sec => sec.items.length === 0);
  if (missingItemsIdx !== -1) {
    return {
      valid: false,
      error: `Nhóm "${normalizedSections[missingItemsIdx].title}" cần tối thiểu 1 gạch đầu dòng mô tả.`
    };
  }

  return {
    valid: true,
    payload: {
      version: cleanVersion,
      title: cleanTitle,
      release_date: String(releaseDate || '').trim() || getCurrentReleaseMonth(),
      author: String(author || '').trim() || 'Nguyễn Vũ Nhật Nam (Phòng KHNV)',
      is_major: Boolean(isMajor),
      summary: String(summary || '').trim(),
      sections: normalizedSections
    }
  };
}

export function filterHistoryList(historyList, { query = '', typeFilter = 'all' } = {}) {
  const list = Array.isArray(historyList) ? historyList : [];
  const normalizedQuery = String(query || '').trim().toLowerCase();

  return list.filter(item => {
    if (typeFilter === 'major' && !item.is_major) return false;
    if (typeFilter === 'patch' && item.is_major) return false;
    if (!normalizedQuery) return true;

    const haystack = [
      item.version,
      `v${item.version}`,
      item.title,
      item.author,
      item.release_date,
      item.summary
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    return haystack.includes(normalizedQuery);
  });
}
