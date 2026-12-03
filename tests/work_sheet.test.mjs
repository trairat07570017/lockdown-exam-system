import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MIN_PAPER_SECTIONS,
  MAX_PAPER_SECTIONS,
  clampPaperSections,
  computeSheetHeight,
  canShrinkPaperSection,
  shouldPreventTouchStartForCanvas,
  computeStrokeExportBounds,
  computeAspectBoxHeight
} from '../js/work_sheet.mjs';

test('clampPaperSections and computeSheetHeight enforce 1..4 sections safely', () => {
  assert.equal(clampPaperSections(0), MIN_PAPER_SECTIONS);
  assert.equal(clampPaperSections(-2), MIN_PAPER_SECTIONS);
  assert.equal(clampPaperSections(2.8), 2);
  assert.equal(clampPaperSections(9), MAX_PAPER_SECTIONS);
  assert.equal(computeSheetHeight(450, 3), 1350);
  assert.equal(computeSheetHeight(450, 10), 450 * MAX_PAPER_SECTIONS);
});

test('canShrinkPaperSection allows shrinking only when bottom section has no non-eraser ink', () => {
  const upperInk = [{ tool: 'pen', points: [{ x: 100, y: 120 }, { x: 200, y: 390 }] }];
  assert.equal(canShrinkPaperSection(upperInk, 450, 1), false);
  assert.equal(canShrinkPaperSection(upperInk, 450, 2), true);

  const lowerInk = [...upperInk, { tool: 'pen', points: [{ x: 80, y: 470 }] }];
  assert.equal(canShrinkPaperSection(lowerInk, 450, 2), false);

  // Eraser marks in bottom section shouldn't block shrinking empty space
  const erasedBottom = [...upperInk, { tool: 'eraser', points: [{ x: 80, y: 500 }] }];
  assert.equal(canShrinkPaperSection(erasedBottom, 450, 2), true);
});

test('shouldPreventTouchStartForCanvas permits 1-finger scroll in Stylus-Only mode while blocking lag for stylus and finger-draw', () => {
  assert.equal(shouldPreventTouchStartForCanvas({ isActivePhase: false, allowTouchDraw: true, touches: [] }), false);
  assert.equal(shouldPreventTouchStartForCanvas({ isActivePhase: true, allowTouchDraw: true, touches: [{ touchType: 'direct' }] }), true);
  assert.equal(shouldPreventTouchStartForCanvas({ isActivePhase: true, allowTouchDraw: false, touches: [{ touchType: 'direct' }] }), false);
  assert.equal(shouldPreventTouchStartForCanvas({ isActivePhase: true, allowTouchDraw: false, touches: [{ touchType: 'stylus' }] }), true);
});

test('computeStrokeExportBounds expands cleanly for tall sheets and caps safely above maxHeight', () => {
  const normal = computeStrokeExportBounds([{ points: [{ x: 300, y: 1200 }] }]);
  assert.deepEqual(normal, { width: 600, height: 1220, scale: 1 });

  const huge = computeStrokeExportBounds([{ points: [{ x: 800, y: 4000 }] }], { maxHeight: 2010 });
  assert.equal(huge.height, 2010);
  assert.ok(huge.scale < 1);
  assert.ok(huge.width < 820);
});

test('computeAspectBoxHeight scales teacher canvas container proportionally for tall student images', () => {
  assert.equal(computeAspectBoxHeight(800, 1600, 700), 1400);
  assert.equal(computeAspectBoxHeight(800, 300, 700, { minHeight: 380 }), 380);
  assert.equal(computeAspectBoxHeight(800, 5000, 700, { maxHeight: 2400 }), 2400);
});
