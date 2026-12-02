import test from 'node:test';
import assert from 'node:assert/strict';
import { detectIPadDevice, detectInAppBrowser, evaluateViewportIntegrity, createFocusGuard, createViewportGuard } from '../js/lockdown_guards.mjs';

test('detectInAppBrowser blocks LINE and social WebViews while allowing Safari/Chrome', () => {
  assert.deepEqual(
    detectInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.1.0'),
    { blocked: true, appName: 'LINE' }
  );
  assert.deepEqual(
    detectInAppBrowser('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 [FBAN/FBIOS;FBAV/440.0]'),
    { blocked: true, appName: 'Facebook / Messenger' }
  );
  assert.deepEqual(
    detectInAppBrowser('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15'),
    { blocked: false, appName: '' }
  );
});

test('detectIPadDevice identifies iPad and iPadOS Macintosh-touch UAs without matching desktop Mac', () => {
  assert.equal(detectIPadDevice({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
    maxTouchPoints: 5
  }), true);
  assert.equal(detectIPadDevice({
    userAgent: 'Mozilla/5.0 (iPad; CPU OS 16_0 like Mac OS X)',
    maxTouchPoints: 5
  }), true);
  assert.equal(detectIPadDevice({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
    maxTouchPoints: 0
  }), false);
  assert.equal(detectIPadDevice({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
    maxTouchPoints: 0
  }), false);
});

test('ignores iPad virtual keyboard height shrinkage in both portrait and landscape', () => {
  // Portrait iPad keyboard opens: height drops from 1180 to 620 (< width 820)
  const portraitKb = evaluateViewportIntegrity({
    innerWidth: 820,
    innerHeight: 620,
    availWidth: 820,
    availHeight: 1180,
    orientationType: 'portrait-primary',
    isIPad: true,
    lastWidth: 820,
    lastOrientation: 'portrait',
    lastDpr: 2,
    dpr: 2,
    nowMs: 1000
  });
  assert.equal(portraitKb.violation, false);

  // Landscape iPad keyboard opens: height drops from 820 to 380
  const landscapeKb = evaluateViewportIntegrity({
    innerWidth: 1180,
    innerHeight: 380,
    availWidth: 820,
    availHeight: 1180,
    orientationType: 'landscape-primary',
    isIPad: true,
    lastWidth: 1180,
    lastOrientation: 'landscape',
    lastDpr: 2,
    dpr: 2,
    nowMs: 1000
  });
  assert.equal(landscapeKb.violation, false);
});

test('allows legitimate iPad rotation and browser zoom', () => {
  const rotateToPortrait = evaluateViewportIntegrity({
    innerWidth: 820,
    innerHeight: 1100,
    availWidth: 820,
    availHeight: 1180,
    orientationType: 'portrait-primary',
    isIPad: true,
    lastWidth: 1180,
    lastOrientation: 'landscape',
    lastDpr: 2,
    dpr: 2,
    orientationChangedAt: 950,
    nowMs: 1100
  });
  assert.equal(rotateToPortrait.violation, false);

  const browserZoom = evaluateViewportIntegrity({
    innerWidth: 960,
    innerHeight: 600,
    availWidth: 1280,
    availHeight: 800,
    isIPad: false,
    lastWidth: 1280,
    lastOrientation: 'landscape',
    lastDpr: 1,
    dpr: 1.33,
    nowMs: 2000
  });
  assert.equal(browserZoom.violation, false);
});

