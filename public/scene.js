// Lightweight 3D scene on a canvas: perspective grid, star field, rotating icosahedron.
(() => {
  const c = document.getElementById('scene');
  if (!c) return;
  const x = c.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let w, h, mx = 0, my = 0, t = 0;
  const stars = Array.from({ length: 130 }, () => ({ x: Math.random() * 2 - 1, y: Math.random() * 2 - 1, z: Math.random() }));
  const p = (1 + Math.sqrt(5)) / 2;
  const verts = [[-1,p,0],[1,p,0],[-1,-p,0],[1,-p,0],[0,-1,p],[0,1,p],[0,-1,-p],[0,1,-p],[p,0,-1],[p,0,1],[-p,0,-1],[-p,0,1]];
  const edges = [];
  verts.forEach((a, i) => verts.forEach((b, j) => { if (j > i && Math.abs(Math.hypot(a[0]-b[0], a[1]-b[1], a[2]-b[2]) - 2) < 0.01) edges.push([i, j]); }));
  const size = () => { const d = Math.min(devicePixelRatio || 1, 2); w = innerWidth; h = innerHeight; c.width = w * d; c.height = h * d; x.setTransform(d, 0, 0, d, 0, 0); };
  addEventListener('resize', () => { size(); if (still) draw(); });
  addEventListener('pointermove', (e) => { mx = e.clientX / w - 0.5; my = e.clientY / h - 0.5; });
  function draw() {
    x.clearRect(0, 0, w, h);
    for (const s of stars) {
      s.z -= 0.0016; if (s.z <= 0.02) s.z = 1;
      const px = w / 2 + (s.x / s.z) * w * 0.3 - mx * 30, py = h / 2 + (s.y / s.z) * h * 0.3 - my * 30;
      x.fillStyle = `rgba(150,215,255,${(1 - s.z) * 0.8})`; x.fillRect(px, py, 2 - s.z, 2 - s.z);
    }
    const horizon = h * 0.68;
    x.strokeStyle = 'rgba(96,130,255,.2)'; x.beginPath();
    for (let i = -14; i <= 14; i++) { x.moveTo(w / 2 + i * 18, horizon); x.lineTo(w / 2 + i * w * 0.16 - mx * 80, h); }
    for (let i = 0; i < 14; i++) { const k = ((i + (t * 0.6) % 1) / 14) ** 2.2; x.moveTo(0, horizon + k * (h - horizon)); x.lineTo(w, horizon + k * (h - horizon)); }
    x.stroke();
    const ay = t * 0.35 + mx, ax = t * 0.22 + my, r = Math.min(w, h) * 0.17;
    const pts = verts.map(([a, b, d]) => {
      const x1 = a * Math.cos(ay) - d * Math.sin(ay), z1 = a * Math.sin(ay) + d * Math.cos(ay);
      const y1 = b * Math.cos(ax) - z1 * Math.sin(ax), z2 = b * Math.sin(ax) + z1 * Math.cos(ax);
      const k = 5 / (5 + z2);
      return [w * 0.82 + x1 * r * k * 0.6, h * 0.24 + y1 * r * k * 0.6, k];
    });
    for (const [i, j] of edges) {
      x.strokeStyle = `rgba(62,231,255,${0.1 + (pts[i][2] - 0.7) * 0.5})`;
      x.beginPath(); x.moveTo(pts[i][0], pts[i][1]); x.lineTo(pts[j][0], pts[j][1]); x.stroke();
    }
  }
  size();
  if (still) return draw();
  (function loop() { t += 0.012; draw(); requestAnimationFrame(loop); })();

  for (const el of document.querySelectorAll('.tilt')) {
    el.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || el.contains(document.activeElement)) return;
      const r = el.getBoundingClientRect();
      el.style.transform = `rotateY(${((e.clientX - r.left) / r.width - 0.5) * 6}deg) rotateX(${(0.5 - (e.clientY - r.top) / r.height) * 5}deg)`;
    });
    el.addEventListener('pointerleave', () => { el.style.transform = ''; });
  }
})();
