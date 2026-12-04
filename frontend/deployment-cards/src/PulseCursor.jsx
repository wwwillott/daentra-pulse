import { useEffect, useState } from 'react';
import TargetCursor from './vendor/TargetCursor';
import { usePointerEffects } from './App';

export const CURSOR_TARGETS =
  '.scope-node, .source-icon-btn, .wire-globe-btn, button:not(:disabled), summary, input[type="range"]:not(:disabled), select:not(:disabled), a[href]';

export default function PulseCursor() {
  const eligible = usePointerEffects();
  const [mouseActive, setMouseActive] = useState(false);
  useEffect(() => {
    const move = event => {
      if (event.pointerType && event.pointerType !== 'mouse') return;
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
  return (
    <TargetCursor
      targetSelector={CURSOR_TARGETS}
      cursorColor="#3df5a7"
      cursorColorOnTarget="#b8ffdf"
      blendMode="normal"
      spinDuration={3}
      hoverDuration={0.18}
      parallaxOn={false}
      hideDefaultCursor={true}
      size={22}
      cornerSize={7}
      thickness={1.5}
      padding={4}
      dotSize={3}
      showLabel={false}
      clickEffect={true}
    />
  );
}
