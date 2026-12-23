'use strict';
const W = 480, H = 720, WALL = 28, GAP = 72, G = 1800, STEP = 1 / 60;
const $ = id => document.getElementById(id);
const canvas = $('game'), ctx = canvas.getContext('2d');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const THEMES = ['#8fdcff', '#b8a7ff', '#7ef0c0', '#ffd166', '#ff9bb5'];

const store = {
  get() { try { return Number(localStorage.getItem('icy-high')) || 0; } catch { return 0; } },
  set(v) { try { localStorage.setItem('icy-high', v); } catch {} }
};

// ---------- Audio ----------
let audio, muted = false;
function unlockAudio() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  audio ||= new AC();
  if (audio.state === 'suspended') audio.resume();
}
function tone(from, to, dur, type = 'square', delay = 0) {
  if (!audio || muted) return;
  const t = audio.currentTime + delay, o = audio.createOscillator(), g = audio.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.08, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(audio.destination);
  o.start(t); o.stop(t + dur);
}
const sfx = {
  jump: boost => tone(220 + boost, 520 + boost * 2, 0.14),
  bounce: () => tone(160, 90, 0.1, 'triangle'),
  chime: n => [0, 4, 7].forEach((s, i) => tone(440 * 2 ** ((s + Math.min(n, 12)) / 12), 440 * 2 ** ((s + Math.min(n, 12)) / 12), 0.18, 'sine', i * 0.06)),
  over: () => [330, 247, 165].forEach((f, i) => tone(f, f * 0.7, 0.3, 'sawtooth', i * 0.22))
};

// ---------- State ----------
let p, floors, camY, state, best, chain, chainTime, bonus, peak, popup, high = store.get();

function makeFloor(n) {
  const milestone = n % 10 === 0;
  const inner = W - WALL * 2;
  const w = milestone ? inner : clamp(180 - n * 0.4 + (Math.random() - 0.5) * 70, 80, 220);
  const x = milestone ? WALL : WALL + Math.random() * (inner - w);
  // small vertical jitter; milestones stay on the grid
  const y = -n * GAP + (milestone ? 0 : (Math.random() - 0.5) * 14);
  const slide = n > 100 && !milestone && Math.random() < 0.4 ? (Math.random() < 0.5 ? -70 : 70) : 0;
  return { n, x, y, w, slide };
}

function reset() {
  p = { x: W / 2 - 12, y: -32, w: 24, h: 32, vx: 0, vy: 0, ground: true, floor: 0, squash: 0, face: 1, spin: 0, spinDir: 1, lock: 0, lockDir: 0 };
  floors = [];
  for (let n = 0; n < 14; n++) floors.push(makeFloor(n));
  camY = -600;
  best = chain = chainTime = bonus = peak = 0;
  popup = null;
  flakes = [];
  fireballs = []; fireTimer = 3; shake = 0;
  state = 'ready';
  hud();
}

const score = () => peak * 10 + bonus;
function hud() {
  $('floor').textContent = p.floor;
  $('score').textContent = score();
  $('combo').textContent = best;
  $('high').textContent = high;
}
function say(text, color = '#fff') { popup = { text, color, t: 1.2 }; }

function endChain() {
  if (chain >= 4) {
    bonus += chain * chain * 5;
    say(`${chain}-floor combo! +${chain * chain * 5}`, '#ffd166');
    sfx.chime(chain);
  }
  chain = chainTime = 0;
}

function gameOver() {
  endChain();
  state = 'over';
  if (score() > high) { high = score(); store.set(high); }
  sfx.over();
  hud();
}