test('detects iPad Split View (50/50, 2/3, initial split) and desktop window shrink', () => {
  // 50/50 Split View in landscape
  const splitHalf = evaluateViewportIntegrity({
    innerWidth: 585,
    innerHeight: 820,
    availWidth: 820,
    availHeight: 1180,
    orientationType: 'landscape-primary',
    isIPad: true,
    lastWidth: 1180,
    lastOrientation: 'landscape',
    lastDpr: 2,
    dpr: 2,
    nowMs: 3000
  });
  assert.equal(splitHalf.violation, true);

  // 2/3 Split View in landscape (780 < 1180 * 0.85)
  const splitTwoThirds = evaluateViewportIntegrity({
    innerWidth: 780,
    innerHeight: 820,
    availWidth: 820,
    availHeight: 1180,
    orientationType: 'landscape-primary',
    isIPad: true,
    lastWidth: 1180,
    lastOrientation: 'landscape',
    lastDpr: 2,
    dpr: 2,
    nowMs: 3000
  });
  assert.equal(splitTwoThirds.violation, true);

  // Already in Split View when exam starts
  const initialSplit = evaluateViewportIntegrity({
    innerWidth: 500,
    innerHeight: 1180,
    availWidth: 820,
    availHeight: 1180,
    orientationType: 'portrait-primary',
    isIPad: true,
    lastWidth: 500,
    lastOrientation: 'portrait',
    lastDpr: 2,
    dpr: 2,
    nowMs: 100
  });
  assert.equal(initialSplit.violation, true);

  // Desktop window shrunk horizontally
  const desktopShrink = evaluateViewportIntegrity({
    innerWidth: 640,
    innerHeight: 800,
    availWidth: 1280,
    availHeight: 800,
    isIPad: false,
    lastWidth: 1280,
    lastOrientation: 'landscape',
    lastDpr: 1,
    dpr: 1,
    nowMs: 5000
  });
  assert.equal(desktopShrink.violation, true);
});

test('allows iPad/desktop pinch-zoom in and out and desktop page zoom without false Split View lockout', () => {
  // 1. iPad pinch-zoom in (innerWidth remains layout width 1180 while viewportScale = 1.5)
  const ipadZoomIn = evaluateViewportIntegrity({
    innerWidth: 1180,
    innerHeight: 820,
    availWidth: 820,
    availHeight: 1180,
    orientationType: 'landscape-primary',
    viewportScale: 1.5,
    isIPad: true,
    lastWidth: 1180,
    lastOrientation: 'landscape',
    lastDpr: 2,
    dpr: 2,
    nowMs: 6000
  });
  assert.equal(ipadZoomIn.violation, false);
  assert.equal(ipadZoomIn.nextWidth, 1180);

  // 2. iPad un-pinch back to 1.0x -> must NOT violate
  const ipadZoomOut = evaluateViewportIntegrity({
    innerWidth: 1180,
    innerHeight: 820,
    availWidth: 820,
    availHeight: 1180,
    orientationType: 'landscape-primary',
    viewportScale: 1.0,
    isIPad: true,
    lastWidth: ipadZoomIn.nextWidth,
    lastOrientation: ipadZoomIn.nextOrientation,
    lastDpr: 2,
    dpr: 2,
    nowMs: 6500
  });
  assert.equal(ipadZoomOut.violation, false);

  // 3. iPad Safari Aa Page Zoom 125% (1180 -> 944 >= 0.72 * 1180, dpr stays 2)
  const ipadPageZoom = evaluateViewportIntegrity({
    innerWidth: 944,
    innerHeight: 656,
    availWidth: 820,
    availHeight: 1180,
    orientationType: 'landscape-primary',
    isIPad: true,
    lastWidth: 1180,
    lastOrientation: 'landscape',
    lastDpr: 2,
    dpr: 2,
    nowMs: 6800
  });
  assert.equal(ipadPageZoom.violation, false);

  // 4. Desktop Safari/Chrome browser zoom (outerWidth remains 1280 while innerWidth drops to 853 even if dpr does not update)
  const desktopZoomIn = evaluateViewportIntegrity({
    innerWidth: 853,
    innerHeight: 533,
    outerWidth: 1280,
    availWidth: 1280,
    availHeight: 800,
    isIPad: false,
    lastWidth: 1280,
    lastOuterWidth: 1280,
    lastOrientation: 'landscape',
    lastDpr: 2,
    dpr: 2,
    nowMs: 6900
  });
  assert.equal(desktopZoomIn.violation, false);

  // 5. Desktop actual window resize / Split Screen (outerWidth shrinks 1280 -> 640) still caught
  const desktopWindowSplit = evaluateViewportIntegrity({
    innerWidth: 640,
    innerHeight: 800,
    outerWidth: 640,
    availWidth: 1280,
    availHeight: 800,
    isIPad: false,
    lastWidth: 853,
    lastOuterWidth: 1280,
    lastOrientation: 'landscape',
    lastDpr: 2,
    dpr: 2,
    nowMs: 6950
  });
  assert.equal(desktopWindowSplit.violation, true);

  // 6. Returning from browser zoom-out (e.g., 50% -> 100%, width 2560 -> 1280 = full availWidth) even without outerWidth
  const resetFromZoomOut = evaluateViewportIntegrity({
    innerWidth: 1280,
    innerHeight: 800,
    availWidth: 1280,
    availHeight: 800,
    isIPad: false,
    lastWidth: 2560,
    lastOrientation: 'landscape',
    lastDpr: 2,
    dpr: 2,
    nowMs: 6975
  });
  assert.equal(resetFromZoomOut.violation, false);

  // 7. iPad portrait keyboard opens on browser lacking screen.orientation / window.orientation
  const kbNoOrientationApi = evaluateViewportIntegrity({
    innerWidth: 820,
    innerHeight: 520,
    availWidth: 820,
    availHeight: 1180,
    orientationType: '',
    legacyOrientation: null,
    isIPad: true,
    lastWidth: 820,
    lastOrientation: 'portrait',
    lastDpr: 2,
    dpr: 2,
    nowMs: 7000
  });
  assert.equal(kbNoOrientationApi.violation, false);
});

