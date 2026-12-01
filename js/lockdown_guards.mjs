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
  isIPad = false,
  lastWidth = 0,
  lastOrientation = '',
  lastDpr = 1,
  orientationChangedAt = 0,
  nowMs = 0
}) {
  const hasExplicitOrientation = Boolean(orientationType) || legacyOrientation !== null;
  const orientation = getOrientationBucket({
    orientationType,
    legacyOrientation,
    innerWidth,
    innerHeight
  });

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
    const expectedFullWidth = hasExplicitOrientation
      ? (orientation === 'portrait' ? shortSide : longSide)
      : (Math.abs(innerWidth - longSide) <= Math.abs(innerWidth - shortSide) ? longSide : shortSide);

    if (innerWidth < expectedFullWidth * 0.85) {
      return {
        violation: true,
        reason: 'ตรวจพบการแบ่งครึ่งจอหรือหน้าต่างไม่เต็มจอ (iPad Split View / Stage Manager)',
        nextWidth: lastWidth || innerWidth,
        nextOrientation: orientation,
        nextDpr: dpr
      };
    }
  }

  if (!orientationChanged && !inRotationGrace && !dprChanged && lastWidth > 0) {
    if (innerWidth < lastWidth * 0.85 && (lastWidth - innerWidth) >= 80) {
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
    nextWidth: innerWidth,
    nextOrientation: orientation,
    nextDpr: dpr
  };
}
