import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  FaRobot,
  FaTimes,
  FaPaperPlane,
  FaCheck,
  FaKey,
  FaSlidersH,
  FaMagic,
  FaFeatherAlt,
  FaBolt,
  FaArrowLeft,
  FaLock,
  FaClipboardList,
  FaAmbulance,
  FaTv,
  FaInfoCircle
} from 'react-icons/fa';
import { VISUAL_EFFECTS_MODES, useVisualEffectsMode } from '../../utils/visualEffects';
import {
  INITIAL_MESSAGES,
  QUICK_QUESTIONS,
  buildLoginHint,
  getQuickQuestionReply,
  resolveUserMessage,
  getStreamConfig,
  parseFormattedSegments
} from '../../utils/aiAssistantLogic';
import './aiAssistant.css';

const MODE_ICONS = {
  full: FaMagic,
  reduced: FaFeatherAlt,
  off: FaBolt
};

const MODE_COLORS = {
  full: { bg: '#EFF6FF', border: '#60A5FA', text: '#1D4ED8', badge: '#0284C7' },
  reduced: { bg: '#ECFDF5', border: '#34D399', text: '#047857', badge: '#059669' },
  off: { bg: '#FEF3C7', border: '#F59E0B', text: '#B45309', badge: '#D97706' }
};

const QUICK_ICONS = {
  dept_account: FaKey,
  forgot_password: FaLock,
  report_guide: FaClipboardList,
  transfer_guide: FaAmbulance,
  presentation_guide: FaTv,
  effects_settings: FaSlidersH,
  author: FaInfoCircle
};

const formatNow = () =>
  new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// Lightweight inline formatting (**bold** and `code`) without a markdown dependency.
const renderFormattedText = (text, isStreaming = false) =>
  parseFormattedSegments(text, isStreaming).map((seg, idx) => {
    if (seg.type === 'bold') return <strong key={idx}>{seg.value}</strong>;
    if (seg.type === 'code') {
      return (
        <code key={idx} className="ai-inline-code">
          {seg.value}
        </code>
      );
    }
    return <React.Fragment key={idx}>{seg.value}</React.Fragment>;
  });

