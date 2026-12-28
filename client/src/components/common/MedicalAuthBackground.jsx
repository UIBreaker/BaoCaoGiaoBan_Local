import React, { useEffect, useRef } from 'react';
import { useVisualEffectsMode } from '../../utils/visualEffects';

/**
 * MedicalAuthBackground - Mode-Aware Daytime Hospital Garden & Medical Healing Atmosphere
 * - full: Đầy đủ hiệu ứng đẹp tối đa (Canvas ECG quét sáng + hạt bokeh chữa lành tối ưu 30fps, cành lá đung đưa nhẹ, mây dịu).
 * - reduced / off: Tự động tắt canvas & chuyển động liên tục (thay bằng ECG vector tĩnh sắc nét) để mượt nhẹ & chống chớp tắt trên UltraViewer.
 */
const MedicalAuthBackground = () => {
  const [effectsMode] = useVisualEffectsMode();
  const isFull = effectsMode === 'full';
  const canvasRef = useRef(null);

  useEffect(() => {
    if (!isFull) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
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

    const particlePalette = [
      [16, 185, 129],
      [52, 211, 153],
      [14, 165, 233],
      [56, 189, 248],
      [110, 231, 183],
      [255, 255, 255]
    ];

    const particles = Array.from({ length: 36 }, (_, i) => {
      const depth = Math.random();
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        radius: 1.1 + depth * 2.4,
        speedY: -(0.14 + depth * 0.24),
        speedX: 0.08 + (Math.random() - 0.35) * 0.24,
        alpha: 0.22 + depth * 0.42,
        pulseSpeed: 1.4 + Math.random() * 1.4,
        pulseOffset: Math.random() * Math.PI * 2,
        rgb: particlePalette[i % particlePalette.length]
      };
    });

    const leaves = Array.from({ length: 5 }, (_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      size: 6 + Math.random() * 5.5,
      speedY: 0.16 + Math.random() * 0.22,
      speedX: 0.22 + Math.random() * 0.3,
      angle: Math.random() * Math.PI * 2,
      angularSpeed: (Math.random() - 0.5) * 0.012,
      alpha: 0.22 + Math.random() * 0.22,
      swayOffset: Math.random() * Math.PI * 2,
      color: ['#15803D', '#16A34A', '#10B981', '#22C55E'][i % 4]
    }));

    const ecgOffsetAt = (cyclePos) => {
      const c = ((cyclePos % 380) + 380) % 380;
      if (c > 120 && c < 140) return Math.sin(((c - 120) / 20) * Math.PI) * -10;
      if (c >= 150 && c < 158) return ((c - 150) / 8) * 7;
      if (c >= 158 && c < 172) return Math.sin(((c - 158) / 14) * Math.PI) * -50;
      if (c >= 172 && c < 182) return ((c - 172) / 10) * 11;
      if (c >= 210 && c < 245) return Math.sin(((c - 210) / 35) * Math.PI) * -15;
      return 0;
    };

    let time = 0;
    let lastTs = performance.now();
    let lastDraw = 0;
    const minFrameMs = 1000 / 32; // Smooth 30fps cap keeps GPU light & responsive

    const render = (now) => {
      if (document.hidden) return;
      if (now - lastDraw < minFrameMs) {
        animId = requestAnimationFrame(render);
        return;
      }
      lastDraw = now;

      const dt = Math.min((now - lastTs) / 1000, 0.06);
      lastTs = now;
      time += dt;

      ctx.clearRect(0, 0, width, height);

      // A. Realtime Luminous ECG Heartbeat Trace with Scanning Orb
      const ecgY = height * 0.855;
      const sweepX = ((time * 165) % (width + 180)) - 90;

      const baseGrad = ctx.createLinearGradient(0, 0, width, 0);
      baseGrad.addColorStop(0, 'rgba(2, 132, 199, 0.02)');
      baseGrad.addColorStop(0.15, 'rgba(2, 132, 199, 0.24)');
      baseGrad.addColorStop(0.5, 'rgba(13, 148, 136, 0.30)');
      baseGrad.addColorStop(0.85, 'rgba(2, 132, 199, 0.22)');
      baseGrad.addColorStop(1, 'rgba(2, 132, 199, 0.02)');

      ctx.beginPath();
      ctx.strokeStyle = baseGrad;
      ctx.lineWidth = 1.6;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      for (let x = 0; x <= width; x += 4) {
        const y = ecgY + ecgOffsetAt(x + time * 42);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      const tailStart = Math.max(0, Math.floor(sweepX - 210));
      const tailEnd = Math.min(width, Math.ceil(sweepX));
      if (tailEnd > tailStart + 4) {
        const pulseGrad = ctx.createLinearGradient(tailStart, 0, tailEnd, 0);
        pulseGrad.addColorStop(0, 'rgba(14, 165, 233, 0)');
        pulseGrad.addColorStop(0.58, 'rgba(14, 165, 233, 0.56)');
        pulseGrad.addColorStop(0.92, 'rgba(16, 185, 129, 0.92)');
        pulseGrad.addColorStop(1, 'rgba(255, 255, 255, 0.95)');

        ctx.beginPath();
        ctx.strokeStyle = pulseGrad;
        ctx.lineWidth = 2.3;
        for (let x = tailStart; x <= tailEnd; x += 3) {
          const y = ecgY + ecgOffsetAt(x + time * 42);
          if (x === tailStart) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();

        if (sweepX >= 0 && sweepX <= width) {
          const headY = ecgY + ecgOffsetAt(sweepX + time * 42);
          const orb = ctx.createRadialGradient(sweepX, headY, 0, sweepX, headY, 12);
          orb.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
          orb.addColorStop(0.32, 'rgba(16, 185, 129, 0.65)');
          orb.addColorStop(1, 'rgba(14, 165, 233, 0)');
          ctx.fillStyle = orb;
          ctx.beginPath();
          ctx.arc(sweepX, headY, 12, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // B. Emerald & Sky Healing Bokeh Particles
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.y += p.speedY * (dt * 60);
        p.x += (p.speedX + Math.sin(time * 0.9 + p.pulseOffset) * 0.08) * (dt * 60);
        if (p.y < -14) {
          p.y = height + 14;
          p.x = Math.random() * width;
        }
        if (p.x > width + 14) p.x = -14;
        if (p.x < -14) p.x = width + 14;

        const curAlpha = p.alpha * (0.64 + 0.36 * Math.sin(time * p.pulseSpeed + p.pulseOffset));
        const [r, g, b] = p.rgb;

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius * 2.4, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(curAlpha * 0.2).toFixed(3)})`;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${curAlpha.toFixed(3)})`;
        ctx.fill();
      }

      // C. Gentle Drifting Leaves
      for (let i = 0; i < leaves.length; i++) {
        const l = leaves[i];
        l.y += l.speedY * (dt * 60);
        l.x += (l.speedX + Math.sin(time * 1.4 + l.swayOffset) * 0.26) * (dt * 60);
        l.angle += l.angularSpeed * (dt * 60);
        if (l.y > height + 24) {
          l.y = -24;
          l.x = Math.random() * width;
        }
        if (l.x > width + 24) l.x = -24;

        ctx.save();
        ctx.translate(l.x, l.y);
        ctx.rotate(l.angle);
        ctx.globalAlpha = l.alpha;
        ctx.fillStyle = l.color;
        ctx.beginPath();
        ctx.moveTo(-l.size, 0);
        ctx.quadraticCurveTo(0, -l.size * 0.6, l.size, 0);
        ctx.quadraticCurveTo(0, l.size * 0.6, -l.size, 0);
        ctx.fill();
        ctx.restore();
      }

      animId = requestAnimationFrame(render);
    };

    const handleVisibility = () => {
      if (document.hidden) {
        if (animId) cancelAnimationFrame(animId);
        animId = null;
      } else if (!animId) {
        lastTs = performance.now();
        animId = requestAnimationFrame(render);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    animId = requestAnimationFrame(render);

    return () => {
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (animId) cancelAnimationFrame(animId);
    };
  }, [isFull]);

  return (
    <>
      {isFull && (
        <style>{`
          @keyframes leftBranchSway {
            0%, 100% { transform: rotate(0deg) scale(1); }
            38% { transform: rotate(1.6deg) scale(1.006) translateY(-1.5px); }
            72% { transform: rotate(-1.1deg) scale(0.997) translateY(1px); }
          }

          @keyframes rightBranchSway {
            0%, 100% { transform: rotate(0deg) scale(1); }
            42% { transform: rotate(-1.8deg) scale(1.008) translateY(-1.5px); }
            76% { transform: rotate(1.2deg) scale(0.996) translateY(1px); }
          }

          @keyframes leafFlutter {
            0%, 100% { transform: rotate(0deg); }
            50% { transform: rotate(2.4deg) skewX(1deg); }
          }
        `}</style>
      )}

      {/* 1. Crisp Calm Hospital Photo (Dịu mắt, không chói sáng) */}
      <div
        className="auth-bg-photo"
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage: "url('/hospital_building_new.jpg')",
          backgroundSize: 'cover',
          backgroundPosition: 'center 42%',
          backgroundRepeat: 'no-repeat',
          zIndex: 0,
          filter: 'brightness(0.84) contrast(1.06) saturate(1.04)'
        }}
        aria-hidden="true"
      />

      {/* 2. Calm Cool-Neutral Atmospheric Scrim */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: `
            linear-gradient(104deg,
              rgba(226, 236, 247, 0.80) 0%,
              rgba(229, 238, 248, 0.56) 30%,
              rgba(15, 44, 89, 0.14) 56%,
              rgba(15, 44, 89, 0.22) 100%),
            linear-gradient(180deg,
              rgba(14, 42, 82, 0.15) 0%,
              rgba(219, 234, 249, 0.06) 42%,
              rgba(226, 236, 246, 0.54) 84%,
              rgba(226, 234, 244, 0.86) 100%)
          `,
          zIndex: 1,
          pointerEvents: 'none'
        }}
        aria-hidden="true"
      />

      {/* 3. Top-Left Natural Sunlit Foliage */}
      <div
        className="auth-foliage-left"
        style={{
          position: 'absolute',
          top: '-30px',
          left: '-36px',
          width: '320px',
          height: '380px',
          transformOrigin: 'top left',
          animation: isFull ? 'leftBranchSway 8.5s ease-in-out infinite' : 'none',
          pointerEvents: 'none',
          zIndex: 3
        }}
        aria-hidden="true"
      >
        <svg viewBox="0 0 360 420" width="100%" height="100%" fill="none">
          <defs>
            <linearGradient id="leafDeepL" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#0F5132" />
              <stop offset="55%" stopColor="#15803D" />
              <stop offset="100%" stopColor="#22C55E" />
            </linearGradient>
            <linearGradient id="leafFreshL" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#16A34A" />
              <stop offset="60%" stopColor="#10B981" />
              <stop offset="100%" stopColor="#6EE7B7" />
            </linearGradient>
            <linearGradient id="leafSunL" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#22C55E" />
              <stop offset="65%" stopColor="#4ADE80" />
              <stop offset="100%" stopColor="#BBF7D0" />
            </linearGradient>
            <linearGradient id="branchGradL" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#452C1E" />
              <stop offset="100%" stopColor="#7C563E" stopOpacity="0.65" />
            </linearGradient>
          </defs>

          <g opacity="0.18">
            <ellipse cx="58" cy="84" rx="46" ry="24" fill="#064E3B" transform="rotate(-24 58 84)" />
            <ellipse cx="114" cy="146" rx="52" ry="27" fill="#065F46" transform="rotate(14 114 146)" />
            <ellipse cx="68" cy="222" rx="46" ry="25" fill="#14532D" transform="rotate(-12 68 222)" />
          </g>

          <path d="M0,0 Q76,66 154,126 Q208,172 238,246" stroke="url(#branchGradL)" strokeWidth="5.2" strokeLinecap="round" opacity="0.72" />
          <path d="M68,58 Q126,108 174,174" stroke="url(#branchGradL)" strokeWidth="3.4" strokeLinecap="round" opacity="0.68" />
          <path d="M28,118 Q84,194 122,272" stroke="url(#branchGradL)" strokeWidth="3" strokeLinecap="round" opacity="0.64" />

          <g style={isFull ? { transformOrigin: '42px 52px', animation: 'leafFlutter 4.8s ease-in-out infinite' } : undefined}>
            <path d="M10,20 C36,9 66,30 50,55 C34,70 14,49 10,20 Z" fill="url(#leafDeepL)" />
            <path d="M14,24 Q33,36 47,51" stroke="rgba(255,255,255,0.3)" strokeWidth="1" strokeLinecap="round" />
            <path d="M36,34 C58,19 88,36 76,61 C60,80 39,59 36,34 Z" fill="url(#leafFreshL)" />
            <path d="M40,38 Q59,49 72,59" stroke="rgba(255,255,255,0.35)" strokeWidth="1" strokeLinecap="round" />
            <path d="M18,60 C40,46 69,62 58,86 C43,104 23,83 18,60 Z" fill="url(#leafSunL)" opacity="0.92" />
          </g>

          <g style={isFull ? { transformOrigin: '122px 132px', animation: 'leafFlutter 5.6s ease-in-out infinite 0.6s' } : undefined}>
            <path d="M90,95 C120,80 155,100 139,130 C119,150 95,129 90,95 Z" fill="url(#leafDeepL)" />
            <path d="M95,99 Q118,112 135,127" stroke="rgba(255,255,255,0.28)" strokeWidth="1" strokeLinecap="round" />
            <path d="M124,119 C155,104 185,125 173,154 C153,174 129,153 124,119 Z" fill="url(#leafFreshL)" />
            <path d="M130,124 Q152,138 168,150" stroke="rgba(255,255,255,0.35)" strokeWidth="1" strokeLinecap="round" />
            <path d="M104,149 C134,134 164,155 153,184 C133,204 109,183 104,149 Z" fill="url(#leafSunL)" opacity="0.92" />
            <path d="M138,165 C168,151 192,171 182,195 C167,214 143,193 138,165 Z" fill="url(#leafSunL)" opacity="0.78" />
          </g>

          <g style={isFull ? { transformOrigin: '78px 220px', animation: 'leafFlutter 6.4s ease-in-out infinite 1.1s' } : undefined}>
            <path d="M48,180 C78,165 108,186 98,214 C82,234 58,213 48,180 Z" fill="url(#leafDeepL)" opacity="0.92" />
            <path d="M78,209 C108,195 138,216 128,244 C112,264 88,243 78,209 Z" fill="url(#leafFreshL)" opacity="0.92" />
            <path d="M58,239 C88,225 117,246 107,274 C92,294 68,273 58,239 Z" fill="url(#leafSunL)" opacity="0.88" />
            <path d="M92,258 C122,244 146,264 136,288 C121,306 98,287 92,258 Z" fill="url(#leafSunL)" opacity="0.72" />
          </g>
        </svg>
      </div>

      {/* 4. Top-Right Natural Sunlit Foliage */}
      <div
        className="auth-foliage-right"
        style={{
          position: 'absolute',
          top: '-18px',
          right: '-18px',
          width: '270px',
          height: '310px',
          transformOrigin: 'top right',
          animation: isFull ? 'rightBranchSway 7.8s ease-in-out infinite 0.8s' : 'none',
          pointerEvents: 'none',
          zIndex: 3
        }}
        aria-hidden="true"
      >
        <svg viewBox="0 0 280 320" width="100%" height="100%" fill="none">
          <defs>
            <linearGradient id="leafFreshR" x1="1" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#15803D" />
              <stop offset="55%" stopColor="#10B981" />
              <stop offset="100%" stopColor="#6EE7B7" />
            </linearGradient>
            <linearGradient id="leafSunR" x1="1" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#16A34A" />
              <stop offset="65%" stopColor="#4ADE80" />
              <stop offset="100%" stopColor="#BBF7D0" />
            </linearGradient>
          </defs>
          <g opacity="0.16">
            <ellipse cx="220" cy="70" rx="40" ry="22" fill="#064E3B" transform="rotate(20 220 70)" />
            <ellipse cx="170" cy="130" rx="44" ry="24" fill="#14532D" transform="rotate(-15 170 130)" />
          </g>
          <path d="M280,0 Q200,58 142,118 Q94,168 64,234" stroke="#5C4033" strokeWidth="4.4" strokeLinecap="round" opacity="0.62" />
          <g style={isFull ? { transformOrigin: '200px 70px', animation: 'leafFlutter 5.2s ease-in-out infinite' } : undefined}>
            <path d="M250,30 C225,15 195,35 210,60 C225,75 245,55 250,30 Z" fill="url(#leafFreshR)" />
            <path d="M220,55 C195,40 165,60 180,85 C195,100 215,80 220,55 Z" fill="url(#leafFreshR)" opacity="0.95" />
            <path d="M180,80 C155,65 125,85 140,110 C155,125 175,105 180,80 Z" fill="url(#leafSunR)" opacity="0.9" />
            <path d="M150,110 C125,95 95,115 110,140 C125,155 145,135 150,110 Z" fill="url(#leafSunR)" opacity="0.76" />
          </g>
        </svg>
      </div>

      {/* 5. Dynamic Live ECG + Bokeh Canvas in Full Mode; Static Crisp Vector ECG in Reduced/Off Mode */}
      {isFull ? (
        <canvas
          ref={canvasRef}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            zIndex: 4,
            pointerEvents: 'none'
          }}
          aria-hidden="true"
        />
      ) : (
        <svg
          viewBox="0 0 1440 110"
          preserveAspectRatio="none"
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: '7.5%',
            width: '100%',
            height: '92px',
            zIndex: 4,
            pointerEvents: 'none'
          }}
        >
          <defs>
            <linearGradient id="authEcgGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#0284C7" stopOpacity="0.03" />
              <stop offset="16%" stopColor="#0284C7" stopOpacity="0.42" />
              <stop offset="48%" stopColor="#0D9488" stopOpacity="0.52" />
              <stop offset="82%" stopColor="#0284C7" stopOpacity="0.36" />
              <stop offset="100%" stopColor="#0284C7" stopOpacity="0.03" />
            </linearGradient>
          </defs>
          <path
            d="M0,72 L130,72 L145,62 L158,72 L176,72 L184,82 L196,20 L208,86 L218,72 L248,72 L266,56 L284,72 L520,72 L536,62 L548,72 L566,72 L574,82 L586,26 L598,84 L608,72 L636,72 L654,58 L672,72 L940,72 L955,62 L968,72 L986,72 L994,82 L1006,22 L1018,86 L1028,72 L1056,72 L1074,56 L1092,72 L1440,72"
            fill="none"
            stroke="url(#authEcgGrad)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}

      {/* 6. Soft Static Ambient Wave Accent */}
      <div
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          width: '440px',
          height: '150px',
          background: 'radial-gradient(ellipse 85% 90% at 10% 100%, rgba(203, 224, 244, 0.55) 0%, rgba(209, 242, 232, 0.28) 50%, transparent 78%)',
          zIndex: 2,
          pointerEvents: 'none'
        }}
        aria-hidden="true"
      />

      {/* 7. Subtle Medical Dot Matrix Accents */}
      <div
        style={{
          position: 'absolute',
          bottom: '2.5rem',
          left: '2rem',
          width: '160px',
          height: '88px',
          backgroundImage: 'radial-gradient(rgba(2, 132, 199, 0.45) 1.3px, transparent 1.3px)',
          backgroundSize: '14px 14px',
          opacity: 0.32,
          pointerEvents: 'none',
          zIndex: 3
        }}
        aria-hidden="true"
      />

      <div
        style={{
          position: 'absolute',
          top: '2.6rem',
          right: '2.5rem',
          width: '185px',
          height: '120px',
          backgroundImage: 'radial-gradient(rgba(2, 132, 199, 0.4) 1.3px, transparent 1.3px)',
          backgroundSize: '16px 16px',
          opacity: 0.24,
          pointerEvents: 'none',
          zIndex: 2
        }}
        aria-hidden="true"
      />
    </>
  );
};

export default MedicalAuthBackground;
