import { useEffect, useRef } from 'preact/hooks';

type Mode = 'gate' | 'reveal' | 'day';

// Draw the folds in normalized coordinates so the same fabric spans the
// phone, a wide login screen and the much shorter lesson header.
export function Silk({
  mode = 'day',
  focus = 0,
}: {
  mode?: Mode;
  focus?: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const light = useRef(focus);
  light.current = focus;
  useEffect(() => {
    const canvas = ref.current!,
      ctx = canvas.getContext('2d');
    if (!ctx) return;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const start = performance.now();
    let w = 0,
      h = 0,
      frame = 0,
      last = -100,
      interval = mode === 'reveal' ? 16 : 32,
      visible = true,
      x = 0,
      target = 0,
      glow = 0;
    const still = () =>
      motion.matches ||
      document.documentElement.classList.contains('quiet-motion');
    function paint(now: number) {
      const t = still() ? 1 : 1.2 + (now - start) * 0.00074;
      x += (target - x) * 0.12;
      glow += (light.current - glow) * 0.08;
      ctx!.globalAlpha = mode === 'gate' ? 0.84 + 0.16 * glow : 1;
      draw(
        ctx!,
        w,
        h,
        t,
        mode,
        x + 0.43 * glow,
        Math.min(1, (now - start) / 1040),
      );
    }
    function tick(now: number) {
      if (now - last >= interval) {
        const before = performance.now();
        paint(now);
        last = now;
        // On slower devices leave time for scrolling and input instead of chasing frames.
        if (mode !== 'reveal')
          interval = Math.min(
            96,
            Math.max(32, interval * 0.8 + (performance.now() - before) * 1.4),
          );
      }
      frame = requestAnimationFrame(tick);
    }
    function refresh() {
      cancelAnimationFrame(frame);
      if (document.hidden || !visible) return;
      paint(performance.now());
      if (!still()) frame = requestAnimationFrame(tick);
    }
    const resize = new ResizeObserver(() => {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      const d = Math.min(devicePixelRatio, 2, 1600 / Math.max(1, w));
      canvas.width = Math.round(w * d);
      canvas.height = Math.round(h * d);
      ctx.setTransform(d, 0, 0, d, 0, 0);
      refresh();
    });
    const observer = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      refresh();
    });
    const prefs = new MutationObserver(refresh);
    const move = (e: PointerEvent) => {
      if (!still()) target = e.clientX / window.innerWidth - 0.5;
    };
    const rest = () => (target = 0);
    const parent = canvas.parentElement!;
    parent.addEventListener('pointermove', move);
    parent.addEventListener('pointerleave', rest);
    parent.addEventListener('pointerup', rest);
    resize.observe(canvas);
    observer.observe(canvas);
    prefs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
    document.addEventListener('visibilitychange', refresh);
    motion.addEventListener('change', refresh);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      observer.disconnect();
      prefs.disconnect();
      document.removeEventListener('visibilitychange', refresh);
      motion.removeEventListener('change', refresh);
      parent.removeEventListener('pointermove', move);
      parent.removeEventListener('pointerleave', rest);
      parent.removeEventListener('pointerup', rest);
    };
  }, [mode]);
  return <canvas class={'ny-silk silk-' + mode} aria-hidden="true" ref={ref} />;
}

function draw(
  c: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  mode: Mode,
  offset: number,
  progress: number,
) {
  c.clearRect(0, 0, w, h);
  const day = mode === 'day',
    reveal = mode === 'reveal',
    pi = Math.PI;
  const p = progress * progress * (3 - 2 * progress);
  if (reveal) c.globalCompositeOperation = 'lighter';
  for (let k = 0; k < (reveal ? 1 : day ? 2 : 3); k++) {
    const a = 1.1 * Math.sin(t * 0.43) + k * 1.5 + offset * 0.7;
    const count = day ? 78 : 126;
    const steps = day ? 38 : 58;
    const sinA = Math.sin(a),
      cosA = Math.cos(a);
    for (let j = 1; j < count; j++) {
      const q = j / count,
        b =
          0.5 + 0.5 * Math.cos(q * pi * 2.42 + 1.35 + 0.3 * Math.sin(t * 0.5)),
        m = b ** 5,
        l = b ** 17;
      c.beginPath();
      for (let n = 0; n <= steps; n++) {
        const u = n / steps;
        let y: number;
        if (!day && !reveal) {
          y =
            (k === 1 ? 0.245 : 0.2) +
            0.105 * Math.sin(u * 4.85 + 1.12 * q + a * 0.75) +
            0.047 * Math.sin(u * 6.4 - 2 * q - a * 0.42) +
            0.21 * (q - 0.5) +
            0.035 * Math.cos(a + u * 5.2);
          if (k === 2) y = 0.955 - 0.4 * (y - 0.2);
        } else if (day) {
          y =
            0.57 +
            0.16 * Math.cos(4.5 * u + 0.5 * q + a) +
            0.105 * Math.sin(6 * u - q * 2.7 + 0.58 * cosA) +
            0.32 * (q - 0.5) * Math.sin(5.5 * u + k * 1.1 + 0.44 * sinA) +
            0.07 * k +
            0.055 * Math.sin(7 * u + 1.4 * q + sinA);
        } else {
          y =
            0.175 +
            1.14 * p +
            0.087 * Math.sin(4.85 * u + 0.54 + 2.9 * p) +
            0.069 * Math.sin(6.4 * u - 1.6 - p * 3.1) +
            0.09 * (0.5 - u) * Math.sin(p * 5) +
            0.252 *
              (1 - q) *
              (0.78 + 0.29 * Math.cos(5.1 * u + 1.8 * p + q * 1.4)) -
            0.12 +
            0.038 * Math.sin(u * 5.3 - 3 * q + 4 * p);
        }
        c.lineTo((k === 2 ? 1 - u : u) * w, y * h);
      }
      const alpha =
        (reveal ? 0.44 : k === 0 ? 0.55 : k === 1 ? 0.83 : 0.28) *
        (0.42 + 0.53 * b) *
        Math.sqrt(Math.sin(q * pi));
      c.strokeStyle =
        'rgba(' +
        Math.round(86 + 153 * m) +
        ',' +
        Math.round(11 + 60 * m + 65 * l) +
        ',' +
        Math.round(38 + 52 * m + 58 * l) +
        ',' +
        alpha +
        ')';
      c.lineWidth = reveal ? 1.4 : j % 5 === 0 ? 1.24 : 0.83;
      c.stroke();
    }
  }
}
