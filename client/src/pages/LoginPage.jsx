import React, { useState, useContext, useEffect, useRef, useCallback } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { getDefaultLandingRoute } from '../utils/permissions';
import { AuthContext } from '../contexts/AuthContext';
import { 
  FaUser, 
  FaLock, 
  FaEye, 
  FaEyeSlash, 
  FaShieldAlt,
  FaClock,
  FaChartBar,
  FaSignInAlt,
  FaArrowRight,
  FaCodeBranch, 
  FaDatabase, 
  FaPhoneAlt,
  FaSpinner,
  FaTimes,
  FaInfoCircle,
  FaHeadset,
  FaCheckCircle,
  FaExclamationTriangle,
  FaHeartbeat,
  FaHospital,
  FaMicroscope,
  FaExpand,
  FaCompress
} from 'react-icons/fa';
import { APP_VERSION } from '../config/version';
import AIAssistant from '../components/common/AIAssistant';
import ForgotPasswordModal from '../components/auth/ForgotPasswordModal';
import ChangePasswordModal from '../components/auth/ChangePasswordModal';
import HospitalPortalIntro from '../components/auth/HospitalPortalIntro';
import CaInstallButton from '../components/auth/CaInstallButton';
import MedicalAuthBackground from '../components/common/MedicalAuthBackground';
import VersionChangelogModal from '../components/common/VersionChangelogModal';
import changelogService, { DEFAULT_V2_CHANGELOG } from '../services/changelogService';
import { useVisualEffectsMode } from '../utils/visualEffects';

const savedUsernameKey = 'saved_hospital_username';

function readRememberedUsername() {
  try { return localStorage.getItem(savedUsernameKey) || ''; } catch { return ''; }
}

function setRememberedUsername(username) {
  try {
    if (username) localStorage.setItem(savedUsernameKey, username);
    else localStorage.removeItem(savedUsernameKey);
  } catch {}
}

const canManagePasswords = () => window.isSecureContext && Boolean(window.PasswordCredential);

function saveToBrowser(username, password) {
  if (!canManagePasswords() || !navigator.credentials?.store) return;
  try {
    const saved = new window.PasswordCredential({ id: username, password });
    void navigator.credentials.store(saved).catch(() => {});
  } catch {}
}

// Web Audio API Sound Synthesizers for Login State Feedback
const playLoginSuccessSound = () => {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const now = ctx.currentTime;

    const notes = [523.25, 659.25, 783.99, 1046.50];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.07;
      osc.frequency.setValueAtTime(freq, t);

      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.28, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(t);
      osc.stop(t + 1.3);
    });
  } catch (e) {}
};

const playLoginErrorSound = () => {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const now = ctx.currentTime;

    const tones = [220, 185];
    tones.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      const t = now + idx * 0.12;
      osc.frequency.setValueAtTime(freq, t);

      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.25, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(400, t);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      osc.start(t);
      osc.stop(t + 0.4);
    });
  } catch (e) {}
};

