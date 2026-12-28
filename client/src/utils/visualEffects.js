import { useState, useEffect } from 'react';

export const VISUAL_EFFECTS_KEY = 'ttyt_visual_effects_mode';
export const VISUAL_EFFECTS_EVENT = 'ttyt-visual-effects-change';

export const VISUAL_EFFECTS_MODES = [
  {
    id: 'full',
    label: 'Mở hiệu ứng',
    shortLabel: 'Đầy đủ',
    description: 'Đẹp tối đa: kính mờ, sóng ECG động, cành lá chuyển động & chuyển tab mượt.'
  },
  {
    id: 'reduced',
    label: 'Giảm hiệu ứng',
    shortLabel: 'Nhẹ nhàng',
    description: 'Giữ giao diện đẹp dịu và chuyển cảnh mượt, tắt nền động & kính mờ nặng.'
  },
  {
    id: 'off',
    label: 'Tắt hiệu ứng',
    shortLabel: 'UltraViewer',
    description: 'Tắt toàn bộ hiệu ứng động — chống chớp tắt tuyệt đối trên UltraViewer / máy yếu.'
  }
];

const VALID_MODES = new Set(['full', 'reduced', 'off']);

export function normalizeEffectsMode(value) {
  return VALID_MODES.has(value) ? value : 'full';
}

export function getVisualEffectsMode() {
  try {
    return normalizeEffectsMode(localStorage.getItem(VISUAL_EFFECTS_KEY));
  } catch {
    return 'full';
  }
}

export function applyVisualEffectsMode(mode) {
  const safeMode = normalizeEffectsMode(mode);
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.dataset.effectsMode = safeMode;
  }
  return safeMode;
}

export function setVisualEffectsMode(mode) {
  const safeMode = applyVisualEffectsMode(mode);
  try {
    localStorage.setItem(VISUAL_EFFECTS_KEY, safeMode);
  } catch {}
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(VISUAL_EFFECTS_EVENT, { detail: safeMode }));
  }
  return safeMode;
}

export function useVisualEffectsMode() {
  const [mode, setMode] = useState(getVisualEffectsMode);

  useEffect(() => {
    applyVisualEffectsMode(mode);
    const onModeChange = (event) => {
      setMode(normalizeEffectsMode(event?.detail ?? getVisualEffectsMode()));
    };
    const onStorage = (event) => {
      if (event.key === VISUAL_EFFECTS_KEY) {
        setMode(applyVisualEffectsMode(event.newValue));
      }
    };
    window.addEventListener(VISUAL_EFFECTS_EVENT, onModeChange);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(VISUAL_EFFECTS_EVENT, onModeChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  return [mode, setVisualEffectsMode];
}
