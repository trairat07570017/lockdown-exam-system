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
  clientWidth = 0,
  outerWidth = 0,
  availWidth,
  availHeight,
  orientationType = '',
  legacyOrientation = null,
  dpr = 1,
  viewportScale = 1,
  isIPad = false,
  lastWidth = 0,
  lastOuterWidth = 0,
  lastOrientation = '',
  lastDpr = 1,
  orientationChangedAt = 0,
  nowMs = 0
}) {
  const hasExplicitOrientation = Boolean(orientationType) || legacyOrientation !== null;
  const isPinchZooming = viewportScale > 1.03;
  // Layout viewport width (clientWidth) stays at full window width during two-finger pinch-zoom,
  // whereas Safari shrinks innerWidth proportionally to 1/viewportScale.
  const layoutWidth = clientWidth > 0
    ? clientWidth
    : (isPinchZooming ? Math.round(innerWidth * viewportScale) : innerWidth);
  const trackedWidth = clientWidth > 0
    ? clientWidth
    : (isPinchZooming && lastWidth > 0 && innerWidth < lastWidth ? lastWidth : innerWidth);

  let orientation = getOrientationBucket({
    orientationType,
    legacyOrientation,
    innerWidth: trackedWidth,
    innerHeight
  });

  // Fallback when explicit orientation API is missing and only height dropped (e.g., virtual keyboard in portrait)
  if (!hasExplicitOrientation && isIPad && lastOrientation && lastWidth > 0 && Math.abs(trackedWidth - lastWidth) < 20) {
    orientation = lastOrientation;
  }

  const inRotationGrace = orientationChangedAt > 0 && (nowMs - orientationChangedAt) < 800;
  const orientationChanged = Boolean(
    lastOrientation &&
    orientation !== lastOrientation &&
    (hasExplicitOrientation || isIPad)
  );
  const dprChanged = Boolean(lastDpr && Math.abs(dpr - lastDpr) > 0.01);
  const nextOuterWidth = outerWidth > 0 ? outerWidth : lastOuterWidth;

  if (isIPad && availWidth > 0 && availHeight > 0) {
    const shortSide = Math.min(availWidth, availHeight);
    const longSide = Math.max(availWidth, availHeight);
    // When virtual keyboard opens in portrait, innerHeight can drop below innerWidth,
    // so prefer explicit orientationType/legacyOrientation when available.
    const expectedFullWidth = (hasExplicitOrientation || (lastOrientation && Math.abs(trackedWidth - lastWidth) < 20))
      ? (orientation === 'portrait' ? shortSide : longSide)
      : (Math.abs(trackedWidth - longSide) <= Math.abs(trackedWidth - shortSide) ? longSide : shortSide);

    // Real iPad Split View sizes (1/3 ~33%, 1/2 ~50%, 2/3 ~66%) are all <= 0.68 of full screen;
    // 0.72 catches all Split View / Stage Manager sizes while allowing pinch-zoom & Safari Aa zoom (<=125%).
    if (layoutWidth < expectedFullWidth * 0.72) {
      return {
        violation: true,
        reason: 'ตรวจพบการแบ่งครึ่งจอหรือหน้าต่างไม่เต็มจอ (iPad Split View / Stage Manager)',
        nextWidth: lastWidth || trackedWidth,
        nextOuterWidth,
        nextOrientation: orientation,
        nextDpr: dpr
      };
    }

    return {
      violation: false,
      reason: null,
      nextWidth: trackedWidth,
      nextOuterWidth,
      nextOrientation: orientation,
      nextDpr: dpr
    };
  }

  const expectedNonIPadWidth = (() => {
    if (availWidth <= 0) return 0;
    if (availHeight <= 0) return availWidth;
    const shortSide = Math.min(availWidth, availHeight);
    const longSide = Math.max(availWidth, availHeight);
    // Explicitly portrait mobile/tablet (portrait orientationType or legacy portrait 0/180): use shortSide.
    if (orientationType.startsWith('portrait') || legacyOrientation === 0 || legacyOrientation === 180) {
      return shortSide;
    }
    // Explicitly landscape mobile (e.g. iOS Safari where availWidth stays portrait 390 while rotated to 844): use longSide.
    if (orientationType.startsWith('landscape') || legacyOrientation === 90 || legacyOrientation === -90) {
      return longSide;
    }
    // Desktop / non-orientation browsers: keep screen.availWidth so shrinking a landscape desktop window to vertical portrait proportions is still detected.
    return availWidth;
  })();

  // On desktop/non-iPad with outerWidth available, browser zoom (Ctrl+/Ctrl-/pinch) shrinks innerWidth
  // while leaving the OS browser window width (outerWidth) intact. Only catch real window shrinking.
  if (outerWidth > 0 && lastOuterWidth > 0) {
    const isOuterFullScreen = expectedNonIPadWidth > 0 && outerWidth >= expectedNonIPadWidth * 0.85;
    if (!orientationChanged && !inRotationGrace && !isPinchZooming && !isOuterFullScreen && outerWidth < lastOuterWidth * 0.85 && (lastOuterWidth - outerWidth) >= 80) {
      return {
        violation: true,
        reason: 'ตรวจพบความกว้างหน้าจอลดลงผิดปกติ (Split View / ย่อหน้าต่าง)',
        nextWidth: lastWidth || trackedWidth,
        nextOuterWidth: lastOuterWidth,
        nextOrientation: orientation,
        nextDpr: dpr
      };
    }
  } else if (!orientationChanged && !inRotationGrace && !dprChanged && !isPinchZooming && lastWidth > 0) {
    const isAtFullScreenWidth = expectedNonIPadWidth > 0 && layoutWidth >= expectedNonIPadWidth * 0.85;
    if (!isAtFullScreenWidth && layoutWidth < lastWidth * 0.85 && (lastWidth - layoutWidth) >= 80) {
      return {
        violation: true,
        reason: 'ตรวจพบความกว้างหน้าจอลดลงผิดปกติ (Split View / ย่อหน้าต่าง)',
        nextWidth: lastWidth,
        nextOuterWidth,
        nextOrientation: orientation,
        nextDpr: dpr
      };
    }
  }

  return {
    violation: false,
    reason: null,
    nextWidth: trackedWidth,
    nextOuterWidth,
    nextOrientation: orientation,
    nextDpr: dpr
  };
}

