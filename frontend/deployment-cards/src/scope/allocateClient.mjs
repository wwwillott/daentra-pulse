// Exact client-side mirror of src/allocator.py and src/dashboard.py specialty filtering.

const DENTAL_RE = /dental|dentistry|oral surgery/i;
const MEDICAL_RE = /medical|primary care|urgent|immediate|multi.specialty/i;

export function filterClinicsBySpecialty(clinics, specialty = 'All') {
  if (!Array.isArray(clinics)) return [];
  if (specialty === 'All') return clinics;
  const matcher = specialty === 'Dental' ? DENTAL_RE : MEDICAL_RE;
  return clinics.filter(clinic => matcher.test(String(clinic?.specialty || '')));
}

export function allocateClient(clinicsInput, surgeMultiplier, params = {}, constants = {}) {
  const surge = Math.min(2.25, Math.max(0.75, Number.isFinite(Number(surgeMultiplier)) ? Number(surgeMultiplier) : 1.0));
  const w1 = Math.max(0, Number.isFinite(Number(params.w1)) ? Number(params.w1) : 1);
  const w2 = Math.max(0, Number.isFinite(Number(params.w2)) ? Number(params.w2) : 1);
  const w3 = Math.max(0, Number.isFinite(Number(params.w3)) ? Number(params.w3) : 1);
  const alpha = Math.max(0, Number.isFinite(Number(params.alpha)) ? Number(params.alpha) : 1);
  const gamma = Math.max(0, Number.isFinite(Number(params.gamma)) ? Number(params.gamma) : 1);

  const gpuPerOp = Number.isFinite(Number(constants.gpu_per_operatory)) ? Number(constants.gpu_per_operatory) : 0.5;
  const rate = Number.isFinite(Number(constants.rate)) ? Number(constants.rate) : 1.15;
  const staticMult = Number.isFinite(Number(constants.static_multiplier)) ? Number(constants.static_multiplier) : 1.85;
  const hoursPerMonth = Number.isFinite(Number(constants.hours)) ? Number(constants.hours) : 730;

  const list = Array.isArray(clinicsInput) ? clinicsInput : [];
  const opsList = list.map(c => Math.max(0, Number.isFinite(Number(c?.estimated_operatories)) ? Number(c.estimated_operatories) : 0));
  const maxOps = opsList.length ? Math.max(...opsList, 1) : 1;
  const reference = w1 * 2.25 + w2 * Math.log1p(maxOps) + w3 * 0.98;

  let dynamicTotal = 0;
  let staticTotal = 0;
  let baseSum = 0;
  let highPriorityCount = 0;

  const ranked = list.map((clinic, idx) => {
    const ops = opsList[idx];
    const shortage = Math.max(0, Number.isFinite(Number(clinic?.shortage_index)) ? Number(clinic.shortage_index) : 0);
    const base = ops * gpuPerOp;
    const raw = w1 * surge + w2 * Math.log1p(ops) + w3 * shortage;
    const priority = reference ? Math.min(100, Math.max(0, (100 * raw) / reference)) : 0;
    const dynamicGpus = Math.ceil(base * (1 + alpha * Math.max(0, surge - 1)) + gamma);
    const staticGpus = Math.ceil(base * staticMult);
    dynamicTotal += dynamicGpus;
    staticTotal += staticGpus;
    baseSum += base;
    if (priority >= 75) highPriorityCount += 1;
    const dynamicMonthlyUsd = Math.round(dynamicGpus * hoursPerMonth * rate * 100) / 100;
    const staticMonthlyUsd = Math.round(staticGpus * hoursPerMonth * rate * 100) / 100;
    return {
      ...clinic,
      estimated_operatories: ops,
      shortage_index: shortage,
      priority_score: priority,
      dynamic_gpus: dynamicGpus,
      static_gpus: staticGpus,
      dynamic_monthly_usd: dynamicMonthlyUsd,
      static_monthly_usd: staticMonthlyUsd,
      monthly_savings_usd: Math.round((staticMonthlyUsd - dynamicMonthlyUsd) * 100) / 100,
      action_brief:
        `Review ${Math.trunc(ops)} estimated operatories for passive charting deployment; ` +
        `plan ${dynamicGpus} GPUs for a ${surge.toFixed(2)}x demand scenario. ` +
        `Staffing pressure proxy ${shortage.toFixed(2)}.`,
    };
  });

  ranked.sort((a, b) => b.priority_score - a.priority_score);

  const hours = (staticTotal - dynamicTotal) * hoursPerMonth;
  const monthlySavingsUsd = Math.round(hours * rate * 100) / 100;
  const dynamicMonthlyCostUsd = Math.round(dynamicTotal * hoursPerMonth * rate * 100) / 100;
  const staticMonthlyCostUsd = Math.round(staticTotal * hoursPerMonth * rate * 100) / 100;
  const totalOperatories = opsList.reduce((acc, v) => acc + v, 0);
  const predictedLoad = baseSum * surge;
  const metrics = {
    static_gpus_required: staticTotal,
    dynamic_gpus_allocated: dynamicTotal,
    gpu_hours_saved_monthly: hours,
    monthly_cost_savings_usd: monthlySavingsUsd,
    annual_savings_usd: Math.round(monthlySavingsUsd * 12 * 100) / 100,
    dynamic_monthly_cost_usd: dynamicMonthlyCostUsd,
    static_monthly_cost_usd: staticMonthlyCostUsd,
    dynamic_hourly_cost_usd: Math.round(dynamicTotal * rate * 100) / 100,
    static_hourly_cost_usd: Math.round(staticTotal * rate * 100) / 100,
    cost_per_operatory_monthly_usd: totalOperatories ? Math.round((dynamicMonthlyCostUsd / totalOperatories) * 100) / 100 : 0,
    cost_per_clinic_monthly_usd: list.length ? Math.round((dynamicMonthlyCostUsd / list.length) * 100) / 100 : 0,
    hourly_rate: rate,
    hours_per_month: hoursPerMonth,
    sla_headroom_pct: predictedLoad ? (100 * (dynamicTotal - predictedLoad)) / predictedLoad : 0,
    high_priority_count: highPriorityCount,
    total_operatories: totalOperatories,
    clinic_count: list.length,
  };

  const today = new Date();
  const forecast = Array.from({ length: 14 }, (_, day) => {
    const projected = Math.min(
      2.25,
      Math.max(0.75, 1 + (surge - 1) * Math.exp(-day / 10) + 0.06 * Math.sin((2 * Math.PI * day) / 7))
    );
    const total = opsList.reduce(
      (sum, ops) => sum + Math.ceil(ops * gpuPerOp * (1 + alpha * Math.max(0, projected - 1)) + gamma),
      0
    );
    const d = new Date(today.getTime() + day * 86400000);
    return {
      date: d.toISOString().slice(0, 10),
      static_gpus: staticTotal,
      dynamic_gpus: total,
      static_daily_usd: Math.round(staticTotal * 24 * rate * 100) / 100,
      dynamic_daily_usd: Math.round(total * 24 * rate * 100) / 100,
      projected_surge: projected,
    };
  });

  return { clinics: ranked, metrics, forecast };
}
