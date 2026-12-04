import { useEffect, useRef, useState } from 'react';

export function usePlayback(chapter, duration = 7500, reducedProgress = 1) {
  const [progress, setProgress] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [speed, setSpeed] = useState(1);
  const clock = useRef(0);
  useEffect(() => {
    const query = matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => { setReduced(query.matches); if(query.matches) { setPlaying(false); clock.current=reducedProgress; setProgress(reducedProgress); } };
    update(); query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [reducedProgress]);
  useEffect(() => { clock.current = reduced ? reducedProgress : 0; setProgress(clock.current); setPlaying(false); }, [chapter, reduced, reducedProgress]);
  useEffect(() => {
    const hide = () => { if (document.hidden) setPlaying(false); };
    document.addEventListener('visibilitychange', hide);
    return () => document.removeEventListener('visibilitychange', hide);
  }, []);
  useEffect(() => {
    if (!playing || reduced) return;
    let frame, previous;
    const tick = now => {
      const elapsed = previous === undefined ? 0 : Math.min(now-previous, 80);
      previous=now;
      clock.current = Math.min(1, clock.current + elapsed*speed/duration);
      setProgress(clock.current);
      if(clock.current < 1) frame=requestAnimationFrame(tick); else setPlaying(false);
    };
    frame=requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, reduced, speed, duration]);
  return { progress, playing, reduced, speed, setSpeed,
    toggle: () => { if(clock.current >= 1) { clock.current=0; setProgress(0); } setPlaying(v=>!v); },
    replay: () => { clock.current=reduced ? reducedProgress : 0; setProgress(clock.current); setPlaying(!reduced); },
    pause: () => setPlaying(false),
    seek: n => { setPlaying(false); clock.current=Math.max(0,Math.min(1,n)); setProgress(clock.current); },
    scrub: n => { if(reduced) return; setPlaying(false); clock.current=n; setProgress(n); } };
}
