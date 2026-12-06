import type { GraphicsQuality } from '../shared/types.ts';

let cachedSoftwareGl: boolean | null = null;
let cachedMobile: boolean | null = null;

export function detectSoftwareGlCached(): boolean {
  if (cachedSoftwareGl !== null) return cachedSoftwareGl;
  if (typeof document === 'undefined') {
    cachedSoftwareGl = false;
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) {
      cachedSoftwareGl = true;
      return true;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    cachedSoftwareGl = false;
  }
  return cachedSoftwareGl;
}

export function isMobileDevice(): boolean {
  if (cachedMobile !== null) return cachedMobile;
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    cachedMobile = false;
    return false;
  }
  const ua = navigator.userAgent || '';
  const hasTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  const smallViewport = Math.min(window.innerWidth, window.innerHeight) <= 820;
  cachedMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (hasTouch && smallViewport);
  return cachedMobile;
}

export function detectRecommendedQuality(): GraphicsQuality {
  if (detectSoftwareGlCached()) return 'low';
  if (isMobileDevice()) return 'medium';
  return 'high';
}

export function getMaxDprForQuality(quality: GraphicsQuality): number {
  const mobile = isMobileDevice();
  if (quality === 'low') return mobile ? 1.0 : 1.05;
  if (quality === 'medium') return mobile ? 1.25 : 1.4;
  return mobile ? 1.45 : 1.65;
}

export function getEffectiveQuality(explicit?: GraphicsQuality): GraphicsQuality {
  if (explicit === 'low' || explicit === 'medium' || explicit === 'high') {
    return explicit;
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem('cc_quality');
      if (saved === 'low' || saved === 'medium' || saved === 'high') {
        return saved;
      }
    }
  } catch {
    // ignore
  }
  return detectRecommendedQuality();
}