// ---------- Input ----------
const keys = { left: false, right: false, jump: false };
let stick = 0; // -1 (full left) to 1 (full right)
const map = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'jump', ArrowUp: 'jump' };
let restartLock = 0;
function press(k) {
  unlockAudio();
  if (state === 'cut') { if (k === 'jump' && cutT > 1) endCut(); return; }
  if (state === 'over') { if (k === 'jump' && restartLock <= 0) reset(); return; }
  if (state === 'ready') state = 'play';
  keys[k] = true;
}
addEventListener('keydown', e => {
  const k = map[e.code];
  if (!k || (e.code === 'Space' && e.target.id === 'mute')) return;
  e.preventDefault();
  if (!e.repeat) press(k);
});
addEventListener('keyup', e => { if (map[e.code]) keys[map[e.code]] = false; });
const pad = $('stick'), knob = $('knob');
let stickId = null;
function moveStick(e) {
  const r = pad.getBoundingClientRect(), reach = r.width / 2 - 20;
  const dx = clamp(e.clientX - r.left - r.width / 2, -reach, reach);
  const dy = clamp(e.clientY - r.top - r.height / 2, -reach, reach);
  knob.style.transform = `translate(${dx}px, ${dy}px)`;
  const push = dx / reach;
  // small dead zone; full speed at about 70% of the travel
  stick = Math.abs(push) < 0.15 ? 0 : clamp(push / 0.7, -1, 1);
}
function releaseStick() { stickId = null; stick = 0; knob.style.transform = ''; }
pad.addEventListener('pointerdown', e => {
  e.preventDefault();
  unlockAudio();
  if (state === 'ready') state = 'play';
  stickId = e.pointerId;
  pad.setPointerCapture(stickId);
  moveStick(e);
});
pad.addEventListener('pointermove', e => { if (e.pointerId === stickId) moveStick(e); });
['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => pad.addEventListener(t, e => { if (e.pointerId === stickId) releaseStick(); }));
addEventListener('blur', () => { keys.left = keys.right = keys.jump = false; releaseStick(); });
document.querySelectorAll('[data-key]').forEach(b => {
  const k = b.dataset.key;
  const up = () => { keys[k] = false; b.classList.remove('on'); };
  b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); b.classList.add('on'); press(k); });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => b.addEventListener(t, up));
  b.addEventListener('contextmenu', e => e.preventDefault());
});
canvas.addEventListener('pointerdown', () => { unlockAudio(); if (state === 'over' && restartLock <= 0) reset(); else if (state === 'ready') state = 'play'; else if (state === 'cut' && cutT > 1) endCut(); });
$('mute').onclick = e => {
  muted = !muted;
  e.target.textContent = muted ? 'Sound off' : 'Sound on';
  e.target.setAttribute('aria-pressed', muted);
  e.target.blur();
};

// ---------- Floor 100 cutscene ----------
const CUT = 5;
let cutT = 0;
function startCut() {
  state = 'cut'; cutT = 0; popup = null;
  p.smoker = true; p.savedVx = p.vx; p.spin = p.squash = 0;
  keys.left = keys.right = keys.jump = false;
  flakes = [];
}
function endCut() {
  state = 'play';
  p.inferno = true;
  p.vx = p.savedVx;
  p.vy = -1350; p.ground = false;       // rocket launch
  p.spin = Math.PI * 6; p.spinDir = p.face;
  p.grace = 4;                          // the camera stops chasing for a while
  camY = p.y - 430;
  if (chain) chainTime = 3;
  shake = 0.6;
  snow(40, 260);
  say('INFERNO MODE!', '#ff9f1c');
  tone(80, 900, 0.8, 'sawtooth');
}

