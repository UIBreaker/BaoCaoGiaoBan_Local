import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useVisualEffectsMode } from '../../utils/visualEffects';

const formatVietnameseDate = (dateStr) => {
  if (!dateStr) return '';
  const parts = String(dateStr).split('-');
  if (parts.length === 3) {
    const [y, m, d] = parts;
    const dateObj = new Date(`${y}-${m}-${d}T00:00:00`);
    const days = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
    const dayName = isNaN(dateObj.getTime()) ? '' : days[dateObj.getDay()];
    return `${dayName ? dayName + ', ' : ''}${d.padStart(2, '0')}/${m.padStart(2, '0')}/${y}`;
  }
  return dateStr;
};

// Restrained studio "TU-DUM" cinema bass + warm low-mid orchestral sustain (no cheesy chimes)
const playStudioTudum = () => {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});

    const now = ctx.currentTime;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-14, now);
    compressor.ratio.setValueAtTime(5, now);
    compressor.connect(ctx.destination);

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.85, now);
    master.connect(compressor);

    const hit = (start, startHz, endHz, peak, decay) => {
      const osc = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(startHz, start);
      osc.frequency.exponentialRampToValueAtTime(endHz, start + 0.14);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(220, start);
      lp.frequency.exponentialRampToValueAtTime(75, start + decay);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(peak, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + decay);
      osc.connect(lp);
      lp.connect(gain);
      gain.connect(master);
      osc.start(start);
      osc.stop(start + decay + 0.05);

      const sub = ctx.createOscillator();
      const subGain = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(endHz * 1.12, start);
      sub.frequency.exponentialRampToValueAtTime(Math.max(32, endHz * 0.82), start + decay * 0.7);
      subGain.gain.setValueAtTime(0.0001, start);
      subGain.gain.linearRampToValueAtTime(peak * 0.9, start + 0.018);
      subGain.gain.exponentialRampToValueAtTime(0.0001, start + decay);
      sub.connect(subGain);
      subGain.connect(master);
      sub.start(start);
      sub.stop(start + decay + 0.05);
    };

    // "TU" -> "DUM"
    hit(now + 0.05, 132, 58, 0.42, 0.30);
    hit(now + 0.29, 102, 41.2, 0.62, 1.85);

    // Restrained warm studio low-mid chord (C3, G3, D4, E4)
    [130.81, 196.0, 293.66, 329.63].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      const t = now + 0.30;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(320, t);
      lp.frequency.exponentialRampToValueAtTime(1100 + idx * 140, t + 0.7);
      lp.frequency.exponentialRampToValueAtTime(380, t + 2.25);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.065 / (idx * 0.35 + 1), t + 0.38);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 2.35);
      osc.connect(lp);
      lp.connect(gain);
      gain.connect(master);
      osc.start(t);
      osc.stop(t + 2.45);
    });

    setTimeout(() => ctx.close().catch(() => {}), 3100);
  } catch {}
};

// Crisp, slender, high-contrast glass prism rays (2px–14px) inspired by real Netflix optical refraction
// Strictly tuned to TTYT Bình Long brand tones: Royal Navy, Azure, Ice White, Medical Emerald, subtle Crimson
const PRISM_RAYS = [
  { pos: -18, w: 3,  color: '#1E3A8A', alpha: 0.72, spread: -38, delay: '1.96s' },
  { pos: -15, w: 10, color: '#0369A1', alpha: 0.52, spread: -32, delay: '1.93s' },
  { pos: -12, w: 2,  color: '#7DD3FC', alpha: 0.92, spread: -26, delay: '1.95s' },
  { pos: -9.5, w: 12, color: '#0284C7', alpha: 0.56, spread: -21, delay: '1.91s' },
  { pos: -7,  w: 2,  color: '#FFFFFF', alpha: 0.95, spread: -15, delay: '1.92s' },
  { pos: -5,  w: 6,  color: '#DC2626', alpha: 0.62, spread: -11, delay: '1.94s' },
  { pos: -3.2, w: 9, color: '#0EA5E9', alpha: 0.64, spread: -7,  delay: '1.90s' },
  { pos: -1.6, w: 2, color: '#E0F2FE', alpha: 0.96, spread: -3.5, delay: '1.89s' },
  { pos: 0,   w: 14, color: '#38BDF8', alpha: 0.58, spread: 0,   delay: '1.88s' },
  { pos: 0,   w: 2,  color: '#FFFFFF', alpha: 1.0,  spread: 0,   delay: '1.88s' },
  { pos: 1.6, w: 2,  color: '#CCFBF1', alpha: 0.96, spread: 3.5, delay: '1.89s' },
  { pos: 3.2, w: 9,  color: '#10B981', alpha: 0.62, spread: 7,   delay: '1.90s' },
  { pos: 5,   w: 5,  color: '#0D9488', alpha: 0.66, spread: 11,  delay: '1.94s' },
  { pos: 7,   w: 2,  color: '#FFFFFF', alpha: 0.95, spread: 15,  delay: '1.92s' },
  { pos: 9.5, w: 12, color: '#059669', alpha: 0.54, spread: 21,  delay: '1.91s' },
  { pos: 12,  w: 2,  color: '#6EE7B7', alpha: 0.92, spread: 26,  delay: '1.95s' },
  { pos: 15,  w: 10, color: '#0284C7', alpha: 0.50, spread: 32,  delay: '1.93s' },
  { pos: 18,  w: 3,  color: '#1D4ED8', alpha: 0.72, spread: 38,  delay: '1.96s' }
];

