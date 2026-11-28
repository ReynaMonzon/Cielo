import * as THREE from 'three'; // three@0.160.0 (ver importmap en index.html)
import { CARTA } from './letter.js';
import { okPw } from './clave.js';

const $ = s => document.querySelector(s);
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = t => t * t * (3 - 2 * t);
const LS = 'universo-alex-v1';
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- estado y persistencia ----------
let st = { unlocked: false, visited: [], max: [0, 0, 0, 0, 0], scroll: [0, 0, 0, 0, 0], last: -1, vol: 0.6, muted: false, amb: true, fx: RM ? 'low' : 'high' };
try { Object.assign(st, JSON.parse(localStorage.getItem(LS) || '{}')); } catch (e) {}
const save = () => { try { localStorage.setItem(LS, JSON.stringify(st)); } catch (e) {} };
const LOW = st.fx === 'low';

// ---------- planetas: textos de interfaz (NO son parte de la carta) ----------
const RANGOS = [[0, 5], [5, 10], [10, 14], [14, 18], [18, 25]]; // párrafos de la carta por planeta, en orden
const NAMES = ['El lugar que buscaba', 'Las cosas que todavía duelen', 'El amor sin deudas', 'Mis miedos en silencio', 'El hogar que quiero construir'];
const DESCS = ['Pertenencia, familia y la sensación de tener que ganarse un lugar.', 'Lo que todavía duele y lo difícil que es admitir que también se necesita cariño.', 'Dar y recibir cariño sin sentir que existe una deuda pendiente.', 'Los miedos que se callan y el deseo de aprender a amar sin miedo.', 'Lo que quiero construir, hasta el final de la carta.'];
const PL = NAMES.map((n, i) => ({ n, d: DESCS[i], paras: CARTA.slice(...RANGOS[i]) }));
const LEN = PL.map(p => p.paras.join('').length), LENT = LEN.reduce((a, b) => a + b, 0);

let mode = 'gate', sel = -1;
const GL = (() => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; } })();
let R, scene, cam, planets = [], hits = [], sys, pts, dust, nebs = [], layers = [];

// ---------- audio ----------
const A = { amb: new Audio('ambiente.mp3'), fin: new Audio('final.mp3') };
const NOMB = { amb: 'ambiente.mp3', fin: 'final.mp3' };
let curK = 'amb';
A.amb.loop = true;
for (const k in A) { A[k].preload = 'none'; A[k].volume = 0; A[k].ok = true; A[k].addEventListener('error', () => { A[k].ok = false; audUI(); }); }
const tv = k => (st.muted ? 0 : st.vol * (k === 'amb' ? 0.6 : 1));
const fades = new Map();
function fade(el, to, ms = 1200, done) {
  clearInterval(fades.get(el)); const from = el.volume, t0 = performance.now();
  fades.set(el, setInterval(() => { const k = clamp((performance.now() - t0) / ms); el.volume = clamp(from + (to - from) * k); if (k >= 1) { clearInterval(fades.get(el)); done && done(); } }, 50));
}
function play(k, ms = 2500) {
  const el = A[k]; curK = k;
  return el.play().then(() => { fade(el, tv(k), ms); $('#amsg').textContent = ''; audUI(); }).catch(err => {
    $('#amsg').textContent = err && err.name === 'NotAllowedError' ? 'Toca ▶ para activar la música.' : 'No encuentro ' + NOMB[k] + ' (súbelo al repositorio).';
    audUI();
  });
}
function audUI() {
  const el = A[curK], on = !el.paused;
  $('#pp').textContent = on ? '❚❚' : '▶'; $('#mu').textContent = st.muted ? '🔇' : '🔊';
  $('#aname').textContent = el.ok ? (el.label || NOMB[curK]) : NOMB[curK] + ' · no disponible';
  $('#vol').value = st.vol;
}
$('#pp').onclick = () => {
  const el = A[curK];
  if (!el.paused) { fade(el, 0, 500, () => el.pause()); if (curK === 'amb') st.amb = false; setTimeout(audUI, 600); } else { if (curK === 'amb') st.amb = true; play(curK, 800); }
  save();
};
$('#mu').onclick = () => { st.muted = !st.muted; for (const k in A) if (!A[k].paused) fade(A[k], tv(k), 300); audUI(); save(); };
$('#vol').oninput = e => { st.vol = +e.target.value; st.muted = false; for (const k in A) if (!A[k].paused) A[k].volume = clamp(tv(k)); audUI(); save(); };
$('#pick').onchange = e => { // solo para escuchar en ESTE dispositivo; no se publica en GitHub
  const f = e.target.files[0]; if (!f) return; const el = A[curK];
  el.src = URL.createObjectURL(f); el.ok = true; el.label = f.name + ' (solo en este teléfono)'; play(curK, 800);
};

