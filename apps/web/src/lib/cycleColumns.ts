// Measure the scrollport, including the space left after classic scrollbars.
// Give up to 20 px of spare label width to the last complete day.
export function cycleColumns(width: number, count: number) {
  const minLabel = 136;
  const minDay = 142;
  const capacity = Math.floor((width - minLabel) / minDay);
  const visible = Math.max(1, Math.min(count, capacity));
  const label = width < 600 ? minLabel : Math.min(156, width - visible * minDay);
  const day = Math.max(minDay, Math.min(216, (width - label) / visible));
  return { label, day, total: label + count * day };
}
