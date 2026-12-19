// Lantern Courier — game state, flight model, input, objectives, shot modes.
import { buildRoute, buildScenery, terrainHeight, RUNWAY, makeRng } from './world.js';
import { Renderer } from './render.js';
import { SoundBank } from './audio.js';

const canvas = document.getElementById('game');
const renderer = new Renderer(canvas);
const sound = new SoundBank();
const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') || 1) || 1;
const shot = params.get('shot');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const TAU = Math.PI * 2;

const state = {
  mode: 'title', time: 0, timer: 0, score: 0, combo: 1, comboT: 0,
  hull: 100, routeIndex: 0, objectiveIndex: 0, wind: 0, stall: false,
  message: '', messageT: 0, flash: 0, hurt: 0, endReason: '',
  best: Number(localStorage.getItem('lantern-courier-best') || 0),
  muted: false, dropReady: false, dropHint: null, target: null,
  scenery: buildScenery(seed),
  route: buildRoute(0, seed),
  parcels: [], particles: [],
  input: { roll: 0, pitch: 0 },
  plane: null,
};
const keys = new Set();
let mouse = null; // {x,y} in -1..1 when steering
let parcelsLeft = 0, dropCooldown = 0, stallBeepT = 0, prevObjectiveDist = Infinity;
const rng = makeRng(seed * 31 + 7);

function resetPlane(onRunway = false) {
  state.plane = {
    x: RUNWAY.x, z: onRunway ? RUNWAY.z - 150 : RUNWAY.z - 620,
    y: terrainHeight(RUNWAY.x, RUNWAY.z) + (onRunway ? 3 : 150),
    heading: 0, pitch: onRunway ? 0 : 0.03, roll: 0,
    speed: onRunway ? 0 : 62, throttle: onRunway ? 0 : 0.62, load: 1, vy: 0,
  };
}

function startRoute(index, keepScore = false) {
  state.routeIndex = index;
  state.route = buildRoute(index, seed);
  state.objectiveIndex = 0;
  state.timer = 0;
  state.hull = 100;
  state.combo = 1; state.comboT = 0;
  if (!keepScore) state.score = 0;
  state.parcels = []; state.particles = [];
  parcelsLeft = state.route.objectives.filter(o => o.kind === 'drop').length + 2;
  dropCooldown = 0;
  prevObjectiveDist = Infinity;
  resetPlane(false);
  state.mode = 'play';
  say(`${state.route.name} — ${parcelsLeft} lanterns aboard`);
  updateTarget();
}

function say(text) { state.message = text; state.messageT = 2.6; }

function currentObjective() {
  return state.route.objectives[state.objectiveIndex] || null;
}

function updateTarget() {
  const p = state.plane;
  const o = currentObjective();
  if (o) {
    state.target = {
      kind: o.kind, label: o.kind === 'ring' ? `Gate ${state.objectiveIndex + 1}/${state.route.objectives.length}` : 'Delivery pad — Space to drop',
      dist: Math.hypot(o.x - p.x, o.z - p.z, (o.y - p.y) * 0.6),
      bearing: Math.atan2(o.x - p.x, o.z - p.z),
    };
  } else {
    state.target = {
      kind: 'land', label: 'Land on the runway',
      dist: Math.hypot(RUNWAY.x - p.x, RUNWAY.z - p.z),
      bearing: Math.atan2(RUNWAY.x - p.x, RUNWAY.z - p.z),
    };
  }
  state.dropReady = !!o && o.kind === 'drop' && parcelsLeft > 0 && dropCooldown <= 0;
  // Where would a parcel released this instant come down? (drift + fall time)
  if (o && o.kind === 'drop') {
    const fall = Math.sqrt(Math.max(0, 2 * (p.y - o.y) / 9.8)) * 1.9; // parachute slows it
    state.dropHint = {
      x: p.x + Math.sin(p.heading) * p.speed * fall * 0.42 + state.wind * fall * 0.8,
      z: p.z + Math.cos(p.heading) * p.speed * fall * 0.42,
      y: o.y,
    };
  } else state.dropHint = null;
}

