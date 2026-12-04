import { useEffect, useState } from 'react';
import TargetCursor from './vendor/TargetCursor';
import { usePointerEffects } from './App';

export const CURSOR_TARGETS = 'button:not(:disabled), summary, input[type="range"]:not(:disabled), select:not(:disabled), a[href]';

// Keep the effect inside this React island. Streamlit's surrounding native
// controls retain their normal cursor; no cross-frame DOM manipulation is used.
export default function PulseCursor() {
  const eligible = usePointerEffects();
  const [mouseActive, setMouseActive] = useState(false);
  useEffect(() => {
    const move = event => {
      if (event.pointerType && event.pointerType !== 'mouse') return;
      // Keep the I-beam and native text selection in code samples/editable text.
      const nativeTarget = event.target?.closest?.('pre, textarea, input:not([type="range"]), [contenteditable="true"]');
      setMouseActive(!nativeTarget);
    };
    const keyboard = () => setMouseActive(false);
    const leave = () => setMouseActive(false);
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('keydown', keyboard);
    window.addEventListener('blur', leave);
    document.documentElement.addEventListener('pointerleave', leave);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('keydown', keyboard);
      window.removeEventListener('blur', leave);
      document.documentElement.removeEventListener('pointerleave', leave);
    };
  }, []);
  if (!eligible || !mouseActive) return null;
  return <TargetCursor targetSelector={CURSOR_TARGETS} cursorColor="#79dcc5"
    cursorColorOnTarget="#bdece0" blendMode="normal" spinDuration={3}
    hoverDuration={.2} parallaxOn={false} hideDefaultCursor={true}
    size={24} cornerSize={8} thickness={1.5} padding={3} dotSize={3}
    showLabel={false} clickEffect={true}/>;
}
