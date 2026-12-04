import { useEffect, useRef, useState } from 'react';
import CrystalizedBall from '../vendor/CrystalizedBall.jsx';

const SPHERE_FILL_RATIO = 0.86;
const TILT_X = (22 * Math.PI) / 180;
const TILT_Z = (-14 * Math.PI) / 180;
const IDLE_SPIN_RAD_S = 0.14;
const HOVER_SPIN_DURATION_MS = 1650;
const HOVER_SPIN_RAD = Math.PI * 2.35;

const LAT_PARALLELS = [-60, -30, 0, 30, 60];
const LON_MERIDIANS = Array.from({ length: 12 }, (_, idx) => idx * 30);

function easeOutSpin(t) {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - (1 - clamped) ** 4.5;
}

function projectSpherePoint(latDeg, lonRad, spinRad) {
  const lat = (latDeg * Math.PI) / 180;
  const lon = lonRad + spinRad;
  const cosLat = Math.cos(lat);
  const sinLat = Math.sin(lat);

  // Rotate around polar Y axis
  const x0 = cosLat * Math.sin(lon);
  const y0 = sinLat;
  const z0 = cosLat * Math.cos(lon);

  // Axial pitch around X
  const cosX = Math.cos(TILT_X);
  const sinX = Math.sin(TILT_X);
  const y1 = y0 * cosX - z0 * sinX;
  const z1 = y0 * sinX + z0 * cosX;

  // Axial obliquity roll around Z
  const cosZ = Math.cos(TILT_Z);
  const sinZ = Math.sin(TILT_Z);
  const x2 = x0 * cosZ - y1 * sinZ;
  const y2 = x0 * sinZ + y1 * cosZ;

  // Subtle perspective projection matching 3D globe depth
  const depth = 3.2;
  const persp = depth / (depth - z1);
  return { x: x2 * persp, y: -y2 * persp, z: z1 };
}

function drawHemisphereCurves(ctx, cx, cy, radius, curves, frontPass, hovered) {
  for (const curve of curves) {
    ctx.beginPath();
    let drawing = false;
    for (const pt of curve.points) {
      const visible = frontPass ? pt.z >= 0 : pt.z < 0;
      const sx = cx + pt.x * radius;
      const sy = cy + pt.y * radius;
      if (visible) {
        if (!drawing) {
          ctx.moveTo(sx, sy);
          drawing = true;
        } else {
          ctx.lineTo(sx, sy);
        }
      } else {
        drawing = false;
      }
    }

    if (frontPass) {
      ctx.strokeStyle = curve.major
        ? hovered
          ? 'rgba(61, 245, 167, 0.96)'
          : 'rgba(61, 245, 167, 0.72)'
        : hovered
          ? 'rgba(121, 232, 200, 0.78)'
          : 'rgba(121, 232, 200, 0.48)';
      ctx.lineWidth = curve.major ? 1.25 : 0.9;
    } else {
      ctx.strokeStyle = hovered ? 'rgba(121, 232, 200, 0.24)' : 'rgba(121, 232, 200, 0.14)';
      ctx.lineWidth = 0.75;
    }
    ctx.stroke();
  }
}

function buildLatLonCurves(spinRad) {
  const curves = [];
  for (const latDeg of LAT_PARALLELS) {
    const points = [];
    for (let s = 0; s <= 64; s += 1) {
      const lonRad = (s / 64) * Math.PI * 2;
      points.push(projectSpherePoint(latDeg, lonRad, spinRad));
    }
    curves.push({ major: latDeg === 0, points });
  }
  for (const lonDeg of LON_MERIDIANS) {
    const lonRad = (lonDeg * Math.PI) / 180;
    const points = [];
    for (let s = 0; s <= 48; s += 1) {
      const latDeg = -82 + (s / 48) * 164;
      points.push(projectSpherePoint(latDeg, lonRad, spinRad));
    }
    curves.push({ major: lonDeg === 0 || lonDeg === 180, points });
  }
  return curves;
}

/**
 * Corner trigger for the market demand map: combines the React Bits CrystalizedBall
 * particle orb with a 3D rotating latitude/longitude wireframe sphere.
 */