/**
 * Guards against transient window.blur / focus dips caused by mobile/tablet UI controls
 * (tapping top/bottom buttons, scrolling Safari chrome, dismissing virtual keyboard)
 * while still blurring content immediately at 0ms and locking out sustained focus loss.
 * Uses a Hybrid Soft Focus Shield during virtual keyboard transitions so OS keyboard
 * dismissal never triggers a false Proctor PIN lockout when document.hidden is false.
 */
export function createFocusGuard({
  graceMs = 450,
  keyboardGraceMs = 1200,
  keyboardContextWindowMs = 5000,
  isActive = () => true,
  isHidden = () => false,
  hasFocus = () => true,
  isEditableActive = () => false,
  onPrivacyBlur = () => {},
  onSoftHold = () => {},
  onRefocusAttempt = () => {},
  onViolation = () => {},
  now = () => Date.now(),
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id)
} = {}) {
  let pendingTimer = null;
  let blurredByGuard = false;
  let softHoldActive = false;
  let editableFocused = false;
  let keyboardContextUntil = 0;

  function cancelPending() {
    if (pendingTimer !== null) {
      clearTimer(pendingTimer);
      pendingTimer = null;
    }
  }

  function isInKeyboardContext() {
    if (editableFocused || isEditableActive()) return true;
    return keyboardContextUntil > 0 && now() <= keyboardContextUntil;
  }

  function markKeyboardContext(durationMs = keyboardContextWindowMs) {
    const until = now() + Math.max(0, durationMs);
    if (until > keyboardContextUntil) {
      keyboardContextUntil = until;
    }
  }

  function clearSoftHold() {
    if (softHoldActive) {
      softHoldActive = false;
      onSoftHold(false);
    }
  }

  function triggerHiddenViolation() {
    cancelPending();
    clearSoftHold();
    onPrivacyBlur(true);
    onViolation('สลับแท็บ หรือย่อเบราว์เซอร์ (Visibility Hidden)');
  }

  function reset() {
    cancelPending();
    editableFocused = false;
    keyboardContextUntil = 0;
    clearSoftHold();
    if (blurredByGuard) {
      blurredByGuard = false;
      onPrivacyBlur(false);
    }
  }

  function handleEditableFocusIn() {
    editableFocused = true;
    markKeyboardContext();
  }

  function handleEditableFocusOut() {
    editableFocused = false;
    markKeyboardContext();
    if (isActive() && !isHidden()) {
      onRefocusAttempt();
    }
  }

  function notifyKeyboardViewportChange() {
    markKeyboardContext();
    if (isActive() && !isHidden()) {
      onRefocusAttempt();
    }
  }

  function handleWindowBlur() {
    if (!isActive()) return;
    if (isHidden()) {
      triggerHiddenViolation();
      return;
    }
    if (softHoldActive) return;

    const kbMode = isInKeyboardContext();
    if (kbMode) {
      markKeyboardContext();
      onRefocusAttempt();
    }

    blurredByGuard = true;
    onPrivacyBlur(true);
    if (pendingTimer !== null) return;

    const waitMs = kbMode ? Math.max(graceMs, keyboardGraceMs) : graceMs;
    pendingTimer = setTimer(() => {
      pendingTimer = null;
      if (!isActive()) {
        reset();
        return;
      }
      if (isHidden()) {
        triggerHiddenViolation();
        return;
      }
      if (!hasFocus()) {
        if (kbMode || isInKeyboardContext()) {
          onRefocusAttempt();
          if (!hasFocus()) {
            softHoldActive = true;
            onPrivacyBlur(true);
            onSoftHold(true);
            return;
          }
          clearSoftHold();
          blurredByGuard = false;
          onPrivacyBlur(false);
          return;
        }
        clearSoftHold();
        onPrivacyBlur(true);
        onViolation('หน้าต่างหลุดโฟกัส / แตะแอปอื่นหรือ Slide Over (Window Blur)');
        return;
      }
      clearSoftHold();
      blurredByGuard = false;
      onPrivacyBlur(false);
    }, waitMs);
  }

  function handleWindowFocus() {
    cancelPending();
    if (!isActive() || (!isHidden() && hasFocus())) {
      clearSoftHold();
      if (blurredByGuard) {
        blurredByGuard = false;
        onPrivacyBlur(false);
      }
    }
  }

  function handleUserResume() {
    if (!isActive()) {
      reset();
      return;
    }
    if (isHidden()) {
      triggerHiddenViolation();
      return;
    }
    cancelPending();
    clearSoftHold();
    markKeyboardContext(1500);
    onRefocusAttempt();
    if (blurredByGuard) {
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
      triggerHiddenViolation();
      return;
    }
    if (softHoldActive) {
      if (hasFocus()) {
        handleWindowFocus();
      }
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
    handleEditableFocusIn,
    handleEditableFocusOut,
    notifyKeyboardViewportChange,
    handleUserResume,
    checkHeartbeat,
    reset
  };
}

/**
 * Blurs the screen immediately (0 ms) when viewport shrinkage is detected, then waits briefly
 * (settleMs) so asynchronous OS Screen Orientation Change animations (portrait <-> landscape)
 * finish before deciding whether a genuine Window Shrink / Split View occurred.
 */
export function createViewportGuard({
  settleMs = 750,
  isActive = () => true,
  evaluate = () => ({ violation: false, reason: null }),
  onPrivacyBlur = () => {},
  onBaselineSync = () => {},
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

  function checkViewport() {
    if (!isActive()) {
      reset();
      return;
    }
    const vp = evaluate();
    if (!vp || !vp.violation) {
      cancelPending();
      if (blurredByGuard) {
        blurredByGuard = false;
        onPrivacyBlur(false);
      }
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
      const recheck = evaluate();
      if (recheck && recheck.violation) {
        blurredByGuard = false;
        onViolation(recheck.reason);
      } else {
        blurredByGuard = false;
        onPrivacyBlur(false);
        onBaselineSync();
      }
    }, settleMs);
  }

  return {
    checkViewport,
    reset
  };
}