function burst(x, y, z, color, n = 26, spread = 14) {
  for (let i = 0; i < n; i++) {
    state.particles.push({
      x, y, z,
      vx: (rng() - 0.5) * spread, vy: (rng() - 0.3) * spread, vz: (rng() - 0.5) * spread,
      life: 0.9 + rng() * 0.9, maxLife: 1.8, size: 0.55 + rng() * 0.8, color,
    });
  }
}

function award(base, label) {
  state.combo = state.comboT > 0 ? Math.min(9, state.combo + 1) : 1;
  state.comboT = 14;
  const pts = base * state.combo;
  state.score += pts;
  say(`${label} +${pts}${state.combo > 1 ? `  (×${state.combo})` : ''}`);
  return pts;
}

function completeObjective(o) {
  o.done = true;
  state.objectiveIndex++;
  prevObjectiveDist = Infinity;
  if (state.objectiveIndex >= state.route.objectives.length) {
    say('All deliveries done — bring her home to the runway 🛬');
  }
}

function dropParcel() {
  const p = state.plane;
  if (parcelsLeft <= 0) { say('No lanterns left aboard!'); sound.miss(); return; }
  if (dropCooldown > 0) return;
  parcelsLeft--; dropCooldown = 1.1;
  state.parcels.push({
    x: p.x, y: p.y - 3, z: p.z,
    vx: Math.sin(p.heading) * p.speed * 0.55, vz: Math.cos(p.heading) * p.speed * 0.55,
    vy: -2, landed: false, scored: false,
  });
  sound.drop();
  say(`Lantern away! (${parcelsLeft} left)`);
}

function endRoute(won, reason) {
  state.mode = won ? 'complete' : 'gameover';
  state.endReason = reason;
  if (won) {
    const timeBonus = Math.max(0, Math.round((state.route.par - state.timer) * 6));
    const hullBonus = Math.round(state.hull * 4);
    state.score += 500 + timeBonus + hullBonus;
    say(`Landing bonus +${500 + timeBonus + hullBonus}`);
    sound.fanfare();
    burst(state.plane.x, state.plane.y + 8, state.plane.z, '#ffd166', 60, 22);
  } else sound.thud(true);
  if (state.score > state.best) {
    state.best = state.score;
    try { localStorage.setItem('lantern-courier-best', String(state.best)); } catch { /* private mode */ }
  }
}

function damage(amount, why) {
  state.hull -= amount;
  state.hurt = 1;
  state.combo = 1; state.comboT = 0;
  sound.thud(amount > 18);
  burst(state.plane.x, state.plane.y, state.plane.z, '#ff9a6a', 30, 18);
  if (state.hull <= 0) endRoute(false, why);
  else say(`${why} Hull ${Math.round(state.hull)}%`);
}

