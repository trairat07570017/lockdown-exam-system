/**
 * iPad & Cross-Device Viewport Integrity Guards
 * Detects Split View / Stage Manager width shrinkage while ignoring
 * virtual keyboard height changes, legitimate orientation changes, and zoom.
 */

export function detectInAppBrowser(userAgent = '') {
  const ua = String(userAgent || '');
  if (/Line\//i.test(ua)) return { blocked: true, appName: 'LINE' };
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) return { blocked: true, appName: 'Facebook / Messenger' };
  if (/Instagram/i.test(ua)) return { blocked: true, appName: 'Instagram' };
  if (/MicroMessenger/i.test(ua)) return { blocked: true, appName: 'WeChat' };
  if (/BytedanceWebview|TikTok/i.test(ua)) return { blocked: true, appName: 'TikTok' };
  return { blocked: false, appName: '' };
}

export function detectIPadDevice({ userAgent = '', maxTouchPoints = 0 } = {}) {
  if (/iPad/i.test(userAgent)) return true;
  // iPadOS 13+ Safari reports Macintosh in UA with multi-touch support
  if (/Macintosh/i.test(userAgent) && maxTouchPoints > 1) return true;
  return false;
}

export function getOrientationBucket({ orientationType = '', legacyOrientation = null, innerWidth = 0, innerHeight = 0 } = {}) {
  if (orientationType) {
    if (orientationType.startsWith('portrait')) return 'portrait';
    if (orientationType.startsWith('landscape')) return 'landscape';
  }
  if (legacyOrientation === 0 || legacyOrientation === 180) return 'portrait';
  if (legacyOrientation === 90 || legacyOrientation === -90) return 'landscape';
  return innerHeight >= innerWidth ? 'portrait' : 'landscape';
}

export function evaluateViewportIntegrity({
  innerWidth,
  innerHeight,
  availWidth,
  availHeight,
  orientationType = '',
  legacyOrientation = null,
  dpr = 1,
  viewportScale = 1,
  isIPad = false,
  lastWidth = 0,
  lastOrientation = '',
  lastDpr = 1,
  orientationChangedAt = 0,
  nowMs = 0
}) {
  const hasExplicitOrientation = Boolean(orientationType) || legacyOrientation !== null;
  // Normalize pinch-zoom shrinkage (iOS Safari ignores user-scalable=no and shrinks innerWidth while scaling visualViewport)
  const scaleFactor = viewportScale > 1.01 ? viewportScale : 1;
  const effectiveWidth = scaleFactor > 1 ? Math.round(innerWidth * scaleFactor) : innerWidth;

  let orientation = getOrientationBucket({
    orientationType,
    legacyOrientation,
    innerWidth: effectiveWidth,
    innerHeight
  });

  // Fallback when explicit orientation API is missing and only height dropped (e.g., virtual keyboard in portrait)
  if (!hasExplicitOrientation && isIPad && lastOrientation && lastWidth > 0 && Math.abs(effectiveWidth - lastWidth) < 20) {
    orientation = lastOrientation;
  }

  const inRotationGrace = orientationChangedAt > 0 && (nowMs - orientationChangedAt) < 800;
  const orientationChanged = Boolean(
    lastOrientation &&
    orientation !== lastOrientation &&
    (hasExplicitOrientation || isIPad)
  );
  const dprChanged = Boolean(lastDpr && Math.abs(dpr - lastDpr) > 0.01);

  if (isIPad && availWidth > 0 && availHeight > 0) {
    const shortSide = Math.min(availWidth, availHeight);
    const longSide = Math.max(availWidth, availHeight);
    // When virtual keyboard opens in portrait, innerHeight can drop below innerWidth,
    // so prefer explicit orientationType/legacyOrientation when available.
    const expectedFullWidth = (hasExplicitOrientation || (lastOrientation && Math.abs(effectiveWidth - lastWidth) < 20))
      ? (orientation === 'portrait' ? shortSide : longSide)
      : (Math.abs(effectiveWidth - longSide) <= Math.abs(effectiveWidth - shortSide) ? longSide : shortSide);

    if (effectiveWidth < expectedFullWidth * 0.85) {
      return {
        violation: true,
        reason: 'ตรวจพบการแบ่งครึ่งจอหรือหน้าต่างไม่เต็มจอ (iPad Split View / Stage Manager)',
        nextWidth: lastWidth || effectiveWidth,
        nextOrientation: orientation,
        nextDpr: dpr
      };
    }
  }

  if (!orientationChanged && !inRotationGrace && !dprChanged && lastWidth > 0) {
    if (effectiveWidth < lastWidth * 0.85 && (lastWidth - effectiveWidth) >= 80) {
      return {
        violation: true,
        reason: 'ตรวจพบความกว้างหน้าจอลดลงผิดปกติ (Split View / ย่อหน้าต่าง)',
        nextWidth: lastWidth,
        nextOrientation: orientation,
        nextDpr: dpr
      };
    }
  }

  return {
    violation: false,
    reason: null,
    nextWidth: effectiveWidth,
    nextOrientation: orientation,
    nextDpr: dpr
  };
}