// ---------- Inferno: fireballs after floor 100 ----------
let fireballs = [], fireTimer = 3, shake = 0;
function inferno(dt) {
  if ((fireTimer -= dt) <= 0) {
    fireTimer = Math.max(0.9, 2.4 - (peak - 100) * 0.01);
    fireballs.push({ x: WALL + 20 + Math.random() * (W - WALL * 2 - 40), y: camY - 20, warn: 0.9 });
  }
  for (const b of fireballs) {
    if (b.warn > 0) { b.warn -= dt; b.y = camY - 20; continue; }
    b.y += 380 * dt;
    if (Math.hypot(b.x - p.x - p.w / 2, b.y - p.y - p.h / 2) < 27) {
      b.hit = true;
      p.vy = 250; p.vx = b.x > p.x ? -350 : 350; p.spin = Math.PI * 2;
      chain = chainTime = 0; shake = 0.4;
      say('Burnt!', '#ff5a1f'); sfx.bounce();
    }
  }
  fireballs = fireballs.filter(b => !b.hit && b.y < camY + H + 30);
}
function dot(x, y, r, c) { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
function drawInferno() {
  const t = performance.now() / 1000;
  for (let i = 0; i < 30; i++) // rising embers
    dot((i * 97 + Math.sin(t + i) * 20) % W, H - ((t * (40 + i * 5) + i * 131) % H), 1 + i % 3, i % 2 ? '#ffd166' : '#ff5a1f');
  for (const b of fireballs) {
    if (b.warn > 0) { text('!', b.x, 40, 36, Math.sin(t * 20) > 0 ? '#ff5a1f' : '#ffd166'); continue; }
    const y = b.y - camY;
    for (let i = 4; i > 0; i--) dot(b.x + Math.sin(t * 30 + i) * 3, y - i * 11, 13 - i * 2, 'rgba(255,90,31,0.5)');
    dot(b.x, y, 13, '#ff5a1f'); dot(b.x, y, 7, '#ffd166');
  }
  ctx.fillStyle = '#ff5a1f'; // lava waves
  ctx.beginPath(); ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 16) ctx.lineTo(x, H - 26 + Math.sin(x / 35 + t * 4) * 9);
  ctx.lineTo(W, H); ctx.fill();
}

function drawCigarette() {
  const f = p.face, t = state === 'cut' ? cutT : CUT;
  if (t < 0.9) return;
  rect(f > 0 ? 13 : -25, -17, 12, 2.5, '#fff');
  rect(f > 0 ? 13 : -17, -17, 4, 2.5, '#d98a3d');
  if (t > 1.5 && t < 2.5) { // lighter and flame
    rect(f * 27 - 3, -14, 6, 9, '#e63946');
    ctx.fillStyle = '#ffd166'; ctx.beginPath();
    ctx.ellipse(f * 27, -18, 2.2, 4 + Math.random() * 1.5, 0, 0, Math.PI * 2); ctx.fill();
  }
  if (t > 2.2) {
    rect(f > 0 ? 24 : -26, -17, 2, 2.5, '#ff5a1f');
    for (let i = 0; i < 4; i++) { // smoke puffs
      const age = (performance.now() / 1400 + i / 4) % 1;
      ctx.fillStyle = `rgba(225,235,245,${0.6 * (1 - age)})`;
      ctx.beginPath(); ctx.arc(f * (26 + Math.sin(age * 7) * 3), -19 - age * 30, 1.5 + age * 5, 0, Math.PI * 2); ctx.fill();
    }
  }
}