function step(dt) {
  const p = state.plane;
  state.time += dt;
  state.flash = Math.max(0, state.flash - dt * 2.2);
  state.hurt = Math.max(0, state.hurt - dt * 1.6);
  state.messageT = Math.max(0, state.messageT - dt);

  // Ambient life keeps moving on every screen.
  for (const c of state.scenery.clouds) { c.x += c.drift * dt; if (c.x > 3800) c.x = -3800; }
  for (const b of state.scenery.birds) {
    b.x += Math.sin(b.heading) * b.speed * dt;
    b.z += Math.cos(b.heading) * b.speed * dt;
    if (Math.hypot(b.x - p.x, b.z - p.z) > 2600) { b.x = p.x + (rng() - 0.5) * 1600; b.z = p.z + 900 + rng() * 900; }
  }
  for (const pt of state.particles) {
    pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.z += pt.vz * dt;
    pt.vy -= 4.5 * dt; pt.life -= dt;
  }
  state.particles = state.particles.filter(pt => pt.life > 0);

  if (state.mode === 'title') {
    // Scenic autopilot circle over Emberwick for the title backdrop.
    const t = state.time * 0.055;
    p.x = -260 + Math.sin(t) * 950; p.z = 1250 + Math.cos(t) * 950;
    p.y = 235 + Math.sin(state.time * 0.24) * 22;
    p.heading = t + Math.PI / 2 + Math.PI;
    p.roll = 0.34; p.pitch = 0.02; p.speed = 64; p.throttle = 0.62; p.load = 1.06;
    state.input.roll = 0.4;
    updateTarget();
    return;
  }
  if (state.mode !== 'play') {
    sound.update(0, 0, false);
    return;
  }

  state.timer += dt;
  state.comboT = Math.max(0, state.comboT - dt);
  if (state.comboT === 0) state.combo = 1;
  dropCooldown = Math.max(0, dropCooldown - dt);
  state.wind = state.route.wind * Math.sin(state.time * 0.11 + state.routeIndex * 2.1)
             + state.route.wind * 0.45 * Math.sin(state.time * 0.53);

  // --- Input: keyboard, with mouse steering blended in. ---
  let rollIn = 0, pitchIn = 0;
  if (keys.has('ArrowLeft') || keys.has('KeyA')) rollIn -= 1;
  if (keys.has('ArrowRight') || keys.has('KeyD')) rollIn += 1;
  if (keys.has('ArrowUp') || keys.has('KeyW')) pitchIn += 1;   // nose up
  if (keys.has('ArrowDown') || keys.has('KeyS')) pitchIn -= 1; // nose down
  if (mouse && rollIn === 0 && pitchIn === 0) {
    rollIn = clamp(mouse.x * 1.5, -1, 1);
    pitchIn = clamp(-mouse.y * 1.4, -1, 1);
    if (Math.abs(rollIn) < 0.08) rollIn = 0;
    if (Math.abs(pitchIn) < 0.08) pitchIn = 0;
  }
  state.input.roll = rollIn; state.input.pitch = pitchIn;
  if (keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('KeyR')) p.throttle += dt * 0.55;
  if (keys.has('ControlLeft') || keys.has('ControlRight') || keys.has('KeyF')) p.throttle -= dt * 0.55;
  p.throttle = clamp(p.throttle, 0, 1);

  // --- Flight model: banked turns, energy, stall. ---
  const targetRoll = rollIn * 1.05;
  p.roll += (targetRoll - p.roll) * Math.min(1, dt * 3.4);
  const authority = clamp(p.speed / 55, 0.35, 1.15);
  p.pitch = clamp(p.pitch + pitchIn * dt * 0.62 * authority, -0.62, 0.58);
  if (pitchIn === 0) p.pitch += (0.015 - p.pitch) * Math.min(1, dt * 0.55); // gentle self-level
  p.heading += (Math.tan(p.roll) * 9.8 / Math.max(26, p.speed)) * dt;
  p.load = 1 / Math.max(0.45, Math.cos(p.roll));

  const thrust = p.throttle * 46;
  const drag = 0.0038 * p.speed * p.speed + Math.abs(p.roll) * 2.2;
  p.speed += (thrust - drag - Math.sin(p.pitch) * 26) * dt;
  p.speed = clamp(p.speed, 8, 132);

  state.stall = p.speed < 34 && p.pitch > -0.08;
  if (state.stall) {
    p.pitch -= dt * 0.55; // nose drops on its own
    stallBeepT -= dt;
    if (stallBeepT <= 0) { sound.stallWarn(); stallBeepT = 0.55; }
  }
  const liftSink = state.stall ? -13 : 0;
  p.vy = Math.sin(p.pitch) * p.speed + liftSink;
  p.x += (Math.sin(p.heading) * Math.cos(p.pitch) * p.speed + state.wind) * dt;
  p.z += Math.cos(p.heading) * Math.cos(p.pitch) * p.speed * dt;
  p.y += p.vy * dt;
  p.y = Math.min(p.y, 900);
  // Soft world edge: nudge back toward the valley.
  const dc = Math.hypot(p.x, p.z - 1700);
  if (dc > 4300) { p.heading += dt * 0.5; say('Turn back — the dusk ends at the ridge'); }

  // Engine trail sparkles at high throttle.
  if (p.throttle > 0.75 && rng() < 0.5) {
    state.particles.push({ x: p.x, y: p.y - 1, z: p.z, vx: 0, vy: -1, vz: 0,
      life: 0.6, maxLife: 0.6, size: 0.5, color: '#ffd9a0' });
  }

  // --- Objectives. ---
  const o = currentObjective();
  if (o && o.kind === 'ring') {
    const dist = Math.hypot(o.x - p.x, o.y - p.y, o.z - p.z);
    // Crossed the gate plane inside the hoop?
    const along = (p.x - o.x) * Math.sin(o.heading) + (p.z - o.z) * Math.cos(o.heading);
    const lateral = Math.hypot((p.x - o.x) * Math.cos(o.heading) - (p.z - o.z) * Math.sin(o.heading), p.y - o.y);
    if (Math.abs(along) < p.speed * dt * 1.6 + 4 && lateral < o.r) {
      award(300, 'Gate threaded! ◎');
      state.flash = 0.8;
      sound.chime(state.combo);
      burst(o.x, o.y, o.z, '#ffd166', 42, 20);
      completeObjective(o);
    } else if (dist > prevObjectiveDist + 260 && prevObjectiveDist < 320) {
      say('Gate missed — loop back around ↩');
      state.combo = 1; state.comboT = 0;
      prevObjectiveDist = Infinity;
    } else prevObjectiveDist = Math.min(prevObjectiveDist, dist);
  }

  // Parcels fall with parachutes, drift on the wind, score on the pad.
  for (const parcel of state.parcels) {
    if (parcel.landed) continue;
    parcel.vy = Math.max(parcel.vy - 9.8 * dt, -7.5);
    parcel.vx += (state.wind - parcel.vx) * dt * 0.55;
    parcel.vz += (0 - parcel.vz) * dt * 0.55;
    parcel.x += parcel.vx * dt; parcel.y += parcel.vy * dt; parcel.z += parcel.vz * dt;
    const ground = terrainHeight(parcel.x, parcel.z);
    if (parcel.y <= ground + 1) {
      parcel.y = ground + 1; parcel.landed = true;
      const target = currentObjective();
      const onPad = target && target.kind === 'drop' &&
        Math.hypot(parcel.x - target.x, parcel.z - target.z) < target.r;
      if (onPad) {
        const bullseye = Math.hypot(parcel.x - target.x, parcel.z - target.z) < target.r * 0.38;
        award(bullseye ? 450 : 320, bullseye ? 'Bullseye delivery! 🎯' : 'Lantern delivered! 🏮');
        state.flash = 0.8;
        sound.delivered();
        burst(parcel.x, parcel.y + 6, parcel.z, '#7dffbe', 44, 16);
        completeObjective(target);
      } else {
        say(parcelsLeft > 0 ? 'That lantern missed the pad — try again' : 'Missed… and no lanterns left!');
        sound.miss();
        burst(parcel.x, parcel.y + 4, parcel.z, '#c9b8e8', 18, 10);
        if (parcelsLeft <= 0 && target && target.kind === 'drop') {
          endRoute(false, 'Out of lanterns with a delivery still waiting.');
        }
      }
    }
  }

  // --- Terrain, runway, landing. ---
  const ground = terrainHeight(p.x, p.z);
  const agl = p.y - ground;
  const onRunwayStrip = Math.abs(p.x - RUNWAY.x) < RUNWAY.width / 2 + 6 &&
                        Math.abs(p.z - RUNWAY.z) < RUNWAY.length / 2 + 10;
  if (agl < 3.2) {
    const gentle = p.vy > -7.5 && Math.abs(p.roll) < 0.32 && p.speed < 78;
    if (onRunwayStrip && gentle) {
      p.y = ground + 3.2; p.pitch = 0; p.roll *= 0.6;
      p.speed = Math.max(0, p.speed - dt * 26); // rolling out
      if (!currentObjective()) {
        if (p.speed < 16) endRoute(true, 'Touchdown! The last lanterns are lit. 🏮');
      } else if (p.speed < 4) {
        say('Still deliveries to make — throttle up and go! (Shift)');
      }
    } else if (onRunwayStrip) {
      damage(26, 'Hard arrival on the strip!');
      p.y = ground + 26; p.speed = Math.max(44, p.speed * 0.8); p.pitch = 0.12;
    } else if (gentle && agl > -2) {
      damage(14, 'Rough field landing — back into the air!');
      p.y = ground + 30; p.speed = Math.max(46, p.speed); p.pitch = 0.14;
    } else {
      damage(38, 'You clipped the terrain!');
      p.y = ground + 42; p.speed = Math.max(48, p.speed * 0.85); p.pitch = 0.16; p.roll *= 0.4;
    }
  }

  updateTarget();
  sound.update(p.throttle, p.speed, true);
}

