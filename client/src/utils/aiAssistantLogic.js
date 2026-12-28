export const foldText = (value = '') =>
  String(value)
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd')
    .trim();

export const INITIAL_MESSAGES = [
  {
    id: 'welcome-1',
    sender: 'ai',
    text:
      'Xin chào quý Bác sĩ và Cán bộ y tế. Tôi là **Trợ lý Y tế AI** của Hệ thống Báo cáo Giao ban – TTYT Khu vực Bình Long.\n\n' +
      'Tôi có thể hỗ trợ tra cứu **tên đăng nhập của 12 khoa**, hướng dẫn nộp báo cáo, xử lý quên mật khẩu hoặc tối ưu hiển thị khi dùng UltraViewer. Hãy chọn gợi ý bên dưới hoặc nhắn trực tiếp câu hỏi của bạn.',
    time: 'Vừa xong'
  }
];

// "Tìm tên đăng nhập của khoa" is prioritized first as the featured prompt.
export const QUICK_QUESTIONS = [
  {
    id: 'dept_account',
    label: 'Tìm tên đăng nhập của khoa',
    prompt: 'Tìm tên đăng nhập của khoa',
    featured: true
  },
  {
    id: 'forgot_password',
    label: 'Quên mật khẩu đăng nhập',
    prompt: 'Tôi quên mật khẩu đăng nhập của khoa'
  },
  {
    id: 'report_guide',
    label: 'Hướng dẫn nộp báo cáo',
    prompt: 'Hướng dẫn quy trình nộp báo cáo giao ban'
  },
  {
    id: 'transfer_guide',
    label: 'Nhập ca chuyển viện',
    prompt: 'Hướng dẫn nhập ca bệnh chuyển viện'
  },
  {
    id: 'presentation_guide',
    label: 'Trình chiếu giao ban',
    prompt: 'Hướng dẫn sử dụng chế độ Trình chiếu Giao ban'
  },
  {
    id: 'effects_settings',
    label: 'Tối ưu hiệu ứng / UltraViewer',
    prompt: 'Cài đặt hiệu ứng hiển thị (UltraViewer / máy yếu)'
  },
  {
    id: 'author',
    label: 'Thông tin & hỗ trợ kỹ thuật',
    prompt: 'Thông tin hệ thống và hỗ trợ kỹ thuật'
  }
];

export const buildLoginHint = (dept) =>
  dept?.code
    ? `**${dept.name}**\nTên đăng nhập: \`${dept.code}\`\n\nNhấn nút bên dưới để điền nhanh vào ô đăng nhập, rồi nhập mật khẩu hiện tại của khoa. Nếu không nhớ mật khẩu, bạn có thể gửi yêu cầu cấp lại cho Phòng KHNV ngay tại đây.`
    : `**${dept?.name || 'Khoa phòng này'}** hiện chưa có tài khoản đang hoạt động. Vui lòng liên hệ Phòng KHNV để được hỗ trợ.`;

