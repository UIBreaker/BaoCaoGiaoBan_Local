import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useVisualEffectsMode } from '../../utils/visualEffects';
import { 
  FaHospital, 
  FaSignInAlt, 
  FaShieldAlt, 
  FaClock, 
  FaCalendarAlt, 
  FaUserCheck,
  FaSun,
  FaMoon,
  FaCloudSun,
  FaHeartbeat,
  FaCheckCircle,
  FaVolumeUp,
  FaPlay
} from 'react-icons/fa';

// =========================================================================
// 1. REUNION & WELCOME SOUND (Hội Ngộ Bạn Cũ - Tươi sáng, Rạng rỡ, Hân hoan)
// =========================================================================
export const playReunionWelcomeSound = () => {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const now = ctx.currentTime;

    // Master Dynamics Limiter
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-12, now);
    compressor.knee.setValueAtTime(14, now);
    compressor.ratio.setValueAtTime(4.5, now);
    compressor.attack.setValueAtTime(0.003, now);
    compressor.release.setValueAtTime(0.25, now);
    compressor.connect(ctx.destination);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.8, now);
    masterGain.connect(compressor);

    // Layer 1: Warm Radiant C-Major Pad (C3, G3, C4, E4, G4, B4, D5)
    const padFreqs = [130.81, 196.00, 261.63, 329.63, 392.00, 493.88, 587.33];
    padFreqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();

      osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, now + 0.04);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1200 + idx * 300, now);
      filter.Q.setValueAtTime(1.5, now);

      gain.gain.setValueAtTime(0.001, now + 0.04);
      gain.gain.linearRampToValueAtTime(0.18 / (idx * 0.28 + 1), now + 0.5);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 5.0);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(masterGain);

      osc.start(now + 0.04);
      osc.stop(now + 5.2);
    });

    // Layer 2: Vital Hospital Heartbeat ("Lub - Dub") - Tràn đầy sức sống
    const playBeat = (startTime, isLoud = true) => {
      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      const filter1 = ctx.createBiquadFilter();

      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(85, startTime);
      osc1.frequency.exponentialRampToValueAtTime(38, startTime + 0.14);

      filter1.type = 'lowpass';
      filter1.frequency.setValueAtTime(160, startTime);

      gain1.gain.setValueAtTime(0.001, startTime);
      gain1.gain.linearRampToValueAtTime(isLoud ? 0.48 : 0.32, startTime + 0.03);
      gain1.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.2);

      osc1.connect(filter1);
      filter1.connect(gain1);
      gain1.connect(masterGain);

      osc1.start(startTime);
      osc1.stop(startTime + 0.22);

      const dubTime = startTime + 0.15;
      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      const filter2 = ctx.createBiquadFilter();

      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(115, dubTime);
      osc2.frequency.exponentialRampToValueAtTime(45, dubTime + 0.15);

      filter2.type = 'lowpass';
      filter2.frequency.setValueAtTime(180, dubTime);

      gain2.gain.setValueAtTime(0.001, dubTime);
      gain2.gain.linearRampToValueAtTime(isLoud ? 0.52 : 0.38, dubTime + 0.035);
      gain2.gain.exponentialRampToValueAtTime(0.0001, dubTime + 0.24);

      osc2.connect(filter2);
      filter2.connect(gain2);
      gain2.connect(masterGain);

      osc2.start(dubTime);
      osc2.stop(dubTime + 0.26);
    };

    playBeat(now + 0.6, true);
    playBeat(now + 2.2, false);

    // Layer 3: Ascending Joyful Fanfare Arpeggio (C4 -> E4 -> G4 -> C5 -> E5 -> G5 -> C6 -> E6 -> G6)
    const fanfareNotes = [261.63, 329.63, 392.00, 523.25, 659.25, 783.99, 1046.50, 1318.51, 1567.98];
    fanfareNotes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      const chimeTime = now + 0.25 + idx * 0.12;
      osc.frequency.setValueAtTime(freq, chimeTime);

      gain.gain.setValueAtTime(0.001, chimeTime);
      gain.gain.linearRampToValueAtTime(0.22 / (idx * 0.2 + 1), chimeTime + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, chimeTime + 3.2);

      osc.connect(gain);
      gain.connect(masterGain);

      osc.start(chimeTime);
      osc.stop(chimeTime + 3.5);
    });

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 5600);
  } catch (err) {}
};

