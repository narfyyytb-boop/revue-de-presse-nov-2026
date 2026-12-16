/* ==========================================================
   Moteur de la présentation : une étape par clic.
   - next() : joue l'animation de l'étape suivante (≤ 1,8 s)
   - prev() / render() : affiche directement l'état d'une étape
   Chaque scène a des classes s0…sN (CSS) + une fonction sync()
   qui pose l'état final côté JS (compteurs, boucles d'ambiance).
   ========================================================== */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const stage = $('#stage');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const E = {
    lin: t => t,
    out: t => 1 - Math.pow(1 - t, 3),
    in2: t => t * t,
    in3: t => t * t * t,
    inOut: t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  };

  /* ---------- Mise à l'échelle 16:9 ---------- */
  function fit() { stage.style.setProperty('--s', Math.min(innerWidth / 1920, innerHeight / 1080)); }
  addEventListener('resize', fit); fit();

  /* ---------- Timeline : animations d'une étape, que l'on peut terminer d'un coup ---------- */
  const TL = {
    anims: new Set(), timers: new Map(), jobs: new Set(),
    anim(el, kf, o) {
      if (!el) return null;
      const a = el.animate(kf, Object.assign({ fill: 'backwards', easing: 'cubic-bezier(.2,.8,.2,1)' }, o));
      this.anims.add(a);
      const del = () => this.anims.delete(a);
      a.finished.then(del, del);
      return a;
    },
    after(ms, fn) {
      const id = setTimeout(() => { this.timers.delete(id); fn(); }, ms);
      this.timers.set(id, { fn, due: performance.now() + ms });
      return id;
    },
    tween(ms, fn, o) {
      o = o || {};
      const ease = o.ease || E.out, delay = o.delay || 0;
      const job = { fn, done: false };
      const t0 = performance.now() + delay;
      this.jobs.add(job);
      const tick = now => {
        if (job.done) return;
        const p = (now - t0) / ms;
        if (p < 0) { requestAnimationFrame(tick); return; }
        if (p >= 1) { job.done = true; this.jobs.delete(job); fn(1, 1); return; }
        fn(ease(p), p);
        requestAnimationFrame(tick);
      };
      if (!delay) fn(0, 0);
      requestAnimationFrame(tick);
      return job;
    },
    busy() { return this.anims.size > 0 || this.timers.size > 0 || this.jobs.size > 0; },
    finish() {
      for (let guard = 0; guard < 8 && this.busy(); guard++) {
        const ts = Array.from(this.timers.entries()).sort((a, b) => a[1].due - b[1].due);
        this.timers.clear();
        ts.forEach(([id, t]) => { clearTimeout(id); t.fn(); });
        const js = Array.from(this.jobs); this.jobs.clear();
        js.forEach(j => { j.done = true; j.fn(1, 1); });
        const as = Array.from(this.anims); this.anims.clear();
        as.forEach(a => { try { a.finish(); } catch (e) { a.cancel(); } });
      }
    },
    cancel() {
      this.timers.forEach((t, id) => clearTimeout(id)); this.timers.clear();
      this.jobs.forEach(j => { j.done = true; }); this.jobs.clear();
      this.anims.forEach(a => a.cancel()); this.anims.clear();
    }
  };

  /* ---------- Boucles d'ambiance (arrêtées à chaque changement d'étape) ---------- */
  const AMB = {
    ids: [],
    every(ms, fn) { this.ids.push(['i', setInterval(fn, ms)]); },
    clear() { this.ids.forEach(([k, id]) => (k === 'i' ? clearInterval(id) : clearTimeout(id))); this.ids = []; }
  };
  function amb(a) { if (a) a.id = 'amb'; return a; }

  /* ---------- Son (coupé par défaut, touche S) ---------- */
  const Sound = {
    on: false, ctx: null,
    toggle() {
      this.on = !this.on;
      if (this.on && !this.ctx) {
        try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { this.on = false; }
      }
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
      toast(this.on ? '🔊 Son activé' : '🔇 Son coupé');
    },
    tone(f, d, type, vol, f2, delay) {
      const c = this.ctx, t = c.currentTime + (delay || 0);
      const o = c.createOscillator(), g = c.createGain();
      o.type = type || 'sine'; o.frequency.setValueAtTime(f, t);
      if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
      g.gain.setValueAtTime(vol || .2, t); g.gain.exponentialRampToValueAtTime(.0001, t + d);
      o.connect(g).connect(c.destination); o.start(t); o.stop(t + d + .02);
    },
    noise(d, vol, f1, f2, q) {
      const c = this.ctx, t = c.currentTime;
      const len = Math.max(1, Math.floor(c.sampleRate * d));
      const b = c.createBuffer(1, len, c.sampleRate), ch = b.getChannelData(0);
      for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
      const s = c.createBufferSource(); s.buffer = b;
      const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = q || 1;
      f.frequency.setValueAtTime(f1, t); if (f2) f.frequency.exponentialRampToValueAtTime(f2, t + d);
      const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + d);
      s.connect(f).connect(g).connect(c.destination); s.start(t);
    },
    play(n) {
      if (!this.on || !this.ctx) return;
      try {
        switch (n) {
          case 'tick': this.noise(.025, .12, 3000, 0, 2); break;
          case 'send': this.tone(660, .12, 'sine', .12, 990); break;
          case 'punch': this.tone(140, .35, 'sine', .5, 40); this.noise(.2, .3, 800, 200); break;
          case 'whoosh': this.noise(.5, .25, 400, 2500, .8); break;
          case 'notif': this.tone(1320, .08, 'sine', .06); break;
          case 'glitch': this.noise(.3, .25, 2000, 300, .5); this.tone(90, .3, 'square', .06, 60); break;
          case 'calm': this.tone(523, .9, 'sine', .12); this.tone(784, 1.1, 'sine', .08, 0, .12); break;
          case 'light': this.tone(220, .12, 'square', .07); break;
          case 'launch': this.noise(1, .35, 300, 4000, .7); this.tone(90, 1, 'sawtooth', .12, 420); break;
          case 'shift': this.tone(300, .1, 'sawtooth', .08, 180); break;
          case 'cheer': this.noise(.6, .2, 1500, 3000, .5); break;
          case 'drift': this.noise(1.2, .3, 2500, 600, 3); break;
          case 'cash': this.tone(1250, .15, 'triangle', .15); this.tone(1650, .4, 'triangle', .12, 0, .1); break;
          case 'crack': this.noise(.35, .4, 1200, 200, .7); break;
          case 'stamp': this.tone(110, .3, 'sine', .55, 50); this.noise(.15, .35, 600, 150); break;
        }
      } catch (e) { /* le son reste facultatif */ }
    }
  };

  /* ---------- Petits utilitaires visuels ---------- */
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('on');
    clearTimeout(toast.id); toast.id = setTimeout(() => t.classList.remove('on'), 1300);
  }
  function flash(o, d) { TL.anim($('#flash'), [{ opacity: o }, { opacity: 0 }], { duration: d || 250, easing: 'ease-out', fill: 'none' }); }
  function shake(el, ampl, d) {
    const kf = [];
    for (let i = 0; i < 8; i++) { const k = 1 - i / 8; kf.push({ transform: `translate(${((Math.random() * 2 - 1) * ampl * k).toFixed(1)}px,${((Math.random() * 2 - 1) * ampl * k).toFixed(1)}px)` }); }
    kf.push({ transform: 'translate(0,0)' });
    return TL.anim(el, kf, { duration: d || 380, easing: 'linear', fill: 'none' });
  }
  function setSubs(el, sub) { for (let i = 0; i < 8; i++) el.classList.toggle('s' + i, i <= sub); }
  const fmt = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

  /* ---------- Construction des dessins ---------- */
  function polar(cx, cy, r, deg) { const a = deg * Math.PI / 180; return { x: +(cx + r * Math.sin(a)).toFixed(1), y: +(cy - r * Math.cos(a)).toFixed(1) }; }
  function buildTach() {
    const C = 340;
    let s = '<defs><radialGradient id="tachBg" cx="50%" cy="42%" r="62%"><stop offset="0" stop-color="#1c1d24"/><stop offset="1" stop-color="#07080b"/></radialGradient></defs>';
    s += '<circle cx="340" cy="340" r="330" fill="url(#tachBg)" stroke="#2c2e37" stroke-width="6"/>';
    s += '<circle cx="340" cy="340" r="316" fill="none" stroke="rgba(255,255,255,.06)" stroke-width="2"/>';
    const p0 = polar(C, C, 308, 81), p1 = polar(C, C, 308, 135);
    s += `<path d="M${p0.x} ${p0.y} A308 308 0 0 1 ${p1.x} ${p1.y}" fill="none" stroke="rgba(255,45,45,.9)" stroke-width="12"/>`;
    for (let i = 0; i <= 40; i++) {
      const a = -135 + i * 270 / 40, major = i % 5 === 0;
      const q1 = polar(C, C, 296, a), q2 = polar(C, C, major ? 262 : 281, a);
      s += `<line x1="${q1.x}" y1="${q1.y}" x2="${q2.x}" y2="${q2.y}" stroke="${a > 80 ? '#ff4a4a' : '#d5d9e2'}" stroke-width="${major ? 7 : 3}" stroke-linecap="round"/>`;
    }
    for (let i = 0; i < 10; i++) s += `<circle class="led" data-c="${i < 4 ? 'g' : i < 7 ? 'r' : 'b'}" cx="${205 + i * 30}" cy="150" r="10"/>`;
    s += '<g class="ndl-rot" style="transform-origin:340px 340px"><g class="ndl-idle" style="transform-origin:340px 340px">' +
      '<path d="M340 34 L352 134 L328 134 Z" fill="#ff2d2d"/><circle cx="340" cy="134" r="7" fill="#ff2d2d"/></g></g>';
    $('#tach-svg').innerHTML = s;
  }

  function buildCity() {
    let seed = 11;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const HOR = 640;
    let stripes = '';
    for (let i = 0; i < 8; i++) { const y = 452 + i * 24; stripes += `<rect x="0" y="${y}" width="1920" height="${(3 + i * 2.3).toFixed(1)}" fill="#000"/>`; }
    let s = `<defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0a0120"/><stop offset=".45" stop-color="#2b0752"/><stop offset=".75" stop-color="#8a1c74"/><stop offset=".93" stop-color="#ff5a6a"/><stop offset="1" stop-color="#ffab66"/></linearGradient>
      <linearGradient id="sunG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff07a"/><stop offset=".55" stop-color="#ff9a3d"/><stop offset="1" stop-color="#ff2f9e"/></linearGradient>
      <mask id="sunMask"><rect width="1920" height="1080" fill="#fff"/>${stripes}</mask>
      <clipPath id="aboveHor"><rect width="1920" height="${HOR}"/></clipPath>
      <filter id="blur40" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="40"/></filter>
      <filter id="neon" x="-20%" y="-200%" width="140%" height="500%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    </defs>`;
    s += `<rect width="1920" height="${HOR}" fill="url(#sky)"/>`;
    for (let i = 0; i < 110; i++) s += `<circle cx="${(rnd() * 1920).toFixed(0)}" cy="${(rnd() * 380).toFixed(0)}" r="${(0.8 + rnd() * 1.7).toFixed(1)}" fill="#fff" opacity="${(0.25 + rnd() * .6).toFixed(2)}"/>`;
    s += `<g clip-path="url(#aboveHor)"><circle cx="960" cy="600" r="340" fill="#ff5fa2" opacity=".5" filter="url(#blur40)"/><circle cx="960" cy="600" r="290" fill="url(#sunG)" mask="url(#sunMask)"/></g>`;
    // Immeubles (deux plans) + fenêtres néon
    const win = { '#ff5fc8': '', '#4fe3ff': '', '#ffd28a': '' };
    const cols = Object.keys(win);
    const layer = (fill, minH, maxH, dip, withWin, neon) => {
      let x = -30, d = '', edges = '';
      while (x < 1950) {
        const w = 46 + rnd() * 96;
        const center = 1 - Math.min(1, Math.abs(x + w / 2 - 960) / 700);
        let h = minH + rnd() * (maxH - minH);
        h *= 1 - dip * center;
        const top = HOR - h;
        d += `M${x.toFixed(0)} ${HOR}V${top.toFixed(0)}h${w.toFixed(0)}V${HOR}Z`;
        if (rnd() < .18 && h > 160) d += `M${(x + w / 2 - 3).toFixed(0)} ${top.toFixed(0)}v-${(30 + rnd() * 50).toFixed(0)}h6v${80}Z`;
        if (withWin) {
          for (let wy = top + 18; wy < HOR - 20; wy += 22) for (let wx = x + 10; wx < x + w - 14; wx += 16) {
            if (rnd() < .2) win[cols[(rnd() * 3) | 0]] += `M${wx.toFixed(0)} ${wy.toFixed(0)}h6v9h-6Z`;
          }
        }
        if (neon && rnd() < .3) edges += `<path d="M${x.toFixed(0)} ${top.toFixed(0)}h${w.toFixed(0)}" stroke="${rnd() < .5 ? '#ff4fc3' : '#3fe0ff'}" stroke-width="4" filter="url(#neon)"/>`;
        x += w + rnd() * 6;
      }
      return `<path d="${d}" fill="${fill}"/>` + edges;
    };
    s += layer('#2c0b4d', 90, 270, .55, false, false);
    s += layer('#16052b', 60, 360, .75, true, true);
    cols.forEach(c => { s += `<path d="${win[c]}" fill="${c}" opacity=".85"/>`; });
    s += `<rect x="0" y="${HOR - 3}" width="1920" height="6" fill="#ff7ad9" filter="url(#neon)"/>`;
    $('#city-svg').innerHTML = s;

    // Palmiers
    const palm = (x, baseY, h, lean, sc) => {
      const topX = x + lean, topY = baseY - h, cx = x - lean * .3, cy = baseY - h * .5;
      const L = [], R = [];
      for (let i = 0; i <= 20; i++) {
        const t = i / 20;
        const px = (1 - t) * (1 - t) * x + 2 * (1 - t) * t * cx + t * t * topX;
        const py = (1 - t) * (1 - t) * baseY + 2 * (1 - t) * t * cy + t * t * topY;
        const ddx = 2 * (1 - t) * (cx - x) + 2 * t * (topX - cx), ddy = 2 * (1 - t) * (cy - baseY) + 2 * t * (topY - cy);
        const len = Math.hypot(ddx, ddy), nx = -ddy / len, ny = ddx / len, w = (24 - 13 * t) * sc;
        L.push(`${(px + nx * w).toFixed(1)} ${(py + ny * w).toFixed(1)}`); R.push(`${(px - nx * w).toFixed(1)} ${(py - ny * w).toFixed(1)}`);
      }
      let g = `<path d="M${L.join('L')}L${R.reverse().join('L')}Z"/>`;
      [-172, -146, -118, -88, -60, -32, -8, 196].forEach(deg => {
        const a = deg * Math.PI / 180, len = h * (.42 + rnd() * .1) * (deg === 196 ? .7 : 1);
        const tipX = topX + Math.cos(a) * len, tipY = topY + Math.sin(a) * len + len * .42;
        const mX = topX + Math.cos(a) * len * .55, mY = topY + Math.sin(a) * len * .55 - len * .1;
        const px2 = -Math.sin(a) * len * .13, py2 = Math.cos(a) * len * .13;
        g += `<path d="M${topX.toFixed(1)} ${topY.toFixed(1)}Q${(mX + px2).toFixed(1)} ${(mY + py2).toFixed(1)} ${tipX.toFixed(1)} ${tipY.toFixed(1)}Q${(mX - px2 * .3).toFixed(1)} ${(mY - py2 * .3 + len * .08).toFixed(1)} ${topX.toFixed(1)} ${topY.toFixed(1)}Z"/>`;
      });
      return `<g class="palm" style="transform-origin:${x}px ${baseY}px;animation-delay:-${(rnd() * 6).toFixed(1)}s">${g}</g>`;
    };
    $('#palms-svg').innerHTML = `<g fill="#0e021b" stroke="rgba(255,90,190,.35)" stroke-width="2">` +
      palm(130, 1110, 760, 130, 1.15) + palm(370, 1110, 540, -70, .9) + palm(1790, 1110, 740, -140, 1.1) + palm(1560, 1110, 500, 80, .85) + '</g>';

    // Graduations du chrono
    let ticks = '';
    for (let i = 0; i < 60; i++) {
      const a = i * 6, q1 = polar(400, 400, 372, a), q2 = polar(400, 400, i % 5 ? 350 : 322, a);
      ticks += `<line x1="${q1.x}" y1="${q1.y}" x2="${q2.x}" y2="${q2.y}" stroke="#ffd0a0" stroke-width="${i % 5 ? 3 : 7}"/>`;
    }
    $('#sc-gta .chrono-ticks').innerHTML = ticks;
  }

  function buildMisc() {
    // 10 silhouettes : plus de 7 sur 10 ne connaissent pas le 3018
    let d = '';
    for (let i = 0; i < 10; i++) d += `<svg viewBox="0 0 40 56" class="${i < 3 ? 'lit' : ''}"><circle cx="20" cy="12" r="10"/><path d="M3 55C3 35 10 26 20 26S37 35 37 55Z"/></svg>`;
    $('#sc-ia .dots').innerHTML = d;
    // Mots de la citation, révélés un par un
    const p = $('#sc-f1 .quote p');
    const words = p.textContent.split(' ');
    p.innerHTML = words.map((w, i) => `<span class="w" style="--i:${i}">${esc(w)}</span>`).join(' ');
    // Photo facultative (assets/photo.js)
    const src = (window.PHOTO_F1 || '').trim();
    if (src) {
      const img = $('#sc-f1 .photo img');
      img.onload = () => $('#sc-f1').classList.add('has-photo');
      img.src = /^(https?:|data:|assets\/)/.test(src) ? src : 'assets/' + src;
      $('#sc-f1 .photo figcaption').textContent = window.PHOTO_F1_LEGENDE || '';
    }
    if (RM) $$('animate').forEach(a => a.remove());
  }

  buildTach(); buildCity(); buildMisc();
  FX.init($('#net'), $('#fx'), $('#sc-ia .deepfake canvas'));

  /* ---------- Scènes ---------- */
  const SC = {};
  function scene(id, sync, stop) {
    SC[id] = { id, el: $('#sc-' + id), inner: $('#sc-' + id + ' > .inner'), sync, stop: stop || (() => {}) };
  }
  function setBg(b) { stage.dataset.bg = b; }
  function showScene(sc) { sc.el.classList.remove('gone'); sc.el.classList.add('active'); stage.dataset.theme = sc.id; }
  function hideScene(sc, instant) { sc.el.classList.remove('active'); if (instant) sc.el.classList.add('gone'); sc.stop(); }
  const transFade = (a, b) => { hideScene(a, false); showScene(b); };
  const transCut = (a, b) => { hideScene(a, true); showScene(b); };

  /* ---- 0. Intro ---- */
  const Q1 = 'Levez la main si vous avez parlé à une IA cette semaine ✋';
  const introChat = $('#sc-intro .chat'), introTyped = $('#sc-intro .typed');
  scene('intro', sub => {
    setBg('intro'); FX.net('off', true);
    introTyped.textContent = sub >= 1 ? Q1 : '';
    introChat.classList.toggle('done', sub >= 1);
  });
  function playIntro() {
    introChat.classList.remove('done');
    introTyped.textContent = '';
    const chars = Array.from(Q1);
    chars.forEach((c, i) => TL.after(150 + i * 21, () => { introTyped.textContent += c; if (i % 2 === 0) Sound.play('tick'); }));
    TL.after(180 + chars.length * 21, () => { introChat.classList.add('done'); Sound.play('send'); });
  }

  /* ---- 1. Titre ---- */
  scene('titre', (sub, anim) => { setBg('titre'); FX.net('off', !anim); });
  function playTitle() {
    const r = $('#sc-titre .rec-in');
    TL.anim(r, [
      { transform: 'scale(2.6)', opacity: 0, filter: 'blur(14px)' },
      { transform: 'scale(.93)', opacity: 1, filter: 'blur(0px)', offset: .55 },
      { transform: 'scale(1.03)', offset: .78 },
      { transform: 'scale(1)' }
    ], { duration: 650, easing: 'cubic-bezier(.25,.7,.2,1)' });
    TL.anim(r, [
      { textShadow: '16px 0 rgba(255,0,90,.85), -16px 0 rgba(0,230,255,.85)' },
      { textShadow: '0px 0 rgba(255,0,90,0), 0px 0 rgba(0,230,255,0)' }
    ], { duration: 700, delay: 330, easing: 'ease-out', fill: 'none' });
    TL.after(340, () => { flash(.35, 220); shake(SC.titre.inner, 20, 380); Sound.play('punch'); });
  }

  /* ---- 2. IA ---- */
  function gauge(sel) {
    const el = $(sel), arc = $('.arc', el), num = $('.num', el);
    return { set(v) { arc.style.strokeDasharray = v.toFixed(2) + ' 100'; arc.style.opacity = v > .3 ? 1 : 0; num.textContent = Math.round(v); } };
  }
  const g1 = gauge('#sc-ia .g1'), g2 = gauge('#sc-ia .g2');
  const Harass = {
    root: $('#sc-ia .harass'), box: $('#sc-ia .notifs'),
    notif() {
      const n = document.createElement('div');
      n.className = 'notif';
      const hue = (Math.random() * 360) | 0;
      n.innerHTML = `<span class="av" style="background:hsl(${hue},28%,38%)"></span><span class="ln"><i style="width:${30 + Math.random() * 30}%"></i><i style="width:${55 + Math.random() * 40}%"></i></span><span class="bd"></span>`;
      return n;
    },
    add(animate, ambient) {
      const n = this.notif();
      this.box.prepend(n);
      if (animate && !RM) {
        const a = n.animate([{ transform: 'translateY(-40px) scale(.96)', opacity: 0, marginTop: '-120px' }, { transform: 'none', opacity: 1, marginTop: '0px' }],
          { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' });
        if (ambient) amb(a);
      }
      while (this.box.children.length > 12) this.box.lastChild.remove();
      Sound.play('notif');
    },
    loop() {
      if (RM) return;
      AMB.every(700, () => this.add(true, true));
      AMB.every(2300, () => glitchBurst(.6));
    },
    set(on, anim) {
      FX.deepfake(on);
      if (!on) { this.box.innerHTML = ''; this.root.classList.remove('df-on'); return; }
      if (anim && !RM) return; // playHarass() s'occupe de l'entrée
      this.box.innerHTML = '';
      for (let i = 0; i < 9; i++) this.add(false);
      this.root.classList.add('df-on');
      this.loop();
    }
  };
  function glitchBurst(k) {
    if (RM) return;
    FX.glitch(.18, k);
    amb(SC.ia.inner.animate([
      { transform: 'translate(0,0)', filter: 'none' },
      { transform: `translate(${(12 * k).toFixed(1)}px,-4px)`, filter: 'hue-rotate(50deg) saturate(1.8)' },
      { transform: `translate(${(-10 * k).toFixed(1)}px,3px)`, filter: 'none' },
      { transform: 'translate(0,0)', filter: 'none' }
    ], { duration: 200, easing: 'steps(3)' }));
  }
  scene('ia', (sub, anim) => {
    setBg(sub === 3 ? 'harass' : 'ia');
    FX.net(sub === 3 ? 'dim' : 'network', !anim);
    g1.set(sub >= 1 ? 25 : 0);
    g2.set(sub >= 2 ? 83 : 0);
    Harass.set(sub === 3, anim);
  }, () => Harass.set(false));
  function playGauge(g, v) { TL.tween(1300, e => g.set(v * e), { ease: E.out, delay: 200 }); g.set(0); }
  function playHarass() {
    Harass.box.innerHTML = '';
    Harass.root.classList.remove('df-on');
    let t = 120, gap = 360;
    for (let i = 0; i < 12; i++) { TL.after(t, () => Harass.add(true)); t += gap; gap = Math.max(45, gap * .74); }
    TL.after(1000, () => { Harass.root.classList.add('df-on'); glitchBurst(1); FX.glitch(.3, 1.2); Sound.play('glitch'); });
    TL.after(1400, () => glitchBurst(1));
    TL.after(1650, () => Harass.loop());
  }
  function play3018() {
    TL.anim($('#sc-ia .phone-in'), [
      { transform: 'translate(42px,6px) rotate(-38deg) scale(.075)', opacity: .9 },
      { transform: 'none', opacity: 1 }
    ], { duration: 900, delay: 120, easing: 'cubic-bezier(.3,.9,.25,1)' });
    TL.anim($('#sc-ia .help-txt'), [{ opacity: 0, transform: 'translateX(60px)' }, { opacity: 1, transform: 'none' }], { duration: 700, delay: 700 });
    Sound.play('calm');
  }

  /* ---- 3. F1 ---- */
  const pods = $$('#sc-f1 .pod');
  const Tach = {
    rot: $('#sc-f1 .ndl-rot'), leds: $$('#sc-f1 .led'), roll: $('#sc-f1 .t-roll'),
    revs(r) {
      this.rot.style.transform = `rotate(${(-135 + r * 270).toFixed(2)}deg)`;
      const lit = Math.round(r * 10);
      this.leds.forEach((l, i) => l.classList.toggle('on', i < lit));
    },
    num(n, anim) {
      this.roll.textContent = n;
      if (anim) TL.anim(this.roll, [{ transform: 'translateY(55%)', opacity: .2 }, { transform: 'none', opacity: 1 }], { duration: 170, easing: 'ease-out', fill: 'none' });
    }
  };
  scene('f1', (sub, anim) => {
    setBg('f1');
    FX.net(sub === 0 ? 'startline' : 'off', !anim);
    pods.forEach(p => p.classList.toggle('on', sub === 0));
    Tach.num(sub >= 2 ? 20 : 16); Tach.revs(.16);
    $('#sc-f1 .yr').textContent = '1953';
  });
  function playLights() {
    pods.forEach(p => p.classList.remove('on'));
    pods.forEach((p, i) => TL.after(560 + i * 260, () => { p.classList.add('on'); Sound.play('light'); }));
  }
  const Car = {
    el: $('#car'), blur: $('#car-blur'),
    show(x, y, rot, sc, b) {
      this.el.style.display = 'block';
      this.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${(rot || 0).toFixed(1)}deg) scale(${(sc || 1).toFixed(3)})`;
      this.blur.setAttribute('stdDeviation', `${(b || 0).toFixed(1)} 0`);
    },
    hide() { this.el.style.display = 'none'; this.el.style.transform = ''; }
  };
  function playWhip() {
    const gantry = $('#sc-f1 .gantry'), main = $('#sc-f1 .f1-main'), net = $('#net');
    Sound.play('launch');
    const sweep = [{ opacity: 1, transform: 'none', filter: 'blur(0px)' }, { opacity: 0, transform: 'translateX(420px)', filter: 'blur(26px)' }];
    TL.anim(gantry, sweep, { duration: 760, delay: 260, easing: 'cubic-bezier(.5,0,.3,1)', fill: 'both' });
    TL.anim(net, sweep, { duration: 760, delay: 260, easing: 'cubic-bezier(.5,0,.3,1)', fill: 'both' });
    TL.after(1100, () => { net.getAnimations().forEach(a => a.cancel()); FX.net('off', true); });
    TL.anim(main, [{ filter: 'blur(22px)', transform: 'translateX(-150px)' }, { filter: 'blur(0px)', transform: 'none' }], { duration: 850, delay: 400 });
    main.style.clipPath = 'inset(0 100% 0 0)';
    FX.speed(.9);
    TL.tween(900, (e, p) => {
      if (p >= 1) { Car.hide(); main.style.clipPath = ''; return; }
      const x = -1050 + e * 3150;
      Car.show(x, 598, 0, 1, 8 + 26 * p);
      main.style.clipPath = `inset(0 ${(1920 - clamp(x + 520, 0, 1920)).toFixed(0)}px 0 0)`;
      if (x > -200 && x < 1900) FX.smoke(x + 190, 598 + 236, 3, 1.2);
    }, { delay: 180, ease: E.in2 });
  }
  function playTach() {
    let last = 16;
    TL.tween(1500, (e, p) => {
      let revs, n;
      if (p >= 1) { revs = .16; n = 20; }
      else {
        const seg = Math.min(3, Math.floor(p * 4)), sp = p * 4 - seg;
        if (sp < .78) { revs = .3 + .66 * E.out(sp / .78); n = 16 + seg; }
        else { revs = .96 - .6 * ((sp - .78) / .22); n = 17 + seg; }
      }
      Tach.revs(revs);
      if (n !== last) { last = n; Tach.num(n, p < 1); Sound.play('shift'); }
    }, { ease: E.lin });
  }
  function playChamp() { TL.after(120, () => { FX.confetti(); Sound.play('cheer'); }); }
  function playYear() {
    const yr = $('#sc-f1 .yr');
    TL.tween(1100, e => { yr.textContent = Math.round(2026 - 73 * e); }, { delay: 250, ease: E.out });
    yr.textContent = '2026';
  }

  /* ---- 4. GTA ---- */
  const money = $('#sc-gta .amt .n'), b6 = $('#sc-gta .b6 .fill');
  const H6 = 230 * 3790 / 800; // barre proportionnelle : 800 M$ → 230 px
  const Chrono = {
    t0: 0, digi: $('#sc-gta .chrono-digi'), hand: $('#sc-gta .chrono-hand'),
    tick() {
      const s = Math.floor((performance.now() - this.t0) / 1000);
      const p = v => String(v).padStart(2, '0');
      this.digi.textContent = `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}  ·  ${fmt(s)} €`;
      this.hand.style.transform = `rotate(${s * 6}deg)`;
    },
    start(reset) { if (reset || !this.t0) this.t0 = performance.now(); this.tick(); AMB.every(200, () => this.tick()); }
  };
  scene('gta', (sub, anim) => {
    setBg('gta'); FX.net('off', true);
    if (sub === 1 || sub === 2) Chrono.start(anim && sub === 1);
    money.textContent = sub >= 3 ? fmt(3790000000) : '0';
    FX.billRain(sub === 3 ? 4 : 0);
    b6.style.height = sub >= 4 ? H6.toFixed(0) + 'px' : '0px';
  }, () => FX.billRain(0));
  function transDrift(from, to) {
    showScene(to);
    const fa = TL.anim(from.inner, [
      { transform: 'none', opacity: 1, filter: 'blur(0px) hue-rotate(0deg)' },
      { transform: 'rotate(-12deg) scale(1.3)', opacity: 0, filter: 'blur(8px) hue-rotate(80deg)' }
    ], { duration: 650, delay: 480, easing: 'cubic-bezier(.55,0,.6,1)', fill: 'both' });
    TL.anim(to.inner, [
      { transform: 'rotate(10deg) scale(1.35)', opacity: 0, filter: 'blur(12px) hue-rotate(-60deg)' },
      { transform: 'none', opacity: 1, filter: 'blur(0px) hue-rotate(0deg)' }
    ], { duration: 820, delay: 740 });
    TL.after(1180, () => { hideScene(from, true); if (fa) fa.cancel(); });
    TL.after(520, () => FX.glitch(.2, 1));
    TL.after(820, () => { FX.glitch(.25, 1.3); flash(.18, 160); });
    TL.after(1080, () => FX.glitch(.15, .7));
    Sound.play('drift');
    TL.tween(1300, (e, p) => {
      if (p >= 1) { Car.hide(); return; }
      let x, y, r, s;
      if (p < .45) { const q = E.out(p / .45); x = -1050 + q * 1450; y = 660; r = -3 * q; s = 1; }
      else { const q = (p - .45) / .55, qi = q * q; x = 400 + qi * 1750; y = 660 + qi * 420; r = -3 - qi * 170; s = 1 + qi * .3; }
      Car.show(x, y, r, s, p < .45 ? 10 : 3);
      if (p < .7) { FX.smoke(x + 190 * s, y + 230 * s, 3, 1.5); FX.smoke(x + 790 * s, y + 236 * s, 2, 1.2); }
    }, { ease: E.lin });
  }
  function playAnswer() {
    const b = $('#sc-gta .g-ans .big');
    TL.anim(b, [
      { transform: 'scale(3)', opacity: 0 },
      { transform: 'scale(.94)', opacity: 1, offset: .6 },
      { transform: 'scale(1)' }
    ], { duration: 600, easing: 'cubic-bezier(.25,.7,.2,1)' });
    TL.after(340, () => { flash(.3, 200); shake(SC.gta.inner, 18, 360); FX.glitch(.12, .5); Sound.play('punch'); });
    TL.anim($('#sc-gta .g-ans p'), [{ opacity: 0, transform: 'translateY(20px)' }, { opacity: 1, transform: 'none' }], { duration: 500, delay: 650 });
  }
  function playMoney() {
    TL.tween(1600, e => { money.textContent = fmt(Math.round(3790000000 * e)); }, { ease: E.inOut });
    FX.bills(46);
    TL.after(1550, () => Sound.play('cash'));
  }
  function playBars() {
    b6.style.height = '0px';
    let broke = false;
    TL.tween(1100, e => {
      const h = H6 * e;
      b6.style.height = h.toFixed(1) + 'px';
      if (!broke && h > 880) { broke = true; shake(SC.gta.inner, 14, 300); FX.sparks(1050, 4, 60); Sound.play('crack'); }
    }, { delay: 300, ease: E.in2 });
  }
  function playStamp() {
    TL.anim($('#sc-gta .stamp'), [
      { transform: 'rotate(-8deg) scale(2.8)', opacity: 0, easing: 'cubic-bezier(.55,0,1,.45)' },
      { transform: 'rotate(-8deg) scale(.95)', opacity: 1, offset: .72 },
      { transform: 'rotate(-8deg) scale(1)' }
    ], { duration: 440, easing: 'linear' });
    TL.after(320, () => { shake(SC.gta.inner, 22, 380); FX.dust(960, 540); flash(.18, 150); Sound.play('stamp'); });
  }

  /* ---- 5. Conclusion ---- */
  const FINAL = 'Gardez votre esprit critique.';
  const finChat = $('#sc-fin .chat'), finTyped = $('#sc-fin .typed');
  const renderFinal = s => esc(s.slice(0, 13)) + (s.length > 13 ? '<em>' + esc(s.slice(13, 28)) + '</em>' + esc(s.slice(28)) : '');
  scene('fin', sub => {
    setBg('fin'); FX.net('off', true);
    finTyped.innerHTML = sub >= 1 ? renderFinal(FINAL) : '';
    finChat.classList.toggle('done', sub >= 1);
    finChat.classList.remove('hesit');
  });
  function playRewrite() {
    const WRONG = "Toujours croire l'IA";
    let s = '', t = 40;
    finChat.classList.remove('done');
    finTyped.innerHTML = '';
    Array.from(WRONG).forEach(c => { TL.after(t, () => { s += c; finTyped.innerHTML = esc(s); Sound.play('tick'); }); t += 18; });
    TL.after(t, () => finChat.classList.add('hesit')); t += 300;
    TL.after(t, () => finChat.classList.remove('hesit'));
    for (let i = 0; i < WRONG.length; i++) { TL.after(t, () => { s = s.slice(0, -1); finTyped.innerHTML = esc(s); }); t += 10; }
    Array.from(FINAL).forEach(c => { TL.after(t, () => { s += c; finTyped.innerHTML = renderFinal(s); Sound.play('tick'); }); t += 20; });
    TL.after(t + 10, () => { finChat.classList.add('done'); Sound.play('send'); });
  }
  function playThanks() {
    TL.after(120, () => FX.confetti(['#2ee6ff', '#9d6bff', '#ff2d2d', '#ff3fae', '#ff8a3d', '#ffffff'], 140));
  }

  /* ---------- Déroulé : un clic = une étape ---------- */
  const STEPS = [
    { sc: 'intro', sub: 0 },
    { sc: 'intro', sub: 1, play: playIntro },
    { sc: 'titre', sub: 0, trans: transCut, play: playTitle },
    { sc: 'titre', sub: 1, play: () => Sound.play('whoosh') },
    { sc: 'ia', sub: 0 },
    { sc: 'ia', sub: 1, play: () => playGauge(g1, 25) },
    { sc: 'ia', sub: 2, play: () => playGauge(g2, 83) },
    { sc: 'ia', sub: 3, play: playHarass },
    { sc: 'ia', sub: 4, play: play3018 },
    { sc: 'ia', sub: 5 },
    { sc: 'f1', sub: 0, play: playLights },          // transition : ligne de départ + 5 feux
    { sc: 'f1', sub: 1, play: playWhip },            // extinction des feux + F1 qui essuie l'écran
    { sc: 'f1', sub: 2, play: playTach },
    { sc: 'f1', sub: 3, play: playChamp },
    { sc: 'f1', sub: 4, play: () => Sound.play('whoosh') },
    { sc: 'f1', sub: 5, play: playYear },
    { sc: 'f1', sub: 6 },
    { sc: 'gta', sub: 0, trans: transDrift },        // dérapage + bascule vers la ville néon
    { sc: 'gta', sub: 1 },
    { sc: 'gta', sub: 2, play: playAnswer },
    { sc: 'gta', sub: 3, play: playMoney },
    { sc: 'gta', sub: 4, play: playBars },
    { sc: 'gta', sub: 5, play: playStamp },
    { sc: 'fin', sub: 0, play: () => Sound.play('whoosh') },
    { sc: 'fin', sub: 1, play: playRewrite },
    { sc: 'fin', sub: 2, play: playThanks },
  ];
  const LAST = STEPS.length - 1;
  let cur = 0;

  function resetTransient() {
    Car.hide();
    $('#sc-f1 .f1-main').style.clipPath = '';
    document.getAnimations().forEach(a => {
      if (!(window.CSSAnimation && a instanceof CSSAnimation) && !(window.CSSTransition && a instanceof CSSTransition)) a.cancel();
    });
    FX.clear();
  }
  function afterNav() {
    try { history.replaceState(null, '', '#' + cur); } catch (e) { /* file:// */ }
    $('#progress i').style.width = (cur / LAST * 100).toFixed(2) + '%';
  }
  function next() {
    if (cur >= LAST) return;
    TL.finish();
    const from = STEPS[cur], to = STEPS[++cur], sc = SC[to.sc];
    AMB.clear();
    if (from.sc !== to.sc) (RM ? transFade : (to.trans || transFade))(SC[from.sc], sc);
    setSubs(sc.el, to.sub);
    sc.sync(to.sub, true);
    if (to.play && !RM) to.play();
    afterNav();
  }
  function render(n, smooth) {
    n = clamp(n | 0, 0, LAST);
    TL.cancel(); AMB.clear(); resetTransient();
    const st = STEPS[n], sc = SC[st.sc];
    const same = STEPS[cur].sc === st.sc && sc.el.classList.contains('active');
    cur = n;
    if (smooth && same) {
      setSubs(sc.el, st.sub);
      sc.sync(st.sub, false);
    } else {
      stage.classList.add('instant');
      Object.values(SC).forEach(s => { if (s !== sc) { s.el.classList.remove('active'); s.el.classList.add('gone'); setSubs(s.el, -1); s.stop(); } });
      showScene(sc);
      setSubs(sc.el, st.sub);
      sc.sync(st.sub, false);
      void stage.offsetWidth;
      stage.classList.remove('instant');
      if (smooth) stage.animate([{ opacity: .25 }, { opacity: 1 }], { duration: 280, easing: 'ease-out' });
    }
    afterNav();
  }
  const prev = () => { if (cur > 0) render(cur - 1, true); };

  /* ---------- Commandes ---------- */
  const black = $('#black'), hint = $('#hint');
  let overlay = null, lastNav = 0;
  function toggleBlack(force) { black.classList.toggle('on', force); }
  function toggleOverlay(id) {
    const el = $('#' + id);
    if (overlay === el) { el.classList.remove('open'); overlay = null; return; }
    if (overlay) overlay.classList.remove('open');
    el.classList.add('open'); overlay = el;
  }
  function closeOverlay() { if (overlay) { overlay.classList.remove('open'); overlay = null; } }
  function nav(dir) {
    const now = performance.now();
    if (now - lastNav < 180) return;
    lastNav = now;
    hint.classList.add('off');
    if (black.classList.contains('on')) { toggleBlack(false); return; }
    if (overlay) { closeOverlay(); return; }
    dir > 0 ? next() : prev();
  }
  function enterFS() {
    const el = document.documentElement;
    try {
      const r = (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
      if (r && r.catch) r.catch(() => {});
    } catch (e) { /* plein écran refusé */ }
  }
  function toggleFS() {
    if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else enterFS();
  }
  const NEXT = ['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Spacebar', 'Enter', 'n', 'N'];
  const PREV = ['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p', 'P'];
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (NEXT.includes(k)) { e.preventDefault(); if (!e.repeat) nav(1); return; }
    if (PREV.includes(k)) { e.preventDefault(); if (!e.repeat) nav(-1); return; }
    hint.classList.add('off');
    switch (k) {
      case 'f': case 'F': e.preventDefault(); toggleFS(); break;
      case 'F5': e.preventDefault(); enterFS(); break; // télécommande « lancer le diaporama » : pas de rechargement
      case 'b': case 'B': case '.': toggleBlack(); break;
      case 's': case 'S': Sound.toggle(); break;
      case 'i': case 'I': toggleOverlay('sources'); break;
      case 'h': case 'H': case '?': toggleOverlay('help'); break;
      case 'Escape': closeOverlay(); toggleBlack(false); break;
      case 'Home': e.preventDefault(); render(0); break;
      case 'End': e.preventDefault(); render(LAST); break;
    }
  });
  let touchX = null, swiped = 0;
  addEventListener('pointerdown', e => { if (e.pointerType === 'touch') touchX = e.clientX; });
  addEventListener('pointerup', e => {
    if (e.pointerType !== 'touch' || touchX === null) return;
    const dx = e.clientX - touchX; touchX = null;
    if (Math.abs(dx) > 60) { swiped = performance.now(); nav(dx < 0 ? 1 : -1); }
  });
  addEventListener('click', e => {
    if (e.button !== 0 || performance.now() - swiped < 500) return;
    if (overlay && e.target.closest('.ovl')) { closeOverlay(); return; }
    nav(1);
  });
  addEventListener('contextmenu', e => { e.preventDefault(); nav(-1); });
  let cursorT;
  addEventListener('mousemove', () => {
    document.body.classList.remove('hide-cursor');
    clearTimeout(cursorT); cursorT = setTimeout(() => document.body.classList.add('hide-cursor'), 2000);
  });

  /* ---------- Démarrage ---------- */
  const start = parseInt(location.hash.slice(1), 10);
  render(isNaN(start) ? 0 : start, false);
  if (!isNaN(start) && start > 0) hint.classList.add('off');

  // Pour les tests automatiques
  window.__deck = {
    next, prev, go: n => render(n, false), total: STEPS.length,
    get cur() { return cur; },
    idle() {
      if (TL.busy() || FX.busy()) return false;
      return !document.getAnimations().some(a => {
        if (a.playState !== 'running' || a.id === 'amb') return false;
        if ((a.animationName || '').indexOf('amb-') === 0) return false;
        const end = a.effect && a.effect.getComputedTiming().endTime;
        return isFinite(end);
      });
    }
  };
})();