export const matchDepartmentFromQuery = (rawText, departments = []) => {
  const folded = foldText(rawText);
  if (!folded || !Array.isArray(departments) || departments.length === 0) return null;

  const words = folded.split(/[^a-z0-9_.]+/).filter(Boolean);
  const phrase = ` ${words.join(' ')} `;

  const byCodeOrKey = departments.find(
    (dept) =>
      (dept.code && words.includes(foldText(dept.code))) ||
      (dept.key && words.includes(foldText(dept.key)))
  );
  if (byCodeOrKey) return byCodeOrKey;

  return (
    [...departments]
      .sort((a, b) => (b.name?.length || 0) - (a.name?.length || 0))
      .find((dept) => {
        const cleanName = foldText(dept.name)
          .replace(/^khoa\s+/, '')
          .replace(/[^a-z0-9 ]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        return cleanName && phrase.includes(` ${cleanName} `);
      }) || null
  );
};

export const getQuickQuestionReply = (qId, currentModeInfo) => {
  const modeLabel = currentModeInfo?.label || 'Mở hiệu ứng';

  switch (qId) {
    case 'dept_account':
      return {
        userText: 'Tìm tên đăng nhập của khoa',
        text: 'Chọn khoa phòng của bạn trong danh sách **12 khoa** bên dưới để xem tên đăng nhập và điền nhanh vào biểu mẫu:',
        showDeptPicker: true
      };

    case 'forgot_password':
      return {
        userText: 'Tôi quên mật khẩu đăng nhập của khoa',
        text:
          '**Hướng dẫn cấp lại mật khẩu**\n\n' +
          '1. Nhấn nút **Mở biểu mẫu Quên mật khẩu** ngay bên dưới.\n' +
          '2. Nhập tên đăng nhập của khoa và **số điện thoại Zalo** để Phòng KHNV xác minh.\n' +
          '3. Quản trị viên sẽ cấp lại mật khẩu và phản hồi qua Zalo trong thời gian sớm nhất.',
        showForgotAction: true
      };

    case 'report_guide':
      return {
        userText: 'Hướng dẫn quy trình nộp báo cáo giao ban',
        text:
          '**Quy trình nộp báo cáo giao ban (4 bước)**\n\n' +
          '1. Đăng nhập bằng tài khoản của khoa (chọn **Tìm tên đăng nhập của khoa** nếu cần tra cứu nhanh).\n' +
          '2. Chọn **ngày báo cáo** và cập nhật thông tin ê-kíp trực (Bác sĩ trực, Điều dưỡng / KTV trực).\n' +
          '3. Nhập số liệu chuyên môn, bổ sung **ca bệnh chuyển viện** hoặc **tăng ca** nếu phát sinh.\n' +
          '4. Kiểm tra lại toàn bộ nội dung và nhấn **Nộp báo cáo giao ban** để gửi về Phòng KHNV.'
      };

    case 'transfer_guide':
      return {
        userText: 'Hướng dẫn nhập ca bệnh chuyển viện',
        text:
          '**Hướng dẫn nhập ca bệnh chuyển viện**\n\n' +
          '1. Trong biểu mẫu báo cáo của khoa, cuộn tới mục **Bệnh chuyển viện**.\n' +
          '2. Nhấn **+ Thêm ca chuyển viện** để mở phiếu nhập chi tiết.\n' +
          '3. Điền đầy đủ: Họ tên & tuổi, giờ vào viện, lý do, cận lâm sàng, chẩn đoán, xử trí ban đầu và diễn biến lúc chuyển (có thể đính kèm hình ảnh cận lâm sàng).\n' +
          '4. Bạn có thể thêm nhiều ca trong cùng phiên trực mà không lo mất dữ liệu.'
      };

    case 'presentation_guide':
      return {
        userText: 'Hướng dẫn sử dụng chế độ Trình chiếu Giao ban',
        text:
          '**Hướng dẫn Trình chiếu Giao ban**\n\n' +
          '1. Đăng nhập bằng tài khoản Quản trị (Ban Giám đốc / Phòng KHNV).\n' +
          '2. Chọn ngày cần họp và nhấn **Trình chiếu Giao ban**.\n' +
          '3. Dùng phím **Mũi tên Trái / Phải** hoặc phím `Space` để chuyển slide.\n' +
          '4. Nhấn phím `F` để bật toàn màn hình hoặc nút phóng to chữ ở thanh dưới cho phòng họp dễ theo dõi.'
      };

    case 'effects_settings':
      return {
        userText: 'Cài đặt hiệu ứng hiển thị (UltraViewer / máy yếu)',
        text:
          `**Cài đặt hiệu ứng hiển thị** (Đang bật: **${modeLabel}**)\n\n` +
          'Chọn nhanh một trong 3 chế độ bên dưới hoặc nhấn nút **Hiệu ứng** trên thanh tiêu đề. Thiết lập được tự động lưu trên trình duyệt này — rất hữu ích khi dùng **UltraViewer** hoặc máy cấu hình thấp.',
        showEffectsPicker: true
      };

    case 'author':
      return {
        userText: 'Thông tin hệ thống và hỗ trợ kỹ thuật',
        text:
          '**Thông tin hệ thống & Hỗ trợ kỹ thuật**\n\n' +
          '• **Đơn vị vận hành:** Phòng Kế hoạch - Nghiệp vụ (KHNV) – TTYT Khu vực Bình Long\n' +
          '• **Phát triển phần mềm:** Nguyễn Vũ Nhật Nam (Phòng KHNV)\n' +
          '• **Nền tảng:** React, Node.js Express & MySQL nội bộ phục vụ 12 khoa lâm sàng và cận lâm sàng\n' +
          '• **Hỗ trợ kỹ thuật 24/7:** Zalo `0916 337 266`\n\n' +
          'Nếu cần hỗ trợ trực tiếp về tài khoản hoặc sự cố trong ca trực, bạn có thể nhắn qua Zalo kỹ thuật ở góc dưới trang đăng nhập.'
      };

    default:
      return {
        userText: 'Hỗ trợ sử dụng hệ thống',
        text: 'Bạn có thể chọn **Tìm tên đăng nhập của khoa** hoặc nhập trực tiếp câu hỏi bên dưới để tôi hỗ trợ ngay.',
        showDeptPicker: true
      };
  }
};

export const resolveUserMessage = (rawText, { departments = [], currentModeInfo } = {}) => {
  const folded = foldText(rawText);
  const modeLabel = currentModeInfo?.label || 'Mở hiệu ứng';

  // 1. Visual effects commands
  if (
    folded.includes('tat hieu ung') ||
    folded.includes('dong hieu ung') ||
    folded.includes('bo hieu ung')
  ) {
    return {
      nextEffectsMode: 'off',
      text: 'Đã chuyển sang chế độ **Tắt hiệu ứng** (UltraViewer / máy yếu). Toàn bộ chuyển động và kính mờ đã được tắt để giao diện ổn định, không chớp nháy.',
      showEffectsPicker: true
    };
  }
  if (folded.includes('giam hieu ung') || folded.includes('hieu ung nhe')) {
    return {
      nextEffectsMode: 'reduced',
      text: 'Đã chuyển sang chế độ **Giảm hiệu ứng**. Giao diện giữ chuyển cảnh êm dịu và tắt các lớp kính mờ nặng để mượt hơn.',
      showEffectsPicker: true
    };
  }
  if (
    folded.includes('mo hieu ung') ||
    folded.includes('bat hieu ung') ||
    folded.includes('hieu ung day du')
  ) {
    return {
      nextEffectsMode: 'full',
      text: 'Đã chuyển sang chế độ **Mở hiệu ứng đầy đủ** với nền kính mờ, chuyển động mượt và hiệu ứng phản hồi tối đa.',
      showEffectsPicker: true
    };
  }
  if (
    folded.includes('hieu ung') ||
    folded.includes('cai dat') ||
    folded.includes('ultraview') ||
    folded.includes('chop') ||
    folded.includes('nhay') ||
    folded.includes('giat') ||
    folded.includes('lag')
  ) {
    return {
      text:
        `**Cài đặt hiệu ứng hiển thị** (Đang bật: **${modeLabel}**)\n\n` +
        'Nếu bạn đang truy cập qua UltraViewer hoặc máy tính có hiện tượng giật/chớp, hãy chọn **Tắt hiệu ứng** hoặc **Giảm hiệu ứng** ngay bên dưới:',
      showEffectsPicker: true
    };
  }

  // 2. Forgot / reset password
  if (
    folded.includes('quen mat khau') ||
    folded.includes('mat mat khau') ||
    folded.includes('cap lai mat khau') ||
    folded.includes('reset mat khau')
  ) {
    return {
      text: getQuickQuestionReply('forgot_password', currentModeInfo).text,
      showForgotAction: true
    };
  }

  // 3. Report / transfer / presentation guides
  if (folded.includes('chuyen vien') || folded.includes('ca chuyen')) {
    return { text: getQuickQuestionReply('transfer_guide', currentModeInfo).text };
  }
  if (folded.includes('trinh chieu') || folded.includes('slide')) {
    return { text: getQuickQuestionReply('presentation_guide', currentModeInfo).text };
  }
  if (folded.includes('nop bao cao') || folded.includes('quy trinh') || folded.includes('huong dan bao cao')) {
    return { text: getQuickQuestionReply('report_guide', currentModeInfo).text };
  }

  // 4. Developer / technical queries kept reachable via free text
  if (
    folded.includes('playwright') ||
    folded.includes('--ui') ||
    folded.includes('kiem thu') ||
    folded.includes('click chuot')
  ) {
    return {
      text:
        '**Hướng dẫn chạy kiểm thử Playwright**\n\n' +
        '1. Mở Terminal / PowerShell tại thư mục dự án.\n' +
        '2. Chạy kiểm thử đơn vị: `npm run test:unit`\n' +
        '3. Chạy kiểm thử toàn trình (smoke): `npm test`\n' +
        '4. Mở Playwright UI Mode: `npx playwright test --ui`'
    };
  }
  if (folded.includes('lorem')) {
    return {
      text:
        '**Phím tắt tự sinh văn bản mẫu (`lorem`)**\n\n' +
        'Đặt con trỏ vào bất kỳ ô nhập văn bản nào trong biểu mẫu, gõ `lorem` rồi nhấn phím `Enter` để chèn nhanh đoạn văn bản mẫu phục vụ kiểm tra.'
    };
  }

  // 5. Author & support
  if (
    folded.includes('tac gia') ||
    folded.includes('ai tao') ||
    folded.includes('ai lam') ||
    folded.includes('phat trien') ||
    folded.includes('nhat nam') ||
    folded.includes('nguyen vu') ||
    folded.includes('zalo') ||
    folded.includes('ky thuat') ||
    folded.includes('lien he')
  ) {
    return { text: getQuickQuestionReply('author', currentModeInfo).text };
  }

  // 6. Department lookup
  const matchedDept = matchDepartmentFromQuery(rawText, departments);
  if (matchedDept) {
    return {
      text: buildLoginHint(matchedDept),
      deptData: matchedDept
    };
  }

  if (folded.includes('admin') || folded.includes('quan tri')) {
    return {
      text: 'Tài khoản **Quản trị viên (Admin)** dành riêng cho Ban Giám đốc và Phòng KHNV để điều hành giao ban. Hệ thống không tự động hiển thị tài khoản này.'
    };
  }

  if (
    folded.includes('tai khoan') ||
    folded.includes('mat khau') ||
    folded.includes('khoa') ||
    folded.includes('dang nhap') ||
    folded.includes('ten dang nhap')
  ) {
    return {
      text: 'Vui lòng chọn khoa phòng của bạn trong danh sách bên dưới để tôi hiển thị chính xác tên đăng nhập:',
      showDeptPicker: true
    };
  }

  // 7. Helpful fallback
  return {
    text:
      'Tôi đã ghi nhận câu hỏi của bạn. Nếu bạn cần tra cứu nhanh tài khoản, hãy chọn **khoa phòng bên dưới**, hoặc nhấn vào các gợi ý nhanh phía dưới khung chat nhé.',
    showDeptPicker: true
  };
};

// Adapts streaming speed to message length so short replies feel conversational
// and long guides still finish comfortably within ~1.2–2.0s.
export const getStreamConfig = (text = '', effectsMode = 'full') => {
  const glyphs = Array.from(String(text));
  if (effectsMode === 'off' || glyphs.length === 0) {
    return { instant: true, thinkingMs: 0, intervalMs: 0, stepSize: glyphs.length };
  }
  const len = glyphs.length;
  const thinkingMs = len > 180 ? 420 : 300;
  const intervalMs = 20;
  const targetDurationMs = Math.min(1850, Math.max(700, len * 6.5));
  const ticks = Math.max(1, Math.round(targetDurationMs / intervalMs));
  const stepSize = Math.max(2, Math.ceil(len / ticks));
  return { instant: false, thinkingMs, intervalMs, stepSize };
};

// Parses **bold** and `code` tokens cleanly, including partial trailing tokens while streaming
// so raw asterisks/backticks never flash on screen mid-typewriter.
export const parseFormattedSegments = (text = '', isStreaming = false) => {
  if (!text) return [];
  const tokens = String(text).split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  const segments = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token) continue;

    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      segments.push({ type: 'bold', value: token.slice(2, -2) });
      continue;
    }
    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      segments.push({ type: 'code', value: token.slice(1, -1) });
      continue;
    }

    if (isStreaming && i === tokens.length - 1) {
      const openBoldIdx = token.indexOf('**');
      if (openBoldIdx !== -1) {
        if (openBoldIdx > 0) segments.push({ type: 'text', value: token.slice(0, openBoldIdx) });
        const inner = token.slice(openBoldIdx + 2).replace(/\*$/, '');
        if (inner) segments.push({ type: 'bold', value: inner });
        continue;
      }
      const openCodeIdx = token.indexOf('`');
      if (openCodeIdx !== -1) {
        if (openCodeIdx > 0) segments.push({ type: 'text', value: token.slice(0, openCodeIdx) });
        const inner = token.slice(openCodeIdx + 1);
        if (inner) segments.push({ type: 'code', value: inner });
        continue;
      }
      const trimmed = token.replace(/\*$/, '');
      if (trimmed) segments.push({ type: 'text', value: trimmed });
      continue;
    }

    segments.push({ type: 'text', value: token });
  }

  return segments;
};
