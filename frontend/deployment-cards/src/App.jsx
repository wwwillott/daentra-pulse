import { useEffect, useState } from 'react';
import SpotlightCard from './vendor/SpotlightCard';
import './app.css';

export const priorityTier = score => score >= 75 ? 'High' : score >= 45 ? 'Review' : 'Monitor';
const number = value => new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value);
const finite = value => Number.isFinite(Number(value)) ? Number(value) : 0;

export function normalizeClinics(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 3).map((clinic, index) => ({
    id: String(clinic?.id ?? index),
    name: String(clinic?.name || 'Unnamed clinic'),
    city: String(clinic?.city || ''),
    specialty: String(clinic?.specialty || ''),
    priority: Math.min(100, Math.max(0, finite(clinic?.priority_score))),
    operatories: Math.max(0, finite(clinic?.estimated_operatories)),
    gpus: Math.max(0, finite(clinic?.dynamic_gpus)),
    brief: String(clinic?.action_brief || 'Review estimated capacity before planning a deployment.'),
  }));
}

export function usePointerEffects() {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    const pointer = matchMedia('(hover: hover) and (pointer: fine)');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setEnabled(pointer.matches && !reduced.matches && !document.hidden);
    update();
    pointer.addEventListener('change', update);
    reduced.addEventListener('change', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      pointer.removeEventListener('change', update);
      reduced.removeEventListener('change', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return enabled;
}

export default function App({ clinics: input = [] }) {
  const clinics = normalizeClinics(input);
  const effects = usePointerEffects();
  if (!clinics.length) return <p className="empty-state">No clinics match this selection.</p>;
  return <section className="deployment-stack" aria-label="Top clinic deployment recommendations">
    {clinics.map((clinic, index) => {
      const tier = priorityTier(clinic.priority);
      return <SpotlightCard key={clinic.id} className="deployment-card" role="article"
        aria-labelledby={`clinic-title-${index}`} enabled={effects} spotlightColor="#79dcc5"
        intensity={0.065} borderGlow={0.3} spotlightSize={240} smoothing={0.12}
        proximity={0} ambient={false} flare={false} grain={0}
        style={{ '--spotlight-card-surface': 'rgba(18, 27, 35, .8)',
          '--spotlight-card-border': 'rgba(172, 194, 207, .16)', '--spotlight-card-shadow': 'none' }}>
        <div className="card-heading">
          <span className="rank"><span className="sr-only">Rank </span>{String(index + 1).padStart(2, '0')}</span>
          <h4 id={`clinic-title-${index}`}>{clinic.name}</h4>
          <div className={`score score-${tier.toLowerCase()}`}>
            <span className="sr-only">Priority score </span><span>{(Math.floor(clinic.priority * 10) / 10).toFixed(1)}</span><span className="sr-only"> out of 100</span><small>{tier}</small>
          </div>
        </div>
        <p className="clinic-context">{[clinic.city, clinic.specialty].filter(Boolean).join(' · ')}</p>
        <dl className="clinic-numbers">
          <div><dt>Est. operatories</dt><dd>{number(clinic.operatories)}</dd></div>
          <div><dt>Planned GPUs</dt><dd>{number(clinic.gpus)}</dd></div>
        </dl>
        <details className="deployment-detail">
          <summary><span>Deployment brief<span className="sr-only"> for {clinic.name}</span></span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m5 6 3 3 3-3" /></svg></summary>
          <p>{clinic.brief}</p>
        </details>
      </SpotlightCard>;
    })}
  </section>;
}