// ---------- progreso ----------
function progress() {
  const p = PL.reduce((s, _, i) => s + st.max[i] * LEN[i], 0) / LENT;
  $('#pct').textContent = Math.round(p * 100) + ' %'; $('#bar').style.width = p * 100 + '%';
  document.querySelectorAll('#chips button').forEach((b, i) => { b.classList.toggle('v', st.visited.includes(i)); b.textContent = st.visited.includes(i) ? '✓' : ['I', 'II', 'III', 'IV', 'V'][i]; });
  const c = $('#cont'); c.classList.toggle('hide', st.last < 0); if (st.last >= 0) c.textContent = 'Continuar: ' + NAMES[st.last];
  $('#more').disabled = !st.max.every(m => m > 0.95);
}
PL.forEach((p, i) => { const b = document.createElement('button'); b.setAttribute('aria-label', 'Planeta ' + (i + 1) + ': ' + p.n); b.title = p.n; b.onclick = () => openPlanet(i); $('#chips').appendChild(b); });
$('#cont').onclick = () => openPlanet(st.last);

// ---------- lectura ----------
const wrap = $('#wrap');
function openPlanet(i) {
  if (mode === 'finale' || mode === 'gate') return;
  $('#intro').classList.remove('on'); mode = 'focus'; sel = i; vsT = 1;
  const P = PL[i];
  $('#rk').textContent = 'Planeta ' + (i + 1) + ' de 5'; $('#rn').textContent = P.n; $('#rd').textContent = P.d;
  const c = $('#carta'); c.textContent = ''; P.paras.forEach(t => { const p = document.createElement('p'); p.textContent = t; c.appendChild(p); });
  $('#reader').classList.add('on'); document.body.classList.add('reading');
  $('#prev').disabled = i === 0; $('#next').classList.toggle('hide', i === 4); $('#more').classList.toggle('hide', i !== 4);
  if (!st.visited.includes(i)) st.visited.push(i); st.last = i;
  requestAnimationFrame(() => { wrap.scrollTop = st.scroll[i] * wrap.scrollHeight; onScroll(); });
  save(); progress();
}
let sT = 0;
function onScroll() {
  if (sel < 0) return;
  const f = clamp((wrap.scrollTop + wrap.clientHeight) / wrap.scrollHeight);
  st.max[sel] = Math.max(st.max[sel], f); st.scroll[sel] = wrap.scrollTop / wrap.scrollHeight;
  progress(); clearTimeout(sT); sT = setTimeout(save, 400);
}
wrap.addEventListener('scroll', onScroll, { passive: true });
function closeReader() { sel = -1; vsT = 0; mode = 'overview'; $('#reader').classList.remove('on'); document.body.classList.remove('reading'); }
$('#close').onclick = $('#home').onclick = closeReader;
$('#prev').onclick = () => openPlanet(sel - 1); $('#next').onclick = () => openPlanet(sel + 1);
$('#intro-ok').onclick = () => { $('#intro').classList.remove('on'); if (mode === 'intro') mode = 'overview'; };

// ---------- contraseña ----------
$('#pwf').onsubmit = e => {
  e.preventDefault();
  if (okPw($('#pw').value)) unlock();
  else { $('#pwmsg').textContent = 'Casi… inténtalo de nuevo, con calma. Aquí te espero.'; $('#pw').select(); }
};
function unlock() {
  st.unlocked = true; save(); $('#gate').classList.add('open'); mode = 'intro'; sysS = 0.15;
  if (st.amb) play('amb');
  setTimeout(() => { $('#gate').classList.add('hide'); $('#intro').classList.add('on'); $('#hud').classList.remove('hide'); progress(); audUI(); }, 1900);
}
$('#rs').onclick = () => { if (confirm('¿Reiniciar el recorrido? Se borrará el progreso y volverá a pedirse la fecha.')) { try { localStorage.removeItem(LS); } catch (e) {} location.reload(); } };
$('#fx').onclick = () => { st.fx = LOW ? 'high' : 'low'; save(); location.reload(); };
$('#fx').title = LOW ? 'Efectos completos' : 'Efectos reducidos';