// ---------- Simulation ----------
function update(dt) {
  if (popup && (popup.t -= dt) <= 0) popup = null;
  if (state === 'over') { restartLock -= dt; return; }
  if (state === 'cut') {
    const before = cutT;
    cutT += dt;
    if (before < 1.5 && cutT >= 1.5) tone(1800, 900, 0.05);
    if (before < 1.8 && cutT >= 1.8) tone(300, 700, 0.35, 'triangle');
    if (cutT >= CUT) endCut();
    return;
  }
  if (state !== 'play') return;
  shake = Math.max(0, shake - dt);
  p.grace = Math.max(0, (p.grace || 0) - dt);
  if (p.inferno) inferno(dt);

  const dir = (keys.right - keys.left) || stick;
  if (dir) {
    // turning around brakes harder than building speed
    const reversing = Math.sign(p.vx) === -Math.sign(dir);
    // right after a wall bounce, still holding toward that wall brakes only gently
    const bounced = p.lock > 0 && Math.sign(dir) === p.lockDir;
    const accel = reversing ? (bounced ? 800 : p.ground ? 4200 : 3600) : p.ground ? 1100 : 1000;
    if (Math.abs(p.vx) < 520 || Math.sign(p.vx) !== Math.sign(dir)) p.vx += dir * accel * dt;
    p.face = Math.sign(dir);
  } else p.vx *= p.ground ? 0.975 : 0.999; // long icy slide
  p.vx = clamp(p.vx, -640, 640);

  if (keys.jump && p.ground) {
    const speed = Math.abs(p.vx);
    const power = chain >= 4 ? 1 + Math.min(chain, 20) * 0.012 : 1;
    p.vy = -(620 + speed * 0.75) * power;
    if (power > 1) snow(14, 160);
    p.ground = false;
    p.squash = -0.35;
    sfx.jump(speed / 3);
    if (speed > 340) { say('Super jump!', '#7fe3ff'); p.spin = Math.PI * 2; p.spinDir = p.face; }
  }

  p.lock -= dt;
  p.x += p.vx * dt;
  const hitL = p.x < WALL, hitR = p.x + p.w > W - WALL;
  if (hitL || hitR) {
    p.x = hitL ? WALL : W - WALL - p.w;
    if (Math.abs(p.vx) > 120) {
      p.vx = (hitL ? 1 : -1) * Math.min(640, Math.abs(p.vx) * 1.08);
      p.face = Math.sign(p.vx);
      if (!p.ground && p.vy < 0) p.vy -= 60;
      p.squash = 0.2;
      p.lock = 0.3; p.lockDir = hitL ? -1 : 1;
      sfx.bounce();
    } else p.vx = 0;
  }

  for (const f of floors) if (f.slide) {
    f.x += f.slide * dt;
    if (f.x < WALL || f.x + f.w > W - WALL) { f.x = clamp(f.x, WALL, W - WALL - f.w); f.slide *= -1; }
  }
  if (p.ground) {
    const ride = floors.find(f => f.n === p.floor);
    if (ride && ride.slide) p.x = clamp(p.x + ride.slide * dt, WALL, W - WALL - p.w);
  }

  const prevBottom = p.y + p.h;
  p.vy = Math.min(p.vy + G * dt, 1100);
  p.y += p.vy * dt;
  p.ground = false;
  for (const f of floors) {
    if (p.vy >= 0 && prevBottom <= f.y + 0.5 && p.y + p.h >= f.y && p.x + p.w > f.x && p.x < f.x + f.w) {
      if (p.vy > 200) p.squash = 0.35;
      p.y = f.y - p.h; p.vy = 0; p.ground = true;
      if (f.n !== p.floor) land(f.n);
      break;
    }
  }

  if (chain && (chainTime -= dt) <= 0) endChain();
  p.squash *= 0.85;
  if (chain >= 4 && !p.ground && Math.random() < 0.6) snow(1, 70);
  for (const s of flakes) { s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 120 * dt; s.t -= dt; }
  flakes = flakes.filter(s => s.t > 0);
  p.spin = p.ground ? 0 : Math.max(0, p.spin - dt * 11);

  if (peak >= 3 && !p.grace) camY -= Math.min(220, 30 + Math.floor(peak / 10) * 18) * dt;
  const target = p.y - 270;
  if (target < camY) camY += (target - camY) * 0.15;

  while (floors.at(-1).y > camY - GAP * 2) floors.push(makeFloor(floors.at(-1).n + 1));
  floors = floors.filter(f => f.y < camY + H + GAP);

  if (p.y > camY + H) { restartLock = 0.6; keys.jump = false; gameOver(); }
  hud();
}

function land(n) {
  const gained = n - p.floor;
  p.floor = n;
  const faster = Math.floor(n / 10) > Math.floor(peak / 10);
  peak = Math.max(peak, n);
  if (gained >= 2) {
    chain += gained;
    chainTime = 3;
    best = Math.max(best, chain);
    if (chain >= 4) snow(10 + Math.min(chain, 20), 130);
    if (chain > gained) { say(chain >= 4 ? `Combo ${chain}, power jump!` : `Combo ${chain}`, '#ffd166'); sfx.chime(chain / 2); }
  } else endChain();
  if (faster) say('Speed up!', '#ff9bb5');
  if (n >= 100 && !p.smoker) startCut();
}