// =========================================================================
// 2. FAREWELL & HOPE SOUND (Tạm Biệt Sau Ca Trực & Gửi Gắm Hy Vọng Gặp Lại)
// =========================================================================
export const playFarewellHopeSound = () => {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const now = ctx.currentTime;

    // Master Dynamics Limiter
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-15, now);
    compressor.knee.setValueAtTime(15, now);
    compressor.ratio.setValueAtTime(4, now);
    compressor.attack.setValueAtTime(0.005, now);
    compressor.release.setValueAtTime(0.35, now);
    compressor.connect(ctx.destination);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.75, now);
    masterGain.connect(compressor);

    // Layer 1: Lyrical Twilight A-Minor / D-Minor Pad (A2, E3, A3, C4, E4, G4) - Êm đềm, lắng đọng
    const twilightFreqs = [110.00, 164.81, 220.00, 261.63, 329.63, 392.00];
    twilightFreqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + 0.05);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(650 + idx * 140, now);
      filter.Q.setValueAtTime(1.2, now);

      gain.gain.setValueAtTime(0.001, now + 0.05);
      gain.gain.linearRampToValueAtTime(0.16 / (idx * 0.3 + 1), now + 0.8);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 5.5);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(masterGain);

      osc.start(now + 0.05);
      osc.stop(now + 5.8);
    });

    // Layer 2: Slow Descending Farewell Bells (E5 -> C5 -> A4 -> F4 -> D4)
    // then Soaring Ascending Hope (F#5 -> A5 -> D6 -> F#6)
    const melodySeq = [
      // Phase A: Lắng đọng tạm biệt
      { freq: 659.25, delay: 0.35 },  // E5: Nghỉ ngơi
      { freq: 523.25, delay: 0.80 },  // C5: Thư thái
      { freq: 440.00, delay: 1.25 },  // A4: Trầm lắng
      { freq: 349.23, delay: 1.70 },  // F4: Nhẹ nhàng
      { freq: 293.66, delay: 2.15 },  // D4: Bình yên
      // Phase B: Vút lên nốt Hy Vọng ngân dài 5 giây
      { freq: 739.99, delay: 2.70 },  // F#5: Niềm tin
      { freq: 880.00, delay: 3.10 },  // A5: Hẹn gặp lại
      { freq: 1174.66, delay: 3.55 }, // D6: Nốt cao hy vọng
      { freq: 1479.98, delay: 4.00 }  // F#6: Ngân vang bất tận
    ];

    melodySeq.forEach(({ freq, delay }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      const chimeTime = now + delay;
      osc.frequency.setValueAtTime(freq, chimeTime);

      gain.gain.setValueAtTime(0.0001, chimeTime);
      gain.gain.linearRampToValueAtTime(0.24, chimeTime + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, chimeTime + 3.5);

      osc.connect(gain);
      gain.connect(masterGain);

      osc.start(chimeTime);
      osc.stop(chimeTime + 3.8);
    });

    // Layer 3: Soft Calming Breath Wind (Tiếng thở phào nhẹ nhõm sau ca trực)
    const noiseOsc = ctx.createOscillator();
    const noiseGain = ctx.createGain();
    const noiseFilter = ctx.createBiquadFilter();

    noiseOsc.type = 'triangle';
    noiseOsc.frequency.setValueAtTime(110, now);
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.setValueAtTime(280, now);
    noiseFilter.Q.setValueAtTime(1.8, now);

    noiseGain.gain.setValueAtTime(0.0001, now);
    noiseGain.gain.linearRampToValueAtTime(0.05, now + 1.2);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 4.5);

    noiseOsc.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(masterGain);

    noiseOsc.start(now);
    noiseOsc.stop(now + 4.8);

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 6200);
  } catch (err) {}
};

// =========================================================================
// SUCCESS CONFIRMATION "TING!" CHIME (Web Audio API)
// =========================================================================
export const playSuccessTingChime = () => {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const now = ctx.currentTime;

    // Harmonic Sparkle Bell Sequence (E6 -> A6 -> C#7 -> E7)
    const tones = [1318.51, 1760.0, 2217.46, 2637.02];
    tones.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      const chimeStart = now + idx * 0.045;
      osc.frequency.setValueAtTime(freq, chimeStart);

      gain.gain.setValueAtTime(0.0001, chimeStart);
      gain.gain.linearRampToValueAtTime(0.32 / (idx * 0.35 + 1), chimeStart + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, chimeStart + 1.8);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(chimeStart);
      osc.stop(chimeStart + 2.0);
    });
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 2400);
  } catch (e) {}
};

