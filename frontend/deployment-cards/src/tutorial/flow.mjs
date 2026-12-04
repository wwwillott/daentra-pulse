// A single normalized timeline drives every step, including scrubbing/replay.
export function flowFrame(progress, count) {
  const value = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  const total = Math.max(1, count);
  const raw = value * total;
  const nearest = Math.round(raw);
  const position = Math.abs(raw-nearest)<1e-10 ? nearest : raw;
  const index = Math.min(total - 1, Math.floor(position));
  return { index, progress: value === 1 ? 1 : position - index };
}

export function stepPosition(index, count) {
  return Math.max(0, Math.min(count - 1, index)) / Math.max(1, count);
}
