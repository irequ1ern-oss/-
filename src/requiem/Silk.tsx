import { useEffect, useRef } from 'preact/hooks';

// The three layers of the NYX entrance share a single, bounded drawing surface.
export function Silk({ compact = false, entering = false, focus = 0 }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const energy = useRef(0);
  energy.current = focus;
  useEffect(() => {
    const canvas = ref.current!;
    const c = canvas.getContext('2d');
    if (!c) return;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    const host = canvas.parentElement!;
    let w = 0, h = 0, frame = 0, last = -100, x = 0, y = 0, px = 0, py = 0, shine = 0;
    const start = performance.now();
    const still = () => reduce.matches || document.documentElement.classList.contains('quiet-motion');
    function move(e: PointerEvent) {
      const box = canvas.getBoundingClientRect();
      x = (e.clientX - box.left) / w - .5;
      y = (e.clientY - box.top) / h - .5;
    }
    function reset() { x = y = 0; }
    function draw(now: number) {
      if (!c || !w || !h || document.hidden) return;
      const t = still() ? 1 : 1.2 + (now - start) * .00074;
      const p = compact ? 1 : entering ? Math.min(1, (now-start)/820) : 0;
      px += (x - px) * .11;
      py += (y - py) * .11;
      shine += (energy.current - shine) * .1;
      c.clearRect(0, 0, w, h);
      for (let k = 0; k < (compact ? 2 : 3); k++) {
        c.save();
        if (k === 2) { c.translate(w, h); c.rotate(Math.PI); }
        const amp = k === 2 ? .4 : 1;
        const base = k === 2 ? .045 : k ? .245 : .20;
        const a = 1.1 * Math.sin(t*.43) + k*1.5 + px*.7;
        const strands = compact ? 72 : 126;
        for (let j = 0; j <= strands; j++) {
          const q = j/strands;
          const b = .5 + .5*Math.cos(q*Math.PI*2.42 + 1.35 + .3*Math.sin(t*.5));
          const m = b**5, l = b**17;
          c.beginPath();
          for (let n = 0; n <= 54; n++) {
            const u = n/54;
            const v = base + amp*(.105*Math.sin(u*4.85+1.12*q+a*.75)
              + .047*Math.sin(u*6.4-2*q-a*.42) + .21*(q-.5)
              + .035*Math.cos(a+u*5.2) + py*.052 + shine*.022);
            c.lineTo(w*u, h*(compact ? v*1.55 : v+p*(k === 2 ? .06 : -.11)));
          }
          const opacity = [ .52, .83, .28 ][k]*(.42+.53*b)*Math.sin(q*Math.PI)**.5;
          c.strokeStyle = 'rgba('+Math.round(86+153*m)+','+Math.round(11+60*m+65*l)+','+
            Math.round(38+52*m+58*l)+','+opacity+')';
          c.lineWidth = j%5 === 0 ? 1.24 : .83;
          c.stroke();
        }
        c.restore();
      }
      if (entering && !still()) {
        const f = p*p*(3-2*p);
        c.save();
        c.globalCompositeOperation = 'lighter';
        for (let i = 0; i <= 144; i++) {
          const q = i/144, peak = (.5+.5*Math.cos(q*11.8+.38))**5;
          c.beginPath();
          for (let n = 0; n <= 56; n++) {
            const u = n/56;
            const crest = .195+1.2*f+.087*Math.sin(4.85*u+.54+2.9*f)
              +.069*Math.sin(6.4*u-1.6-f*3.1)+.09*(.5-u)*Math.sin(f*5);
            c.lineTo(u*w,h*(crest+(1-q)*.252*(.78+.29*Math.cos(5.1*u+1.8*f+q*1.4))
              -.12+.038*Math.sin(u*5.3-3*q+4*f)));
          }
          c.strokeStyle = 'rgba(230,96,132,'+((.08+.31*peak)*Math.sin(Math.PI*q)**.62*Math.sin(Math.PI*f))+')';
          c.stroke();
        }
        c.restore();
      }
    }
    function tick(now: number) {
      if (document.hidden || still() || compact) return;
      if (now - last >= (entering ? 16 : 33)) { draw(now); last = now; }
      frame = requestAnimationFrame(tick);
    }
    function fit() {
      cancelAnimationFrame(frame);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(1700000 / Math.max(1,w*h)));
      canvas.width = Math.round(w*ratio);
      canvas.height = Math.round(h*ratio);
      c!.setTransform(ratio,0,0,ratio,0,0);
      draw(performance.now());
      if (!compact && !still() && !document.hidden) frame = requestAnimationFrame(tick);
    }
    const observer = new ResizeObserver(fit);
    observer.observe(canvas);
    reduce.addEventListener('change', fit);
    document.addEventListener('visibilitychange', fit);
    if (!compact) {
      host.addEventListener('pointermove', move);
      host.addEventListener('pointerleave', reset);
      host.addEventListener('pointerup', reset);
    }
    fit();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      reduce.removeEventListener('change', fit);
      document.removeEventListener('visibilitychange', fit);
      host.removeEventListener('pointermove', move);
      host.removeEventListener('pointerleave', reset);
      host.removeEventListener('pointerup', reset);
    };
  }, [compact, entering]);
  return <canvas aria-hidden="true" ref={ref} class={compact ? 'silk ribbon' : 'silk'} />;
}