// =========================================================================
// MAIN HOSPITAL PORTAL INTRO (Welcome & Logout Cinema — 60fps Mode-Aware)
// =========================================================================
const HospitalPortalIntro = ({ onComplete }) => {
  const [effectsMode] = useVisualEffectsMode();
  const isFullEffects = effectsMode === 'full';
  const isOffEffects = effectsMode === 'off';

  const [timeStr, setTimeStr] = useState('');
  const [dateStr, setDateStr] = useState('');
  const [savedUser, setSavedUser] = useState('');
  const [loggedOutUser, setLoggedOutUser] = useState('');
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState('Khởi tạo cổng bảo mật y tế...');
  const [isExiting, setIsExiting] = useState(false);
  const [isStarted, setIsStarted] = useState(false);

  const isStartedRef = useRef(false);
  const exitingRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  const loggedOutUserRef = useRef('');
  const canvasRef = useRef(null);
  const animFrameRef = useRef(null);
  const exitTimerRef = useRef(null);
  const finishTimerRef = useRef(null);

  // Automatic Smooth Exit
  const handleAutoComplete = useCallback((fast = false) => {
    if (exitingRef.current) return;
    exitingRef.current = true;
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (finishTimerRef.current) clearTimeout(finishTimerRef.current);

    setIsExiting(true);
    sessionStorage.removeItem('just_logged_out_username');
    playSuccessTingChime();

    const exitDuration = isOffEffects ? 40 : (fast ? 260 : 540);
    exitTimerRef.current = setTimeout(() => {
      if (onCompleteRef.current) onCompleteRef.current();
    }, exitDuration);
  }, [isOffEffects]);

  // Start Experience: Audio + Smooth Timestamp Progress (3.6s) + Seamless Transition
  const startExperience = useCallback(() => {
    if (isStartedRef.current || exitingRef.current) return;
    isStartedRef.current = true;
    setIsStarted(true);

    const isLogoutMode = Boolean(loggedOutUserRef.current || loggedOutUser || sessionStorage.getItem('just_logged_out_username'));

    if (isLogoutMode) {
      playFarewellHopeSound();
    } else {
      playReunionWelcomeSound();
    }

    const startTime = performance.now();
    const duration = isOffEffects ? 1400 : 3600;

    const statusStages = isLogoutMode ? [
      { at: 0, text: 'Ghi nhận đóng góp chuyên môn ca trực vừa qua...' },
      { at: 32, text: 'Bảo mật và lưu trữ an toàn hồ sơ giao ban...' },
      { at: 66, text: 'Chúc quý bác sĩ, điều dưỡng nghỉ ngơi bình an...' },
      { at: 90, text: 'Hẹn gặp lại quý đồng nghiệp trong ca trực tới!' }
    ] : [
      { at: 0, text: 'Chào mừng quý đồng nghiệp trở lại ngôi nhà chung...' },
      { at: 32, text: 'Đồng bộ cơ sở dữ liệu 12 khoa phòng trực ban...' },
      { at: 66, text: 'Nạp biểu mẫu giao ban chuyên môn trực tuyến...' },
      { at: 90, text: 'Hệ thống sẵn sàng! Chúc ca trực hanh thông & an toàn...' }
    ];

    setStatusText(statusStages[0].text);

    let lastStep = -1;
    const tick = (now) => {
      if (exitingRef.current) return;
      const elapsed = now - startTime;
      const pct = Math.min(100, Math.floor((elapsed / duration) * 100));
      // Update React state at clean ~2% increments (smooth counter, minimal re-renders)
      const stepped = pct === 100 ? 100 : Math.floor(pct / 2) * 2;
      if (stepped !== lastStep) {
        lastStep = stepped;
        setProgress(stepped);
        const matchedStage = statusStages.slice().reverse().find(s => stepped >= s.at);
        if (matchedStage) setStatusText(matchedStage.text);
      }

      if (pct < 100) {
        animFrameRef.current = requestAnimationFrame(tick);
      } else {
        setStatusText(isLogoutMode
          ? 'Đã lưu phiên an toàn! Chúc quý đồng nghiệp vạn sự bình an...'
          : 'Hoàn tất kết nối! Đang mở cổng làm việc chuyên môn...');
        finishTimerRef.current = setTimeout(() => {
          handleAutoComplete(false);
        }, isOffEffects ? 120 : 380);
      }
    };

    animFrameRef.current = requestAnimationFrame(tick);
  }, [handleAutoComplete, isOffEffects, loggedOutUser]);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  // Live Clock & User / Logout Detection
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      const timeZone = 'Asia/Ho_Chi_Minh';
      setTimeStr(now.toLocaleTimeString('vi-VN', { timeZone, hourCycle: 'h23' }));
      setDateStr(now.toLocaleDateString('vi-VN', { timeZone, weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }));
    };

    updateTime();
    const interval = setInterval(updateTime, 1000);

    const justLoggedOut = sessionStorage.getItem('just_logged_out_username');
    let autoStartTimer = null;
    if (justLoggedOut) {
      loggedOutUserRef.current = justLoggedOut;
      setLoggedOutUser(justLoggedOut);
      autoStartTimer = setTimeout(() => {
        startExperience();
      }, 180);
    } else {
      const remembered = localStorage.getItem('saved_hospital_username');
      if (remembered) setSavedUser(remembered);
    }

    return () => {
      clearInterval(interval);
      if (autoStartTimer) clearTimeout(autoStartTimer);
    };
  }, [startExperience]);

  // Global listener for touch, click, or keypress to start (hidden shortcut: press 'S' or Esc to skip straight to login)
  useEffect(() => {
    const handleGlobalClick = () => startExperience();
    const handleKeyDown = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'KeyS' || e.key?.toLowerCase() === 's' || e.code === 'Escape') {
        e.preventDefault();
        handleAutoComplete(true);
      } else {
        startExperience();
      }
    };

    window.addEventListener('click', handleGlobalClick, { once: true });
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('touchstart', handleGlobalClick, { once: true });

    return () => {
      window.removeEventListener('click', handleGlobalClick);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('touchstart', handleGlobalClick);
    };
  }, [handleAutoComplete, startExperience]);

  // Cleanup timers & RAF on unmount
  useEffect(() => {
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
      if (finishTimerRef.current) clearTimeout(finishTimerRef.current);
    };
  }, []);

  const isLogout = Boolean(loggedOutUserRef.current || loggedOutUser);

  // Optimized 30fps Ambient Canvas (ONLY in 'full' mode — luminous sweeping ECG + soft bokeh stars, zero shadowBlur)
  useEffect(() => {
    if (!isFullEffects) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    let animId = null;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const palette = isLogout
      ? [
          [251, 191, 36],  // warm amber gold
          [251, 113, 133], // soft coral rose
          [192, 132, 252], // twilight lavender
          [253, 224, 71],  // starlight gold
          [255, 255, 255]  // pearl
        ]
      : [
          [56, 189, 248],  // medical sky cyan
          [45, 212, 191],  // healing teal
          [52, 211, 153],  // botanical emerald
          [147, 197, 253], // soft ice blue
          [255, 255, 255]  // pearl
        ];

    const particles = Array.from({ length: 42 }, (_, i) => {
      const depth = Math.random();
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        radius: 1 + depth * 2,
        speedY: -(0.14 + depth * 0.34),
        speedX: (Math.random() - 0.5) * 0.24,
        alpha: 0.24 + depth * 0.48,
        twinkleSpeed: 1.5 + Math.random() * 1.8,
        twinkleOffset: Math.random() * Math.PI * 2,
        rgb: palette[i % palette.length]
      };
    });

    const ecgOffsetAt = (pos) => {
      const c = ((pos % 400) + 400) % 400;
      if (c > 125 && c < 146) return Math.sin(((c - 125) / 21) * Math.PI) * -10;
      if (c >= 158 && c < 166) return ((c - 158) / 8) * 7;
      if (c >= 166 && c < 180) return Math.sin(((c - 166) / 14) * Math.PI) * -52;
      if (c >= 180 && c < 190) return ((c - 180) / 10) * 12;
      if (c >= 218 && c < 254) return Math.sin(((c - 218) / 36) * Math.PI) * -16;
      return 0;
    };

    let time = 0;
    let lastTs = performance.now();
    let lastDraw = 0;
    const minFrameMs = 1000 / 32;

    const render = (now) => {
      if (exitingRef.current || document.hidden) return;
      if (now - lastDraw < minFrameMs) {
        animId = requestAnimationFrame(render);
        return;
      }
      lastDraw = now;

      const dt = Math.min((now - lastTs) / 1000, 0.06);
      lastTs = now;
      time += dt;

      ctx.clearRect(0, 0, width, height);

      // 1. Horizon Sweeping Luminous ECG Trace
      const ecgY = height * 0.72;
      const baseGrad = ctx.createLinearGradient(0, 0, width, 0);
      if (isLogout) {
        baseGrad.addColorStop(0, 'rgba(251, 146, 60, 0)');
        baseGrad.addColorStop(0.2, 'rgba(251, 113, 133, 0.16)');
        baseGrad.addColorStop(0.5, 'rgba(251, 191, 36, 0.28)');
        baseGrad.addColorStop(0.8, 'rgba(192, 132, 252, 0.16)');
        baseGrad.addColorStop(1, 'rgba(251, 146, 60, 0)');
      } else {
        baseGrad.addColorStop(0, 'rgba(56, 189, 248, 0)');
        baseGrad.addColorStop(0.2, 'rgba(56, 189, 248, 0.18)');
        baseGrad.addColorStop(0.5, 'rgba(45, 212, 191, 0.30)');
        baseGrad.addColorStop(0.8, 'rgba(56, 189, 248, 0.18)');
        baseGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      }

      ctx.beginPath();
      ctx.strokeStyle = baseGrad;
      ctx.lineWidth = 1.6;
      ctx.lineJoin = 'round';
      for (let x = 0; x <= width; x += 4) {
        const y = ecgY + ecgOffsetAt(x + time * 90);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Scanning glowing pulse head
      const sweepX = ((time * 290) % (width + 240)) - 120;
      const tailStart = Math.max(0, Math.floor(sweepX - 220));
      const tailEnd = Math.min(width, Math.ceil(sweepX));
      if (tailEnd > tailStart + 4) {
        const beamGrad = ctx.createLinearGradient(tailStart, 0, tailEnd, 0);
        if (isLogout) {
          beamGrad.addColorStop(0, 'rgba(251, 113, 133, 0)');
          beamGrad.addColorStop(0.6, 'rgba(251, 113, 133, 0.6)');
          beamGrad.addColorStop(0.92, 'rgba(253, 224, 71, 0.92)');
          beamGrad.addColorStop(1, 'rgba(255, 255, 255, 0.95)');
        } else {
          beamGrad.addColorStop(0, 'rgba(56, 189, 248, 0)');
          beamGrad.addColorStop(0.6, 'rgba(56, 189, 248, 0.6)');
          beamGrad.addColorStop(0.92, 'rgba(52, 211, 153, 0.92)');
          beamGrad.addColorStop(1, 'rgba(255, 255, 255, 0.95)');
        }

        ctx.beginPath();
        ctx.strokeStyle = beamGrad;
        ctx.lineWidth = 2.3;
        for (let x = tailStart; x <= tailEnd; x += 3) {
          const y = ecgY + ecgOffsetAt(x + time * 90);
          if (x === tailStart) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();

        if (sweepX >= 0 && sweepX <= width) {
          const headY = ecgY + ecgOffsetAt(sweepX + time * 90);
          const orb = ctx.createRadialGradient(sweepX, headY, 0, sweepX, headY, 14);
          orb.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
          orb.addColorStop(0.35, isLogout ? 'rgba(251, 191, 36, 0.62)' : 'rgba(45, 212, 191, 0.62)');
          orb.addColorStop(1, 'rgba(56, 189, 248, 0)');
          ctx.fillStyle = orb;
          ctx.beginPath();
          ctx.arc(sweepX, headY, 14, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 2. Soft Rising Bokeh Starlight (zero shadowBlur)
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.y += p.speedY * (dt * 60);
        p.x += (p.speedX + Math.sin(time * 0.9 + p.twinkleOffset) * 0.08) * (dt * 60);
        if (p.y < -12) {
          p.y = height + 12;
          p.x = Math.random() * width;
        }
        if (p.x < -12) p.x = width + 12;
        if (p.x > width + 12) p.x = -12;

        const curAlpha = p.alpha * (0.62 + 0.38 * Math.sin(time * p.twinkleSpeed + p.twinkleOffset));
        const [r, g, b] = p.rgb;

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius * 2.5, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(curAlpha * 0.22).toFixed(3)})`;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${curAlpha.toFixed(3)})`;
        ctx.fill();
      }

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => {
      window.removeEventListener('resize', resize);
      if (animId) cancelAnimationFrame(animId);
    };
  }, [isFullEffects, isLogout]);

  const getGreeting = () => {
    if (isLogout) {
      const userText = loggedOutUserRef.current || loggedOutUser;
      return {
        text: `Đăng Xuất Thành Công • Hẹn Gặp Lại Quý Đồng Nghiệp (${userText})`,
        icon: <FaSignInAlt style={{ color: '#FBBF24' }} />
      };
    }
    const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
    if (hour >= 5 && hour < 11) {
      return { text: 'Chào Ca Trực Sáng • Chúc Một Ngày Bình An & Thuận Lợi', icon: <FaSun style={{ color: '#FBBF24' }} /> };
    } else if (hour >= 11 && hour < 14) {
      return { text: 'Chào Ca Trực Trưa • Chúc Quý Đồng Nghiệp Năng Lượng & Vững Vàng', icon: <FaCloudSun style={{ color: '#38BDF8' }} /> };
    } else if (hour >= 14 && hour < 18) {
      return { text: 'Chào Ca Trực Chiều • Tiếp Tục Ca Trực Tận Tâm & An Toàn', icon: <FaCloudSun style={{ color: '#60A5FA' }} /> };
    } else {
      return { text: 'Chào Ca Trực Đêm • Chúc Quý Bác Sĩ & Điều Dưỡng Bình Yên, Vững Vàng', icon: <FaMoon style={{ color: '#C084FC' }} /> };
    }
  };

  const greeting = getGreeting();

  return (
    <div
      onClick={startExperience}
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100vh',
        background: isLogout
          ? 'radial-gradient(ellipse 85% 80% at 50% 42%, #24153B 0%, #110C22 52%, #070511 100%)'
          : 'radial-gradient(ellipse 85% 80% at 50% 42%, #0C2550 0%, #061530 52%, #020814 100%)',
        zIndex: 99999,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        cursor: !isStarted ? 'pointer' : 'default',
        userSelect: 'none',
        transition: 'opacity 0.54s cubic-bezier(0.22, 1, 0.36, 1), transform 0.54s cubic-bezier(0.22, 1, 0.36, 1)',
        opacity: isExiting ? 0 : 1,
        transform: isExiting ? 'scale(1.03)' : 'scale(1)',
        pointerEvents: isExiting ? 'none' : 'auto',
        contain: 'strict',
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
      }}
    >
      <style>{`
        @keyframes portalHaloSpin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
        @keyframes portalHaloReverse {
          0% { transform: rotate(360deg); }
          100% { transform: rotate(0deg); }
        }
        @keyframes portalAuroraBreath {
          0%, 100% { transform: translate3d(-50%, -50%, 0) scale(1); opacity: 0.72; }
          50% { transform: translate3d(-50%, -50%, 0) scale(1.08); opacity: 0.96; }
        }
        @keyframes portalRippleWave {
          0% { transform: scale(0.82); opacity: 0.65; }
          100% { transform: scale(1.95); opacity: 0; }
        }
        @keyframes portalEmblemSheen {
          0% { transform: translateX(-140%) skewX(-22deg); opacity: 0; }
          20% { opacity: 0.65; }
          55% { transform: translateX(190%) skewX(-22deg); opacity: 0; }
          100% { transform: translateX(190%) skewX(-22deg); opacity: 0; }
        }
        @keyframes portalCtaSheen {
          0% { transform: translateX(-150%) skewX(-24deg); opacity: 0; }
          16% { opacity: 0.45; }
          42% { transform: translateX(250%) skewX(-24deg); opacity: 0; }
          100% { transform: translateX(250%) skewX(-24deg); opacity: 0; }
        }
        @keyframes portalCtaFloat {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(1.03); }
        }
        @keyframes portalFadeRise {
          from { opacity: 0; transform: translate3d(0, 14px, 0); }
          to { opacity: 1; transform: translate3d(0, 0, 0); }
        }
        @keyframes portalProgressBarFill {
          0% { transform: scaleX(0); }
          100% { transform: scaleX(1); }
        }
        @keyframes portalDotPulse {
          0%, 100% { transform: scale(1); opacity: 0.75; }
          50% { transform: scale(1.3); opacity: 1; }
        }
        .portal-start-btn {
          position: relative;
          overflow: hidden;
          transition: transform 0.22s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.22s ease;
        }
        .portal-start-btn:hover {
          transform: translateY(-2px) scale(1.03);
        }
        .portal-start-btn::after {
          content: '';
          position: absolute;
          inset: 0;
          width: 45%;
          background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.36), transparent);
          animation: portalCtaSheen 3.6s ease-in-out infinite;
          pointer-events: none;
        }
      `}</style>

      {/* 1. Subtle Architectural Silhouette of TTYT Khu Vực Bình Long */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage: "url('/hospital_building_new.jpg')",
          backgroundSize: 'cover',
          backgroundPosition: 'center 46%',
          opacity: isLogout ? 0.11 : 0.14,
          filter: isLogout ? 'saturate(0.45) sepia(0.28) brightness(0.7)' : 'saturate(0.45) brightness(0.72)',
          zIndex: 0,
          pointerEvents: 'none'
        }}
      />

      {/* 2. Deep Atmospheric Vignette */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          background: isLogout
            ? 'radial-gradient(ellipse 75% 70% at 50% 45%, rgba(36, 21, 59, 0.62) 0%, rgba(14, 9, 28, 0.88) 58%, rgba(6, 4, 14, 0.97) 100%)'
            : 'radial-gradient(ellipse 75% 70% at 50% 45%, rgba(12, 37, 80, 0.58) 0%, rgba(5, 19, 44, 0.88) 58%, rgba(2, 8, 20, 0.97) 100%)',
          zIndex: 1,
          pointerEvents: 'none'
        }}
      />

      {/* 3. Pure-Gradient Breathing Cinema Aurora (Zero blur filter cost) */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: '40%',
          left: '50%',
          width: '1080px',
          height: '740px',
          borderRadius: '50%',
          transform: 'translate3d(-50%, -50%, 0)',
          background: isLogout
            ? 'radial-gradient(circle, rgba(251, 146, 60, 0.22) 0%, rgba(244, 63, 94, 0.14) 30%, rgba(168, 85, 247, 0.08) 54%, transparent 74%)'
            : 'radial-gradient(circle, rgba(14, 165, 233, 0.24) 0%, rgba(16, 185, 129, 0.15) 32%, rgba(37, 99, 235, 0.08) 54%, transparent 74%)',
          zIndex: 2,
          animation: isFullEffects ? 'portalAuroraBreath 7s ease-in-out infinite' : 'none',
          pointerEvents: 'none',
          willChange: isFullEffects ? 'transform, opacity' : 'auto'
        }}
      />

      {/* 4. Dynamic Sweeping ECG + Bokeh Starlight Canvas (Full Mode) / Crisp Vector ECG (Reduced & Off Mode) */}
      {isFullEffects ? (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            zIndex: 3,
            pointerEvents: 'none'
          }}
        />
      ) : (
        <svg
          viewBox="0 0 1440 120"
          preserveAspectRatio="none"
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: '68%',
            width: '100%',
            height: '96px',
            zIndex: 3,
            pointerEvents: 'none',
            opacity: 0.36
          }}
        >
          <defs>
            <linearGradient id="portalEcgStatic" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={isLogout ? '#FB7185' : '#38BDF8'} stopOpacity="0" />
              <stop offset="22%" stopColor={isLogout ? '#FB7185' : '#38BDF8'} stopOpacity="0.65" />
              <stop offset="50%" stopColor={isLogout ? '#FBBF24' : '#2DD4BF'} stopOpacity="0.9" />
              <stop offset="78%" stopColor={isLogout ? '#C084FC' : '#38BDF8'} stopOpacity="0.65" />
              <stop offset="100%" stopColor={isLogout ? '#FB7185' : '#38BDF8'} stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            d="M0,70 L180,70 L196,58 L210,70 L232,70 L240,80 L254,18 L266,86 L278,70 L312,70 L330,54 L348,70 L640,70 L656,58 L670,70 L692,70 L700,80 L714,16 L726,86 L738,70 L772,70 L790,54 L808,70 L1080,70 L1096,58 L1110,70 L1132,70 L1140,80 L1154,18 L1166,86 L1178,70 L1212,70 L1230,54 L1248,70 L1440,70"
            fill="none"
            stroke="url(#portalEcgStatic)"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}

      {/* 5. CENTER HERO CONTAINER */}
      <div style={{
        position: 'relative',
        zIndex: 10,
        maxWidth: '940px',
        width: '92%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        textAlign: 'center',
        padding: '1rem',
        boxSizing: 'border-box'
      }}>

        {/* A. Dynamic Greeting Capsule */}
        <div style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.6rem',
          background: isLogout
            ? 'linear-gradient(90deg, rgba(69, 10, 10, 0.55) 0%, rgba(45, 24, 68, 0.72) 100%)'
            : 'linear-gradient(90deg, rgba(12, 37, 80, 0.72) 0%, rgba(14, 74, 102, 0.62) 100%)',
          border: isLogout ? '1px solid rgba(251, 191, 36, 0.34)' : '1px solid rgba(125, 211, 252, 0.30)',
          borderRadius: '999px',
          padding: '0.44rem 1.3rem',
          fontSize: '0.85rem',
          fontWeight: '700',
          color: isLogout ? '#FEF3C7' : '#E0F2FE',
          letterSpacing: '0.25px',
          boxShadow: '0 8px 24px rgba(0, 0, 0, 0.28)',
          marginBottom: '1.55rem',
          animation: isOffEffects ? 'none' : 'portalFadeRise 0.55s cubic-bezier(0.22, 1, 0.36, 1) 0.05s backwards'
        }}>
          <span style={{ display: 'flex', alignItems: 'center', fontSize: '0.95rem' }}>{greeting.icon}</span>
          <span>{greeting.text}</span>
        </div>

        {/* B. Holographic Medical Emblem Medallion */}
        <div style={{
          position: 'relative',
          width: '150px',
          height: '150px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: '1.45rem',
          animation: isOffEffects ? 'none' : 'portalFadeRise 0.6s cubic-bezier(0.22, 1, 0.36, 1) 0.14s backwards'
        }}>
          {/* Soft Pure-Gradient Backlight Aura */}
          <div style={{
            position: 'absolute',
            inset: '-48px',
            borderRadius: '50%',
            background: isLogout
              ? 'radial-gradient(circle, rgba(251, 146, 60, 0.34) 0%, rgba(244, 63, 94, 0.16) 40%, transparent 72%)'
              : 'radial-gradient(circle, rgba(56, 189, 248, 0.34) 0%, rgba(16, 185, 129, 0.16) 40%, transparent 72%)',
            zIndex: 0
          }} />

          {/* Expanding Heartbeat Ripple Rings once active */}
          {isFullEffects && isStarted && (
            <>
              <div style={{
                position: 'absolute',
                inset: '-8px',
                borderRadius: '50%',
                border: isLogout ? '1.5px solid rgba(251, 191, 36, 0.65)' : '1.5px solid rgba(56, 189, 248, 0.65)',
                animation: 'portalRippleWave 2.2s cubic-bezier(0.16, 1, 0.3, 1) infinite',
                pointerEvents: 'none'
              }} />
              <div style={{
                position: 'absolute',
                inset: '-8px',
                borderRadius: '50%',
                border: isLogout ? '1.5px solid rgba(251, 113, 133, 0.5)' : '1.5px solid rgba(52, 211, 153, 0.5)',
                animation: 'portalRippleWave 2.2s 1.1s cubic-bezier(0.16, 1, 0.3, 1) infinite',
                pointerEvents: 'none'
              }} />
            </>
          )}

          {/* Outer Calibrated Dashed Ring */}
          <div style={{
            position: 'absolute',
            inset: '-14px',
            borderRadius: '50%',
            border: isLogout
              ? '1.5px dashed rgba(251, 191, 36, 0.52)'
              : '1.5px dashed rgba(125, 211, 252, 0.52)',
            animation: isFullEffects ? 'portalHaloSpin 24s linear infinite' : 'none',
            willChange: isFullEffects ? 'transform' : 'auto'
          }} />

          {/* Inner Conic Luminous Arc */}
          <div style={{
            position: 'absolute',
            inset: '-4px',
            borderRadius: '50%',
            background: isLogout
              ? 'conic-gradient(from 0deg, rgba(251, 191, 36, 0.9), rgba(251, 113, 133, 0.75), transparent 50%, rgba(192, 132, 252, 0.55) 75%, transparent 88%, rgba(251, 191, 36, 0.9))'
              : 'conic-gradient(from 0deg, rgba(56, 189, 248, 0.9), rgba(45, 212, 191, 0.8), transparent 50%, rgba(52, 211, 153, 0.65) 75%, transparent 88%, rgba(56, 189, 248, 0.9))',
            WebkitMask: 'radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 1.5px))',
            mask: 'radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 1.5px))',
            animation: isFullEffects ? 'portalHaloReverse 11s linear infinite' : 'none',
            willChange: isFullEffects ? 'transform' : 'auto'
          }} />

          {/* Pure White Crystal Logo Sphere with Diagonal Specular Sheen */}
          <div style={{
            width: '116px',
            height: '116px',
            borderRadius: '50%',
            background: 'linear-gradient(155deg, #FFFFFF 0%, #F1F5F9 100%)',
            padding: '7px',
            boxShadow: isLogout
              ? '0 0 38px rgba(251, 146, 60, 0.45), 0 0 0 4px rgba(255, 255, 255, 0.95), 0 14px 32px rgba(0, 0, 0, 0.5)'
              : '0 0 38px rgba(56, 189, 248, 0.50), 0 0 0 4px rgba(255, 255, 255, 0.95), 0 14px 32px rgba(0, 0, 0, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
            position: 'relative',
            zIndex: 2,
            boxSizing: 'border-box'
          }}>
            <img
              src="/logo.png"
              alt="Logo TTYT Bình Long"
              style={{ width: '100%', height: '100%', objectFit: 'contain', borderRadius: '50%', display: 'block' }}
            />
            {isFullEffects && (
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: '55%',
                  background: 'linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.65), transparent)',
                  animation: 'portalEmblemSheen 3.2s ease-in-out 0.4s infinite',
                  pointerEvents: 'none'
                }}
              />
            )}
          </div>
        </div>

        {/* C. Flanked Agency Subtitle */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '0.85rem',
          marginBottom: '0.4rem',
          animation: isOffEffects ? 'none' : 'portalFadeRise 0.6s cubic-bezier(0.22, 1, 0.36, 1) 0.22s backwards'
        }}>
          <div style={{ width: '40px', height: '1.5px', background: isLogout ? 'linear-gradient(90deg, transparent, rgba(251, 191, 36, 0.7))' : 'linear-gradient(90deg, transparent, rgba(56, 189, 248, 0.7))' }} />
          <div style={{
            fontSize: '0.88rem',
            fontWeight: '800',
            color: isLogout ? '#FDE68A' : '#93C5FD',
            textTransform: 'uppercase',
            letterSpacing: '3.6px'
          }}>
            SỞ Y TẾ THÀNH PHỐ ĐỒNG NAI
          </div>
          <div style={{ width: '40px', height: '1.5px', background: isLogout ? 'linear-gradient(90deg, rgba(251, 191, 36, 0.7), transparent)' : 'linear-gradient(90deg, rgba(56, 189, 248, 0.7), transparent)' }} />
        </div>

        {/* D. Main Center Headline */}
        <h1 style={{
          margin: 0,
          fontSize: 'clamp(1.7rem, 3.2vw, 2.45rem)',
          fontWeight: '900',
          color: '#FFFFFF',
          textTransform: 'uppercase',
          letterSpacing: '3.4px',
          lineHeight: 1.18,
          textShadow: '0 4px 18px rgba(0, 0, 0, 0.55)',
          animation: isOffEffects ? 'none' : 'portalFadeRise 0.6s cubic-bezier(0.22, 1, 0.36, 1) 0.3s backwards'
        }}>
          TRUNG TÂM Y TẾ
        </h1>

        {/* E. Gradient Highlight: KHU VỰC BÌNH LONG */}
        <h2 style={{
          margin: '0.15rem 0 0 0',
          fontSize: 'clamp(1.9rem, 3.6vw, 2.7rem)',
          fontWeight: '900',
          backgroundImage: isLogout
            ? 'linear-gradient(125deg, #FDA4AF 0%, #FB923C 48%, #FDE047 100%)'
            : 'linear-gradient(125deg, #38BDF8 0%, #2DD4BF 52%, #A7F3D0 100%)',
          WebkitBackgroundClip: 'text',
          backgroundClip: 'text',
          WebkitTextFillColor: 'transparent',
          color: 'transparent',
          display: 'inline-block',
          textTransform: 'uppercase',
          letterSpacing: '4.6px',
          lineHeight: 1.18,
          animation: isOffEffects ? 'none' : 'portalFadeRise 0.6s cubic-bezier(0.22, 1, 0.36, 1) 0.38s backwards'
        }}>
          KHU VỰC BÌNH LONG
        </h2>

        {/* F. Subtitle */}
        <div style={{
          marginTop: '0.95rem',
          color: '#E2E8F0',
          fontWeight: '700',
          fontSize: 'clamp(0.84rem, 1.3vw, 1.02rem)',
          letterSpacing: '1.1px',
          textTransform: 'uppercase',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '0.55rem',
          animation: isOffEffects ? 'none' : 'portalFadeRise 0.6s cubic-bezier(0.22, 1, 0.36, 1) 0.45s backwards'
        }}>
          <FaHeartbeat style={{ color: isLogout ? '#FB7185' : '#38BDF8', fontSize: '1.15rem', flexShrink: 0 }} />
          <span>Hệ Thống Báo Cáo Giao Ban Chuyên Môn Trực Tuyến</span>
        </div>

        {/* G. Realtime Telemetry Status Pills */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '0.75rem',
          flexWrap: 'wrap',
          marginTop: '1.35rem',
          animation: isOffEffects ? 'none' : 'portalFadeRise 0.6s cubic-bezier(0.22, 1, 0.36, 1) 0.52s backwards'
        }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.45rem',
            backgroundColor: 'rgba(15, 23, 42, 0.72)',
            border: '1px solid rgba(125, 211, 252, 0.18)',
            padding: '0.36rem 0.92rem',
            borderRadius: '999px',
            fontSize: '0.81rem',
            fontWeight: '700',
            color: '#BAE6FD'
          }}>
            <FaCalendarAlt style={{ color: '#38BDF8' }} />
            <span>{dateStr || 'Hôm nay'}</span>
          </div>

          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.45rem',
            backgroundColor: 'rgba(15, 23, 42, 0.72)',
            border: '1px solid rgba(45, 212, 191, 0.2)',
            padding: '0.36rem 0.92rem',
            borderRadius: '999px',
            fontSize: '0.81rem',
            fontWeight: '700',
            color: '#99F6E4'
          }}>
            <FaClock style={{ color: '#2DD4BF' }} />
            <span style={{ fontVariantNumeric: 'tabular-nums' }}>{timeStr || 'Thời gian thực'}</span>
          </div>

          {isLogout ? (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.45rem',
              backgroundColor: 'rgba(88, 28, 45, 0.58)',
              border: '1px solid rgba(251, 113, 133, 0.36)',
              padding: '0.36rem 0.92rem',
              borderRadius: '999px',
              fontSize: '0.81rem',
              fontWeight: '700',
              color: '#FECDD3'
            }}>
              <FaUserCheck style={{ color: '#FDA4AF' }} />
              <span>Cảm ơn ca trực: <strong style={{ color: '#FDE047' }}>{loggedOutUserRef.current || loggedOutUser}</strong></span>
            </div>
          ) : savedUser ? (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.45rem',
              backgroundColor: 'rgba(66, 32, 6, 0.52)',
              border: '1px solid rgba(253, 224, 71, 0.30)',
              padding: '0.36rem 0.92rem',
              borderRadius: '999px',
              fontSize: '0.81rem',
              fontWeight: '700',
              color: '#FEF08A'
            }}>
              <FaUserCheck style={{ color: '#FACC15' }} />
              <span>Chào trở lại: <strong>{savedUser}</strong></span>
            </div>
          ) : (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.45rem',
              backgroundColor: 'rgba(30, 27, 75, 0.62)',
              border: '1px solid rgba(167, 139, 250, 0.28)',
              padding: '0.36rem 0.92rem',
              borderRadius: '999px',
              fontSize: '0.81rem',
              fontWeight: '700',
              color: '#DDD6FE'
            }}>
              <FaShieldAlt style={{ color: '#A78BFA' }} />
              <span>Mã Hóa Chuẩn Y Tế 256-bit</span>
            </div>
          )}
        </div>

        {/* H. Pure-GPU Silky Progress Bar (animates continuously at 60fps once started) */}
        <div style={{
          width: 'min(360px, 84vw)',
          height: '5px',
          backgroundColor: 'rgba(255, 255, 255, 0.10)',
          borderRadius: '999px',
          marginTop: '1.9rem',
          overflow: 'hidden',
          position: 'relative',
          animation: isOffEffects ? 'none' : 'portalFadeRise 0.6s cubic-bezier(0.22, 1, 0.36, 1) 0.58s backwards'
        }}>
          <div style={{
            height: '100%',
            width: '100%',
            transformOrigin: 'left center',
            transform: isStarted ? undefined : 'scaleX(0)',
            background: isLogout
              ? 'linear-gradient(90deg, #FB7185 0%, #FB923C 52%, #FDE047 100%)'
              : 'linear-gradient(90deg, #0284C7 0%, #38BDF8 45%, #34D399 100%)',
            borderRadius: '999px',
            animation: isStarted
              ? `portalProgressBarFill ${isOffEffects ? '1.4s' : '3.6s'} cubic-bezier(0.22, 0.61, 0.36, 1) forwards`
              : 'none',
            willChange: 'transform'
          }} />
        </div>

        {/* I. Interactive CTA Button OR Immediate Smooth Status Ticker */}
        {!isStarted ? (
          <div
            onClick={(e) => {
              e.stopPropagation();
              startExperience();
            }}
            style={{
              marginTop: '1.3rem',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '0.55rem',
              animation: isOffEffects ? 'none' : 'portalFadeRise 0.6s cubic-bezier(0.22, 1, 0.36, 1) 0.64s backwards'
            }}
          >
            <div
              className="portal-start-btn"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.65rem',
                background: isLogout
                  ? 'linear-gradient(135deg, #E11D48 0%, #F59E0B 100%)'
                  : 'linear-gradient(135deg, #0284C7 0%, #0EA5E9 45%, #10B981 100%)',
                color: '#FFFFFF',
                borderRadius: '999px',
                padding: '0.74rem 2.3rem',
                fontSize: '0.94rem',
                fontWeight: '900',
                cursor: 'pointer',
                border: '1.5px solid rgba(255, 255, 255, 0.48)',
                boxShadow: isLogout
                  ? '0 10px 28px rgba(244, 63, 94, 0.38), inset 0 1px 0 rgba(255, 255, 255, 0.45)'
                  : '0 10px 28px rgba(14, 165, 233, 0.38), inset 0 1px 0 rgba(255, 255, 255, 0.45)',
                letterSpacing: '0.7px',
                textShadow: '0 1px 3px rgba(0, 0, 0, 0.2)',
                animation: isFullEffects ? 'portalCtaFloat 2.8s ease-in-out infinite' : 'none'
              }}
            >
              <FaPlay style={{ fontSize: '0.82rem', color: '#E0F2FE' }} />
              <span>{isLogout ? 'HẸN GẶP LẠI' : 'CHẠM ĐỂ BẮT ĐẦU'}</span>
            </div>
            <span style={{ fontSize: '0.74rem', color: '#94A3B8', fontWeight: '600' }}>
              Nhấn chuột hoặc phím bất kỳ để mở cổng giao ban
            </span>
          </div>
        ) : (
          <div style={{
            marginTop: '0.95rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.52rem',
            fontSize: '0.84rem',
            color: isLogout ? '#FDE68A' : '#CBD5E1',
            fontWeight: '600',
            letterSpacing: '0.25px',
            animation: isOffEffects ? 'none' : 'portalFadeRise 0.32s cubic-bezier(0.22, 1, 0.36, 1) both'
          }}>
            <div style={{
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              backgroundColor: isLogout ? '#FBBF24' : '#10B981',
              animation: isFullEffects ? 'portalDotPulse 1.3s ease-in-out infinite' : 'none',
              flexShrink: 0
            }} />
            <span>{statusText}</span>
            <span style={{
              color: isLogout ? '#FDA4AF' : '#38BDF8',
              fontWeight: '800',
              fontVariantNumeric: 'tabular-nums',
              minWidth: '34px',
              textAlign: 'right'
            }}>
              {progress}%
            </span>
          </div>
        )}

      </div>

    </div>
  );
};

export default HospitalPortalIntro;