// ---------- escena 3D ----------
let th = 0.6, ph = 1.25, dist = 26, vs = 0, vsT = 0, sysS = 1, dragT = 0;
let T = 0, last = performance.now(), raf = 0, fk = 0;
const F = { t: 0, mix: 0, mixT: 0, shown: false, W: 1 };
const camPos = new THREE.Vector3(0, 0, 4), camLook = new THREE.Vector3();
const gPos = new THREE.Vector3(), gLook = new THREE.Vector3(), tmp = new THREE.Vector3();

const mkTex = (w, h, fn) => { const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
const glow = (r, g, b) => mkTex(128, 128, ctx => { const q = ctx.createRadialGradient(64, 64, 0, 64, 64, 64); q.addColorStop(0, `rgba(${r},${g},${b},1)`); q.addColorStop(0.4, `rgba(${r},${g},${b},.22)`); q.addColorStop(1, `rgba(${r},${g},${b},0)`); ctx.fillStyle = q; ctx.fillRect(0, 0, 128, 128); });
const blobs = (g, w, h, n, cols, r0, r1, a) => { for (let i = 0; i < n; i++) { const x = rnd(0, w), y = rnd(0, h), r = rnd(r0, r1); g.fillStyle = cols[i % cols.length]; g.globalAlpha = a; for (const dx of [-w, 0, w]) { g.beginPath(); g.arc(x + dx, y, r, 0, 7); g.fill(); } } g.globalAlpha = 1; };
const dots = (g, w, h, n, col, r0, r1) => { g.fillStyle = col; g.shadowColor = col; g.shadowBlur = 6; for (let i = 0; i < n; i++) { g.beginPath(); g.arc(rnd(0, w), rnd(h * 0.15, h * 0.85), rnd(r0, r1), 0, 7); g.fill(); } g.shadowBlur = 0; };
const veins = (g, w, h, n, col) => { g.strokeStyle = col; g.lineWidth = 1.4; g.shadowColor = col; g.shadowBlur = 5; for (let i = 0; i < n; i++) { g.beginPath(); let x = rnd(0, w), y = rnd(0, h); g.moveTo(x, y); for (let j = 0; j < 6; j++) { x += rnd(-40, 40); y += rnd(-25, 25); g.lineTo(x, y); } g.stroke(); } g.shadowBlur = 0; };
const fill = (g, w, h, c) => { g.fillStyle = c; g.fillRect(0, 0, w, h); };
const bands = (g, w, h, f, rgb) => { for (let y = 0; y < h; y++) { const k = 0.5 + 0.5 * Math.sin(y * f + Math.sin(y * 0.3) * 2); g.fillStyle = `rgb(${rgb(k).map(v => v | 0)})`; g.fillRect(0, y, w, 1); } };

// Cada planeta tiene material, tamaño, anillos, lunas y comportamiento propios.
const DEF = [
  { r: 1.0, orb: 7, ang: 0.2, sp: 0.045, y: 0.6, halo: [244, 213, 141], moons: [[1.7, 0.22, 0.6]],
    map: (g, w, h) => { fill(g, w, h, '#101A35'); blobs(g, w, h, 30, ['#172D52', '#1d3a6b'], 20, 70, 0.5); blobs(g, w, h, 55, ['#080B16'], 10, 45, 0.8); },
    lights: (g, w, h) => { fill(g, w, h, '#000'); dots(g, w, h, 90, '#F4D58D', 0.8, 2); } },
  { r: 0.9, orb: 10, ang: 1.5, sp: -0.032, y: -1.0, halo: [130, 115, 199], pring: true,
    map: (g, w, h) => { bands(g, w, h, 0.17, k => [60 + k * 70, 60 + k * 40, 130 + k * 80]); blobs(g, w, h, 25, ['#8273C7', '#172D52'], 15, 50, 0.25); } },
  { r: 1.1, orb: 5.2, ang: 3.0, sp: 0.06, y: 1.2, halo: [244, 213, 141], warm: true,
    rings: [[1.45, 1.62, 0xC8A96B, 0.75], [1.7, 1.78, 0xF3EBDD, 0.4], [1.95, 2.25, 0x172D52, 0.5]], tilt: 0.45,
    map: (g, w, h) => { bands(g, w, h, 0.09, k => [23 + k * 150, 45 + k * 110, 82 + k * 20]); blobs(g, w, h, 20, ['#C8A96B', '#172D52'], 10, 40, 0.25); } },
  { r: 0.85, orb: 12.5, ang: 4.3, sp: 0.026, y: 1.4, halo: [130, 115, 199], moons: [[1.5, 0.12, 0.9], [1.95, 0.09, 0.55], [2.5, 0.07, 0.3]],
    map: (g, w, h) => { fill(g, w, h, '#080B16'); blobs(g, w, h, 18, ['#8273C7', '#101A35'], 30, 90, 0.2); },
    lights: (g, w, h) => { fill(g, w, h, '#000'); dots(g, w, h, 60, '#F4D58D', 0.6, 1.4); } },
  { r: 1.2, orb: 8.8, ang: 5.3, sp: -0.04, y: -0.4, halo: [244, 213, 141], stream: true, glowy: true,
    map: (g, w, h) => { fill(g, w, h, '#101A35'); blobs(g, w, h, 24, ['#172D52', '#0b1330'], 20, 60, 0.6); veins(g, w, h, 40, '#C8A96B'); },
    lights: (g, w, h) => { fill(g, w, h, '#000'); veins(g, w, h, 40, '#F4D58D'); } }
];

function init3D() {
  R = new THREE.WebGLRenderer({ canvas: $('#c'), antialias: !LOW, powerPreference: 'high-performance' });
  R.setPixelRatio(Math.min(devicePixelRatio || 1, LOW ? 1 : 1.75));
  scene = new THREE.Scene(); scene.background = new THREE.Color(0x080B16);
  cam = new THREE.PerspectiveCamera(55, 1, 0.1, 1200);
  scene.add(new THREE.AmbientLight(0x4a5a90, 0.9));
  const sun = new THREE.DirectionalLight(0xfff0cf, 2.2); sun.position.set(10, 6, 8); scene.add(sun);
  const core = new THREE.PointLight(0xF4D58D, 60, 0, 2); scene.add(core);
  const dot = glow(255, 255, 255), SEG = LOW ? [28, 18] : [48, 32];
  const SPH = new THREE.SphereGeometry(1, SEG[0], SEG[1]);
  const add = { blending: THREE.AdditiveBlending, transparent: true, depthWrite: false };

  // estrellas en capas de profundidad
  const cs = [0xF3EBDD, 0xF4D58D, 0x8273C7, 0xB8B2A5].map(c => new THREE.Color(c));
  [[LOW ? 500 : 1400, 40, 90, 0.45], [LOW ? 350 : 900, 90, 170, 0.75], [LOW ? 250 : 600, 170, 300, 1.2]].forEach(([n, r0, r1, sz], k) => {
    const p = new Float32Array(n * 3), c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const u = rnd(0, 6.283), v = Math.acos(rnd(-1, 1)), r = rnd(r0, r1); p.set([r * Math.sin(v) * Math.cos(u), r * Math.cos(v), r * Math.sin(v) * Math.sin(u)], i * 3); const q = cs[Math.random() < 0.6 ? 0 : (Math.random() * 4) | 0]; c.set([q.r, q.g, q.b], i * 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    const m = new THREE.Points(g, new THREE.PointsMaterial({ size: sz, map: dot, vertexColors: true, opacity: 0.9, ...add })); m.userData.k = k + 1; scene.add(m); layers.push(m);
  });
  // nebulosas (sprites aditivos a distinta profundidad)
  [[130, 115, 199], [40, 80, 150], [200, 169, 107], [130, 115, 199], [60, 90, 170], [200, 169, 107]].slice(0, LOW ? 3 : 6).forEach((c, i) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow(...c), opacity: rnd(0.22, 0.38), ...add })); const u = rnd(0, 6.283);
    s.position.set(Math.cos(u) * rnd(60, 110), rnd(-35, 35), Math.sin(u) * rnd(60, 110)); s.scale.setScalar(rnd(70, 130)); s.userData.o = s.material.opacity; scene.add(s); nebs.push(s);
  });
  // polvo estelar dorado
  { const n = LOW ? 150 : 400, p = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) p[i] = rnd(-18, 18);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    dust = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.12, map: dot, color: 0xF4D58D, opacity: 0.8, ...add })); scene.add(dust); }

  sys = new THREE.Group(); scene.add(sys);
  const star = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow(244, 213, 141), opacity: 0.8, ...add })); star.scale.setScalar(5); sys.add(star);
  const moonMat = new THREE.MeshStandardMaterial({ color: 0xB8B2A5, roughness: 1 });

  DEF.forEach((d, i) => {
    const grp = new THREE.Group(), mat = new THREE.MeshStandardMaterial({ map: mkTex(512, 256, d.map), roughness: 0.85, metalness: 0.05, emissive: 0x111122 });
    if (d.lights) { mat.emissiveMap = mkTex(512, 256, d.lights); mat.emissive.set(0xffffff); mat.emissiveIntensity = d.glowy ? 1.4 : 0.9; }
    const mesh = new THREE.Mesh(SPH, mat); mesh.scale.setScalar(d.r); grp.add(mesh);
    const hit = new THREE.Mesh(SPH, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })); hit.scale.setScalar(d.r * 1.7); hit.userData.i = i; grp.add(hit); hits.push(hit);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow(...d.halo), opacity: 0.3, ...add })); halo.scale.setScalar(d.r * 5); grp.add(halo);
    (d.rings || []).forEach(([a, b, c, o]) => { const r = new THREE.Mesh(new THREE.RingGeometry(a * d.r, b * d.r, 96), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide, opacity: o, ...add })); r.rotation.x = Math.PI / 2 - d.tilt; grp.add(r); });
    if (d.pring) { const n = LOW ? 350 : 900, p = new Float32Array(n * 3); for (let k = 0; k < n; k++) { const a = rnd(0, 6.283), r = rnd(1.5, 2.2) * d.r; p.set([Math.cos(a) * r, rnd(-0.04, 0.04), Math.sin(a) * r], k * 3); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); const pr = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.06, map: dot, color: 0xb8a8ff, ...add })); pr.rotation.set(0.5, 0, 0.25); grp.add(pr); }
    const moons = (d.moons || []).map(([R0, s, sp]) => { const m = new THREE.Mesh(SPH, moonMat); m.scale.setScalar(s); grp.add(m); return { m, R: R0 * d.r, sp, a: rnd(0, 6.28) }; });
    let light = null; if (d.warm) { light = new THREE.PointLight(0xF4D58D, 0, 14, 2); grp.add(light); }
    let stream = null; if (d.stream) { const n = LOW ? 80 : 200, dirs = [], rr = [], p = new Float32Array(n * 3); for (let k = 0; k < n; k++) { dirs.push(new THREE.Vector3(rnd(-1, 1), rnd(-0.5, 0.5), rnd(-1, 1)).normalize()); rr.push(rnd(1.5, 5)); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); const sp = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.07, map: dot, color: 0xF4D58D, ...add })); sp.frustumCulled = false; grp.add(sp); stream = { sp, dirs, rr, p }; }
    sys.add(grp); planets.push({ i, d, grp, mesh, mat, halo, moons, light, stream, dim: 1, s: 0, yOff: 0, base: mat.emissiveIntensity });
  });

  // partículas de la escena final (THREE.Points + ShaderMaterial)
  const NT = LOW ? 2400 : 5200, NE = LOW ? 500 : 1100, N = NT + NE;
  const pos = new Float32Array(N * 3), end = new Float32Array(N * 3), d4 = new Float32Array(N * 4), col = new Float32Array(N * 3);
  const cI = new THREE.Color(0xF3EBDD), cG = new THREE.Color(0xF4D58D), cV = new THREE.Color(0x8273C7);
  for (let i = 0; i < N; i++) {
    const u = rnd(0, 6.283), v = Math.acos(rnd(-1, 1)), r = rnd(25, 80);
    pos.set([r * Math.sin(v) * Math.cos(u), r * Math.cos(v) * 0.7, r * Math.sin(v) * Math.sin(u) - 10], i * 3);
    const L = i < NT, c = L ? (Math.random() < 0.5 ? cI : cG) : (Math.random() < 0.5 ? cV : cG);
    col.set([c.r, c.g, c.b], i * 3); d4.set([Math.random(), 1, L ? 1 : 0, 0], i * 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aEnd', new THREE.BufferAttribute(end, 3));
  g.setAttribute('aD', new THREE.BufferAttribute(d4, 4)); g.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
  pts = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: { uMix: { value: 0 }, uTime: { value: 0 }, uScale: { value: 500 }, uOp: { value: 0 } },
    vertexShader: `attribute vec3 aEnd; attribute vec4 aD; attribute vec3 aCol; uniform float uMix,uTime,uScale; varying vec3 vC; varying float vK;
      void main(){ float s=aD.x; float m=clamp((uMix-s*.35)/.65,0.,1.); m=m*m*(3.-2.*m);
        vec3 p=mix(position,aEnd,m); float sw=sin(m*3.14159)*(1.-aD.z*.7);
        p.x+=sin(uTime*.6+s*40.)*.35*sw; p.y+=cos(uTime*.5+s*30.)*.35*sw;
        if(aD.z<.5){ float a=uTime*.15*(.5+s)+s*6.283; p.x+=cos(a)*.6*m; p.y+=sin(a*1.3)*.4*m; }
        else { p.xy+=vec2(sin(uTime*1.3+s*20.),cos(uTime*1.1+s*17.))*.012*m; }
        vec4 mv=modelViewMatrix*vec4(p,1.); float tw=.8+.2*sin(uTime*2.+s*50.);
        gl_PointSize=max(aD.y*uScale/-mv.z*tw,1.6); gl_Position=projectionMatrix*mv; vC=aCol; vK=aD.z; }`,
    fragmentShader: `uniform float uOp; varying vec3 vC; varying float vK;
      void main(){ float d=length(gl_PointCoord-.5); float a=smoothstep(.5,.08,d); gl_FragColor=vec4(vC*(.7+.5*vK),a*uOp*(.45+.55*vK)); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
  }));
  pts.frustumCulled = false; pts.visible = false; pts.userData = { NT, NE, N }; scene.add(pts);

  resize(); addEventListener('resize', resize); addEventListener('orientationchange', () => setTimeout(resize, 200));
  const cv = R.domElement;
  cv.addEventListener('webglcontextlost', e => { e.preventDefault(); cancelAnimationFrame(raf); });
  cv.addEventListener('webglcontextrestored', () => { last = performance.now(); raf = requestAnimationFrame(loop); });
  // arrastrar y tocar (raycasting)
  let down = null;
  cv.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, t: performance.now(), px: e.clientX, py: e.clientY }; });
  cv.addEventListener('pointermove', e => { if (!down) return; if (mode === 'overview' || mode === 'intro') { th -= (e.clientX - down.px) * 0.006; ph = clamp(ph - (e.clientY - down.py) * 0.005, 0.35, 2.3); dragT = T; } down.px = e.clientX; down.py = e.clientY; });
  cv.addEventListener('pointerup', e => {
    if (!down) return; const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), q = performance.now() - down.t; down = null;
    if (moved < 10 && q < 600 && mode !== 'finale' && mode !== 'gate') { const i = pick(e); if (i !== undefined) openPlanet(i); }
  });
  cv.addEventListener('pointercancel', () => { down = null; });
  cv.addEventListener('wheel', e => { if (mode === 'overview' || mode === 'intro') dist = clamp(dist + e.deltaY * 0.02, 14, 42); }, { passive: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancelAnimationFrame(raf); else { last = performance.now(); raf = requestAnimationFrame(loop); } });
}
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function pick(e) { const r = R.domElement.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, cam); const h = ray.intersectObjects(hits, false)[0]; return h ? h.object.userData.i : undefined; }
function resize() {
  const w = innerWidth, h = innerHeight; R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
  pts.material.uniforms.uScale.value = R.domElement.height * 0.5 / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
  if (mode === 'finale') layoutText();
}

// TE AMO: se muestrea la silueta tipográfica y cada punto recibe su posición final 3D
function layoutText() {
  const { NT, NE } = pts.userData, asp = cam.aspect, port = asp < 1;
  const cvs = document.createElement('canvas'), W = port ? 700 : 1300, H = port ? 560 : 330; cvs.width = W; cvs.height = H;
  const g = cvs.getContext('2d'); g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const line = (t, y, fs) => { g.font = `700 ${fs}px Georgia, "Noto Serif", serif`; g.lineWidth = fs * 0.05; g.strokeText(t, W / 2, y); g.fillText(t, W / 2, y); };
  if (port) { line('TE', H * 0.27, 230); line('AMO', H * 0.74, 230); } else line('TE AMO', H / 2, 250);
  const im = g.getImageData(0, 0, W, H).data, c = [], S = 3; let x0 = 1e9, x1 = 0, y0 = 1e9, y1 = 0;
  for (let y = 0; y < H; y += S) for (let x = 0; x < W; x += S) if (im[(y * W + x) * 4 + 3] > 140) { c.push(x, y); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const fz = 16, vh = 2 * fz * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)), vw = vh * asp;
  const sc = Math.min((port ? vw * 0.84 : vw * 0.72) / (x1 - x0), (vh * (port ? 0.5 : 0.4)) / (y1 - y0)), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, yo = vh * 0.12;
  const n = c.length / 2, e = pts.geometry.attributes.aEnd, d4 = pts.geometry.attributes.aD;
  const area = n * (S * sc) ** 2, base = 0.85 * Math.sqrt(area / NT);
  for (let i = 0; i < NT; i++) { const k = ((Math.random() * n) | 0) * 2; e.setXYZ(i, (c[k] - cx) * sc + rnd(-0.02, 0.02), -(c[k + 1] - cy) * sc + yo, rnd(-0.35, 0.35)); d4.setY(i, base * rnd(0.7, 1.25)); }
  const bw = (x1 - x0) * sc / 2, bh = (y1 - y0) * sc / 2;
  for (let i = NT; i < NT + NE; i++) { const x = rnd(-1.6, 1.6) * bw, y = rnd(-1.8, 1.8) * bh, inside = Math.abs(x) < bw * 1.05 && Math.abs(y) < bh * 1.15; e.setXYZ(i, x, y + yo, inside ? -rnd(6, 14) : rnd(-6, 2)); d4.setY(i, base * rnd(0.35, 0.7)); }
  e.needsUpdate = true; d4.needsUpdate = true; F.W = fz;
}

const tvC = (a, b, k) => a + (b - a) * k;
function update(dt) {
  T += dt; sys.visible = mode !== 'gate'; const k = 1 - Math.exp(-dt * (mode === 'intro' ? 0.9 : 2.2));
  // órbitas, rotación y resaltado
  fk += (((mode === 'finale' && F.t > 1) ? 1 : 0) - fk) * (1 - Math.exp(-dt * 1.2));
  sysS += (1 - sysS) * (1 - Math.exp(-dt * 1.1)); sys.scale.setScalar(sysS);
  planets.forEach(p => {
    const a = p.d.ang + T * p.d.sp * (RM ? 0.4 : 1), Rr = p.d.orb * (1 + 0.9 * fk);
    p.yOff = tvC(0, (p.i % 2 ? 1 : -1) * (cam.aspect < 1 ? 9 : 5.5), fk);
    p.grp.position.set(Math.cos(a) * Rr, p.d.y + p.yOff, Math.sin(a) * Rr * 0.9); p.grp.scale.setScalar(1 - 0.3 * fk);
    p.mesh.rotation.y += dt * 0.12;
    const goal = mode === 'focus' ? (sel === p.i ? 1 : 0.3) : mode === 'finale' ? 1 - 0.45 * fk : 1;
    p.dim += (goal - p.dim) * k; p.mat.color.setScalar(p.dim); p.mat.emissiveIntensity = p.base * p.dim;
    p.s += ((sel === p.i ? 1 : 0) - p.s) * k;
    p.halo.material.opacity = (sel === p.i ? 0.25 + 0.6 * p.s : st.visited.includes(p.i) ? 0.18 : 0.3 + 0.14 * Math.sin(T * 2 + p.i)) * p.dim;
    if (p.light) p.light.intensity = 10 * p.s;
    p.moons.forEach(m => { m.a += dt * m.sp; m.m.position.set(Math.cos(m.a) * m.R, Math.sin(m.a * 0.5) * 0.15 * m.R, Math.sin(m.a) * m.R); });
    if (p.stream) { const s = p.stream, r0 = p.d.r; for (let j = 0; j < s.rr.length; j++) { s.rr[j] -= dt * 0.5; if (s.rr[j] < r0 * 1.15) s.rr[j] = rnd(4, 5.5); s.p[j * 3] = s.dirs[j].x * s.rr[j]; s.p[j * 3 + 1] = s.dirs[j].y * s.rr[j]; s.p[j * 3 + 2] = s.dirs[j].z * s.rr[j]; } s.sp.geometry.attributes.position.needsUpdate = true; }
  });
  layers.forEach(l => { l.rotation.y += dt * 0.003 * l.userData.k * (RM ? 0.3 : 1); });
  nebs.forEach((s, i) => { s.material.opacity = s.userData.o * (1 - 0.45 * fk); if (!RM) s.material.rotation += dt * 0.01 * (i % 2 ? 1 : -1); });
  const dp = dust.geometry.attributes.position; for (let i = 1; i < dp.array.length; i += 3) { dp.array[i] += dt * 0.15; if (dp.array[i] > 18) dp.array[i] = -18; } dp.needsUpdate = true; dust.rotation.y = th * 0.35;

  // cámara
  if (mode === 'overview' && T - dragT > 3) th += dt * 0.02;
  if (mode === 'finale') {
    F.t += dt; F.mixT = F.t > 3 ? 1 : 0;
    if (F.t > 11.5 && !F.shown) { F.shown = true; $('#ded').classList.add('on'); }
    if (F.t > 3 && !pts.visible) pts.visible = true;
  }
  F.mix = clamp(F.mix + Math.sign(F.mixT - F.mix) * Math.min(Math.abs(F.mixT - F.mix), dt / (F.mixT > F.mix ? 8 : 4)));
  if (pts.visible) {
    const u = pts.material.uniforms; u.uMix.value = F.mix; u.uTime.value = T; u.uOp.value = clamp(u.uOp.value + dt * (mode === 'finale' ? 0.7 : -0.5));
    pts.rotation.y = Math.sin(T * 0.3) * 0.12 * fk;
    if (mode !== 'finale' && u.uOp.value <= 0 && F.mix <= 0) pts.visible = false;
  }
  if (mode === 'gate') { gPos.set(0, 0.3, 3.5); gLook.set(0, 0, 0); }
  else if (mode === 'focus') { const pw = planets[sel].grp.position, r = planets[sel].d.r; tmp.set(pw.x, 0, pw.z); if (tmp.lengthSq() < 0.01) tmp.set(0, 0, 1); tmp.normalize().multiplyScalar(r * 3.4); gPos.copy(pw).add(tmp); gPos.y += r * 0.8; gLook.copy(pw); }
  else if (mode === 'finale' && F.t > 3) { gPos.set(0, 0.4, F.W - clamp((F.t - 11) / 25) * 2); gLook.set(0, 0.4, 0); }
  else { gPos.set(Math.sin(ph) * Math.cos(th) * dist, Math.cos(ph) * dist, Math.sin(ph) * Math.sin(th) * dist); gLook.set(0, 0, 0); }
  camPos.lerp(gPos, k); camLook.lerp(gLook, k); cam.position.copy(camPos); cam.lookAt(camLook);
  vs += (vsT - vs) * (1 - Math.exp(-dt * 3));
  if (vs > 0.002) { const w = innerWidth, h = innerHeight, wide = w >= 900; cam.setViewOffset(w, h, wide ? w * 0.2 * vs : 0, wide ? 0 : h * 0.2 * vs, w, h); } else if (cam.view) cam.clearViewOffset();
}
function loop(now) { raf = requestAnimationFrame(loop); const dt = Math.min(0.05, (now - last) / 1000); last = now; update(dt); R.render(scene, cam); }

// ---------- escena final ----------
const fontsReady = (document.fonts && document.fonts.load('700 100px Georgia').catch(() => {})) || Promise.resolve();
async function startFinale() {
  closeReader(); mode = 'finale'; F.t = 0; F.mix = 0; F.mixT = 0; F.shown = false;
  $('#fin').classList.add('on'); $('#ded').classList.remove('on'); document.body.classList.add('finale');
  if (!GL) { $('#fb').classList.remove('hide'); $('#ded').classList.add('on'); return; }
  await fontsReady; layoutText(); pts.material.uniforms.uOp.value = 0; pts.visible = true;
  if (!A.amb.paused) fade(A.amb, tv('amb') * 0.35, 2500);
}
$('#more').onclick = startFinale;
$('#again').onclick = () => { if (GL) { F.mix = 0; F.mixT = 0; F.t = 0; F.shown = false; $('#ded').classList.remove('on'); } };
$('#back').onclick = () => { mode = 'overview'; F.mixT = 0; $('#fin').classList.remove('on'); $('#fb').classList.add('hide'); document.body.classList.remove('finale'); if (!A.amb.paused) fade(A.amb, tv('amb'), 2500); };
$('#song').onclick = () => { // sin superponer: la música ambiental se apaga suavemente antes
  const go = () => { A.amb.pause(); play('fin', 1500); };
  if (!A.amb.paused) fade(A.amb, 0, 1500, go); else go();
};

// ---------- arranque ----------
audUI();
if (GL) { try { init3D(); } catch (e) { console.error(e); R = null; } }
if (st.unlocked) {
  mode = 'overview'; $('#gate').classList.add('hide'); $('#hud').classList.remove('hide'); progress();
  if (st.amb) $('#amsg').textContent = 'Toca ▶ para activar la música.';
  camPos.set(Math.sin(ph) * Math.cos(th) * dist, Math.cos(ph) * dist, Math.sin(ph) * Math.sin(th) * dist);
}
if (R) raf = requestAnimationFrame(loop);