export default function WireGlobeButton({ onClick }) {
  const canvasRef = useRef(null);
  const [hovered, setHovered] = useState(false);
  const hoveredRef = useRef(false);
  const spinStateRef = useRef({
    baseAngle: 0.35,
    impulseStart: -1,
    lastImpulseOffset: 0,
  });

  useEffect(() => {
    hoveredRef.current = hovered;
  }, [hovered]);

  const triggerSpinImpulse = () => {
    setHovered(true);
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    const state = spinStateRef.current;
    state.baseAngle += state.lastImpulseOffset;
    state.lastImpulseOffset = 0;
    state.impulseStart = now;
  };

  const endHover = () => {
    setHovered(false);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let rafId = 0;
    let lastTime = performance.now();

    const syncSize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      return { width: rect.width || 1, height: rect.height || 1, dpr };
    };

    const draw = now => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;

      const state = spinStateRef.current;
      if (!reducedMotion) {
        state.baseAngle += dt * IDLE_SPIN_RAD_S;
      }

      let impulseOffset = 0;
      if (state.impulseStart >= 0 && !reducedMotion) {
        const progress = (now - state.impulseStart) / HOVER_SPIN_DURATION_MS;
        if (progress >= 1) {
          state.baseAngle += HOVER_SPIN_RAD;
          state.impulseStart = -1;
          state.lastImpulseOffset = 0;
        } else {
          impulseOffset = HOVER_SPIN_RAD * easeOutSpin(progress);
          state.lastImpulseOffset = impulseOffset;
        }
      }

      const totalAngle = state.baseAngle + impulseOffset;
      const { width, height, dpr } = syncSize();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const cx = width / 2;
      const cy = height / 2;
      const radius = (SPHERE_FILL_RATIO * Math.min(width, height)) / 2;

      const curves = buildLatLonCurves(totalAngle);
      drawHemisphereCurves(ctx, cx, cy, radius, curves, false, hoveredRef.current);
      drawHemisphereCurves(ctx, cx, cy, radius, curves, true, hoveredRef.current);

      // Outer wireframe meridian rim and polar axis ticks
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.strokeStyle = hoveredRef.current ? 'rgba(61, 245, 167, 0.85)' : 'rgba(121, 232, 200, 0.45)';
      ctx.lineWidth = 1.1;
      ctx.stroke();

      const north = projectSpherePoint(90, 0, totalAngle);
      const south = projectSpherePoint(-90, 0, totalAngle);
      ctx.beginPath();
      ctx.moveTo(cx + north.x * radius * 1.07, cy + north.y * radius * 1.07);
      ctx.lineTo(cx + north.x * radius * 0.94, cy + north.y * radius * 0.94);
      ctx.moveTo(cx + south.x * radius * 1.07, cy + south.y * radius * 1.07);
      ctx.lineTo(cx + south.x * radius * 0.94, cy + south.y * radius * 0.94);
      ctx.strokeStyle = 'rgba(61, 245, 167, 0.65)';
      ctx.lineWidth = 1.25;
      ctx.stroke();

      if (!reducedMotion) {
        rafId = requestAnimationFrame(draw);
      }
    };

    const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => draw(performance.now())) : null;
    resizeObserver?.observe(canvas);
    rafId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
    };
  }, []);

  return (
    <button
      type="button"
      className={`wire-globe-btn${hovered ? ' is-hovered' : ''}`}
      onClick={onClick}
      onPointerEnter={triggerSpinImpulse}
      onPointerLeave={endHover}
      onFocus={triggerSpinImpulse}
      onBlur={endHover}
      aria-label="Open clinic demand map"
      title="Open 3D clinic demand map"
    >
      <div className="wire-globe-orb" aria-hidden="true">
        <CrystalizedBall
          preset="aurora"
          color="#3df5a7"
          size={SPHERE_FILL_RATIO}
          motion="orbit"
          particleCount={6500}
          particleShape="round"
          crackle={0.5}
          flares={0.45}
          glow={0.85}
          sparks={0.45}
          haze={0.65}
          speed={hovered ? 1.55 : 0.85}
          dustSpeed={hovered ? 1.65 : 0.85}
          interactive
          hoverStrength={0.75}
          intro={false}
        />
      </div>
      <canvas ref={canvasRef} className="wire-globe-latlon" aria-hidden="true" />
      <span className="wire-globe-hint">MAP</span>
    </button>
  );
}