const CinematicNetflixIntro = ({ date = '', reportsCount = 12, onComplete }) => {
  const [effectsMode] = useVisualEffectsMode();
  const isOff = effectsMode === 'off';

  const [skipping, setSkipping] = useState(false);
  const completedRef = useRef(false);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  const triggerComplete = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    onCompleteRef.current?.();
  }, []);

  const handleSkip = useCallback((e) => {
    if (e) e.stopPropagation();
    if (completedRef.current) return;
    setSkipping(true);
    setTimeout(triggerComplete, isOff ? 30 : 200);
  }, [isOff, triggerComplete]);

  useEffect(() => {
    playStudioTudum();

    // Pure CSS GPU timeline finishes cleanly at 2.95s
    const endTimer = setTimeout(triggerComplete, isOff ? 1050 : 2980);

    const handleKeyDown = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (['Space', 'Enter', 'Escape', 'KeyS'].includes(e.code) || e.key?.toLowerCase() === 's') {
        e.preventDefault();
        handleSkip();
      } else if (e.code === 'KeyF') {
        e.preventDefault();
        try {
          if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen?.().catch(() => {});
          }
        } catch {}
        handleSkip();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      clearTimeout(endTimer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [handleSkip, isOff, triggerComplete]);

  const submittedCount = typeof reportsCount === 'number' && reportsCount > 0 ? reportsCount : 12;

  return (
    <div
      className={skipping ? 'st-nf-root st-nf-skipping' : isOff ? 'st-nf-root st-nf-static' : 'st-nf-root'}
      onClick={handleSkip}
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100vh',
        backgroundColor: '#030814',
        zIndex: 999999,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        cursor: 'pointer',
        userSelect: 'none',
        contain: 'strict',
        fontFamily: "var(--font-main, 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif)"
      }}
    >
      <style>{`
        .st-nf-root {
          animation: stNfStageOut 0.46s cubic-bezier(0.22, 1, 0.36, 1) 2.48s forwards;
          will-change: opacity;
        }
        .st-nf-static,
        .st-nf-static * {
          animation: none !important;
        }
        .st-nf-skipping {
          animation: none !important;
          opacity: 0 !important;
          transition: opacity 0.2s ease-out !important;
          pointer-events: none !important;
        }

        @keyframes stNfStageOut {
          0% { opacity: 1; }
          100% { opacity: 0; }
        }

        /* Beat 1 ("TU"): Razor-sharp 2px optical hairline draws vertically from center */
        @keyframes stNfAxisDraw {
          0% { transform: scaleY(0); opacity: 0; }
          25% { transform: scaleY(1); opacity: 0.95; }
          70% { transform: scaleY(1); opacity: 0.35; }
          100% { transform: scaleY(1.1); opacity: 0; }
        }

        /* Beat 1-3: Crisp monumental crest & typography — zero bounce, pure editorial poise */
        @keyframes stNfHero {
          0% { transform: scale(0.90) translate3d(0, 10px, 0); opacity: 0; }
          16% { transform: scale(1) translate3d(0, 0, 0); opacity: 1; }
          70% { transform: scale(1.015) translate3d(0, 0, 0); opacity: 1; }
          92% { transform: scale(1.20) translate3d(0, 0, 0); opacity: 0; }
          100% { transform: scale(1.24) translate3d(0, 0, 0); opacity: 0; }
        }

        @keyframes stNfTextIn {
          0% { transform: translate3d(0, 10px, 0); opacity: 0; }
          100% { transform: translate3d(0, 0, 0); opacity: 1; }
        }

        @keyframes stNfRuleExpand {
          0% { transform: scaleX(0); opacity: 0; }
          100% { transform: scaleX(1); opacity: 1; }
        }

        /* Single restrained studio gloss glint across the crest */
        @keyframes stNfGlassSweep {
          0% { transform: translateX(-140%) skewX(-24deg); opacity: 0; }
          24% { opacity: 0.55; }
          68% { transform: translateX(190%) skewX(-24deg); opacity: 0; }
          100% { transform: translateX(190%) skewX(-24deg); opacity: 0; }
        }

        /* Beat 3: Crisp Netflix-style optical glass refraction rays fanning outward in perspective */
        @keyframes stNfPrismRay {
          0% {
            transform: translate3d(0, 0, 0) scaleX(0.4) scaleY(0.55);
            opacity: 0;
          }
          26% {
            transform: translate3d(calc(var(--spread) * 0.28vw), 0, 0) scaleX(1) scaleY(1);
            opacity: var(--alpha);
          }
          100% {
            transform: translate3d(calc(var(--spread) * 1.45vw), 0, 0) scaleX(2.4) scaleY(1.12);
            opacity: 0;
          }
        }

        @keyframes stNfProgress {
          0% { transform: scaleX(0); }
          100% { transform: scaleX(1); }
        }

        .st-nf-skip {
          transition: color 0.16s ease, border-color 0.16s ease;
        }
        .st-nf-skip:hover {
          color: #FFFFFF !important;
          border-color: rgba(255, 255, 255, 0.42) !important;
        }

        @media (prefers-reduced-motion: reduce) {
          .st-nf-root,
          .st-nf-root * {
            animation-duration: 0.3s !important;
            animation-delay: 0s !important;
          }
        }
      `}</style>

      {/* Subtle architectural dark-navy depth (ultra-clean, zero milky fog) */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          background: 'radial-gradient(ellipse 64% 58% at 50% 46%, #0B1E42 0%, #050D1E 54%, #02050D 100%)',
          pointerEvents: 'none'
        }}
      />

      {/* Beat 1 ("TU"): Single razor-sharp 2px vertical light line */}
      {!isOff && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            width: '2px',
            height: '58vh',
            background: 'linear-gradient(180deg, transparent 0%, #0284C7 22%, #FFFFFF 50%, #10B981 78%, transparent 100%)',
            animation: 'stNfAxisDraw 0.65s cubic-bezier(0.16, 1, 0.3, 1) 0.04s both',
            pointerEvents: 'none',
            willChange: 'transform, opacity'
          }}
        />
      )}

      {/* Beat 3: Razor-sharp Netflix-style vertical glass prism rays */}
      {!isOff && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            overflow: 'hidden',
            pointerEvents: 'none',
            zIndex: 8
          }}
        >
          {PRISM_RAYS.map((ray, i) => (
            <div
              key={i}
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: `calc(50% + ${ray.pos}vw)`,
                width: `${ray.w}px`,
                marginLeft: `-${ray.w / 2}px`,
                background: `linear-gradient(180deg, transparent 0%, ${ray.color} 22%, ${ray.color} 78%, transparent 100%)`,
                mixBlendMode: 'screen',
                '--spread': ray.spread,
                '--alpha': ray.alpha,
                animation: `stNfPrismRay 0.86s cubic-bezier(0.28, 0, 0.18, 1) ${ray.delay} both`,
                willChange: 'transform, opacity'
              }}
            />
          ))}
        </div>
      )}

      {/* Center Editorial Lockup — zero clutter, razor-sharp contrast */}
      <div
        style={{
          position: 'relative',
          zIndex: 10,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          maxWidth: '960px',
          width: '90%',
          animation: isOff ? 'none' : 'stNfHero 2.65s cubic-bezier(0.22, 1, 0.36, 1) 0.12s both',
          willChange: 'transform, opacity'
        }}
      >
        {/* Clean Crest inside Single Precision Hairline Bezel */}
        <div style={{
          position: 'relative',
          width: '132px',
          height: '132px',
          borderRadius: '50%',
          padding: '7px',
          backgroundColor: '#FFFFFF',
          boxShadow: '0 0 0 1px rgba(255, 255, 255, 0.22), 0 0 0 10px rgba(255, 255, 255, 0.04), 0 24px 56px rgba(0, 0, 0, 0.65)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          marginBottom: '2rem',
          boxSizing: 'border-box'
        }}>
          <img
            src="/logo.png"
            alt="Logo TTYT Bình Long"
            style={{ width: '100%', height: '100%', objectFit: 'contain', borderRadius: '50%', display: 'block' }}
          />
          {!isOff && (
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                inset: 0,
                width: '46%',
                background: 'linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.72), transparent)',
                animation: 'stNfGlassSweep 1.5s ease-out 0.38s 1 both',
                pointerEvents: 'none',
                willChange: 'transform, opacity'
              }}
            />
          )}
        </div>

        {/* Restrained Agency Eyebrow */}
        <div style={{
          fontSize: '0.82rem',
          fontWeight: '700',
          color: '#94A3B8',
          textTransform: 'uppercase',
          letterSpacing: '0.32em',
          marginBottom: '0.7rem',
          animation: isOff ? 'none' : 'stNfTextIn 0.45s cubic-bezier(0.22, 1, 0.36, 1) 0.28s both'
        }}>
          SỞ Y TẾ THÀNH PHỐ ĐỒNG NAI
        </div>

        {/* Monumental Crisp White Title (Zero rainbow gradient, zero glow muddiness) */}
        <h1 style={{
          margin: 0,
          fontSize: 'clamp(1.75rem, 3.4vw, 2.75rem)',
          fontWeight: '800',
          color: '#FFFFFF',
          textTransform: 'uppercase',
          letterSpacing: '0.14em',
          lineHeight: 1.22,
          animation: isOff ? 'none' : 'stNfTextIn 0.5s cubic-bezier(0.22, 1, 0.36, 1) 0.36s both'
        }}>
          TRUNG TÂM Y TẾ KHU VỰC BÌNH LONG
        </h1>

        {/* Single 1px Precision Divider (Azure -> Emerald) */}
        <div style={{
          width: '220px',
          height: '1.5px',
          margin: '1.25rem 0',
          background: 'linear-gradient(90deg, transparent, #38BDF8 30%, #10B981 70%, transparent)',
          animation: isOff ? 'none' : 'stNfRuleExpand 0.55s cubic-bezier(0.22, 1, 0.36, 1) 0.46s both',
          willChange: 'transform, opacity'
        }} />

        {/* Clean Editorial Conference Subtitle & Date */}
        <div style={{
          fontSize: 'clamp(0.86rem, 1.35vw, 1.05rem)',
          fontWeight: '600',
          color: '#E2E8F0',
          letterSpacing: '0.18em',
          textTransform: 'uppercase',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexWrap: 'wrap',
          gap: '0.75rem',
          animation: isOff ? 'none' : 'stNfTextIn 0.48s cubic-bezier(0.22, 1, 0.36, 1) 0.52s both'
        }}>
          <span>HỘI NGHỊ BÁO CÁO GIAO BAN CHUYÊN MÔN</span>
          {date && (
            <>
              <span style={{ color: '#475569' }}>|</span>
              <span style={{ color: '#7DD3FC', fontWeight: '700', letterSpacing: '0.08em' }}>
                {formatVietnameseDate(date)}
              </span>
            </>
          )}
        </div>

        {/* Quiet Metadata Line */}
        <div style={{
          marginTop: '0.75rem',
          fontSize: '0.74rem',
          fontWeight: '600',
          color: '#64748B',
          letterSpacing: '0.16em',
          textTransform: 'uppercase',
          animation: isOff ? 'none' : 'stNfTextIn 0.45s cubic-bezier(0.22, 1, 0.36, 1) 0.60s both'
        }}>
          {submittedCount}/12 KHOA PHÒNG ĐÃ TỔNG HỢP
        </div>
      </div>

      {/* Ultra-slim 2px progress line at bottom edge */}
      {!isOff && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            bottom: 0,
            left: 0,
            right: 0,
            height: '2px',
            backgroundColor: 'rgba(255, 255, 255, 0.06)',
            zIndex: 15
          }}
        >
          <div style={{
            height: '100%',
            width: '100%',
            background: 'linear-gradient(90deg, #0284C7, #38BDF8, #10B981)',
            transformOrigin: 'left center',
            animation: 'stNfProgress 2.55s linear forwards',
            willChange: 'transform'
          }} />
        </div>
      )}

      {/* Quiet Minimal Skip Hint */}
      <button
        type="button"
        className="st-nf-skip"
        onClick={handleSkip}
        style={{
          position: 'absolute',
          bottom: '1.6rem',
          right: '2rem',
          zIndex: 20,
          background: 'transparent',
          border: '1px solid rgba(255, 255, 255, 0.16)',
          color: '#94A3B8',
          padding: '0.4rem 0.9rem',
          borderRadius: '6px',
          fontSize: '0.74rem',
          fontWeight: '600',
          letterSpacing: '0.06em',
          cursor: 'pointer'
        }}
      >
        Bỏ qua (Space)
      </button>
    </div>
  );
};

export default CinematicNetflixIntro;
