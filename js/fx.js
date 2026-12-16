/* ==========================================================
   Effets canvas : réseau de neurones (qui devient la ligne de
   départ), confettis, billets, fumée, lignes de vitesse, glitch,
   visage « deepfake » pixelisé. Tout est dessiné ici, aucune image.
   ========================================================== */
window.FX = (() => {
  'use strict';
  const W = 1920, H = 1080;
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeIO = t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  let nx, tx, dc, dx;

  function rr(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r);
    c.lineTo(x + w, y + h - r); c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    c.lineTo(x + r, y + h); c.quadraticCurveTo(x, y + h, x, y + h - r);
    c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y); c.closePath();
  }

  /* ---------------- Réseau de neurones → ligne de départ ---------------- */
  const COLS = 32, ROWS = 3, CELL = 60, LINE_Y = 806;
  const nodes = [], pulses = [];
  const net = { mode: 'off', t0: 0, alpha: 0, target: 0, red: 0, lastPulse: 0, empty: true };

  function initNodes() {
    for (let i = 0; i < COLS * ROWS; i++) {
      const col = i % COLS, row = (i / COLS) | 0;
      const hx = rand(40, W - 40), hy = rand(40, H - 40);
      nodes.push({
        hx, hy, x: hx, y: hy, ph: rand(0, 6.283), sp: rand(.12, .34), amp: rand(14, 50),
        r: rand(2.6, 5.4), violet: Math.random() < .42, m: 0,
        tx: col * CELL + CELL / 2, ty: LINE_Y + row * CELL + CELL / 2, white: (col + row) % 2 === 0,
        delay: (col / COLS) * .3 + rand(0, .12)
      });
    }
  }
  function setNet(mode, instant) {
    net.mode = mode;
    if (mode === 'startline') net.t0 = instant || RM ? -1e9 : performance.now();
    net.target = mode === 'off' ? 0 : mode === 'dim' ? .4 : 1;
    if (instant) { net.alpha = net.target; net.red = mode === 'dim' ? 1 : 0; }
  }
  function spawnPulse() {
    const a = nodes[(Math.random() * nodes.length) | 0];
    const near = nodes.filter(b => b !== a && (a.x - b.x) ** 2 + (a.y - b.y) ** 2 < 200 * 200);
    if (!near.length) return;
    pulses.push({ a, b: near[(Math.random() * near.length) | 0], t: 0, d: rand(.6, 1.1) });
    if (pulses.length > 40) pulses.shift();
  }
  function drawNet(now, dt) {
    net.alpha += (net.target - net.alpha) * Math.min(1, dt * 5);
    net.red += ((net.mode === 'dim' ? 1 : 0) - net.red) * Math.min(1, dt * 4);
    if (net.alpha < .004) {
      if (!net.empty) { nx.clearRect(0, 0, W, H); net.empty = true; pulses.length = 0; }
      return;
    }
    net.empty = false;
    nx.clearRect(0, 0, W, H);
    const t = now / 1000;
    const k = net.mode === 'startline' ? (now - net.t0) / 1000 : -1;
    let maxM = 0;
    for (const n of nodes) {
      const wx = n.hx + (RM ? 0 : Math.sin(t * n.sp + n.ph) * n.amp);
      const wy = n.hy + (RM ? 0 : Math.cos(t * n.sp * .8 + n.ph * 1.3) * n.amp);
      n.m = k < 0 ? 0 : easeIO(clamp((k - n.delay) / .7));
      n.x = lerp(wx, n.tx, n.m); n.y = lerp(wy, n.ty, n.m);
      if (n.m > maxM) maxM = n.m;
    }
    const A = net.alpha, lineA = (1 - maxM) * A;
    const red = net.red;
    if (lineA > .01) {
      const R = 210, R2 = R * R;
      const cr = Math.round(lerp(90, 255, red)), cg = Math.round(lerp(220, 60, red)), cb = Math.round(lerp(255, 110, red));
      nx.lineWidth = 1.4;
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j], ddx = a.x - b.x, ddy = a.y - b.y, d2 = ddx * ddx + ddy * ddy;
          if (d2 < R2) {
            const al = (1 - Math.sqrt(d2) / R) * .42 * lineA;
            nx.strokeStyle = `rgba(${cr},${cg},${cb},${al.toFixed(3)})`;
            nx.beginPath(); nx.moveTo(a.x, a.y); nx.lineTo(b.x, b.y); nx.stroke();
          }
        }
      }
      if (!RM && net.mode === 'network' && now - net.lastPulse > 150) { net.lastPulse = now; spawnPulse(); }
      for (let i = pulses.length - 1; i >= 0; i--) {
        const p = pulses[i];
        p.t += dt / p.d;
        if (p.t >= 1) { pulses.splice(i, 1); continue; }
        nx.fillStyle = `rgba(210,250,255,${(.9 * lineA).toFixed(3)})`;
        nx.beginPath(); nx.arc(lerp(p.a.x, p.b.x, p.t), lerp(p.a.y, p.b.y, p.t), 3.4, 0, 6.283); nx.fill();
      }
    }
    for (const n of nodes) {
      const m = n.m;
      if (m < .001) {
        const col = red > .5 ? '255,70,110' : n.violet ? '170,130,255' : '70,230,255';
        nx.fillStyle = `rgba(${col},${(.16 * A).toFixed(3)})`;
        nx.beginPath(); nx.arc(n.x, n.y, n.r * 3.2, 0, 6.283); nx.fill();
        nx.fillStyle = `rgba(${col},${(.95 * A).toFixed(3)})`;
        nx.beginPath(); nx.arc(n.x, n.y, n.r, 0, 6.283); nx.fill();
      } else {
        const s = lerp(n.r * 2, CELL - 2, m), rad = lerp(s / 2, 3, m);
        const base = n.violet ? [170, 130, 255] : [70, 230, 255];
        const tgt = n.white ? [242, 242, 242] : [26, 27, 34];
        nx.fillStyle = `rgba(${Math.round(lerp(base[0], tgt[0], m))},${Math.round(lerp(base[1], tgt[1], m))},${Math.round(lerp(base[2], tgt[2], m))},${A.toFixed(3)})`;
        rr(nx, n.x - s / 2, n.y - s / 2, s, s, rad); nx.fill();
      }
    }
  }

  /* ---------------- Particules de premier plan ---------------- */
  const P = [];
  let billRate = 0, billAcc = 0, topEmpty = true;

  function confetti(colors, n) {
    if (RM) return;
    colors = colors || ['#ff2d2d', '#ffffff', '#ffd23f', '#ff8080'];
    n = n || 160;
    for (let i = 0; i < n; i++) {
      const left = i % 2 === 0;
      P.push({ k: 'c', x: left ? -20 : W + 20, y: H - rand(40, 320), vx: (left ? 1 : -1) * rand(450, 1250), vy: -rand(950, 1750),
        rot: rand(0, 6.28), vr: rand(-12, 12), w: rand(16, 28), h: rand(9, 15), color: colors[i % colors.length],
        life: -rand(0, .12), max: rand(1.2, 1.45), flip: rand(0, 6.28) });
    }
  }
  function makeBill(amb) {
    const side = Math.random() < .5;
    return { k: 'b', amb, x: amb ? rand(40, W - 40) : (side ? rand(30, 560) : rand(W - 560, W - 30)), y: amb ? -60 : rand(-320, -40), vy: amb ? rand(260, 420) : rand(800, 1150),
      vx: rand(-50, 50), rot: rand(-.6, .6), vr: rand(-1.6, 1.6), sway: rand(0, 6.28), life: 0, max: amb ? 6 : 1.85, s: rand(.8, 1.15) };
  }
  function bills(n) { if (RM) return; for (let i = 0; i < (n || 60); i++) P.push(makeBill(false)); }
  function billRain(rate) {
    billRate = RM ? 0 : rate;
    if (!rate) { billAcc = 0; P.forEach(p => { if (p.k === 'b' && p.amb) p.max = Math.min(p.max, p.life + .35); }); }
  }
  function smoke(x, y, n, s) {
    if (RM) return;
    n = n || 2; s = s || 1;
    for (let i = 0; i < n; i++) {
      P.push({ k: 's', x: x + rand(-12, 12), y: y + rand(-8, 8), vx: rand(-160, -20), vy: rand(-90, -10),
        r: rand(26, 44) * s, g: rand(130, 220) * s, life: 0, max: rand(.5, .7), a: rand(.35, .6) });
    }
  }
  function speed(dur) {
    if (RM) return;
    dur = dur || .8;
    for (let i = 0; i < 70; i++) {
      P.push({ k: 'l', x: W + rand(0, 300), y: rand(470, 1000), len: rand(200, 700), v: rand(3200, 5200), life: -rand(0, dur * .7), max: rand(.25, .45), a: rand(.2, .6) });
    }
  }
  function glitch(dur, kk) {
    if (RM) return;
    dur = dur || .18; kk = kk == null ? 1 : kk;
    const cols = ['46,230,255', '255,43,214', '255,255,255'];
    const n = Math.round(6 + 12 * kk);
    for (let i = 0; i < n; i++) {
      P.push({ k: 'g', y: rand(0, H), h: rand(3, 46) * kk, x: rand(-300, W), w: rand(200, 1300), c: cols[i % 3], life: 0, max: dur * rand(.5, 1), a: rand(.25, .6) });
    }
  }
  function sparks(x, y, n, colors) {
    if (RM) return;
    colors = colors || ['#fff', '#ffd36b', '#ff8a3d', '#ff3fae'];
    n = n || 50;
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI), sp = rand(300, 1100);
      P.push({ k: 'p', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * .8 + 100, r: rand(3, 7), color: colors[i % colors.length], life: 0, max: rand(.3, .45) });
    }
  }
  function dust(x, y) {
    if (RM) return;
    for (let i = 0; i < 40; i++) {
      const a = rand(0, 6.283), sp = rand(400, 1000);
      P.push({ k: 'p', x: x + Math.cos(a) * 300, y: y + Math.sin(a) * 120, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * .5, r: rand(3, 8), color: '#ff8a6a', life: 0, max: rand(.4, .8) });
    }
  }

  function drawTop(dt) {
    if (billRate > 0) {
      billAcc += dt * billRate;
      while (billAcc >= 1) { billAcc -= 1; P.push(makeBill(true)); }
    }
    if (!P.length) {
      if (!topEmpty) { tx.clearRect(0, 0, W, H); topEmpty = true; }
      return;
    }
    topEmpty = false;
    tx.clearRect(0, 0, W, H);
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i];
      p.life += dt;
      if (p.life > p.max) { P.splice(i, 1); continue; }
      if (p.life < 0) continue;
      const fade = clamp((p.max - p.life) / .35);
      switch (p.k) {
        case 'c': {
          p.vy += 1500 * dt; p.vx *= 1 - 1.6 * dt; p.vy *= 1 - .6 * dt;
          p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; p.flip += 9 * dt;
          tx.save(); tx.globalAlpha = fade; tx.translate(p.x, p.y); tx.rotate(p.rot); tx.scale(1, Math.cos(p.flip));
          tx.fillStyle = p.color; tx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); tx.restore();
          break;
        }
        case 'b': {
          p.vy += (p.amb ? 0 : 300) * dt; p.y += p.vy * dt; p.x += (p.vx + Math.sin(p.life * 3 + p.sway) * 60) * dt; p.rot += p.vr * dt;
          if (p.y > H + 90) { P.splice(i, 1); continue; }
          tx.save(); tx.globalAlpha = p.amb ? .85 * fade : fade; tx.translate(p.x, p.y); tx.rotate(p.rot);
          tx.scale(p.s, p.s * (.55 + .45 * Math.abs(Math.cos(p.life * 4 + p.sway))));
          tx.fillStyle = '#86e6a8'; rr(tx, -50, -25, 100, 50, 6); tx.fill();
          tx.strokeStyle = '#2d8a55'; tx.lineWidth = 3; tx.strokeRect(-42, -17, 84, 34);
          tx.fillStyle = '#2d8a55'; tx.beginPath(); tx.arc(0, 0, 13, 0, 6.283); tx.fill();
          tx.fillStyle = '#c9f7d8'; tx.font = '700 20px sans-serif'; tx.textAlign = 'center'; tx.textBaseline = 'middle'; tx.fillText('$', 0, 1);
          tx.restore();
          break;
        }
        case 's': {
          p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.g * dt;
          const a = p.a * (1 - p.life / p.max);
          const gr = tx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
          gr.addColorStop(0, `rgba(220,220,228,${a.toFixed(3)})`); gr.addColorStop(.55, `rgba(210,210,220,${(a * .55).toFixed(3)})`); gr.addColorStop(1, 'rgba(200,200,210,0)');
          tx.fillStyle = gr;
          tx.beginPath(); tx.arc(p.x, p.y, p.r, 0, 6.283); tx.fill();
          break;
        }
        case 'l': {
          p.x -= p.v * dt;
          tx.strokeStyle = `rgba(255,255,255,${(p.a * fade).toFixed(3)})`; tx.lineWidth = 3;
          tx.beginPath(); tx.moveTo(p.x, p.y); tx.lineTo(p.x + p.len, p.y); tx.stroke();
          break;
        }
        case 'g': {
          tx.fillStyle = `rgba(${p.c},${p.a})`;
          tx.fillRect(p.x + rand(-40, 40), p.y, p.w, p.h);
          break;
        }
        case 'p': {
          p.vy += 1400 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
          tx.globalAlpha = fade; tx.fillStyle = p.color;
          tx.beginPath(); tx.arc(p.x, p.y, p.r, 0, 6.283); tx.fill(); tx.globalAlpha = 1;
          break;
        }
      }
    }
  }

  /* ---------------- Visage « deepfake » pixelisé ---------------- */
  let dfOn = false, dfLast = 0;
  const big = document.createElement('canvas'); big.width = 520; big.height = 560;
  const bx = big.getContext('2d');
  const small = document.createElement('canvas'); const sx = small.getContext('2d');

  function drawFace(c, w, h, t, warp) {
    const g0 = c.createLinearGradient(0, 0, 0, h);
    g0.addColorStop(0, '#231a33'); g0.addColorStop(1, '#0f0a18');
    c.fillStyle = g0; c.fillRect(0, 0, w, h);
    const cx = w / 2 + Math.sin(t * 2.1) * 14 * warp, cy = h * .47;
    c.fillStyle = '#3a2d4f';
    c.beginPath(); c.ellipse(w / 2, h * 1.02, w * .46, h * .24, 0, 0, 6.283); c.fill();
    c.fillStyle = '#8c7a9e'; c.fillRect(w / 2 - w * .09, h * .6, w * .18, h * .2);
    const sxx = 1 + Math.sin(t * 3.3) * .08 * warp, syy = 1 + Math.cos(t * 2.6) * .06 * warp;
    c.save(); c.translate(cx, cy); c.scale(sxx, syy); c.rotate(Math.sin(t * 1.7) * .06 * warp);
    const g = c.createRadialGradient(-50, -70, 20, 0, 0, 230);
    g.addColorStop(0, '#e2d3ee'); g.addColorStop(1, '#7a6790');
    c.fillStyle = g; c.beginPath(); c.ellipse(0, 0, w * .25, h * .29, 0, 0, 6.283); c.fill();
    c.fillStyle = '#2a1f38';
    c.beginPath(); c.ellipse(0, -h * .17, w * .28, h * .16, 0, Math.PI, 2 * Math.PI); c.fill();
    c.beginPath(); c.ellipse(-w * .1, -h * .18, w * .2, h * .07, -.3, 0, 6.283); c.fill();
    const eo = Math.sin(t * 5.2) * 7 * warp, ey = -h * .02;
    for (const s of [-1, 1]) {
      const ex = s * w * .095 + (s < 0 ? eo : -eo * .5);
      c.fillStyle = '#f3eef8'; c.beginPath(); c.ellipse(ex, ey + (s > 0 ? eo * .6 : 0), 27, 14, 0, 0, 6.283); c.fill();
      c.fillStyle = '#1d1528'; c.beginPath(); c.arc(ex + Math.sin(t * 3) * 6 * warp, ey + (s > 0 ? eo * .6 : 0), 9, 0, 6.283); c.fill();
      c.fillStyle = '#3a2c4c'; c.fillRect(ex - 30, ey - 34 + (s * eo * .4), 60, 9);
    }
    c.strokeStyle = '#6a5880'; c.lineWidth = 6; c.lineCap = 'round';
    c.beginPath(); c.moveTo(0, h * .0); c.lineTo(-8, h * .08); c.lineTo(6, h * .09); c.stroke();
    c.fillStyle = '#4d2b45';
    c.beginPath(); c.ellipse(Math.sin(t * 2.4) * 10 * warp, h * .15, w * .075 * (1 + Math.sin(t * 4) * .5 * warp), h * .022 + Math.abs(Math.sin(t * 3)) * 10 * warp, 0, 0, 6.283); c.fill();
    c.restore();
  }
  function renderDF(now, still) {
    if (!dx) return;
    const w = 520, h = 560, t = now / 1000;
    drawFace(bx, w, h, t, still ? .25 : 1);
    const px = still ? 10 : [7, 9, 12, 16, 10][Math.floor(t * 3) % 5] + (Math.random() < .15 ? 8 : 0);
    const lw = Math.ceil(w / px), lh = Math.ceil(h / px);
    small.width = lw; small.height = lh;
    sx.imageSmoothingEnabled = true; sx.drawImage(big, 0, 0, lw, lh);
    dx.imageSmoothingEnabled = false;
    dx.clearRect(0, 0, w, h);
    const bands = 14, bh = h / bands;
    for (let i = 0; i < bands; i++) {
      const off = !still && Math.random() < .22 ? rand(-46, 46) : 0;
      dx.drawImage(small, 0, (i * lh) / bands, lw, lh / bands, off, i * bh, w, bh + 1);
    }
    if (!still && Math.random() < .55) {
      dx.globalCompositeOperation = 'screen';
      dx.fillStyle = Math.random() < .5 ? 'rgba(255,0,150,.22)' : 'rgba(0,220,255,.22)';
      dx.fillRect(0, rand(0, h), w, rand(16, 110));
      dx.globalCompositeOperation = 'source-over';
    }
  }
  function deepfake(on) {
    dfOn = on;
    if (on) renderDF(performance.now(), RM);
  }

  /* ---------------- Boucle ---------------- */
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(.05, Math.max(0, (now - last) / 1000));
    last = now;
    drawNet(now, dt);
    drawTop(dt);
    if (dfOn && !RM && now - dfLast > 70) { dfLast = now; renderDF(now, false); }
    requestAnimationFrame(frame);
  }

  function init(netCanvas, topCanvas, dfCanvas) {
    nx = netCanvas.getContext('2d');
    tx = topCanvas.getContext('2d');
    dc = dfCanvas; dx = dc.getContext('2d');
    initNodes();
    requestAnimationFrame(frame);
  }

  return {
    init, net: setNet, confetti, bills, billRain, smoke, speed, glitch, sparks, dust, deepfake,
    busy: () => P.some(p => !p.amb),
    clear: () => { P.length = 0; billAcc = 0; }
  };
})();