/**
 * Guards against transient window.blur / focus dips caused by mobile/tablet UI controls
 * (tapping top/bottom buttons, scrolling Safari chrome, dismissing virtual keyboard)
 * while still blurring content immediately at 0ms and locking out sustained focus loss.
 */
export function createFocusGuard({
  graceMs = 450,
  isActive = () => true,
  isHidden = () => false,
  hasFocus = () => true,
  onPrivacyBlur = () => {},
  onViolation = () => {},
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id)
} = {}) {
  let pendingTimer = null;
  let blurredByGuard = false;

  function cancelPending() {
    if (pendingTimer !== null) {
      clearTimer(pendingTimer);
      pendingTimer = null;
    }
  }

  function reset() {
    cancelPending();
    if (blurredByGuard) {
      blurredByGuard = false;
      onPrivacyBlur(false);
    }
  }

  function handleWindowBlur() {
    if (!isActive()) return;
    if (isHidden()) {
      cancelPending();
      onPrivacyBlur(true);
      onViolation('สลับแท็บ หรือย่อเบราว์เซอร์ (Visibility Hidden)');
      return;
    }
    blurredByGuard = true;
    onPrivacyBlur(true);
    if (pendingTimer !== null) return;
    pendingTimer = setTimer(() => {
      pendingTimer = null;
      if (!isActive()) {
        reset();
        return;
      }
      if (isHidden()) {
        onPrivacyBlur(true);
        onViolation('สลับแท็บ หรือย่อเบราว์เซอร์ (Visibility Hidden)');
        return;
      }
      if (!hasFocus()) {
        onPrivacyBlur(true);
        onViolation('หน้าต่างหลุดโฟกัส / แตะแอปอื่นหรือ Slide Over (Window Blur)');
        return;
      }
      blurredByGuard = false;
      onPrivacyBlur(false);
    }, graceMs);
  }

  function handleWindowFocus() {
    cancelPending();
    if (blurredByGuard && (!isActive() || (!isHidden() && hasFocus()))) {
      blurredByGuard = false;
      onPrivacyBlur(false);
    }
  }

  function checkHeartbeat() {
    if (!isActive()) {
      cancelPending();
      return;
    }
    if (isHidden()) {
      cancelPending();
      onPrivacyBlur(true);
      onViolation('สลับแท็บ หรือย่อเบราว์เซอร์ (Visibility Hidden)');
      return;
    }
    if (!hasFocus()) {
      handleWindowBlur();
      return;
    }
    handleWindowFocus();
  }

  return {
    handleWindowBlur,
    handleWindowFocus,
    checkHeartbeat,
    reset
  };
}