test('createFocusGuard prevents false lockouts on brief tap/scroll blur while catching sustained blur or hidden tab', () => {
  let active = true;
  let hidden = false;
  let focused = true;
  const blurStates = [];
  const violations = [];
  let timerId = 0;
  const timers = new Map();

  const guard = createFocusGuard({
    graceMs: 450,
    isActive: () => active,
    isHidden: () => hidden,
    hasFocus: () => focused,
    onPrivacyBlur: (v) => blurStates.push(v),
    onViolation: (r) => violations.push(r),
    setTimer: (fn) => {
      const id = ++timerId;
      timers.set(id, fn);
      return id;
    },
    clearTimer: (id) => timers.delete(id)
  });

  // 1. Transient blur (e.g., tapping button / dismissing Safari keyboard bar) then immediate refocus
  focused = false;
  guard.handleWindowBlur();
  assert.deepEqual(blurStates, [true]);
  assert.equal(violations.length, 0);

  focused = true;
  guard.handleWindowFocus();
  assert.deepEqual(blurStates, [true, false]);
  assert.equal(timers.size, 0);
  assert.equal(violations.length, 0);

  // 2. Sustained focus loss (Slide Over / external app) -> triggers violation after grace timer
  focused = false;
  guard.handleWindowBlur();
  const [firstTimerFn] = [...timers.values()];
  firstTimerFn();
  assert.equal(violations.length, 1);

  // 3. Tab hidden -> immediate violation without waiting for timer
  focused = true;
  hidden = true;
  guard.checkHeartbeat();
  assert.equal(violations.length, 2);
});