// --- Shot modes: frozen, representative scenes for screenshots. ---
function setupShot(kind) {
  state.route = buildRoute(kind === 'end' ? 2 : 0, seed);
  state.routeIndex = kind === 'end' ? 2 : 0;
  state.time = 12.4;
  if (kind === 'start') {
    state.mode = 'title';
    resetPlane(false);
    step(0.016);
    state.time = 12.4;
  } else if (kind === 'play') {
    state.mode = 'play';
    state.objectiveIndex = 0;
    state.score = 1250; state.combo = 3; state.comboT = 10; state.timer = 47;
    const gate = state.route.objectives[0];
    state.plane = {
      x: gate.x - Math.sin(gate.heading) * 265, z: gate.z - Math.cos(gate.heading) * 265,
      y: gate.y + 6, heading: gate.heading, pitch: 0.02, roll: -0.18,
      speed: 71, throttle: 0.74, load: 1.03, vy: 1,
    };
    state.wind = 3.5;
    state.message = 'Gate threaded! ◎ +900  (×3)'; state.messageT = 2.4;
    parcelsLeft = 3;
    updateTarget();
  } else if (kind === 'end') {
    state.mode = 'complete';
    state.route.objectives.forEach(o => { o.done = true; });
    state.objectiveIndex = state.route.objectives.length;
    state.score = 6840; state.best = 6840; state.timer = 201; state.hull = 82;
    state.endReason = 'Touchdown! The last lanterns are lit. 🏮';
    state.plane = {
      x: RUNWAY.x + 68, z: RUNWAY.z - 470, y: terrainHeight(RUNWAY.x, RUNWAY.z) + 64,
      heading: -0.1, pitch: -0.07, roll: 0.04, speed: 38, throttle: 0.18, load: 1, vy: -2,
    };
    burst(state.plane.x, state.plane.y + 10, state.plane.z, '#ffd166', 40, 20);
    updateTarget();
  }
}

