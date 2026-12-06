import { useCallback, useEffect, useState } from 'react';

function detectMobileTouch(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent || '';
  const isTouchUA = /Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const coarse = window.matchMedia?.('(pointer: coarse)')?.matches ?? false;
  const fine = window.matchMedia?.('(pointer: fine)')?.matches ?? false;
  const maxTouchPoints = window.navigator.maxTouchPoints || 0;
  return isTouchUA || (coarse && !fine && maxTouchPoints > 0);
}

function checkIsPortrait(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerHeight > window.innerWidth;
}

async function lockScreenLandscape(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    const orientation = window.screen?.orientation as
      | (ScreenOrientation & { lock?: (orientation: string) => Promise<void> })
      | undefined;
    if (orientation && typeof orientation.lock === 'function') {
      await orientation.lock('landscape');
      return true;
    }
  } catch {
    // Expected when browser is not in fullscreen or standalone mode
  }
  return false;
}

async function requestImmersiveFullscreen(): Promise<void> {
  if (typeof document === 'undefined' || document.fullscreenElement) return;
  try {
    const docEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void>;
    };
    if (typeof docEl.requestFullscreen === 'function') {
      await docEl.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
    } else if (typeof docEl.webkitRequestFullscreen === 'function') {
      await docEl.webkitRequestFullscreen();
    }
  } catch {
    // Expected if browser blocks fullscreen outside user gesture or in embedded iframe
  }
}

export function useLandscapeLock() {
  const [isMobile, setIsMobile] = useState<boolean>(detectMobileTouch);
  const [isPortrait, setIsPortrait] = useState<boolean>(checkIsPortrait);
  const [dismissed, setDismissed] = useState<boolean>(false);

  const canLockFullscreen =
    typeof document !== 'undefined' &&
    Boolean(
      document.documentElement.requestFullscreen ||
        (document.documentElement as unknown as { webkitRequestFullscreen?: () => Promise<void> })
          .webkitRequestFullscreen,
    ) &&
    Boolean(
      (window.screen?.orientation as { lock?: unknown } | undefined)?.lock,
    );

  useEffect(() => {
    const syncMetrics = () => {
      const mobile = detectMobileTouch();
      const portrait = checkIsPortrait();
      setIsMobile(mobile);
      setIsPortrait(portrait);
    };

    syncMetrics();
    void lockScreenLandscape();

    const onUserGesture = () => {
      if (detectMobileTouch()) {
        void requestImmersiveFullscreen().then(() => lockScreenLandscape());
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && detectMobileTouch()) {
        void requestImmersiveFullscreen().then(() => lockScreenLandscape());
      }
    };

    window.addEventListener('resize', syncMetrics, { passive: true });
    window.addEventListener('orientationchange', syncMetrics, { passive: true });
    window.screen?.orientation?.addEventListener?.('change', syncMetrics);
    window.addEventListener('pointerup', onUserGesture, { passive: true });
    window.addEventListener('touchend', onUserGesture, { passive: true });
    window.addEventListener('click', onUserGesture, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.removeEventListener('resize', syncMetrics);
      window.removeEventListener('orientationchange', syncMetrics);
      window.screen?.orientation?.removeEventListener?.('change', syncMetrics);
      window.removeEventListener('pointerup', onUserGesture);
      window.removeEventListener('touchend', onUserGesture);
      window.removeEventListener('click', onUserGesture);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const enterLandscapeMode = useCallback(async () => {
    await requestImmersiveFullscreen();
    const locked = await lockScreenLandscape();
    if (!locked) {
      setIsPortrait(checkIsPortrait());
    }
  }, []);

  return {
    isMobile,
    isPortrait,
    canLockFullscreen,
    shouldPromptRotate: isMobile && isPortrait && !dismissed,
    enterLandscapeMode,
    dismiss: () => setDismissed(true),
  };
}