// ---------- Snowflakes ----------
let flakes = [];
function snow(count, power) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2, v = power * (0.4 + Math.random());
    flakes.push({ x: p.x + p.w / 2, y: p.y + p.h / 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 3 + Math.random() * 4, t: 0.8 });
  }
}
function drawSnow() {
  ctx.strokeStyle = p.inferno ? '#ff9f1c' : '#fff'; ctx.lineWidth = p.inferno ? 3 : 1.5;
  for (const s of flakes) {
    ctx.globalAlpha = Math.min(1, s.t * 2);
    ctx.beginPath();
    for (let k = 0; k < 3; k++) {
      const dx = Math.cos(k * Math.PI / 3) * s.r, dy = Math.sin(k * Math.PI / 3) * s.r;
      ctx.moveTo(s.x - dx, s.y - camY - dy); ctx.lineTo(s.x + dx, s.y - camY + dy);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

// ---------- Drawing ----------
function rect(x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); }
function bricks(x0, x1, bw, bh, factor, fill, lineColor) {
  rect(x0, 0, x1 - x0, H, fill);
  const scroll = -camY * factor;
  ctx.save(); ctx.beginPath(); ctx.rect(x0, 0, x1 - x0, H); ctx.clip();
  ctx.strokeStyle = lineColor; ctx.lineWidth = 2;
  const first = Math.floor(-scroll / bh) - 1;
  for (let r = first; r < first + H / bh + 3; r++) {
    const y = r * bh + scroll;
    for (let x = x0 - (r & 1 ? bw / 2 : 0); x < x1; x += bw) ctx.strokeRect(x, y, bw, bh);
  }
  ctx.restore();
}
function text(t, x, y, size, color) {
  ctx.font = `800 ${size}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.lineWidth = 5; ctx.lineJoin = 'round'; ctx.strokeStyle = '#061222';
  ctx.strokeText(t, x, y);
  ctx.fillStyle = color; ctx.fillText(t, x, y);
}

function draw() {
  ctx.save();
  if (state === 'cut') { // ease in, hold, ease out
    const e = clamp(Math.min(cutT, CUT - cutT) / 0.9, 0, 1);
    const k = e * e * (3 - 2 * e), z = 1 + 3 * k;
    const fx = W / 2 + (p.x + p.w / 2 - W / 2) * k, fy = H / 2 + (p.y + 12 - camY - H / 2) * k;
    ctx.translate(W / 2, H / 2); ctx.scale(z, z);
    ctx.translate(-clamp(fx, W / 2 / z, W - W / 2 / z), -clamp(fy, H / 2 / z, H - H / 2 / z));
  }
  const hot = !!p.inferno;
  if (shake) ctx.translate((Math.random() - 0.5) * shake * 20, (Math.random() - 0.5) * shake * 20);
  bricks(0, W, 64, 32, 0.25, hot ? '#2a0705' : '#0d2140', hot ? '#5c1208' : '#122b50');
  // mid layer: arched windows
  const off = ((-camY * 0.5) % 320 + 320) % 320;
  ctx.fillStyle = hot ? '#b3330f' : '#1b3d69';
  for (let y = off - 320; y < H; y += 320) for (const x of [130, 350]) {
    ctx.beginPath(); ctx.arc(x, y, 30, Math.PI, 0); ctx.lineTo(x + 30, y + 80); ctx.lineTo(x - 30, y + 80); ctx.fill();
  }
  bricks(0, WALL, 30, 24, 1, hot ? '#7a2112' : '#365f8c', hot ? '#ff7a1a' : '#1d3b5e');
  bricks(W - WALL, W, 30, 24, 1, hot ? '#7a2112' : '#365f8c', hot ? '#ff7a1a' : '#1d3b5e');
  rect(WALL, 0, 8, H, '#0005'); rect(W - WALL - 8, 0, 8, H, '#0005');

  for (const f of floors) {
    const y = f.y - camY;
    const color = f.n > 100 ? ['#ff5a1f', '#ffd166', '#ff2e63'][Math.floor(f.n / 10) % 3] : THEMES[Math.floor(f.n / 10) % THEMES.length];
    rect(f.x + 6, y + 8, f.w - 6, 14, '#0006');      // drop shadow
    rect(f.x, y, f.w, 16, hot ? '#5a1a10' : '#3b6f99'); // stone side
    rect(f.x, y, f.w, 7, color);                     // ice top
    rect(f.x + 2, y, f.w - 4, 2, '#fff');            // highlight
    for (let x = f.x + 10; x < f.x + f.w - 8; x += 26) {
      ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(x, y + 15); ctx.lineTo(x + 4, y + 24); ctx.lineTo(x + 8, y + 15); ctx.fill();
    }
    if (f.n && f.n % 10 === 0) {
      rect(W / 2 - 55, y + 14, 110, 26, color);
      ctx.fillStyle = '#071426'; ctx.font = '800 16px system-ui'; ctx.textAlign = 'center';
      ctx.fillText(`Floor ${f.n}`, W / 2, y + 33);
    } else if (f.n % 5 === 0 && f.n) text(f.n, f.x + f.w / 2, y + 32, 13, '#fff');
  }

  // penguin, scaled from the feet for squash and stretch
  ctx.save();
  ctx.translate(p.x + p.w / 2, p.y + p.h - camY);
  ctx.scale(1 + p.squash, 1 - p.squash);
  if (p.spin) { ctx.translate(0, -16); ctx.rotate((Math.PI * 2 - p.spin) * p.spinDir); ctx.translate(0, 16); }
  const oval = (x, y, rx, ry, c) => { ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); };
  oval(0, -16, 13, 16, '#10192b');
  oval(p.face * 3, -12, 8, 11, '#f4fbff');
  oval(p.face * 5, -23, 3, 3, '#fff');
  oval(p.face * 6, -23, 1.5, 1.5, '#000');
  oval(p.face * 12, -19, 5, 2.5, '#ff9f1c');
  oval(-7, 0, 6, 3, '#ff9f1c'); oval(7, 0, 6, 3, '#ff9f1c');
  if (p.inferno) { rect(p.face > 0 ? -1 : -13, -27, 14, 6, '#000'); rect(p.face > 0 ? 2 : -10, -26, 3, 2, '#7fe3ff'); } // shades
  if (p.smoker) drawCigarette();
  ctx.restore();
  drawSnow();
  if (hot) drawInferno();
  ctx.restore();

  if (state === 'cut') { // cinema bars
    rect(0, 0, W, 80, '#000'); rect(0, H - 80, W, 80, '#000');
    text('Floor 100', W / 2, 52, 28, '#ffd166');
    if (cutT > 1) text('Press Jump to skip', W / 2, H - 34, 16, '#fff');
    return;
  }
  if (chain) {
    rect(W - WALL - 16, 80, 8, 150, '#0008');
    const h = 150 * chainTime / 3;
    rect(W - WALL - 16, 230 - h, 8, h, '#ffd166');
  }
  if (popup) text(popup.text, W / 2, 150 - (1.2 - popup.t) * 30, 30, popup.color);
  if (state === 'ready') {
    text('Icy Tower', W / 2, 260, 56, '#8fdcff');
    text('Run to build speed, then jump', W / 2, 310, 20, '#fff');
    text('Press a move or jump control', W / 2, 340, 18, '#ffd166');
  }
  if (state === 'over') {
    rect(0, 0, W, H, '#000a');
    text('You fell!', W / 2, 270, 52, '#ff9bb5');
    text(`Floor ${p.floor}, score ${score()}`, W / 2, 325, 24, '#fff');
    text(`High score ${high}`, W / 2, 360, 20, '#ffd166');
    text('Press Jump or tap to retry', W / 2, 415, 18, '#fff');
  }
}

// ---------- Loop & sizing ----------
function resize() {
  const box = $('stage');
  const s = Math.min(box.clientWidth / W, box.clientHeight / H);
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.style.width = W * s + 'px';
  canvas.style.height = H * s + 'px';
  canvas.width = Math.round(W * s * dpr);
  canvas.height = Math.round(H * s * dpr);
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
}
new ResizeObserver(resize).observe($('stage'));

let last = 0, acc = 0;
function frame(now) {
  acc += Math.min((now - last) / 1000, 0.1);
  last = now;
  while (acc >= STEP) { update(STEP); acc -= STEP; }
  draw();
  requestAnimationFrame(frame);
}
reset();
requestAnimationFrame(frame);