const AIAssistant = ({ onAutoFillLogin, onForgotPassword }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [viewMode, setViewMode] = useState('chat'); // 'chat' | 'settings'
  const [effectsMode, setEffectsMode] = useVisualEffectsMode();
  const [departments, setDepartments] = useState([]);
  const [directoryError, setDirectoryError] = useState(false);
  const [messages, setMessages] = useState(INITIAL_MESSAGES);
  const [isThinking, setIsThinking] = useState(false);
  const [inputVal, setInputVal] = useState('');
  const [showNotificationBadge, setShowNotificationBadge] = useState(true);

  const chatBody = useRef(null);
  const messageSeqRef = useRef(1);
  const timersRef = useRef({ thinkTimeout: null, streamInterval: null });

  const nextId = (prefix) => {
    messageSeqRef.current += 1;
    return `${prefix}-${messageSeqRef.current}`;
  };

  const clearStreamTimers = useCallback(() => {
    if (timersRef.current.thinkTimeout) {
      clearTimeout(timersRef.current.thinkTimeout);
      timersRef.current.thinkTimeout = null;
    }
    if (timersRef.current.streamInterval) {
      clearInterval(timersRef.current.streamInterval);
      timersRef.current.streamInterval = null;
    }
  }, []);

  // Finalize any in-flight AI reply before starting a new turn or closing.
  const finalizeStreamingMessages = useCallback(() => {
    clearStreamTimers();
    setIsThinking(false);
    setMessages((prev) => {
      if (!prev.some((m) => m.isStreaming)) return prev;
      return prev.map((m) =>
        m.isStreaming
          ? { ...m, displayedText: m.text, isStreaming: false }
          : m
      );
    });
  }, [clearStreamTimers]);

  useEffect(() => () => clearStreamTimers(), [clearStreamTimers]);

  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    setDirectoryError(false);
    fetch('/api/auth/department-logins', { signal: controller.signal, cache: 'no-store' })
      .then((response) => {
        if (!response.ok) throw new Error('Could not load the directory');
        return response.json();
      })
      .then((result) => {
        if (!Array.isArray(result.data)) throw new Error('Invalid directory');
        if (!controller.signal.aborted) setDepartments(result.data);
      })
      .catch((error) => {
        if (error.name !== 'AbortError') setDirectoryError(true);
      });
    return () => controller.abort();
  }, [isOpen]);

  const scrollToBottom = useCallback(
    (instant = false) => {
      const el = chatBody.current;
      if (!el) return;
      if (instant || effectsMode === 'off') {
        el.scrollTop = el.scrollHeight;
      } else {
        el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      }
    },
    [effectsMode]
  );

  useEffect(() => {
    if (isOpen && viewMode === 'chat') {
      const streamingNow = messages.some((m) => m.isStreaming);
      scrollToBottom(streamingNow);
      setShowNotificationBadge(false);
    }
  }, [messages, isThinking, departments, isOpen, viewMode, scrollToBottom]);

  const currentModeInfo =
    VISUAL_EFFECTS_MODES.find((m) => m.id === effectsMode) || VISUAL_EFFECTS_MODES[0];

  const streamAiReply = useCallback(
    (userText, aiPayload, activeEffectsMode = effectsMode) => {
      finalizeStreamingMessages();

      const time = formatNow();
      const userMsg = userText
        ? { id: nextId('user'), sender: 'user', text: userText, time }
        : null;

      const fullText = aiPayload.text || '';
      const config = getStreamConfig(fullText, activeEffectsMode);

      if (config.instant) {
        const aiMsg = {
          id: nextId('ai'),
          sender: 'ai',
          ...aiPayload,
          text: fullText,
          displayedText: fullText,
          isStreaming: false,
          time
        };
        setMessages((prev) => (userMsg ? [...prev, userMsg, aiMsg] : [...prev, aiMsg]));
        return;
      }

      if (userMsg) {
        setMessages((prev) => [...prev, userMsg]);
      }
      setIsThinking(true);

      const glyphs = Array.from(fullText);
      const aiMsgId = nextId('ai');

      timersRef.current.thinkTimeout = setTimeout(() => {
        timersRef.current.thinkTimeout = null;
        setIsThinking(false);

        const initialCount = Math.min(glyphs.length, config.stepSize);
        const startText = glyphs.slice(0, initialCount).join('');
        const alreadyDone = initialCount >= glyphs.length;

        const aiMsg = {
          id: aiMsgId,
          sender: 'ai',
          ...aiPayload,
          text: fullText,
          displayedText: startText,
          isStreaming: !alreadyDone,
          time: formatNow()
        };
        setMessages((prev) => [...prev, aiMsg]);

        if (alreadyDone) return;

        let cursor = initialCount;
        timersRef.current.streamInterval = setInterval(() => {
          cursor = Math.min(glyphs.length, cursor + config.stepSize);
          const nextSlice = glyphs.slice(0, cursor).join('');
          const done = cursor >= glyphs.length;

          setMessages((prev) =>
            prev.map((m) =>
              m.id === aiMsgId
                ? { ...m, displayedText: nextSlice, isStreaming: !done }
                : m
            )
          );

          if (done) {
            clearInterval(timersRef.current.streamInterval);
            timersRef.current.streamInterval = null;
          }
        }, config.intervalMs);
      }, config.thinkingMs);
    },
    [effectsMode, finalizeStreamingMessages]
  );

  const handleClose = () => {
    finalizeStreamingMessages();
    setIsOpen(false);
  };

  const handleSelectEffectsMode = (nextMode, announceInChat = false) => {
    const applied = setEffectsMode(nextMode);
    if (announceInChat) {
      const info = VISUAL_EFFECTS_MODES.find((m) => m.id === applied) || VISUAL_EFFECTS_MODES[0];
      streamAiReply(
        null,
        {
          text: `Đã chuyển sang chế độ **${info.label}** (${info.shortLabel}).\n${info.description}`,
          showEffectsPicker: true
        },
        applied
      );
    }
  };

  const handleSelectDept = (dept) => {
    streamAiReply(`Tôi thuộc ${dept.name}`, {
      text: buildLoginHint(dept),
      deptData: dept
    });
  };

  const handleQuickQuestion = (qId) => {
    const reply = getQuickQuestionReply(qId, currentModeInfo);
    streamAiReply(reply.userText, {
      text: reply.text,
      showDeptPicker: Boolean(reply.showDeptPicker),
      showEffectsPicker: Boolean(reply.showEffectsPicker),
      showForgotAction: Boolean(reply.showForgotAction)
    });
  };

  const handleSendMessage = (e) => {
    e?.preventDefault();
    if (!inputVal.trim()) return;

    const rawText = inputVal.trim();
    setInputVal('');

    const reply = resolveUserMessage(rawText, { departments, currentModeInfo });
    let appliedMode = effectsMode;
    if (reply.nextEffectsMode) {
      appliedMode = setEffectsMode(reply.nextEffectsMode);
    }

    streamAiReply(
      rawText,
      {
        text: reply.text,
        showDeptPicker: Boolean(reply.showDeptPicker),
        showEffectsPicker: Boolean(reply.showEffectsPicker),
        showForgotAction: Boolean(reply.showForgotAction),
        deptData: reply.deptData || null
      },
      appliedMode
    );
  };

  return (
    <>
      {/* Floating AI Trigger (Bottom Right) */}
      <div className="ai-floating-container">
        {!isOpen && (
          <button
            type="button"
            onClick={() => setIsOpen(true)}
            className="ai-floating-btn"
            aria-label="Mở Trợ lý Y tế AI và cài đặt hiệu ứng"
          >
            <div className="ai-floating-avatar" aria-hidden="true">
              <FaRobot />
              <span className="ai-floating-online-dot" />
            </div>
            <div className="ai-btn-text">
              <div className="ai-btn-title">Trợ lý Y tế AI</div>
              <div className="ai-btn-sub">Tra cứu tài khoản • Hướng dẫn</div>
            </div>
            {showNotificationBadge && <span className="ai-unread-dot" aria-hidden="true" />}
          </button>
        )}
      </div>

      {/* Chatbox & Visual Effects Settings Window */}
      {isOpen && (
        <div
          className="ai-chatbox-window"
          role="dialog"
          aria-label="Trợ lý Y tế AI"
        >
          <div className="ai-spectrum-bar" aria-hidden="true" />

          {/* Header */}
          <div className="ai-header">
            <div className="ai-header-brand">
              <div className="ai-header-avatar" aria-hidden="true">
                {viewMode === 'settings' ? <FaSlidersH /> : <FaRobot />}
                {viewMode === 'chat' && <span className="ai-header-avatar-dot" />}
              </div>
              <div className="ai-header-meta">
                <div className="ai-header-title-row">
                  <span>{viewMode === 'settings' ? 'Cài đặt hiệu ứng' : 'Trợ lý Y tế AI'}</span>
                  <span className="ai-mode-pill">{currentModeInfo.shortLabel}</span>
                </div>
                <div className="ai-header-sub">
                  {viewMode === 'settings'
                    ? 'Tối ưu hiển thị • Chống chớp UltraViewer'
                    : 'TTYT Khu vực Bình Long • Hỗ trợ trực tuyến'}
                </div>
              </div>
            </div>

            <div className="ai-header-actions">
              <button
                type="button"
                onClick={() => {
                  finalizeStreamingMessages();
                  setViewMode((prev) => (prev === 'settings' ? 'chat' : 'settings'));
                }}
                title={viewMode === 'settings' ? 'Quay lại trò chuyện' : 'Mở cài đặt hiệu ứng hiển thị'}
                aria-label="Cài đặt hiệu ứng hiển thị"
                className={`ai-header-btn ${viewMode === 'settings' ? 'is-active' : ''}`}
              >
                {viewMode === 'settings' ? (
                  <>
                    <FaArrowLeft /> Chat
                  </>
                ) : (
                  <>
                    <FaSlidersH /> Hiệu ứng
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleClose}
                aria-label="Đóng trợ lý"
                className="ai-close-btn"
              >
                <FaTimes />
              </button>
            </div>
          </div>

          {viewMode === 'settings' ? (
            /* ================= VISUAL EFFECTS SETTINGS PANEL ================= */
            <div className="ai-settings-body">
              <div className="ai-settings-intro">
                <strong>Chọn mức hiệu ứng phù hợp với thiết bị của bạn</strong>
                Thay đổi có hiệu lực ngay lập tức trên toàn hệ thống (Đăng nhập, Intro trình chiếu, chuyển tab) và tự động ghi nhớ trên trình duyệt này.
              </div>

              {VISUAL_EFFECTS_MODES.map((item) => {
                const Icon = MODE_ICONS[item.id] || FaMagic;
                const palette = MODE_COLORS[item.id] || MODE_COLORS.full;
                const isSelected = effectsMode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => handleSelectEffectsMode(item.id, false)}
                    className="ai-mode-card"
                    style={{
                      backgroundColor: isSelected ? palette.bg : '#FFFFFF',
                      border: isSelected ? `2px solid ${palette.border}` : '1.5px solid #DCE5F0',
                      boxShadow: isSelected
                        ? '0 8px 20px rgba(15, 44, 89, 0.08)'
                        : '0 2px 6px rgba(15, 44, 89, 0.03)'
                    }}
                  >
                    <div
                      className="ai-mode-icon"
                      style={{
                        backgroundColor: isSelected ? palette.badge : '#F1F5F9',
                        color: isSelected ? '#FFFFFF' : '#475569'
                      }}
                    >
                      <Icon />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem' }}>
                        <span style={{ fontWeight: 800, fontSize: '0.88rem', color: isSelected ? palette.text : '#0F2C59' }}>
                          {item.label}
                        </span>
                        <span
                          style={{
                            fontSize: '0.66rem',
                            fontWeight: 800,
                            padding: '2px 8px',
                            borderRadius: '999px',
                            backgroundColor: isSelected ? palette.badge : '#E2E8F0',
                            color: isSelected ? '#FFFFFF' : '#475569'
                          }}
                        >
                          {isSelected ? 'Đang bật' : item.shortLabel}
                        </span>
                      </div>
                      <p style={{ margin: '0.28rem 0 0', fontSize: '0.76rem', color: '#475569', lineHeight: 1.45 }}>
                        {item.description}
                      </p>
                    </div>
                  </button>
                );
              })}

              <div className="ai-settings-footer">
                <span>✓ Đã lưu tự động trên thiết bị này</span>
                <button
                  type="button"
                  onClick={() => setViewMode('chat')}
                  className="ai-settings-done-btn"
                >
                  Xong
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Chat Messages Body */}
              <div ref={chatBody} className="ai-messages" aria-live="polite">
                {messages.map((msg, index) => {
                  const isUser = msg.sender === 'user';
                  const isLast = index === messages.length - 1;
                  const visibleText = msg.isStreaming ? msg.displayedText : msg.text;
                  const showAttachments = !msg.isStreaming;

                  return (
                    <div
                      key={msg.id || index}
                      className={`ai-msg-row ${isUser ? 'is-user' : 'is-ai'}`}
                    >
                      <div className="ai-msg-cluster">
                        {!isUser && (
                          <div className="ai-mini-avatar" aria-hidden="true">
                            <FaRobot />
                          </div>
                        )}

                        <div className={`ai-bubble ${isUser ? 'ai-bubble-user' : 'ai-bubble-ai'}`}>
                          {isUser ? visibleText : renderFormattedText(visibleText, msg.isStreaming)}
                          {msg.isStreaming && <span className="ai-stream-cursor" aria-hidden="true" />}

                          {/* Inline 3-Mode Visual Effects Switcher */}
                          {showAttachments && msg.showEffectsPicker && (
                            <div className="ai-inline-section ai-attachments-reveal">
                              <div className="ai-effects-inline-grid">
                                {VISUAL_EFFECTS_MODES.map((m) => {
                                  const active = effectsMode === m.id;
                                  const palette = MODE_COLORS[m.id];
                                  return (
                                    <button
                                      key={m.id}
                                      type="button"
                                      onClick={() => handleSelectEffectsMode(m.id, false)}
                                      className="ai-effects-mini-btn"
                                      style={
                                        active
                                          ? {
                                              border: `1.5px solid ${palette.border}`,
                                              backgroundColor: palette.bg,
                                              color: palette.text
                                            }
                                          : undefined
                                      }
                                    >
                                      {active ? '✓ ' : ''}
                                      {m.label.replace(' hiệu ứng', '')}
                                    </button>
                                  );
                                })}
                              </div>
                              <button
                                type="button"
                                onClick={() => setViewMode('settings')}
                                className="ai-action-btn ai-action-secondary"
                              >
                                <FaSlidersH aria-hidden="true" /> Mở bảng Cài đặt chi tiết
                              </button>
                            </div>
                          )}

                          {/* Direct Forgot Password CTA */}
                          {showAttachments && msg.showForgotAction && isLast && (
                            <div className="ai-inline-section ai-attachments-reveal">
                              <button
                                type="button"
                                onClick={() => {
                                  handleClose();
                                  onForgotPassword?.('');
                                }}
                                className="ai-action-btn ai-action-secondary"
                              >
                                <FaKey aria-hidden="true" /> Mở biểu mẫu Quên mật khẩu
                              </button>
                            </div>
                          )}

                          {/* Auto-fill & Forgot Password Actions for Matched Dept */}
                          {showAttachments && msg.deptData?.code && isLast && (
                            <div className="ai-inline-section ai-attachments-reveal">
                              <button
                                type="button"
                                onClick={() => {
                                  onAutoFillLogin?.(msg.deptData.code);
                                  handleClose();
                                }}
                                className="ai-action-btn ai-action-primary"
                              >
                                <FaCheck aria-hidden="true" /> Điền tên đăng nhập vào ô
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  handleClose();
                                  onForgotPassword?.(msg.deptData.code);
                                }}
                                className="ai-action-btn ai-action-secondary"
                              >
                                <FaKey aria-hidden="true" /> Quên mật khẩu khoa này
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Department Picker Grid */}
                      {showAttachments && msg.showDeptPicker && isLast && (
                        <div
                          role="group"
                          aria-label="Danh sách 12 khoa"
                          className="ai-dept-grid ai-attachments-reveal"
                        >
                          {departments.length === 0 && (
                            <div className="ai-dept-status">
                              {directoryError
                                ? 'Chưa tải được danh sách tài khoản. Vui lòng liên hệ Phòng KHNV.'
                                : 'Đang tải danh sách 12 khoa…'}
                            </div>
                          )}
                          {departments.map((dept) => (
                            <button
                              type="button"
                              key={dept.key}
                              onClick={() => handleSelectDept(dept)}
                              className="ai-dept-btn"
                            >
                              <span className="ai-dept-dot" aria-hidden="true" />
                              <span>{dept.name}</span>
                            </button>
                          ))}
                        </div>
                      )}

                      {!msg.isStreaming && <span className="ai-msg-time">{msg.time}</span>}
                    </div>
                  );
                })}

                {/* Thinking / Typing Indicator Bubble */}
                {isThinking && (
                  <div className="ai-msg-row is-ai" role="status" aria-label="Trợ lý đang soạn phản hồi">
                    <div className="ai-msg-cluster">
                      <div className="ai-mini-avatar" aria-hidden="true">
                        <FaRobot />
                      </div>
                      <div className="ai-typing-bubble">
                        <span className="ai-typing-dots" aria-hidden="true">
                          <span />
                          <span />
                          <span />
                        </span>
                        <span className="ai-typing-label">Đang soạn phản hồi…</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Quick Prompts Bar ("Tìm tên đăng nhập của khoa" prioritized first) */}
              <div className="ai-quick-wrap">
                <div className="ai-quick-heading">
                  <span>Gợi ý nhanh</span>
                </div>
                <div className="ai-quick-rail" role="list" aria-label="Các câu hỏi gợi ý">
                  {QUICK_QUESTIONS.map((q) => {
                    const Icon = QUICK_ICONS[q.id] || FaInfoCircle;
                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => handleQuickQuestion(q.id)}
                        className={`ai-quick-chip ${q.featured ? 'is-featured' : ''}`}
                      >
                        <Icon className="ai-quick-chip-icon" aria-hidden="true" />
                        <span>{q.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Chat Input Bar */}
              <form onSubmit={handleSendMessage} className="ai-composer">
                <input
                  type="text"
                  className="ai-composer-input"
                  placeholder="Hỏi tên khoa, quên mật khẩu, tắt hiệu ứng..."
                  value={inputVal}
                  onChange={(e) => setInputVal(e.target.value)}
                />
                <button
                  type="submit"
                  disabled={!inputVal.trim()}
                  aria-label="Gửi tin nhắn"
                  className="ai-send-btn"
                >
                  <FaPaperPlane style={{ fontSize: '0.82rem' }} />
                </button>
              </form>
            </>
          )}
        </div>
      )}
    </>
  );
};

export default AIAssistant;