test('createViewportGuard tolerates rotation animation glitches via settleMs while catching real Split View shrink', () => {
  let active = true;
  let simState = {
    // Frame 1: iPad rotates landscape (1180) -> portrait (820), innerWidth already 820 while orientationType lags at landscape
    innerWidth: 820,
    innerHeight: 1180,
    availWidth: 820,
    availHeight: 1180,
    orientationType: 'landscape-primary',
    isIPad: true,
    lastWidth: 1180,
    lastOrientation: 'landscape'
  };
  const blurStates = [];
  const violations = [];
  let baselineSynced = 0;
  let timerId = 0;
  const timers = new Map();

  const vpGuard = createViewportGuard({
    settleMs: 750,
    isActive: () => active,
    evaluate: () => evaluateViewportIntegrity({ ...simState }),
    onPrivacyBlur: (v) => blurStates.push(v),
    onBaselineSync: () => { baselineSynced += 1; },
    onViolation: (r) => violations.push(r),
    setTimer: (fn) => {
      const id = ++timerId;
      timers.set(id, fn);
      return id;
    },
    clearTimer: (id) => timers.delete(id)
  });

  // Rotation mid-animation triggers blur immediately, schedules settle check
  vpGuard.checkViewport();
  assert.deepEqual(blurStates, [true]);
  assert.equal(violations.length, 0);
  assert.equal(timers.size, 1);

  // Rotation settles: orientationType finishes updating to portrait-primary -> recheck passes cleanly!
  simState.orientationType = 'portrait-primary';
  const [rotTimerFn] = [...timers.values()];
  timers.clear();
  rotTimerFn();
  assert.equal(violations.length, 0);
  assert.equal(baselineSynced, 1);
  assert.deepEqual(blurStates, [true, false]);

  // Also test iPhone/Android landscape <-> portrait rotation when screen.availWidth stays unswapped (390x844)
  const phoneRotateToLandscape = evaluateViewportIntegrity({
    innerWidth: 844,
    innerHeight: 390,
    outerWidth: 844,
    availWidth: 390,
    availHeight: 844,
    orientationType: 'landscape-primary',
    isIPad: false,
    lastWidth: 390,
    lastOuterWidth: 390,
    lastOrientation: 'portrait',
    nowMs: 8000
  });
  assert.equal(phoneRotateToLandscape.violation, false);

  const phoneRotateToPortrait = evaluateViewportIntegrity({
    innerWidth: 390,
    innerHeight: 844,
    outerWidth: 390,
    availWidth: 390,
    availHeight: 844,
    orientationType: 'portrait-primary',
    isIPad: false,
    lastWidth: 844,
    lastOuterWidth: 844,
    lastOrientation: 'landscape',
    nowMs: 9000
  });
  assert.equal(phoneRotateToPortrait.violation, false);

  // Sustained Split View after settleMs -> MUST trigger lockout violation
  simState = {
    innerWidth: 585,
    innerHeight: 820,
    availWidth: 820,
    availHeight: 1180,
    orientationType: 'landscape-primary',
    isIPad: true,
    lastWidth: 1180,
    lastOrientation: 'landscape'
  };
  vpGuard.checkViewport();
  const [splitTimerFn] = [...timers.values()];
  timers.clear();
  splitTimerFn();
  assert.equal(violations.length, 1);
  assert.match(violations[0], /Split View/);
});