const LoginPage = () => {
  const [rememberedUsername] = useState(readRememberedUsername);
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(Boolean(rememberedUsername));
  const [passwordHint, setPasswordHint] = useState('');
  const credentialRequest = useRef(null);
  const usernameInput = useRef(null);
  const passwordInput = useRef(null);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [successUser, setSuccessUser] = useState(null);
  const [isShaking, setIsShaking] = useState(false);
  const [forgotUsername, setForgotUsername] = useState(null);
  const [showVersionModal, setShowVersionModal] = useState(false);
  const [mustChangePasswordData, setMustChangePasswordData] = useState({ isOpen: false, username: '', fullName: '' });
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));
  const [latestChangelog, setLatestChangelog] = useState(DEFAULT_V2_CHANGELOG);
  const [effectsMode] = useVisualEffectsMode();
  const isFullEffects = effectsMode === 'full';

  useEffect(() => () => credentialRequest.current?.abort(), []);

  useEffect(() => {
    let isMounted = true;
    changelogService.getLatestChangelog().then(data => {
      if (isMounted && data) {
        setLatestChangelog(data);
      }
    });
    return () => { isMounted = false; };
  }, []);
  
  // Only show intro if it's the very first visit of this browser session or right after logout
  const [showIntro, setShowIntro] = useState(() => {
    const justLoggedOut = sessionStorage.getItem('just_logged_out_username');
    if (justLoggedOut) return true;
    const alreadyShown = sessionStorage.getItem('portal_intro_shown');
    return !alreadyShown;
  });
  
  const { login, user, isAdmin } = useContext(AuthContext);
  const navigate = useNavigate();

  const fillSavedPassword = useCallback(async (username, mediation) => {
    credentialRequest.current?.abort();
    if (!canManagePasswords() || !navigator.credentials?.get) return false;
    const request = new AbortController();
    credentialRequest.current = request;
    const matchesUsername = candidate => candidate?.trim().toLowerCase() === username.toLowerCase();
    try {
      const saved = await navigator.credentials.get({ password: true, mediation, signal: request.signal });
      if (!request.signal.aborted && matchesUsername(usernameInput.current?.value) &&
          saved?.type === 'password' && saved.password && matchesUsername(saved.id)) {
        if (passwordInput.current && !passwordInput.current.value) passwordInput.current.value = saved.password;
        return true;
      }
    } catch {}
    return request.signal.aborted ? null : false;
  }, []);

  useEffect(() => {
    if (!showIntro && !user && rememberMe && rememberedUsername &&
        usernameInput.current?.value === rememberedUsername && !passwordInput.current?.value) {
      void fillSavedPassword(rememberedUsername, 'silent');
    }
  }, [fillSavedPassword, rememberMe, rememberedUsername, showIntro, user]);

  // Only auto-redirect if already logged in on initial landing and NOT currently showing login success animation
  useEffect(() => {
    if (user && !isSuccess && !isTransitioning) {
      navigate(getDefaultLandingRoute(user), { replace: true });
    }
  }, [user, isAdmin, navigate, isSuccess, isTransitioning]);

  // Fullscreen Change Listener
  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);

    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
    };
  }, []);

  const toggleFullscreen = () => {
    try {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {});
      } else {
        document.exitFullscreen().catch(() => {});
      }
    } catch (e) {}
  };

  // Prevent blank screen if user is already logged in on cold load
  if (user && !isSuccess && !isTransitioning) {
    return null;
  }

  const triggerErrorFeedback = (msg) => {
    setError(msg);
    setIsShaking(true);
    playLoginErrorSound();
    setTimeout(() => {
      setIsShaking(false);
    }, 650);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    credentialRequest.current?.abort();
    const fields = new FormData(e.currentTarget);
    const enteredUser = String(fields.get('username') || '').trim();
    const enteredPassword = String(fields.get('password') || '');
    if (!enteredUser || !enteredPassword) {
      triggerErrorFeedback('Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.');
      return;
    }

    setError('');
    setIsSubmitting(true);

    try {
      const loggedInUser = await login(enteredUser, enteredPassword);
      
      if (loggedInUser?.mustChangePassword) {
        setMustChangePasswordData({
          isOpen: true,
          username: loggedInUser.username,
          fullName: loggedInUser.full_name
        });
        setIsSubmitting(false);
        return;
      }

      const loginName = loggedInUser?.username || enteredUser;
      setRememberedUsername(rememberMe ? loginName : '');
      if (rememberMe) saveToBrowser(loginName, enteredPassword);

      // Success State Activation
      setIsSuccess(true);
      setSuccessUser(loggedInUser);
      playLoginSuccessSound();

      // Trigger seamless Full-Screen Portal Curtain Transition at 720ms
      setTimeout(() => {
        setIsTransitioning(true);
      }, 720);

      // Perform final smooth navigation into destination workspace at 1150ms
      setTimeout(() => {
        navigate(getDefaultLandingRoute(loggedInUser));
      }, 1150);

    } catch (err) {
      const rawMsg = err.response?.data?.error || err.response?.data?.message || err.message;
      let displayMsg = 'Tên đăng nhập hoặc mật khẩu không chính xác.';
      if (typeof rawMsg === 'string' && rawMsg.trim()) {
        displayMsg = rawMsg;
      }
      if (err.response?.status === 401) {
        setPasswordHint('Nếu khoa đã đổi mật khẩu, hãy nhập mật khẩu hiện tại. Nếu không nhớ, chọn Quên mật khẩu.');
      }
      triggerErrorFeedback(displayMsg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAutoFillLogin = async (autoUser) => {
    credentialRequest.current?.abort();
    if (!usernameInput.current || !passwordInput.current) return;
    if (usernameInput.current.value.trim().toLowerCase() !== autoUser.toLowerCase()) {
      passwordInput.current.value = '';
    }
    usernameInput.current.value = autoUser;
    setShowPassword(false);
    setError('');
    setPasswordHint('');
    passwordInput.current.focus();
    const filled = Boolean(passwordInput.current.value) || await fillSavedPassword(autoUser, 'optional');
    if (filled === null || usernameInput.current?.value !== autoUser || !passwordInput.current) return;
    setPasswordHint(filled
      ? 'Đã điền thông tin. Kiểm tra rồi bấm Đăng nhập hệ thống.'
      : 'Đã điền tên đăng nhập. Hãy chọn mật khẩu đã lưu trong trình duyệt, nhập mật khẩu hiện tại hoặc bấm Quên mật khẩu.');
  };

  const openForgotPassword = (username = usernameInput.current?.value || '') => {
    credentialRequest.current?.abort();
    setForgotUsername(username.trim());
  };

  return (
    <div className="full-dvh-screen hide-scrollbar auth-page-shell" style={{
      height: '100vh',
      maxHeight: '100vh',
      width: '100vw',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      position: 'relative',
      overflow: 'hidden',
      fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
      boxSizing: 'border-box'
    }}>

      {/* Seamless Fluid Water Welcome Overlay */}
      {showIntro && (
        <HospitalPortalIntro
          onComplete={() => {
            sessionStorage.setItem('portal_intro_shown', 'true');
            setShowIntro(false);
          }}
        />
      )}

      {/* Full-Screen Seamless Medical Portal Curtain Transition Overlay */}
      {isTransitioning && (
        <div style={{
          position: 'fixed',
          inset: 0,
          zIndex: 99999,
          background: 'radial-gradient(circle at 50% 45%, rgba(240, 253, 250, 0.97) 0%, rgba(224, 242, 254, 0.98) 58%, #F8FAFC 100%)',
          backdropFilter: 'blur(24px)',
          WebkitBackdropFilter: 'blur(24px)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          animation: 'portalCurtainExpand 0.48s cubic-bezier(0.16, 1, 0.3, 1) both',
          pointerEvents: 'all'
        }}>
          <div style={{
            position: 'relative',
            width: '96px',
            height: '96px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: '1.25rem'
          }}>
            <div style={{
              position: 'absolute',
              inset: '-16px',
              borderRadius: '50%',
              border: '2px solid rgba(16, 185, 129, 0.45)',
              animation: 'portalRipplePulse 1.5s cubic-bezier(0.16, 1, 0.3, 1) infinite'
            }} />
            <div style={{
              position: 'absolute',
              inset: '-8px',
              borderRadius: '50%',
              border: '1.5px solid rgba(2, 132, 199, 0.35)',
              animation: 'portalRipplePulse 1.5s cubic-bezier(0.16, 1, 0.3, 1) 0.45s infinite'
            }} />
            <div style={{
              width: '82px',
              height: '82px',
              borderRadius: '50%',
              backgroundColor: '#FFFFFF',
              boxShadow: '0 12px 34px rgba(16, 185, 129, 0.28), 0 0 0 4px rgba(255, 255, 255, 0.96), 0 0 0 1px rgba(14, 165, 233, 0.2)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '10px',
              boxSizing: 'border-box'
            }}>
              <img src="/logo.png" alt="Logo" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
            </div>
          </div>
          <div style={{
            fontSize: '1.22rem',
            fontWeight: '900',
            color: '#0F2C59',
            textTransform: 'uppercase',
            letterSpacing: '0.8px',
            marginBottom: '0.35rem',
            textAlign: 'center'
          }}>
            KẾT NỐI CỔNG GIAO BAN THÀNH CÔNG
          </div>
          <div style={{
            fontSize: '0.9rem',
            fontWeight: '700',
            color: '#0284C7',
            display: 'flex',
            alignItems: 'center',
            gap: '0.45rem'
          }}>
            <FaHeartbeat style={{ color: '#10B981', animation: 'heartbeatPulse 0.85s ease-in-out infinite' }} />
            <span>Đang mở không gian làm việc chuyên môn...</span>
          </div>
        </div>
      )}

      {/* Floating CA Installer Button (top-left, Windows/Android/iOS, auto-hidden once CA is trusted) */}
      <CaInstallButton />

      {/* Floating Fullscreen F11 Quick Toggle */}
      <button
        className="auth-fullscreen-btn"
        onClick={toggleFullscreen}
        title={isFullscreen ? 'Thoát toàn màn hình (Esc / F11)' : 'Bật toàn màn hình (F11)'}
        style={{
          position: 'absolute',
          top: '1rem',
          right: '1.25rem',
          zIndex: 99,
          background: 'linear-gradient(180deg, rgba(255, 255, 255, 0.94) 0%, rgba(240, 249, 255, 0.92) 100%)',
          border: '1px solid rgba(186, 230, 253, 0.95)',
          color: '#0369A1',
          padding: '0.44rem 0.92rem',
          borderRadius: '999px',
          display: 'flex',
          alignItems: 'center',
          gap: '0.45rem',
          fontSize: '0.78rem',
          fontWeight: '800',
          cursor: 'pointer',
          boxShadow: '0 6px 18px rgba(15, 44, 89, 0.10)',
          transition: 'transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.2s ease, border-color 0.2s ease, background 0.2s ease'
        }}
      >
        {isFullscreen ? <FaCompress /> : <FaExpand />}
        <span>{isFullscreen ? 'Thu nhỏ' : 'Toàn màn hình (F11)'}</span>
      </button>

      {/* Peak Login Animations & Glass Polish Styles */}
      <style>{`
        .hide-scrollbar {
          scrollbar-width: none;
          -ms-overflow-style: none;
        }
        .hide-scrollbar::-webkit-scrollbar {
          display: none;
        }

        @keyframes loginBloomExpand {
          0% { opacity: 0; transform: translate3d(0, 12px, 0) scale(0.985); }
          100% { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
        }

        @keyframes loginItemRise {
          0% { opacity: 0; transform: translate3d(0, 14px, 0); }
          100% { opacity: 1; transform: translate3d(0, 0, 0); }
        }

        @keyframes portalCurtainExpand {
          0% { opacity: 0; transform: scale(0.975); }
          100% { opacity: 1; transform: scale(1); }
        }

        @keyframes portalRipplePulse {
          0% { transform: scale(0.86); opacity: 0.8; }
          100% { transform: scale(1.65); opacity: 0; }
        }

        @keyframes heartbeatPulse {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(1.22); }
        }

        @keyframes liveStatusBeacon {
          0%, 100% { transform: scale(1); box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.55); }
          65% { transform: scale(1.08); box-shadow: 0 0 0 6px rgba(16, 185, 129, 0); }
        }

        @keyframes loginShake {
          0%, 100% { transform: translateX(0); }
          15% { transform: translateX(-8px) rotate(-0.4deg); }
          30% { transform: translateX(7px) rotate(0.4deg); }
          45% { transform: translateX(-5px); }
          60% { transform: translateX(4px); }
          75% { transform: translateX(-2px); }
          90% { transform: translateX(1.5px); }
        }

        @keyframes haloSpinSlow {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }

        @keyframes haloSpinReverse {
          0% { transform: rotate(360deg); }
          100% { transform: rotate(0deg); }
        }

        @keyframes pulseLogoGlow {
          0%, 100% {
            box-shadow: 0 10px 28px rgba(2, 132, 199, 0.22), 0 0 0 4px rgba(255, 255, 255, 0.96), 0 0 0 1px rgba(14, 165, 233, 0.22);
          }
          50% {
            box-shadow: 0 14px 36px rgba(13, 148, 136, 0.32), 0 0 0 5px rgba(255, 255, 255, 0.98), 0 0 0 8px rgba(56, 189, 248, 0.16);
          }
        }

        @keyframes brandTitleSheen {
          0%, 100% { background-position: 0% 50%; }
          50% { background-position: 100% 50%; }
        }

        @keyframes ctaGlossSweep {
          0% { transform: translateX(-140%) skewX(-24deg); opacity: 0; }
          14% { opacity: 0.45; }
          36% { transform: translateX(260%) skewX(-24deg); opacity: 0; }
          100% { transform: translateX(260%) skewX(-24deg); opacity: 0; }
        }

        @keyframes errorSlideDown {
          0% { opacity: 0; transform: translateY(-8px) scale(0.98); }
          100% { opacity: 1; transform: translateY(0) scale(1); }
        }

        @keyframes successCardMorph {
          0% { opacity: 0; transform: scale(0.95); }
          60% { transform: scale(1.015); }
          100% { opacity: 1; transform: scale(1); }
        }

        @keyframes successCheckBounce {
          0% { transform: scale(0) rotate(-40deg); opacity: 0; }
          62% { transform: scale(1.16) rotate(5deg); opacity: 1; }
          100% { transform: scale(1) rotate(0deg); opacity: 1; }
        }

        @keyframes successRingPulse {
          0% { transform: scale(0.85); opacity: 0.8; }
          100% { transform: scale(1.55); opacity: 0; }
        }

        @keyframes versionCardGlow {
          0%, 100% {
            box-shadow: 0 0 12px rgba(2, 132, 199, 0.28), 0 4px 12px rgba(2, 132, 199, 0.14);
            border-color: #38BDF8;
          }
          50% {
            box-shadow: 0 0 22px rgba(14, 165, 233, 0.55), 0 4px 16px rgba(56, 189, 248, 0.30);
            border-color: #0284C7;
          }
        }

        @keyframes sparkleBounce {
          0%, 100% { transform: translateY(0) scale(1); }
          50% { transform: translateY(-2px) scale(1.08); }
        }

        @keyframes successProgressLine {
          0% { width: 0%; }
          100% { width: 100%; }
        }

        .auth-fullscreen-btn:hover {
          background: #FFFFFF !important;
          border-color: #38BDF8 !important;
          transform: translateY(-1px) scale(1.03);
          box-shadow: 0 10px 24px rgba(2, 132, 199, 0.16), inset 0 1px 0 #FFFFFF !important;
        }
        .auth-fullscreen-btn:active {
          transform: scale(0.98);
        }

        .login-logo-circle {
          transition: transform 0.28s cubic-bezier(0.16, 1, 0.3, 1);
        }
        .login-logo-circle:hover {
          transform: scale(1.06);
        }

        .login-brand-gradient {
          background-image: linear-gradient(115deg, #075985 0%, #0369A1 30%, #0F766E 62%, #047857 86%, #0369A1 100%);
          background-size: 200% auto;
          -webkit-background-clip: text;
          background-clip: text;
          -webkit-text-fill-color: transparent;
          color: transparent;
          animation: brandTitleSheen 10s ease-in-out infinite;
        }
        :root[data-effects-mode="reduced"] .login-brand-gradient,
        :root[data-effects-mode="off"] .login-brand-gradient {
          animation: none !important;
        }

        .login-hero-stagger-1 { animation: loginItemRise 0.42s cubic-bezier(0.22, 1, 0.36, 1) 0.03s backwards; }
        .login-hero-stagger-2 { animation: loginItemRise 0.44s cubic-bezier(0.22, 1, 0.36, 1) 0.08s backwards; }
        .login-hero-stagger-3 { animation: loginItemRise 0.44s cubic-bezier(0.22, 1, 0.36, 1) 0.13s backwards; }
        .login-hero-stagger-4 { animation: loginItemRise 0.44s cubic-bezier(0.22, 1, 0.36, 1) 0.18s backwards; }
        .login-hero-stagger-5 { animation: loginItemRise 0.44s cubic-bezier(0.22, 1, 0.36, 1) 0.23s backwards; }
        .login-card-rise { animation: loginItemRise 0.46s cubic-bezier(0.22, 1, 0.36, 1) 0.06s backwards; }
        :root[data-effects-mode="reduced"] .login-hero-stagger-1,
        :root[data-effects-mode="reduced"] .login-hero-stagger-2,
        :root[data-effects-mode="reduced"] .login-hero-stagger-3,
        :root[data-effects-mode="reduced"] .login-hero-stagger-4,
        :root[data-effects-mode="reduced"] .login-hero-stagger-5,
        :root[data-effects-mode="reduced"] .login-card-rise {
          animation: none !important;
        }

        .feature-pill-hover {
          position: relative;
          overflow: hidden;
          transition: transform 0.26s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.26s ease, border-color 0.26s ease, background-color 0.26s ease;
        }
        .feature-pill-hover::before {
          content: '';
          position: absolute;
          left: 0;
          top: 16%;
          bottom: 16%;
          width: 3px;
          border-radius: 0 3px 3px 0;
          background: var(--pill-accent, linear-gradient(180deg, #0284C7, #10B981));
          opacity: 0;
          transform: scaleY(0.4);
          transition: opacity 0.24s ease, transform 0.24s cubic-bezier(0.16, 1, 0.3, 1);
        }
        .feature-pill-hover:hover {
          transform: translateY(-2px) translateX(3px);
          border-color: rgba(125, 211, 252, 0.85) !important;
          box-shadow: 0 12px 28px -6px rgba(15, 44, 89, 0.12), 0 2px 8px rgba(2, 132, 199, 0.08), inset 0 1px 0 rgba(255, 255, 255, 1) !important;
          background: rgba(255, 255, 255, 0.96) !important;
        }
        .feature-pill-hover:hover::before {
          opacity: 1;
          transform: scaleY(1);
        }
        .feature-pill-hover:hover .feature-pill-icon {
          transform: scale(1.08) translateY(-1px);
        }
        .feature-pill-icon {
          transition: transform 0.24s cubic-bezier(0.16, 1, 0.3, 1);
        }

        .login-input-wrap {
          position: relative;
        }
        .login-input-wrap .login-input-icon {
          transition: color 0.2s ease, transform 0.22s cubic-bezier(0.16, 1, 0.3, 1);
        }
        .login-input-wrap:focus-within .login-input-icon {
          color: #0284C7 !important;
          transform: translateY(-50%) scale(1.08);
        }
        .login-input-field:hover {
          border-color: #93C5FD !important;
          background-color: #FFFFFF !important;
        }
        .login-input-field:focus {
          border-color: #0284C7 !important;
          background-color: #FFFFFF !important;
          box-shadow: 0 0 0 4px rgba(14, 165, 233, 0.15), 0 2px 8px rgba(15, 44, 89, 0.05) !important;
        }

        .login-eye-btn {
          transition: color 0.18s ease, background-color 0.18s ease;
        }
        .login-eye-btn:hover {
          color: #0284C7 !important;
          background-color: rgba(224, 242, 254, 0.7) !important;
        }

        .login-text-link {
          transition: color 0.18s ease, opacity 0.18s ease;
        }
        .login-text-link:hover {
          color: #0369A1 !important;
          text-decoration: underline !important;
        }

        .auth-submit-btn {
          position: relative;
          overflow: hidden;
          transition: transform 0.22s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.22s ease, filter 0.22s ease !important;
        }
        .auth-submit-btn::after {
          content: '';
          position: absolute;
          inset: 0;
          width: 45%;
          background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.34), transparent);
          animation: ctaGlossSweep 5.2s ease-in-out infinite;
          pointer-events: none;
        }
        :root[data-effects-mode="reduced"] .auth-submit-btn::after,
        :root[data-effects-mode="off"] .auth-submit-btn::after {
          display: none !important;
        }
        .auth-submit-btn:hover:not(:disabled) {
          transform: translateY(-2px);
          box-shadow: 0 12px 28px -4px rgba(2, 132, 199, 0.44), 0 4px 12px rgba(16, 185, 129, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.45) !important;
          filter: brightness(1.03);
        }
        .auth-submit-btn:active:not(:disabled) {
          transform: translateY(0) scale(0.985);
        }
        .auth-submit-btn .cta-arrow {
          transition: transform 0.22s cubic-bezier(0.16, 1, 0.3, 1);
        }
        .auth-submit-btn:hover:not(:disabled) .cta-arrow {
          transform: translateX(4px);
        }

        .sys-info-chip {
          position: relative;
          overflow: hidden;
          transition: transform 0.22s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.22s ease, border-color 0.22s ease;
        }
        .sys-info-chip:hover {
          transform: translateY(-2.5px);
        }

        @media (prefers-reduced-motion: reduce) {
          .login-brand-gradient,
          .auth-submit-btn::after,
          .login-hero-stagger-1,
          .login-hero-stagger-2,
          .login-hero-stagger-3,
          .login-hero-stagger-4,
          .login-hero-stagger-5,
          .login-card-rise {
            animation: none !important;
          }
        }
      `}</style>

      {/* Synchronized Daytime Hospital Garden & Emerald Medical Healing Background */}
      <MedicalAuthBackground />

      {/* Main Two-Column Content Grid */}
      <main className="login-main-grid auth-main-grid" style={{
        flex: 1,
        maxWidth: '1240px',
        margin: '0 auto',
        padding: '0.4rem 2rem',
        width: '100%',
        display: 'grid',
        gridTemplateColumns: '1.12fr 1fr',
        gap: '3.2rem',
        alignItems: 'center',
        position: 'relative',
        zIndex: 10,
        boxSizing: 'border-box',
        minHeight: 0,
        animation: 'loginBloomExpand 0.38s cubic-bezier(0.22, 1, 0.36, 1) backwards'
      }}>

        {/* ================= LEFT COLUMN: BRAND HERO & FROSTED GLASS FEATURE PILLS ================= */}
        <section className="login-brand-col auth-brand-col" style={{ display: 'flex', flexDirection: 'column', gap: '0.72rem', maxWidth: '520px' }}>
          
          {/* Logo with Precision Crystal Orbit Rings & Replay Intro Trigger */}
          <div className="auth-logo-wrap login-hero-stagger-1" style={{ position: 'relative', width: '86px', height: '86px', marginBottom: '0.15rem' }}>
            <div style={{
              position: 'absolute',
              inset: '-9px',
              borderRadius: '50%',
              border: '1.5px dashed rgba(2, 132, 199, 0.38)',
              animation: isFullEffects ? 'haloSpinSlow 20s linear infinite' : 'none',
              pointerEvents: 'none'
            }} />

            <div style={{
              position: 'absolute',
              inset: '-4px',
              borderRadius: '50%',
              background: 'conic-gradient(from 0deg, rgba(14, 165, 233, 0.55), rgba(16, 185, 129, 0.45), transparent 55%, rgba(14, 165, 233, 0.55))',
              WebkitMask: 'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 1px))',
              mask: 'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 1px))',
              animation: isFullEffects ? 'haloSpinReverse 10s linear infinite' : 'none',
              pointerEvents: 'none'
            }} />

            <div 
              className="login-logo-circle"
              onClick={() => setShowIntro(true)}
              title="Xem lại hiệu ứng giới thiệu Cổng Thông Tin"
              style={{
                width: '100%',
                height: '100%',
                borderRadius: '50%',
                background: 'linear-gradient(160deg, #FFFFFF 0%, #F8FAFC 100%)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '10px',
                cursor: 'pointer',
                animation: isFullEffects ? 'pulseLogoGlow 4s ease-in-out infinite' : 'none',
                boxShadow: '0 10px 26px rgba(15, 44, 89, 0.18), 0 0 0 4px rgba(255, 255, 255, 0.96)',
                boxSizing: 'border-box',
                position: 'relative',
                zIndex: 2
              }}
            >
              <img 
                src="/logo.png" 
                alt="Logo TTYT Bình Long" 
                style={{ width: '100%', height: '100%', objectFit: 'contain' }}
              />
            </div>
          </div>

          {/* Titles & Headings */}
          <div className="login-hero-stagger-2">
            {/* Agency Badge with Live Indicator */}
            <div 
              className="login-agency-badge"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.5rem',
                background: 'linear-gradient(180deg, rgba(255, 255, 255, 0.96) 0%, rgba(239, 246, 255, 0.94) 100%)',
                border: '1px solid rgba(147, 197, 253, 0.85)',
                color: '#1E40AF',
                padding: '0.28rem 0.9rem',
                borderRadius: '999px',
                fontSize: '0.74rem',
                fontWeight: '900',
                letterSpacing: '0.85px',
                textTransform: 'uppercase',
                marginBottom: '0.55rem',
                boxShadow: '0 4px 12px rgba(29, 78, 216, 0.09)'
              }}
            >
              <span style={{
                width: '7px',
                height: '7px',
                borderRadius: '50%',
                backgroundColor: '#10B981',
                boxShadow: '0 0 0 3px rgba(16, 185, 129, 0.22)',
                animation: isFullEffects ? 'liveStatusBeacon 2.4s ease-out infinite' : 'none',
                flexShrink: 0
              }} />
              <FaHospital style={{ color: '#0284C7', fontSize: '0.82rem' }} />
              <span>SỞ Y TẾ THÀNH PHỐ ĐỒNG NAI</span>
            </div>

            {/* Main Hospital Name */}
            <h1 
              className="login-hospital-title"
              style={{
                fontSize: '2.1rem',
                fontWeight: '900',
                color: '#0C234B',
                margin: '0 0 0.06rem 0',
                lineHeight: '1.12',
                textTransform: 'uppercase',
                letterSpacing: '0.8px',
                textShadow: '0 1px 8px rgba(226, 236, 247, 0.75)'
              }}
            >
              TRUNG TÂM Y TẾ
            </h1>

            <h2 
              className="auth-hospital-sub login-brand-gradient"
              style={{
                fontSize: '2.32rem',
                fontWeight: '900',
                textTransform: 'uppercase',
                letterSpacing: '1.1px',
                lineHeight: '1.12',
                margin: '0 0 0.45rem 0',
                display: 'inline-block'
              }}
            >
              KHU VỰC BÌNH LONG
            </h2>

            <div 
              className="auth-system-subtitle"
              style={{
                fontSize: '0.99rem',
                fontWeight: '800',
                color: '#133166',
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                marginBottom: '0.35rem',
                textShadow: '0 1px 6px rgba(226, 236, 247, 0.7)'
              }}
            >
              <span style={{
                width: '24px',
                height: '24px',
                borderRadius: '8px',
                background: 'linear-gradient(135deg, #DBEAFE 0%, #D1FAE5 100%)',
                border: '1px solid rgba(56, 189, 248, 0.45)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}>
                <FaHeartbeat style={{ color: '#0369A1', fontSize: '0.88rem' }} />
              </span>
              <span>Hệ Thống Báo Cáo Giao Ban Chuyên Môn Trực Tuyến</span>
            </div>

            <p 
              className="login-desc-text"
              style={{
                fontSize: '0.84rem',
                color: '#1E293B',
                fontWeight: '500',
                lineHeight: '1.52',
                margin: 0,
                maxWidth: '460px',
                textShadow: '0 1px 6px rgba(226, 236, 247, 0.65)'
              }}
            >
              Nền tảng quản lý báo cáo giao ban y khoa trực tuyến — Nơi niềm tin, y đức và trách nhiệm cứu chữa người bệnh hội tụ.
            </p>
          </div>

          {/* 3 Precision Frosted Glass Feature Cards */}
          <div className="login-feature-pills" style={{ display: 'flex', flexDirection: 'column', gap: '0.58rem', marginTop: '0.2rem', maxWidth: '452px' }}>
            
            {/* Feature 1 */}
            <div className="feature-pill-hover auth-glass-surface login-hero-stagger-3" style={{
              '--pill-accent': 'linear-gradient(180deg, #2563EB, #0EA5E9)',
              display: 'flex',
              alignItems: 'center',
              gap: '0.9rem',
              background: 'linear-gradient(135deg, rgba(255, 255, 255, 0.92) 0%, rgba(246, 250, 255, 0.86) 100%)',
              backdropFilter: isFullEffects ? 'blur(16px)' : 'none',
              WebkitBackdropFilter: isFullEffects ? 'blur(16px)' : 'none',
              padding: '0.62rem 1rem',
              borderRadius: '15px',
              border: '1px solid rgba(255, 255, 255, 0.96)',
              boxShadow: '0 6px 18px -4px rgba(15, 44, 89, 0.10)'
            }}>
              <div className="feature-pill-icon" style={{
                width: '38px',
                height: '38px',
                borderRadius: '11px',
                background: 'linear-gradient(135deg, #EFF6FF 0%, #DBEAFE 100%)',
                border: '1px solid #BFDBFE',
                color: '#1D4ED8',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                fontSize: '0.98rem',
                boxShadow: '0 4px 10px rgba(37, 99, 235, 0.12)'
              }}>
                <FaShieldAlt />
              </div>
              <div>
                <div style={{ fontWeight: '800', color: '#0F2C59', fontSize: '0.86rem', letterSpacing: '0.1px' }}>Bảo Mật & Chuẩn Hóa Y Tế</div>
                <div style={{ color: '#475569', fontSize: '0.74rem', marginTop: '1px' }}>Mã hóa dữ liệu phân quyền khoa phòng theo tiêu chuẩn ngành</div>
              </div>
            </div>

            {/* Feature 2 */}
            <div className="feature-pill-hover auth-glass-surface login-hero-stagger-4" style={{
              '--pill-accent': 'linear-gradient(180deg, #059669, #10B981)',
              display: 'flex',
              alignItems: 'center',
              gap: '0.9rem',
              background: 'linear-gradient(135deg, rgba(255, 255, 255, 0.92) 0%, rgba(244, 252, 248, 0.86) 100%)',
              backdropFilter: isFullEffects ? 'blur(16px)' : 'none',
              WebkitBackdropFilter: isFullEffects ? 'blur(16px)' : 'none',
              padding: '0.62rem 1rem',
              borderRadius: '15px',
              border: '1px solid rgba(255, 255, 255, 0.96)',
              boxShadow: '0 6px 18px -4px rgba(15, 44, 89, 0.10)'
            }}>
              <div className="feature-pill-icon" style={{
                width: '38px',
                height: '38px',
                borderRadius: '11px',
                background: 'linear-gradient(135deg, #ECFDF5 0%, #D1FAE5 100%)',
                border: '1px solid #A7F3D0',
                color: '#047857',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                fontSize: '0.98rem',
                boxShadow: '0 4px 10px rgba(5, 150, 105, 0.12)'
              }}>
                <FaClock />
              </div>
              <div>
                <div style={{ fontWeight: '800', color: '#0F2C59', fontSize: '0.86rem', letterSpacing: '0.1px' }}>Giao Ban Thời Gian Thực</div>
                <div style={{ color: '#475569', fontSize: '0.74rem', marginTop: '1px' }}>Tổng hợp chỉ số toàn viện tức thì chỉ với một thao tác</div>
              </div>
            </div>

            {/* Feature 3 */}
            <div className="feature-pill-hover auth-glass-surface login-hero-stagger-5" style={{
              '--pill-accent': 'linear-gradient(180deg, #7C3AED, #6366F1)',
              display: 'flex',
              alignItems: 'center',
              gap: '0.9rem',
              background: 'linear-gradient(135deg, rgba(255, 255, 255, 0.92) 0%, rgba(249, 246, 255, 0.86) 100%)',
              backdropFilter: isFullEffects ? 'blur(16px)' : 'none',
              WebkitBackdropFilter: isFullEffects ? 'blur(16px)' : 'none',
              padding: '0.62rem 1rem',
              borderRadius: '15px',
              border: '1px solid rgba(255, 255, 255, 0.96)',
              boxShadow: '0 6px 18px -4px rgba(15, 44, 89, 0.10)'
            }}>
              <div className="feature-pill-icon" style={{
                width: '38px',
                height: '38px',
                borderRadius: '11px',
                background: 'linear-gradient(135deg, #F5F3FF 0%, #EDE9FE 100%)',
                border: '1px solid #DDD6FE',
                color: '#6D28D9',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                fontSize: '0.98rem',
                boxShadow: '0 4px 10px rgba(124, 58, 237, 0.12)'
              }}>
                <FaChartBar />
              </div>
              <div>
                <div style={{ fontWeight: '800', color: '#0F2C59', fontSize: '0.86rem', letterSpacing: '0.1px' }}>Trình Chiếu & Xuất Báo Cáo</div>
                <div style={{ color: '#475569', fontSize: '0.74rem', marginTop: '1px' }}>Chế độ Slide toàn màn hình và xuất PDF văn bản lưu trữ</div>
              </div>
            </div>

          </div>
        </section>

        {/* ================= RIGHT COLUMN: CALM ALABASTER GLASS LOGIN CARD ================= */}
        <section className="login-card-container login-card-rise" style={{ display: 'flex', justifyContent: 'center', width: '100%' }}>
          <div 
            className="login-card-inner auth-glass-surface"
            style={{
              width: '100%',
              maxWidth: '478px',
              background: 'linear-gradient(168deg, rgba(248, 250, 253, 0.94) 0%, rgba(243, 248, 253, 0.91) 58%, rgba(242, 249, 247, 0.93) 100%)',
              backdropFilter: isFullEffects ? 'blur(22px) saturate(1.12)' : 'none',
              WebkitBackdropFilter: isFullEffects ? 'blur(22px) saturate(1.12)' : 'none',
              borderRadius: '26px',
              padding: '1.65rem 1.9rem 1.5rem',
              position: 'relative',
              overflow: 'hidden',
              boxShadow: isSuccess
                ? '0 22px 54px -10px rgba(16, 185, 129, 0.28), 0 0 0 2px #34D399'
                : error 
                ? '0 22px 50px -10px rgba(239, 68, 68, 0.22), 0 0 0 2px #F87171'
                : '0 24px 58px -14px rgba(15, 44, 89, 0.24), 0 8px 22px -8px rgba(15, 44, 89, 0.12), inset 0 1px 0 rgba(255, 255, 255, 0.85)',
              border: isSuccess ? '1.5px solid #10B981' : error ? '1.5px solid #EF4444' : '1px solid rgba(148, 163, 184, 0.35)',
              boxSizing: 'border-box',
              animation: isShaking ? 'loginShake 0.6s cubic-bezier(0.36, 0.07, 0.19, 0.97) both' : 'none',
              transition: 'box-shadow 0.3s ease, border-color 0.3s ease'
            }}
          >
            {/* Integrated Top Medical Spectrum Accent Bar */}
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                height: '3.5px',
                background: isSuccess
                  ? 'linear-gradient(90deg, #10B981 0%, #34D399 50%, #0EA5E9 100%)'
                  : error
                  ? 'linear-gradient(90deg, #EF4444 0%, #F97316 100%)'
                  : 'linear-gradient(90deg, #0369A1 0%, #0EA5E9 42%, #10B981 100%)'
              }}
            />

            {/* Soft Top-Right Corner Inner Glass Ambient Glow */}
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                top: '-64px',
                right: '-64px',
                width: '190px',
                height: '190px',
                borderRadius: '50%',
                background: 'radial-gradient(circle, rgba(14, 165, 233, 0.09) 0%, rgba(16, 185, 129, 0.05) 45%, transparent 72%)',
                pointerEvents: 'none'
              }}
            />

            <div style={{ position: 'relative', zIndex: 1 }}>
            {isSuccess ? (
              /* ================= SUCCESS TRANSFORMATION VIEW ================= */
              <div style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                textAlign: 'center',
                padding: '1.25rem 0.5rem',
                animation: 'successCardMorph 0.5s cubic-bezier(0.16, 1, 0.3, 1) both'
              }}>
                <div style={{ position: 'relative', width: '82px', height: '82px', marginBottom: '1rem', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <div style={{
                    position: 'absolute',
                    inset: '-12px',
                    borderRadius: '50%',
                    background: 'radial-gradient(circle, rgba(16, 185, 129, 0.42) 0%, transparent 70%)',
                    animation: 'successRingPulse 1.6s ease-out infinite'
                  }} />
                  <div style={{
                    width: '72px',
                    height: '72px',
                    borderRadius: '50%',
                    background: 'linear-gradient(135deg, #ECFDF5 0%, #D1FAE5 100%)',
                    border: '2px solid #A7F3D0',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: '0 8px 26px rgba(16, 185, 129, 0.32)',
                    animation: 'successCheckBounce 0.6s cubic-bezier(0.175, 0.885, 0.32, 1.275) both'
                  }}>
                    <FaCheckCircle style={{ fontSize: '2.45rem', color: '#10B981' }} />
                  </div>
                </div>

                <h3 style={{
                  fontSize: '1.4rem',
                  fontWeight: '900',
                  color: '#065F46',
                  margin: '0 0 0.35rem 0',
                  textTransform: 'uppercase',
                  letterSpacing: '0.6px'
                }}>
                  Xác Thực Thành Công!
                </h3>

                <p style={{
                  fontSize: '0.92rem',
                  color: '#1E293B',
                  fontWeight: '700',
                  margin: '0 0 0.45rem 0'
                }}>
                  Chào mừng: <strong style={{ color: '#0284C7' }}>{successUser?.full_name || successUser?.fullName || successUser?.username}</strong>
                </p>

                <div style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                  backgroundColor: '#F0FDF4',
                  border: '1px solid #BBF7D0',
                  padding: '0.32rem 0.95rem',
                  borderRadius: '999px',
                  fontSize: '0.8rem',
                  fontWeight: '800',
                  color: '#15803D',
                  marginBottom: '1.2rem'
                }}>
                  <FaShieldAlt />
                  <span>{successUser?.role === 'admin' ? 'Quyền Quản Trị Hệ Thống' : `Khoa: ${successUser?.departmentName || successUser?.departmentCode || 'Chuyên Môn'}`}</span>
                </div>

                <div style={{
                  width: '100%',
                  height: '5px',
                  backgroundColor: '#E2E8F0',
                  borderRadius: '999px',
                  overflow: 'hidden',
                  position: 'relative'
                }}>
                  <div style={{
                    height: '100%',
                    background: 'linear-gradient(90deg, #10B981 0%, #0284C7 100%)',
                    borderRadius: '999px',
                    boxShadow: '0 0 10px rgba(16, 185, 129, 0.7)',
                    animation: 'successProgressLine 0.9s cubic-bezier(0.4, 0, 0.2, 1) both'
                  }} />
                </div>
                <span style={{ fontSize: '0.76rem', color: '#64748B', marginTop: '0.55rem', fontWeight: '600' }}>
                  Đang mở cổng báo cáo giao ban chuyên môn...
                </span>
              </div>
            ) : (
              <>
                {/* Sculpted Top Shield Medallion */}
                <div 
                  className="login-shield-badge"
                  style={{
                    width: '54px',
                    height: '54px',
                    borderRadius: '16px',
                    background: error
                      ? 'linear-gradient(145deg, #FEF2F2 0%, #FEE2E2 100%)'
                      : 'linear-gradient(145deg, #EFF6FF 0%, #E0F2FE 55%, #ECFDF5 100%)',
                    border: error ? '1.5px solid #FECACA' : '1.5px solid rgba(186, 230, 253, 0.95)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    margin: '0 auto 0.7rem auto',
                    boxShadow: error
                      ? '0 8px 20px rgba(239, 68, 68, 0.16), inset 0 1px 0 rgba(255,255,255,0.9)'
                      : '0 10px 24px -6px rgba(2, 132, 199, 0.22), 0 0 0 4px rgba(224, 242, 254, 0.45), inset 0 1px 0 rgba(255,255,255,0.95)',
                    transition: 'all 0.3s ease'
                  }}
                >
                  <FaShieldAlt style={{ fontSize: '1.52rem', color: error ? '#DC2626' : '#0284C7', filter: 'drop-shadow(0 2px 4px rgba(2, 132, 199, 0.2))' }} />
                </div>

                {/* Heading */}
                <h3 
                  className="login-card-title"
                  style={{
                    fontSize: '1.42rem',
                    fontWeight: '900',
                    color: '#0C234B',
                    margin: '0 0 0.2rem 0',
                    textAlign: 'center',
                    letterSpacing: '0.5px',
                    whiteSpace: 'nowrap'
                  }}
                >
                  CHÀO MỪNG TRỞ LẠI!
                </h3>

                <p 
                  className="login-card-subtitle"
                  style={{
                    fontSize: '0.8rem',
                    color: '#64748B',
                    fontWeight: '500',
                    margin: '0 0 1rem 0',
                    textAlign: 'center'
                  }}
                >
                  Cổng Đăng Nhập Quản Trị & Báo Cáo Giao Ban Trực Tuyến
                </p>

                {/* Error Alert */}
                {error && (
                  <div style={{
                    background: 'linear-gradient(135deg, #FEF2F2 0%, #FFF5F5 100%)',
                    border: '1.5px solid #FCA5A5',
                    borderRadius: '12px',
                    padding: '0.68rem 0.9rem',
                    color: '#991B1B',
                    fontSize: '0.82rem',
                    marginBottom: '0.95rem',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '0.6rem',
                    lineHeight: '1.38',
                    boxShadow: '0 6px 16px rgba(239, 68, 68, 0.10)',
                    animation: 'errorSlideDown 0.32s cubic-bezier(0.16, 1, 0.3, 1) both'
                  }}>
                    <div style={{ color: '#DC2626', fontSize: '1.05rem', marginTop: '1px', flexShrink: 0 }}>
                      <FaExclamationTriangle />
                    </div>
                    <div>
                      <div style={{ fontWeight: '800', color: '#991B1B', marginBottom: '1px', fontSize: '0.82rem' }}>
                        Đăng Nhập Không Thành Công
                      </div>
                      <div style={{ color: '#B91C1C', fontWeight: '600' }}>
                        {typeof error === 'string' ? error : (error?.message || 'Lỗi đăng nhập')}
                      </div>
                    </div>
                  </div>
                )}

                {/* Login Form */}
                <form method="post" onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.82rem' }}>
                  
                  {/* Field 1: Username */}
                  <div>
                    <label htmlFor="login-username" style={{
                      fontSize: '0.78rem',
                      fontWeight: '800',
                      color: '#1E3A5F',
                      display: 'block',
                      marginBottom: '0.32rem',
                      letterSpacing: '0.15px'
                    }}>
                      Tên đăng nhập khoa phòng / Quản trị
                    </label>
                    <div className="login-input-wrap">
                      <FaUser className="login-input-icon" style={{
                        position: 'absolute',
                        top: '50%',
                        left: '0.98rem',
                        transform: 'translateY(-50%)',
                        color: error ? '#EF4444' : '#0284C7',
                        fontSize: '0.88rem',
                        pointerEvents: 'none'
                      }} />
                      <input
                        className="login-input-field"
                        type="text"
                        id="login-username"
                        name="username"
                        autoComplete="username"
                        autoCapitalize="none"
                        spellCheck={false}
                        placeholder="VD: Khnv hoặc noi.bvbl..."
                        defaultValue={rememberedUsername}
                        ref={usernameInput}
                        onChange={() => {
                          credentialRequest.current?.abort();
                          setPasswordHint('');
                          if (error) setError('');
                        }}
                        style={{
                          width: '100%',
                          padding: '0.7rem 0.9rem 0.7rem 2.65rem',
                          border: error ? '1.5px solid #F87171' : '1.5px solid #D5E2F0',
                          borderRadius: '12px',
                          fontSize: '0.89rem',
                          outline: 'none',
                          backgroundColor: 'rgba(248, 251, 255, 0.92)',
                          color: '#0F2C59',
                          fontWeight: '600',
                          boxSizing: 'border-box',
                          boxShadow: 'inset 0 1px 2px rgba(15, 44, 89, 0.04)',
                          transition: 'all 0.2s ease'
                        }}
                      />
                    </div>
                  </div>

                  {/* Field 2: Password */}
                  <div>
                    <label htmlFor="current-password" style={{
                      fontSize: '0.78rem',
                      fontWeight: '800',
                      color: '#1E3A5F',
                      display: 'block',
                      marginBottom: '0.32rem',
                      letterSpacing: '0.15px'
                    }}>
                      Mật khẩu
                    </label>
                    <div className="login-input-wrap">
                      <FaLock className="login-input-icon" style={{
                        position: 'absolute',
                        top: '50%',
                        left: '0.98rem',
                        transform: 'translateY(-50%)',
                        color: error ? '#EF4444' : '#0284C7',
                        fontSize: '0.88rem',
                        pointerEvents: 'none'
                      }} />
                      <input
                        className="login-input-field"
                        type={showPassword ? 'text' : 'password'}
                        id="current-password"
                        name="password"
                        autoComplete="current-password"
                        ref={passwordInput}
                        placeholder="••••••••"
                        aria-describedby={passwordHint ? 'login-password-hint' : undefined}
                        onChange={() => {
                          credentialRequest.current?.abort();
                          setPasswordHint('');
                          if (error) setError('');
                        }}
                        style={{
                          width: '100%',
                          padding: '0.7rem 2.75rem 0.7rem 2.65rem',
                          border: error ? '1.5px solid #F87171' : '1.5px solid #D5E2F0',
                          borderRadius: '12px',
                          fontSize: '0.89rem',
                          outline: 'none',
                          backgroundColor: 'rgba(248, 251, 255, 0.92)',
                          color: '#0F2C59',
                          fontWeight: '600',
                          boxSizing: 'border-box',
                          boxShadow: 'inset 0 1px 2px rgba(15, 44, 89, 0.04)',
                          transition: 'all 0.2s ease'
                        }}
                      />
                      <button
                        type="button"
                        className="login-eye-btn"
                        onClick={() => setShowPassword(!showPassword)}
                        style={{
                          position: 'absolute',
                          top: '50%',
                          right: '0.55rem',
                          transform: 'translateY(-50%)',
                          background: 'transparent',
                          border: 'none',
                          borderRadius: '8px',
                          color: '#64748B',
                          cursor: 'pointer',
                          fontSize: '0.92rem',
                          padding: '6px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center'
                        }}
                        title={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      >
                        {showPassword ? <FaEyeSlash /> : <FaEye />}
                      </button>
                    </div>
                    {passwordHint && <p id="login-password-hint" role="status" style={{ margin: '0.4rem 0 0', color: '#475569', fontSize: '0.78rem' }}>{passwordHint}</p>}
                  </div>

                  {/* Options Row: Remember Me & Forgot Password */}
                  <div className="login-options-row" style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '0.45rem 0.75rem',
                    fontSize: '0.79rem',
                    marginTop: '0.05rem'
                  }}>
                    <label style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.45rem',
                      color: '#475569',
                      cursor: 'pointer',
                      fontWeight: '700',
                      marginBottom: 0
                    }}>
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => {
                          setRememberMe(e.target.checked);
                          if (!e.target.checked) {
                            credentialRequest.current?.abort();
                            setRememberedUsername('');
                          }
                        }}
                        style={{
                          width: '15px',
                          height: '15px',
                          accentColor: '#0284C7',
                          cursor: 'pointer'
                        }}
                      />
                      Ghi nhớ trên trình duyệt này
                    </label>

                    <button
                      type="button"
                      className="login-text-link"
                      onClick={() => openForgotPassword()}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: '#0284C7',
                        fontWeight: '800',
                        fontSize: '0.79rem',
                        cursor: 'pointer',
                        padding: 0
                      }}
                    >
                      Quên mật khẩu?
                    </button>
                  </div>

                  {/* Submit Button with Glossy Light Sweep */}
                  <button
                    className="auth-submit-btn"
                    type="submit"
                    disabled={isSubmitting}
                    style={{
                      width: '100%',
                      padding: '0.82rem 1rem',
                      background: 'linear-gradient(135deg, #0369A1 0%, #0284C7 34%, #0D9488 76%, #10B981 100%)',
                      color: '#FFFFFF',
                      border: 'none',
                      borderRadius: '12px',
                      fontWeight: '900',
                      fontSize: '0.96rem',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.58rem',
                      cursor: isSubmitting ? 'not-allowed' : 'pointer',
                      boxShadow: '0 8px 24px -4px rgba(2, 132, 199, 0.38), inset 0 1px 0 rgba(255, 255, 255, 0.35)',
                      marginTop: '0.28rem',
                      letterSpacing: '0.45px',
                      textShadow: '0 1px 2px rgba(15, 44, 89, 0.18)'
                    }}
                  >
                    {isSubmitting ? (
                      <>
                        <FaSpinner className="spinner" /> Đang xác thực...
                      </>
                    ) : (
                      <>
                        <FaSignInAlt /> <span>ĐĂNG NHẬP HỆ THỐNG</span> <FaArrowRight className="cta-arrow" />
                      </>
                    )}
                  </button>

                  {/* Register Link */}
                  <div style={{ marginTop: '0.45rem', textAlign: 'center', fontSize: '0.8rem', color: '#64748B', fontWeight: '500' }}>
                    Chưa có tài khoản nhân viên?{' '}
                    <Link to="/register" className="login-text-link" style={{ color: '#0284C7', fontWeight: '800', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.22rem' }}>
                      Đăng ký ngay <FaArrowRight style={{ fontSize: '0.7rem' }} />
                    </Link>
                  </div>

                </form>
              </>
            )}

            {/* Refined Hairline Divider */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              margin: '1.05rem 0 0.78rem 0',
              color: '#64748B',
              fontSize: '0.7rem',
              fontWeight: '900',
              textTransform: 'uppercase',
              letterSpacing: '0.9px'
            }}>
              <div style={{ flex: 1, height: '1px', background: 'linear-gradient(90deg, transparent, #CBD5E1)' }} />
              <div style={{
                padding: '0.22rem 0.85rem',
                background: 'linear-gradient(180deg, #FFFFFF 0%, #F1F5F9 100%)',
                borderRadius: '999px',
                border: '1px solid #E2E8F0',
                color: '#0F2C59',
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem',
                boxShadow: '0 2px 6px rgba(15, 44, 89, 0.05)'
              }}>
                <FaShieldAlt style={{ color: '#0284C7', fontSize: '0.74rem' }} />
                <span>THÔNG TIN HỆ THỐNG</span>
              </div>
              <div style={{ flex: 1, height: '1px', background: 'linear-gradient(90deg, #CBD5E1, transparent)' }} />
            </div>

            {/* 4 Unified Precision System Info Chips */}
            <div className="login-system-badges" style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
              gap: '0.48rem'
            }}>
              {/* Badge 1: Version (Dynamic: Glowing when Major, Elegant Crisp when Patch) */}
              <div 
                className="sys-info-chip"
                onClick={() => setShowVersionModal(true)}
                title={`Nhấp để xem chi tiết tính năng của phiên bản v${latestChangelog.version || APP_VERSION}`}
                style={latestChangelog.is_major ? {
                  background: 'linear-gradient(145deg, #EFF6FF 0%, #DBEAFE 55%, #E0F2FE 100%)',
                  border: '1.5px solid #38BDF8',
                  borderRadius: '12px',
                  padding: '0.5rem 0.25rem',
                  textAlign: 'center',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.18rem',
                  cursor: 'pointer',
                  boxShadow: '0 4px 14px rgba(2, 132, 199, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.9)',
                  animation: isFullEffects ? 'versionCardGlow 2.8s infinite ease-in-out' : 'none'
                } : {
                  background: 'linear-gradient(155deg, #FFFFFF 0%, #F4F7FB 100%)',
                  border: '1px solid #D5DFEC',
                  borderRadius: '12px',
                  padding: '0.5rem 0.25rem',
                  textAlign: 'center',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.16rem',
                  cursor: 'pointer',
                  boxShadow: '0 3px 10px rgba(15, 44, 89, 0.05), inset 0 1px 0 rgba(255, 255, 255, 1)'
                }}
              >
                <div style={{ fontSize: '0.63rem', color: latestChangelog.is_major ? '#1E40AF' : '#475569', fontWeight: '800', display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
                  <FaCodeBranch style={{ color: latestChangelog.is_major ? '#0284C7' : '#64748B', fontSize: '0.66rem' }} /> Phiên bản
                </div>
                <div style={{ fontSize: '0.78rem', fontWeight: '900', color: latestChangelog.is_major ? '#0F2C59' : '#1E293B', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.22rem', flexWrap: 'nowrap' }}>
                  <span>v{latestChangelog.version || APP_VERSION}</span>
                  {latestChangelog.is_major ? (
                    <span style={{
                      background: 'linear-gradient(135deg, #EF4444 0%, #DC2626 100%)',
                      color: '#FFFFFF',
                      fontSize: '0.5rem',
                      padding: '1px 5px',
                      borderRadius: '999px',
                      fontWeight: '900',
                      letterSpacing: '0.3px',
                      boxShadow: '0 2px 6px rgba(220, 38, 38, 0.32)'
                    }}>
                      MỚI
                    </span>
                  ) : (
                    <span style={{
                      backgroundColor: '#E2E8F0',
                      color: '#475569',
                      fontSize: '0.5rem',
                      padding: '1px 4px',
                      borderRadius: '4px',
                      fontWeight: '800'
                    }}>
                      Bản vá
                    </span>
                  )}
                </div>
                {latestChangelog.is_major ? (
                  <div style={{
                    fontSize: '0.55rem',
                    color: '#0284C7',
                    fontWeight: '900',
                    background: 'rgba(255, 255, 255, 0.92)',
                    padding: '1.5px 6px',
                    borderRadius: '6px',
                    border: '1px solid #BAE6FD',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '2px',
                    whiteSpace: 'nowrap',
                    lineHeight: 1.25
                  }}>
                    Có gì mới →
                  </div>
                ) : (
                  <span style={{ fontSize: '0.56rem', color: '#0284C7', fontWeight: '700', whiteSpace: 'nowrap' }}>
                    Xem chi tiết →
                  </span>
                )}
              </div>

              {/* Badge 2: Database */}
              <div
                className="sys-info-chip"
                style={{
                  background: 'linear-gradient(155deg, #F5FFF9 0%, #DCFCE7 100%)',
                  border: '1px solid #86EFAC',
                  borderRadius: '12px',
                  padding: '0.5rem 0.25rem',
                  textAlign: 'center',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.16rem',
                  boxShadow: '0 3px 10px rgba(5, 150, 105, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.95)'
                }}
              >
                <div style={{ fontSize: '0.63rem', color: '#15803D', fontWeight: '800', display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
                  <FaDatabase style={{ color: '#059669', fontSize: '0.65rem' }} /> Cơ sở dữ liệu
                </div>
                <div style={{ fontSize: '0.75rem', fontWeight: '900', color: '#064E3B', whiteSpace: 'nowrap' }}>
                  MySQL Local
                </div>
                <span style={{ fontSize: '0.57rem', color: '#059669', fontWeight: '800', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                  <span style={{ width: '5px', height: '5px', borderRadius: '50%', backgroundColor: '#10B981', display: 'inline-block' }} />
                  Mạng nội bộ
                </span>
              </div>

              {/* Badge 3: Author */}
              <div
                className="sys-info-chip"
                style={{
                  background: 'linear-gradient(155deg, #F8FAFF 0%, #E8EEFF 100%)',
                  border: '1px solid #C7D2FE',
                  borderRadius: '12px',
                  padding: '0.5rem 0.25rem',
                  textAlign: 'center',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.16rem',
                  boxShadow: '0 3px 10px rgba(79, 70, 229, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.95)'
                }}
              >
                <div style={{ fontSize: '0.63rem', color: '#4338CA', fontWeight: '800', display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
                  <FaUser style={{ color: '#4F46E5', fontSize: '0.65rem' }} /> Tác giả
                </div>
                <div style={{ fontSize: '0.75rem', fontWeight: '900', color: '#1E1B4B', lineHeight: '1.15' }}>
                  Nhật Nam
                </div>
                <span style={{ fontSize: '0.57rem', color: '#4F46E5', fontWeight: '800' }}>
                  Phòng KHNV
                </span>
              </div>

              {/* Badge 4: Contact Support */}
              <a
                className="sys-info-chip"
                href="https://zalo.me/0916337266"
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  background: 'linear-gradient(155deg, #F2FAFF 0%, #DFF2FE 100%)',
                  border: '1px solid #7DD3FC',
                  borderRadius: '12px',
                  padding: '0.5rem 0.25rem',
                  textAlign: 'center',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.16rem',
                  textDecoration: 'none',
                  boxShadow: '0 3px 10px rgba(2, 132, 199, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.95)'
                }}
              >
                <div style={{ fontSize: '0.63rem', color: '#0369A1', fontWeight: '800', display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
                  <FaPhoneAlt style={{ color: '#0284C7', fontSize: '0.64rem' }} /> Kỹ thuật 24/7
                </div>
                <div style={{ fontSize: '0.72rem', fontWeight: '900', color: '#0369A1', display: 'flex', alignItems: 'center', gap: '0.2rem', whiteSpace: 'nowrap' }}>
                  <span style={{ background: 'linear-gradient(135deg, #0284C7, #0EA5E9)', color: '#FFF', fontSize: '0.5rem', padding: '1px 4px', borderRadius: '4px', fontWeight: '900' }}>Zalo</span>
                  <span>0916...</span>
                </div>
                <span style={{ fontSize: '0.57rem', color: '#0284C7', fontWeight: '800' }}>
                  Chat trực tiếp →
                </span>
              </a>

            </div>
            </div>

          </div>
        </section>

      </main>

      {/* Sleek Calm Medical Footer */}
      <footer className="auth-footer auth-footer-with-ai" style={{
        padding: '0.5rem 1.5rem',
        textAlign: 'center',
        fontSize: '0.78rem',
        color: '#334155',
        borderTop: '1px solid rgba(148, 163, 184, 0.35)',
        backgroundColor: 'rgba(241, 245, 250, 0.94)',
        position: 'relative',
        zIndex: 10,
        flexShrink: 0
      }}>
        © {Math.max(2026, new Date().getFullYear())} <strong style={{ color: '#0F2C59' }}>Trung Tâm Y Tế Khu Vực Bình Long</strong> — Sở Y Tế Thành Phố Đồng Nai • <strong style={{ color: '#1E40AF' }}>v{String(latestChangelog.version || APP_VERSION).trim().replace(/^v+/i, '')}</strong>
      </footer>

      {/* Floating AI Assistant */}
      <AIAssistant onAutoFillLogin={handleAutoFillLogin} onForgotPassword={openForgotPassword} />

      {/* Version 2.0.0 Changelog Details Modal */}
      <VersionChangelogModal
        isOpen={showVersionModal}
        onClose={() => setShowVersionModal(false)}
      />

      {/* New Admin-Assisted Forgot Password Modal */}
      {forgotUsername !== null && (
        <ForgotPasswordModal isOpen initialUsername={forgotUsername} onClose={() => setForgotUsername(null)} />
      )}

      {/* Mandatory Password Change Modal */}
      <ChangePasswordModal
        isOpen={mustChangePasswordData.isOpen}
        username={mustChangePasswordData.username}
        fullName={mustChangePasswordData.fullName}
        isMandatory={true}
        onSuccess={(data, newPassword) => {
          setMustChangePasswordData({ isOpen: false, username: '', fullName: '' });
          if (data?.token) {
            localStorage.setItem('token', data.token);
            const loginName = data.user?.username || mustChangePasswordData.username;
            setRememberedUsername(rememberMe ? loginName : '');
            if (rememberMe && newPassword) saveToBrowser(loginName, newPassword);
          }
          alert('Đổi mật khẩu thành công! Đang chuyển hướng vào hệ thống...');
          window.location.reload();
        }}
        onClose={() => setMustChangePasswordData({ isOpen: false, username: '', fullName: '' })}
      />

    </div>
  );
};

export default LoginPage;
