/** Apply the minimum gap between visible markers, skipping hidden ones. */
export function applyMinGapWithHidden(
  positions: number[],
  minTop: number,
  maxTop: number,
  gap: number,
  hiddenIndices: Set<number>,
  gapMultipliers: number[],
): number[] {
  const n = positions.length;
  if (n === 0) return positions;

  const out = positions.slice();
  let prevVisibleIdx = -1;
  for (let i = 0; i < n; i++) {
    if (hiddenIndices.has(i)) continue;

    if (prevVisibleIdx === -1) {
      out[i] = Math.max(minTop, Math.min(positions[i], maxTop));
    } else {
      const currentGap = gap * gapMultipliers[i];
      const minAllowed = out[prevVisibleIdx] + currentGap;
      out[i] = Math.max(positions[i], minAllowed);
    }
    prevVisibleIdx = i;
  }
  let lastVisibleIdx = -1;
  for (let i = n - 1; i >= 0; i--) {
    if (!hiddenIndices.has(i)) {
      lastVisibleIdx = i;
      break;
    }
  }

  if (lastVisibleIdx >= 0 && out[lastVisibleIdx] > maxTop) {
    out[lastVisibleIdx] = maxTop;

    let nextVisibleIdx = lastVisibleIdx;
    for (let i = lastVisibleIdx - 1; i >= 0; i--) {
      if (hiddenIndices.has(i)) continue;

      const currentGap = gap * gapMultipliers[nextVisibleIdx];
      const maxAllowed = out[nextVisibleIdx] - currentGap;
      out[i] = Math.min(out[i], maxAllowed);
      nextVisibleIdx = i;
    }
  }

  // Clamp all visible markers
  for (let i = 0; i < n; i++) {
    if (hiddenIndices.has(i)) continue;
    if (out[i] < minTop) out[i] = minTop;
    if (out[i] > maxTop) out[i] = maxTop;
  }

  return out;
}
