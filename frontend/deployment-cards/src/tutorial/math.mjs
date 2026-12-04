// Mirrors src/allocator.py; parity tests compare these results with Python fixtures.
export function calculateAllocation(e, c) {
  const base = e.operatories * c.gpu_per_operatory;
  const terms = [e.w1 * e.surge, e.w2 * Math.log1p(e.operatories), e.w3 * e.shortage];
  const reference = e.w1 * 2.25 + e.w2 * Math.log1p(Math.max(e.max_operatories, 1)) + e.w3 * .98;
  const score = reference ? Math.min(100, Math.max(0, 100 * terms.reduce((a,b) => a+b, 0) / reference)) : 0;
  const dynamic = Math.ceil(base * (1 + e.alpha * Math.max(0, e.surge - 1)) + e.gamma);
  const fixed = Math.ceil(base * c.static_multiplier);
  return { score, terms, reference, dynamic, static: fixed, savings: (fixed - dynamic) * c.hours * c.rate,
    headroom: base * e.surge ? 100 * (dynamic - base * e.surge) / (base * e.surge) : 0 };
}

export const fmt = (n, digits = 2) => Number(n ?? 0).toLocaleString('en-US', { maximumFractionDigits: digits });
export const clamp = n => Math.max(0, Math.min(1, n));
export const ease = n => 1 - Math.pow(1 - clamp(n), 3);
export function linePath(values, width = 650, height = 190, min = 0, max = 100) {
  return values.map((n,i) => `${i ? 'L' : 'M'}${(i * width / Math.max(1,values.length-1)).toFixed(2)},${(height - (n-min)/(max-min || 1)*height).toFixed(2)}`).join(' ');
}