// --- Input wiring. ---
addEventListener('keydown', (e) => {
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
  sound.ensure();
  keys.add(e.code);
  if (e.code === 'KeyM') { state.muted = !state.muted; sound.setMuted(state.muted); }
  if (e.code === 'Space' && state.mode === 'play' && !e.repeat) dropParcel();
  if (e.code === 'KeyP') {
    if (state.mode === 'play') state.mode = 'paused';
    else if (state.mode === 'paused') state.mode = 'play';
  }
  if (e.code === 'Enter') {
    if (state.mode === 'title') startRoute(0);
    else if (state.mode === 'paused') state.mode = 'play';
    else if (state.mode === 'complete') {
      if (state.routeIndex < 2) startRoute(state.routeIndex + 1, true);
      else startRoute(0);
    } else if (state.mode === 'gameover') startRoute(state.routeIndex);
  }
  if (e.code === 'KeyR' && (state.mode === 'paused' || state.mode === 'gameover')) {
    startRoute(state.routeIndex);
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
canvas.addEventListener('pointermove', (e) => {
  const r = canvas.getBoundingClientRect();
  mouse = {
    x: ((e.clientX - r.left) / r.width) * 2 - 1,
    y: ((e.clientY - r.top) / r.height) * 2 - 1,
  };
});
canvas.addEventListener('pointerleave', () => { mouse = null; });
canvas.addEventListener('pointerdown', () => {
  sound.ensure();
  if (state.mode === 'title') startRoute(0);
  else if (state.mode === 'play') dropParcel();
});

// --- Boot + main loop. ---
resetPlane(false);
if (shot) {
  setupShot(shot);
  renderer.draw(state); // one frozen frame; the loop below keeps it still
} else {
  state.mode = 'title';
  step(0.016);
}
let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  if (!shot) step(dt);
  renderer.draw(state);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
