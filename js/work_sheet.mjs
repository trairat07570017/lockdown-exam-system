/**
 * Pure utilities for the Expandable Vertical Work Sheet (student)
 * and proportional tall-image framing (teacher).
 */

export const MIN_PAPER_SECTIONS = 1;
export const MAX_PAPER_SECTIONS = 4;

export function clampPaperSections(value) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < MIN_PAPER_SECTIONS) return MIN_PAPER_SECTIONS;
  if (n > MAX_PAPER_SECTIONS) return MAX_PAPER_SECTIONS;
  return n;
}

export function computeSheetHeight(baseSectionHeight, sections) {
  const base = Math.max(240, Math.round(Number(baseSectionHeight) || 400));
  return base * clampPaperSections(sections);
}

/**
 * Determine whether the bottom-most expanded section is empty and safe to remove.
 */
export function canShrinkPaperSection(strokes = [], baseSectionHeight, currentSections) {
  const sec = clampPaperSections(currentSections);
  if (sec <= MIN_PAPER_SECTIONS) return false;
  const base = Math.max(240, Math.round(Number(baseSectionHeight) || 400));
  const boundaryY = (sec - 1) * base - 4;

  for (let i = 0; i < strokes.length; i++) {
    const strk = strokes[i];
    if (!strk || strk.tool === 'eraser') continue;
    const pts = Array.isArray(strk.points) ? strk.points : [];
    for (let j = 0; j < pts.length; j++) {
      if (Number(pts[j]?.y || 0) >= boundaryY) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Decide whether touchstart on the drawing canvas should call preventDefault().
 * Allows 1-finger scrolling when Stylus-Only mode is active, while keeping 0-lag stylus/finger ink.
 */
export function shouldPreventTouchStartForCanvas({
  isActivePhase = false,
  allowTouchDraw = false,
  touches = []
} = {}) {
  if (!isActivePhase) return false;
  if (allowTouchDraw) return true;
  for (let i = 0; i < touches.length; i++) {
    if (touches[i] && touches[i].touchType === 'stylus') {
      return true;
    }
  }
  return false;
}

/**
 * Compute offscreen PNG export canvas dimensions bounded for iPad Safari & Drive upload safety.
 */
export function computeStrokeExportBounds(
  strokes = [],
  { minWidth = 600, minHeight = 400, maxHeight = 3200 } = {}
) {
  let maxX = minWidth;
  let maxY = minHeight;
  strokes.forEach((strk) => {
    const pts = Array.isArray(strk?.points) ? strk.points : [];
    pts.forEach((pt) => {
      if (pt.x + 20 > maxX) maxX = pt.x + 20;
      if (pt.y + 20 > maxY) maxY = pt.y + 20;
    });
  });

  const rawW = Math.ceil(maxX);
  const rawH = Math.ceil(maxY);
  if (rawH <= maxHeight) {
    return { width: rawW, height: rawH, scale: 1 };
  }
  const scale = maxHeight / rawH;
  return {
    width: Math.max(1, Math.round(rawW * scale)),
    height: maxHeight,
    scale
  };
}

/**
 * Compute proportional container height for teacher grading canvas so tall student sheets render full-width.
 */
export function computeAspectBoxHeight(
  naturalWidth,
  naturalHeight,
  containerWidth,
  { minHeight = 360, maxHeight = 2800 } = {}
) {
  const nw = Number(naturalWidth);
  const nh = Number(naturalHeight);
  const cw = Number(containerWidth);
  if (!Number.isFinite(nw) || nw <= 0 || !Number.isFinite(nh) || nh <= 0 || !Number.isFinite(cw) || cw <= 0) {
    return minHeight;
  }
  const scaled = Math.round((nh / nw) * cw);
  return Math.max(minHeight, Math.min(maxHeight, scaled));
}
