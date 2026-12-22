'use strict';

// Choose the height at which an undisturbed cubic would cross a corridor.
// Using the actual x-coordinate avoids placing every label at mid-height.
function routeLabelPreferredY(x1, y1, x2, y2, x) {
  if (x1 === x2) return (y1 + y2) / 2;
  const fraction = Math.max(0, Math.min(1, (x - x1) / (x2 - x1)));
  let lo = 0, hi = 1;
  for (let i = 0; i < 32; i++) {
    const t = (lo + hi) / 2, u = 1 - t;
    const px = 1.5 * u * u * t + 1.5 * u * t * t + t * t * t;
    if (px < fraction) lo = t; else hi = t;
  }
  const t = (lo + hi) / 2;
  return y1 + (y2 - y1) * (3 * t * t - 2 * t * t * t);
}

// One dimension per corridor: measure the real button heights and place them
// in preferred order. If capacity is insufficient, grow the drawing surface
// rather than overlapping or clipping labels.
function packRouteLabels(labels, top, bottom, gap = 8) {
  const sorted = [...labels].sort((a, b) => a.preferredY - b.preferredY || String(a.id).localeCompare(String(b.id)));
  const total = sorted.reduce((sum, label) => sum + label.height, 0) + Math.max(0, sorted.length - 1) * gap;
  const requiredBottom = Math.max(bottom, top + total);
  let edge = top;
  const placed = sorted.map(label => {
    const y = Math.max(label.preferredY, edge + label.height / 2);
    edge = y + label.height / 2 + gap;
    return { ...label, y };
  });
  edge = requiredBottom;
  for (let i = placed.length - 1; i >= 0; i--) {
    const label = placed[i];
    label.y = Math.min(label.y, edge - label.height / 2);
    edge = label.y - label.height / 2 - gap;
  }
  return { placed, requiredBottom };
}

// Both cubic segments meet at the center of the actual label.
function routePathThroughLabel(x1, y1, x2, y2, x, y) {
  const left = (x1 + x) / 2, right = (x + x2) / 2;
  return 'M ' + x1 + ' ' + y1 + ' C ' + left + ' ' + y1 + ', ' + left + ' ' + y + ', ' + x + ' ' + y +
    ' C ' + right + ' ' + y + ', ' + right + ' ' + y2 + ', ' + x2 + ' ' + y2;
}

if (typeof module !== 'undefined' && module.exports) module.exports = { routeLabelPreferredY, packRouteLabels, routePathThroughLabel };