test('createFocusGuard prevents false Proctor PIN lockout on virtual keyboard dismiss via Hybrid Soft Focus Shield', () => {
  let active = true;
  let hidden = false;
  let focused = true;
  let currentTime = 1000;
  let refocusAttempts = 0;
  const blurStates = [];
  const softHoldStates = [];
  const violations = [];
  let timerId = 0;
  const timers = new Map();

  const guard = createFocusGuard({
    graceMs: 650,
    keyboardGraceMs: 1200,
    keyboardContextWindowMs: 5000,
    isActive: () => active,
    isHidden: () => hidden,
    hasFocus: () => focused,
    onPrivacyBlur: (v) => blurStates.push(v),
    onSoftHold: (v) => softHoldStates.push(v),
    onRefocusAttempt: () => { refocusAttempts += 1; },
    onViolation: (r) => violations.push(r),
    now: () => currentTime,
    setTimer: (fn, ms) => {
      const id = ++timerId;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimer: (id) => timers.delete(id)
  });

  // 1. Student focuses input and dismisses OS virtual keyboard -> hasFocus() stays false until tap
  guard.handleEditableFocusIn();
  currentTime = 2000;
  focused = false;
  guard.handleEditableFocusOut();
  guard.notifyKeyboardViewportChange();
  guard.checkHeartbeat();

  // Should schedule keyboardGraceMs (1200ms) instead of strict 650ms
  assert.equal(timers.size, 1);
  const [entry] = [...timers.values()];
  assert.equal(entry.ms, 1200);
  assert.ok(refocusAttempts >= 1);

  // Grace timer fires while still !focused and !hidden -> activates Soft Focus Shield (NO violation!)
  currentTime = 3200;
  timers.clear();
  entry.fn();
  assert.equal(violations.length, 0);
  assert.deepEqual(softHoldStates, [true]);
  assert.equal(blurStates[blurStates.length - 1], true);

  // Subsequent heartbeats while in soft hold must NOT trigger lockout
  currentTime = 3700;
  guard.checkHeartbeat();
  assert.equal(violations.length, 0);

  // Student taps screen to resume -> clears soft hold and privacy blur cleanly
  focused = true;
  guard.handleUserResume();
  assert.deepEqual(softHoldStates, [true, false]);
  assert.equal(blurStates[blurStates.length - 1], false);
  assert.equal(violations.length, 0);

  // 2. Genuine tab switch (hidden = true) during soft hold STILL locks immediately
  currentTime = 4000;
  guard.handleEditableFocusIn();
  focused = false;
  guard.handleEditableFocusOut();
  guard.checkHeartbeat();
  const [holdEntry] = [...timers.values()];
  timers.clear();
  currentTime = 5200;
  holdEntry.fn();
  assert.equal(softHoldStates[softHoldStates.length - 1], true);

  hidden = true;
  guard.checkHeartbeat();
  assert.equal(violations.length, 1);
  assert.match(violations[0], /Visibility Hidden/);
  assert.equal(softHoldStates[softHoldStates.length - 1], false);

  // 3. Focus loss outside keyboard context still enforces strict graceMs lockout
  hidden = false;
  focused = true;
  guard.reset();
  currentTime = 20000;
  focused = false;
  guard.handleWindowBlur();
  const [strictEntry] = [...timers.values()];
  assert.equal(strictEntry.ms, 650);
  timers.clear();
  strictEntry.fn();
  assert.equal(violations.length, 2);
  assert.match(violations[1], /Window Blur/);
});

test('allows Safari/mobile manual pinch-zoom when innerWidth shrinks with viewportScale while still catching Split View', () => {
  // 1. iPad Safari landscape pinch-zoom 1.8x: innerWidth shrinks to 655 (< 0.72 * 1180) while clientWidth stays 1180
  const safariIpadPinch = evaluateViewportIntegrity({
    innerWidth: 655,
    innerHeight: 455,
    clientWidth: 1180,
    availWidth: 820,
    availHeight: 1180,
    orientationType: 'landscape-primary',
    viewportScale: 1.8,
    isIPad: true,
    lastWidth: 1180,
    lastOrientation: 'landscape',
    lastDpr: 2,
    dpr: 2,
    nowMs: 1000
  });
  assert.equal(safariIpadPinch.violation, false);
  assert.equal(safariIpadPinch.nextWidth, 1180);

  // Un-pinch back to 1.0x
  const safariIpadUnpinch = evaluateViewportIntegrity({
    innerWidth: 1180,
    innerHeight: 820,
    clientWidth: 1180,
    availWidth: 820,
    availHeight: 1180,
    orientationType: 'landscape-primary',
    viewportScale: 1.0,
    isIPad: true,
    lastWidth: safariIpadPinch.nextWidth,
    lastOrientation: safariIpadPinch.nextOrientation,
    lastDpr: 2,
    dpr: 2,
    nowMs: 1400
  });
  assert.equal(safariIpadUnpinch.violation, false);

  // 2. iPad Safari pinch-zoom without clientWidth provided reconstructs layout width via viewportScale
  const safariFallbackPinch = evaluateViewportIntegrity({
    innerWidth: 546,
    innerHeight: 786,
    availWidth: 820,
    availHeight: 1180,
    orientationType: 'portrait-primary',
    viewportScale: 1.5,
    isIPad: true,
    lastWidth: 820,
    lastOrientation: 'portrait',
    lastDpr: 2,
    dpr: 2,
    nowMs: 2000
  });
  assert.equal(safariFallbackPinch.violation, false);
  assert.equal(safariFallbackPinch.nextWidth, 820);

  // 3. Genuine iPad Split View (clientWidth = 585) cannot be bypassed by pinch-zooming in 1.5x
  const splitPlusPinch = evaluateViewportIntegrity({
    innerWidth: 390,
    innerHeight: 546,
    clientWidth: 585,
    availWidth: 820,
    availHeight: 1180,
    orientationType: 'landscape-primary',
    viewportScale: 1.5,
    isIPad: true,
    lastWidth: 1180,
    lastOrientation: 'landscape',
    lastDpr: 2,
    dpr: 2,
    nowMs: 3000
  });
  assert.equal(splitPlusPinch.violation, true);

  // 4. Non-iPad mobile/trackpad pinch-zoom (even if outerWidth tracks innerWidth) does not false-lock
  const mobilePinch = evaluateViewportIntegrity({
    innerWidth: 244,
    innerHeight: 528,
    clientWidth: 390,
    outerWidth: 244,
    availWidth: 390,
    availHeight: 844,
    orientationType: 'portrait-primary',
    viewportScale: 1.6,
    isIPad: false,
    lastWidth: 390,
    lastOuterWidth: 390,
    lastOrientation: 'portrait',
    lastDpr: 3,
    dpr: 3,
    nowMs: 4000
  });
  assert.equal(mobilePinch.violation, false);
});
