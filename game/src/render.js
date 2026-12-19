// Chase-view pseudo-3D renderer: projected terrain mesh, lit villages, rings,
// the courier aircraft in frame, cockpit panel and a full flight HUD.
import { terrainHeight, groundKind, riverCenter, RUNWAY } from './world.js';

const PALETTE = {
  water: [46, 92, 140], sand: [196, 164, 116], snow: [232, 228, 240],
  rock: [112, 96, 104], forest: [44, 84, 62], fieldA: [150, 128, 62],
  fieldB: [96, 128, 66], fieldC: [128, 96, 74], meadow: [74, 116, 70],
};
const FOG = [88, 62, 110];
const colorCache = new Map();
function shade(kind, light, fog) {
  const key = kind + '|' + Math.round(light * 12) + '|' + Math.round(fog * 10);
  let c = colorCache.get(key);
  if (!c) {
    const b = PALETTE[kind];
    const r = Math.round((b[0] * light) * (1 - fog) + FOG[0] * fog);
    const g = Math.round((b[1] * light) * (1 - fog) + FOG[1] * fog);
    const bl = Math.round((b[2] * light) * (1 - fog) + FOG[2] * fog);
    c = `rgb(${r},${g},${bl})`;
    colorCache.set(key, c);
  }
  return c;
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const TAU = Math.PI * 2;

export class Renderer {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.W = canvas.width; this.H = canvas.height;
    this.focal = this.H * 0.98;
  }

  setCamera(p) {
    const ch = Math.cos(p.heading), sh = Math.sin(p.heading);
    const cp = Math.cos(p.pitch), sp = Math.sin(p.pitch);
    this.fwd = [sh * cp, sp, ch * cp];
    const right0 = [ch, 0, -sh];
    // up = fwd × right (north × east = up in this x-east/z-north frame).
    const up0 = [this.fwd[1] * right0[2] - this.fwd[2] * right0[1],
                 this.fwd[2] * right0[0] - this.fwd[0] * right0[2],
                 this.fwd[0] * right0[1] - this.fwd[1] * right0[0]];
    const cr = Math.cos(p.roll), sr = Math.sin(p.roll);
    this.right = right0.map((v, i) => v * cr - up0[i] * sr);
    this.up = right0.map((v, i) => v * sr + up0[i] * cr);
    this.cam = [p.x - this.fwd[0] * 30 + up0[0] * 8,
                p.y - this.fwd[1] * 30 + 8,
                p.z - this.fwd[2] * 30 + up0[2] * 8];
  }

  project(x, y, z) {
    const dx = x - this.cam[0], dy = y - this.cam[1], dz = z - this.cam[2];
    const cz = dx * this.fwd[0] + dy * this.fwd[1] + dz * this.fwd[2];
    if (cz < 3) return null;
    const cx = dx * this.right[0] + dy * this.right[1] + dz * this.right[2];
    const cy = dx * this.up[0] + dy * this.up[1] + dz * this.up[2];
    return { x: this.W / 2 + (cx / cz) * this.focal, y: this.H / 2 - (cy / cz) * this.focal, z: cz };
  }

  draw(s) {
    const { ctx, W, H } = this;
    this.setCamera(s.plane);
    this.drawSky(s);
    this.drawTerrain(s);
    this.drawRunway(s);
    this.drawObjectives(s);
    this.drawScenery(s);
    this.drawParcels(s);
    this.drawCloudsBirds(s);
    this.drawParticles(s);
    this.drawAircraft(s);
    this.drawCockpit(s);
    this.drawHud(s);
    if (s.mode !== 'play') this.drawOverlay(s);
    // Vignette
    const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.95);
    vg.addColorStop(0, 'rgba(10,4,24,0)'); vg.addColorStop(1, 'rgba(10,4,24,0.42)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    if (s.flash > 0) { ctx.fillStyle = `rgba(255,214,140,${s.flash * 0.35})`; ctx.fillRect(0, 0, W, H); }
    if (s.hurt > 0) { ctx.fillStyle = `rgba(220,40,40,${s.hurt * 0.28})`; ctx.fillRect(0, 0, W, H); }
  }

  drawSky(s) {
    const { ctx, W, H } = this;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#171038'); g.addColorStop(0.38, '#3d2566');
    g.addColorStop(0.58, '#8a4a72'); g.addColorStop(0.72, '#e07a4e');
    g.addColorStop(0.8, '#f2a65a'); g.addColorStop(1, '#5a3a5e');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // Stars fading toward the horizon glow.
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 130; i++) {
      const x = ((i * 733) % 1280) / 1280 * W;
      const y = ((i * 389) % 300) / 720 * H;
      const tw = 0.35 + 0.65 * Math.abs(Math.sin(s.time * 0.7 + i * 1.7));
      ctx.globalAlpha = tw * (1 - y / (H * 0.55)) * 0.85;
      ctx.fillRect(x, y, i % 7 === 0 ? 2.4 : 1.4, i % 7 === 0 ? 2.4 : 1.4);
    }
    ctx.globalAlpha = 1;
    // Setting sun, low in the west, parallaxed by heading.
    const sunBearing = -Math.PI / 2; // west
    let rel = sunBearing - s.plane.heading;
    while (rel > Math.PI) rel -= TAU; while (rel < -Math.PI) rel += TAU;
    if (Math.abs(rel) < 1.5) {
      const sx = W / 2 + Math.tan(rel) * this.focal;
      const sy = H * 0.62 + s.plane.pitch * this.focal * 0.8;
      const glow = ctx.createRadialGradient(sx, sy, 4, sx, sy, 300);
      glow.addColorStop(0, 'rgba(255,214,150,0.95)');
      glow.addColorStop(0.18, 'rgba(255,150,80,0.55)');
      glow.addColorStop(1, 'rgba(255,120,70,0)');
      ctx.fillStyle = glow; ctx.fillRect(sx - 300, sy - 300, 600, 600);
      ctx.fillStyle = '#ffd9a0';
      ctx.beginPath(); ctx.arc(sx, sy, 34, 0, TAU); ctx.fill();
    }
    // Crescent moon opposite.
    let mrel = Math.PI / 2 - s.plane.heading;
    while (mrel > Math.PI) mrel -= TAU; while (mrel < -Math.PI) mrel += TAU;
    if (Math.abs(mrel) < 1.4) {
      const mx = W / 2 + Math.tan(mrel) * this.focal, my = H * 0.14;
      ctx.fillStyle = '#e8e4f5';
      ctx.beginPath(); ctx.arc(mx, my, 17, 0, TAU); ctx.fill();
      ctx.fillStyle = '#24164a';
      ctx.beginPath(); ctx.arc(mx + 8, my - 4, 15, 0, TAU); ctx.fill();
    }
  }

  drawTerrain(s) {
    const { ctx } = this;
    const step = 56, half = 26;
    const cx = Math.round(s.plane.x / step) * step;
    const cz = Math.round(s.plane.z / step) * step;
    const n = half * 2 + 1;
    const pts = new Array(n * n), hs = new Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = cx + (i - half) * step, z = cz + (j - half) * step;
        const h = terrainHeight(x, z);
        hs[j * n + i] = h;
        pts[j * n + i] = this.project(x, h, z);
      }
    }
    const quads = [];
    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < n - 1; i++) {
        const a = pts[j * n + i], b = pts[j * n + i + 1];
        const c = pts[(j + 1) * n + i + 1], d = pts[(j + 1) * n + i];
        if (!a || !b || !c || !d) continue;
        const depth = (a.z + b.z + c.z + d.z) / 4;
        if (depth > 2600) continue;
        const wx = cx + (i - half + 0.5) * step, wz = cz + (j - half + 0.5) * step;
        const h = (hs[j * n + i] + hs[j * n + i + 1] + hs[(j + 1) * n + i] + hs[(j + 1) * n + i + 1]) / 4;
        const slope = (hs[j * n + i + 1] - hs[j * n + i]) / step;
        quads.push({ a, b, c, d, depth, wx, wz, h, slope });
      }
    }
    quads.sort((p, q) => q.depth - p.depth);
    for (const q of quads) {
      const kind = groundKind(q.wx, q.wz, q.h);
      let light = clamp(0.92 - q.slope * 0.55 + q.h * 0.0006, 0.45, 1.25);
      if (kind === 'water') light = 0.85 + 0.25 * Math.sin(s.time * 1.6 + q.wz * 0.02);
      const fog = clamp((q.depth - 700) / 2100, 0, 0.82);
      ctx.fillStyle = shade(kind, light, fog);
      ctx.beginPath();
      ctx.moveTo(q.a.x, q.a.y); ctx.lineTo(q.b.x, q.b.y);
      ctx.lineTo(q.c.x, q.c.y); ctx.lineTo(q.d.x, q.d.y);
      ctx.closePath(); ctx.fill();
    }
    // River sparkle line down the valley centre.
    ctx.strokeStyle = 'rgba(255,190,130,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    let pen = false;
    for (let z = s.plane.z - 400; z < s.plane.z + 2400; z += 90) {
      const x = riverCenter(z);
      const p = this.project(x, terrainHeight(x, z) + 1.5, z);
      if (!p) { pen = false; continue; }
      if (!pen) { ctx.moveTo(p.x, p.y); pen = true; } else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
  }

  poly(points, fill, stroke, width) {
    const { ctx } = this;
    if (points.some(p => !p)) return;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width || 2; ctx.stroke(); }
  }

  drawRunway(s) {
    const { ctx } = this;
    const { x, z, length, width } = RUNWAY;
    const y = terrainHeight(x, z) + 0.6;
    const hw = width / 2, hl = length / 2;
    const corners = [[x - hw, z - hl], [x + hw, z - hl], [x + hw, z + hl], [x - hw, z + hl]]
      .map(([px, pz]) => this.project(px, y, pz));
    const active = s.objectiveIndex >= s.route.objectives.length;
    this.poly(corners, active ? '#4a4658' : '#3a3648', active ? '#ffd166' : 'rgba(255,255,255,0.5)', 3);
    // White edge stripes so the strip reads from a long way out.
    for (const side of [-1, 1]) {
      const a = this.project(x + side * (hw - 2), y + 0.25, z - hl);
      const b = this.project(x + side * (hw - 2), y + 0.25, z + hl);
      if (a && b) {
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = clamp(700 / a.z, 1, 4);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }
    // Centreline dashes + threshold bars.
    ctx.fillStyle = 'rgba(255,240,210,0.9)';
    for (let d = -hl + 30; d < hl - 20; d += 46) {
      const a = this.project(x - 1.6, y + 0.2, z + d), b = this.project(x + 1.6, y + 0.2, z + d);
      const c = this.project(x + 1.6, y + 0.2, z + d + 24), e = this.project(x - 1.6, y + 0.2, z + d + 24);
      this.poly([a, b, c, e], 'rgba(255,240,210,0.85)');
    }
    // Edge lights, pulsing gold when the runway is the target.
    for (let d = -hl; d <= hl; d += 52) {
      for (const side of [-1, 1]) {
        const p = this.project(x + side * (hw + 3), y + 1.2, z + d);
        if (!p) continue;
        const r = clamp(260 / p.z, 1.2, 5);
        const pulse = active ? 0.65 + 0.35 * Math.sin(s.time * 5 + d * 0.05) : 0.8;
        ctx.fillStyle = `rgba(255,209,102,${pulse})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
      }
    }
    // Approach glidepath lamps (PAPI-style) beside the threshold.
    const slope = clamp((s.plane.y - y) / Math.max(1, Math.hypot(s.plane.x - x, s.plane.z - (z - hl))), 0, 1);
    for (let i = 0; i < 4; i++) {
      const p = this.project(x - hw - 12 - i * 5, y + 1.5, z - hl + 40);
      if (!p) continue;
      ctx.fillStyle = slope * 10 > i + 1 ? '#ffffff' : '#ff4444';
      ctx.beginPath(); ctx.arc(p.x, p.y, clamp(300 / p.z, 1.5, 6), 0, TAU); ctx.fill();
    }
  }

  drawObjectives(s) {
    const { ctx } = this;
    s.route.objectives.forEach((o, i) => {
      const isNext = i === s.objectiveIndex;
      if (o.done) return;
      if (o.kind === 'ring') {
        const right = [Math.cos(o.heading), 0, -Math.sin(o.heading)];
        const pts = [];
        for (let k = 0; k <= 36; k++) {
          const a = (k / 36) * TAU;
          pts.push(this.project(
            o.x + right[0] * Math.cos(a) * o.r,
            o.y + Math.sin(a) * o.r,
            o.z + right[2] * Math.cos(a) * o.r));
        }
        if (pts.some(p => !p)) return;
        const pulse = isNext ? 0.75 + 0.25 * Math.sin(s.time * 4) : 0.4;
        ctx.beginPath();
        pts.forEach((p, k) => k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
        ctx.closePath();
        if (isNext) { ctx.fillStyle = `rgba(255,190,90,${0.10 * pulse})`; ctx.fill(); }
        ctx.strokeStyle = isNext ? `rgba(255,209,102,${pulse})` : 'rgba(190,170,230,0.45)';
        ctx.lineWidth = isNext ? clamp(1400 / pts[0].z, 2, 9) : 2;
        ctx.stroke();
        ctx.strokeStyle = isNext ? 'rgba(255,244,214,0.9)' : 'rgba(220,210,255,0.35)';
        ctx.lineWidth = Math.max(1, ctx.lineWidth * 0.35);
        ctx.stroke();
        // Lantern beads around the gate.
        if (isNext) {
          for (let k = 0; k < 12; k++) {
            const p = pts[k * 3];
            ctx.fillStyle = '#ffe9b8';
            ctx.beginPath(); ctx.arc(p.x, p.y, clamp(500 / p.z, 1.5, 5), 0, TAU); ctx.fill();
          }
        }
      } else {
        // Delivery pad: glowing ground circle + light beam when next.
        const pts = [];
        for (let k = 0; k <= 32; k++) {
          const a = (k / 32) * TAU;
          const px = o.x + Math.cos(a) * o.r, pz = o.z + Math.sin(a) * o.r;
          pts.push(this.project(px, terrainHeight(px, pz) + 1.2, pz));
        }
        if (pts.some(p => !p)) return;
        ctx.beginPath();
        pts.forEach((p, k) => k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
        ctx.closePath();
        ctx.fillStyle = isNext ? 'rgba(120,255,190,0.20)' : 'rgba(150,200,255,0.10)';
        ctx.fill();
        ctx.strokeStyle = isNext ? '#7dffbe' : 'rgba(160,210,255,0.5)';
        ctx.lineWidth = isNext ? 3.5 : 2;
        ctx.stroke();
        const c = this.project(o.x, o.y + 2, o.z);
        const top = this.project(o.x, o.y + 150, o.z);
        if (c && top && isNext) {
          const grad = ctx.createLinearGradient(c.x, c.y, top.x, top.y);
          grad.addColorStop(0, 'rgba(125,255,190,0.5)');
          grad.addColorStop(1, 'rgba(125,255,190,0)');
          ctx.strokeStyle = grad; ctx.lineWidth = clamp(1600 / c.z, 2, 12);
          ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(top.x, top.y); ctx.stroke();
          ctx.fillStyle = '#d8ffe9';
          ctx.font = `bold ${clamp(9000 / c.z, 11, 30)}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText('▼ DROP', top.x, top.y - 6);
        }
      }
    });
  }

  drawScenery(s) {
    const { ctx } = this;
    const items = [];
    for (const lamp of s.scenery.lamps) {
      const p = this.project(lamp.x, lamp.y, lamp.z);
      if (p && p.z < 3200) items.push({ p, kind: 'lamp', o: lamp });
    }
    for (const h of s.scenery.houses) {
      const p = this.project(h.x, h.y, h.z);
      if (p && p.z < 2400) items.push({ p, kind: 'house', o: h });
    }
    for (const t of s.scenery.trees) {
      const p = this.project(t.x, t.y, t.z);
      if (p && p.z < 1500) items.push({ p, kind: 'tree', o: t });
    }
    items.sort((a, b) => b.p.z - a.p.z);
    for (const { p, kind, o } of items) {
      if (kind === 'lamp') {
        const r = o.r * this.focal / p.z;
        const g = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, r);
        g.addColorStop(0, 'rgba(255,190,110,0.30)');
        g.addColorStop(1, 'rgba(255,190,110,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
      } else if (kind === 'house') {
        const w = o.w * this.focal / p.z, h = o.h * this.focal / p.z;
        if (w < 1.5) continue;
        ctx.fillStyle = '#4a3550';
        ctx.fillRect(p.x - w / 2, p.y - h, w, h);
        ctx.fillStyle = '#2e2138';
        ctx.beginPath();
        ctx.moveTo(p.x - w * 0.62, p.y - h); ctx.lineTo(p.x, p.y - h * 1.45);
        ctx.lineTo(p.x + w * 0.62, p.y - h); ctx.closePath(); ctx.fill();
        ctx.fillStyle = `rgba(255,205,120,${o.lit})`;
        const win = Math.max(1.2, w * 0.14);
        ctx.fillRect(p.x - w * 0.3, p.y - h * 0.62, win, win * 1.3);
        ctx.fillRect(p.x + w * 0.14, p.y - h * 0.62, win, win * 1.3);
        if (w > 16) ctx.fillRect(p.x - w * 0.08, p.y - h * 0.34, win, win * 1.3);
      } else {
        const w = o.s * 0.9 * this.focal / p.z, h = o.s * 2.1 * this.focal / p.z;
        if (w < 1.2) continue;
        ctx.fillStyle = o.tone < 0.5 ? '#274d3a' : '#315c40';
        ctx.beginPath();
        ctx.moveTo(p.x - w / 2, p.y); ctx.lineTo(p.x, p.y - h); ctx.lineTo(p.x + w / 2, p.y);
        ctx.closePath(); ctx.fill();
      }
    }
  }

  drawParcels(s) {
    const { ctx } = this;
    for (const parcel of s.parcels) {
      const p = this.project(parcel.x, parcel.y, parcel.z);
      if (!p) continue;
      const r = clamp(900 / p.z, 2, 14);
      const glow = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, r * 3.2);
      glow.addColorStop(0, 'rgba(255,220,150,0.9)');
      glow.addColorStop(1, 'rgba(255,180,90,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(p.x, p.y, r * 3.2, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffdf9e';
      ctx.beginPath(); ctx.ellipse(p.x, p.y, r * 0.75, r, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(120,70,30,0.8)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(p.x - r * 0.75, p.y); ctx.lineTo(p.x + r * 0.75, p.y); ctx.stroke();
      if (!parcel.landed) { // little parachute canopy
        ctx.fillStyle = 'rgba(255,150,120,0.9)';
        ctx.beginPath(); ctx.arc(p.x, p.y - r * 1.9, r * 1.5, Math.PI, TAU); ctx.fill();
      }
    }
    // Drop predictor: where a parcel released now would drift to.
    if (s.mode === 'play' && s.dropHint) {
      const p = this.project(s.dropHint.x, s.dropHint.y + 1.5, s.dropHint.z);
      if (p) {
        ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2;
        const r = clamp(2600 / p.z, 5, 30);
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(p.x - r, p.y); ctx.lineTo(p.x + r, p.y);
        ctx.moveTo(p.x, p.y - r); ctx.lineTo(p.x, p.y + r);
        ctx.stroke();
      }
    }
  }

  drawCloudsBirds(s) {
    const { ctx } = this;
    const clouds = [];
    for (const c of s.scenery.clouds) {
      const p = this.project(c.x, c.y, c.z);
      if (p && p.z < 4200) clouds.push({ p, c });
    }
    clouds.sort((a, b) => b.p.z - a.p.z);
    for (const { p, c } of clouds) {
      const w = c.s * this.focal / p.z, h = w * 0.26;
      const alpha = clamp(1.15 - p.z / 4200, 0.12, 0.75);
      ctx.fillStyle = `rgba(255,190,170,${alpha * 0.55})`;
      for (const [ox, oy, ow] of [[0, 0, 1], [-0.42, 0.16, 0.62], [0.44, 0.14, 0.7], [0.05, -0.22, 0.55]]) {
        ctx.beginPath();
        ctx.ellipse(p.x + ox * w, p.y + oy * h, ow * w * 0.55, h * (0.7 + ow * 0.4), 0, 0, TAU);
        ctx.fill();
      }
      ctx.fillStyle = `rgba(120,80,140,${alpha * 0.35})`;
      ctx.beginPath(); ctx.ellipse(p.x, p.y + h * 0.34, w * 0.52, h * 0.42, 0, 0, TAU); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(30,18,48,0.85)';
    ctx.lineWidth = 2;
    for (const b of s.scenery.birds) {
      for (let i = 0; i < 5; i++) {
        const bx = b.x - Math.sin(b.heading) * i * 9 + Math.cos(b.heading) * (i % 2 ? i * 6 : -i * 6);
        const bz = b.z - Math.cos(b.heading) * i * 9 - Math.sin(b.heading) * (i % 2 ? i * 6 : -i * 6);
        const p = this.project(bx, b.y + Math.sin(s.time * 2 + i) * 1.5, bz);
        if (!p || p.z > 900) continue;
        const w = clamp(700 / p.z, 3, 15);
        const flap = Math.sin(s.time * 9 + b.phase + i * 0.7) * w * 0.45;
        ctx.beginPath();
        ctx.moveTo(p.x - w, p.y + flap); ctx.lineTo(p.x, p.y); ctx.lineTo(p.x + w, p.y + flap);
        ctx.stroke();
      }
    }
  }

  drawParticles(s) {
    const { ctx } = this;
    for (const pt of s.particles) {
      const p = this.project(pt.x, pt.y, pt.z);
      if (!p) continue;
      const r = clamp(pt.size * this.focal / p.z, 1, 9);
      ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1) * 0.9;
      ctx.fillStyle = pt.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Speed streaks when fast.
    if (s.plane.speed > 78 && s.mode === 'play') {
      ctx.strokeStyle = 'rgba(255,255,255,0.20)'; ctx.lineWidth = 2;
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * TAU + s.time * 0.4;
        const r0 = 190 + ((i * 97 + Math.floor(s.time * 14) * 61) % 260);
        const x = this.W / 2 + Math.cos(a) * r0, y = this.H / 2 + Math.sin(a) * r0 * 0.62;
        ctx.beginPath(); ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(a) * 34, y + Math.sin(a) * 21); ctx.stroke();
      }
    }
  }

  drawAircraft(s) {
    const { ctx, W, H } = this;
    const p = s.plane;
    const cx = W / 2 - p.roll * 46;
    const cy = H * 0.66 + p.pitch * 60 + Math.sin(s.time * 2.1) * 2.5;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(p.roll * 0.82);
    const flex = clamp(Math.abs(p.roll) * 16 + (p.load - 1) * 22, -6, 30);
    const ail = clamp(s.input.roll * 0.5, -0.5, 0.5);

    // Main wing (behind fuselage), tips flexing up under load.
    const wingGrad = ctx.createLinearGradient(-330, 0, 330, 0);
    wingGrad.addColorStop(0, '#7a2e3f'); wingGrad.addColorStop(0.5, '#c94f5e');
    wingGrad.addColorStop(1, '#7a2e3f');
    ctx.fillStyle = wingGrad;
    ctx.beginPath();
    ctx.moveTo(-332, 26 - flex); ctx.lineTo(-70, -6); ctx.lineTo(70, -6); ctx.lineTo(332, 26 - flex);
    ctx.lineTo(318, 52 - flex * 0.7); ctx.lineTo(70, 34); ctx.lineTo(-70, 34); ctx.lineTo(-318, 52 - flex * 0.7);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,205,150,0.55)'; ctx.lineWidth = 2; ctx.stroke();
    // Cream wing stripes + roundels.
    ctx.fillStyle = '#f3e2c2';
    ctx.fillRect(-300, 30 - flex * 0.85, 46, 9); ctx.fillRect(254, 30 - flex * 0.85, 46, 9);
    for (const sx of [-196, 196]) {
      ctx.fillStyle = '#f3e2c2'; ctx.beginPath(); ctx.arc(sx, 20 - flex * 0.4, 17, 0, TAU); ctx.fill();
      ctx.fillStyle = '#e07a4e'; ctx.beginPath(); ctx.arc(sx, 20 - flex * 0.4, 11, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.arc(sx, 20 - flex * 0.4, 5, 0, TAU); ctx.fill();
    }
    // Ailerons deflect with roll input.
    ctx.fillStyle = '#93384a';
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side * 268, 44 - flex * 0.75);
      ctx.rotate(side * ail * 0.55);
      ctx.fillRect(side > 0 ? -52 : 0, 0, 52, 13);
      ctx.restore();
    }
    // Navigation lights: red left, green right, strobing.
    const strobe = (s.time % 1.1) < 0.09 ? 1 : 0.35;
    ctx.fillStyle = `rgba(255,60,60,${strobe})`;
    ctx.beginPath(); ctx.arc(-330, 34 - flex, 6, 0, TAU); ctx.fill();
    ctx.fillStyle = `rgba(70,255,140,${strobe})`;
    ctx.beginPath(); ctx.arc(330, 34 - flex, 6, 0, TAU); ctx.fill();

    // Tailplane + fin (nearest the camera).
    ctx.fillStyle = '#a83f52';
    ctx.beginPath();
    ctx.moveTo(-128, 128); ctx.lineTo(0, 104); ctx.lineTo(128, 128);
    ctx.lineTo(112, 150); ctx.lineTo(-112, 150); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#c94f5e';
    ctx.beginPath();
    ctx.moveTo(-7, 150); ctx.lineTo(0, 66); ctx.lineTo(9, 150); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd166';
    ctx.beginPath(); ctx.arc(0, 96, 7, 0, TAU); ctx.fill();

    // Fuselage, nose away from camera.
    const fus = ctx.createLinearGradient(-46, 0, 46, 0);
    fus.addColorStop(0, '#8c3648'); fus.addColorStop(0.5, '#e0686f'); fus.addColorStop(1, '#8c3648');
    ctx.fillStyle = fus;
    ctx.beginPath();
    ctx.moveTo(0, -118);
    ctx.bezierCurveTo(38, -96, 48, -30, 40, 40);
    ctx.bezierCurveTo(34, 104, 18, 148, 0, 156);
    ctx.bezierCurveTo(-18, 148, -34, 104, -40, 40);
    ctx.bezierCurveTo(-48, -30, -38, -96, 0, -118);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,215,170,0.5)'; ctx.lineWidth = 2; ctx.stroke();
    // Cream cheatline.
    ctx.strokeStyle = '#f3e2c2'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(-40, 8); ctx.quadraticCurveTo(0, 26, 40, 8); ctx.stroke();
    // Canopy with lit instruments glinting through glass.
    const canopy = ctx.createLinearGradient(0, -84, 0, -6);
    canopy.addColorStop(0, 'rgba(190,225,255,0.95)');
    canopy.addColorStop(0.55, 'rgba(90,130,190,0.9)');
    canopy.addColorStop(1, 'rgba(40,60,110,0.95)');
    ctx.fillStyle = canopy;
    ctx.beginPath(); ctx.ellipse(0, -44, 27, 44, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#5e2434'; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath(); ctx.ellipse(-9, -62, 7, 20, 0.25, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ffd166';
    for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.arc(i * 11, -14, 3.2, 0, TAU); ctx.fill(); }
    // Lantern cargo pods glowing under the wings.
    for (const side of [-1, 1]) {
      const gx = side * 118, gy = 52;
      const glow = ctx.createRadialGradient(gx, gy, 2, gx, gy, 44);
      glow.addColorStop(0, 'rgba(255,214,140,0.85)');
      glow.addColorStop(1, 'rgba(255,180,90,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(gx, gy, 44, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffdf9e';
      ctx.beginPath(); ctx.ellipse(gx, gy, 13, 17, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(120,70,30,0.85)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.ellipse(gx, gy, 13, 17, 0, 0, TAU); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(gx - 13, gy); ctx.lineTo(gx + 13, gy); ctx.stroke();
    }
    // Propeller blur disc at the nose.
    const propA = s.time * (6 + p.throttle * 46);
    ctx.fillStyle = 'rgba(240,230,255,0.13)';
    ctx.beginPath(); ctx.ellipse(0, -122, 88, 15, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,240,220,0.5)'; ctx.lineWidth = 3;
    for (let i = 0; i < 3; i++) {
      const a = propA + i * TAU / 3;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 12, -122 + Math.sin(a) * 2.4);
      ctx.lineTo(Math.cos(a) * 86, -122 + Math.sin(a) * 14);
      ctx.stroke();
    }
    ctx.fillStyle = '#ffd166';
    ctx.beginPath(); ctx.ellipse(0, -122, 11, 7, 0, 0, TAU); ctx.fill();
    ctx.restore();
  }

  gauge(x, y, r, frac, label, value, color) {
    const { ctx } = this;
    ctx.fillStyle = '#171226';
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#c9a86a'; ctx.lineWidth = 2.5; ctx.stroke();
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
      ctx.strokeStyle = i % 5 === 0 ? '#ffe9b8' : 'rgba(255,233,184,0.45)';
      ctx.lineWidth = i % 5 === 0 ? 2.4 : 1.2;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * (r - 7), y + Math.sin(a) * (r - 7));
      ctx.lineTo(x + Math.cos(a) * (r - 2), y + Math.sin(a) * (r - 2));
      ctx.stroke();
    }
    const na = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
    ctx.strokeStyle = color; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(na) * (r - 9), y + Math.sin(na) * (r - 9)); ctx.stroke();
    ctx.fillStyle = '#ffe9b8';
    ctx.beginPath(); ctx.arc(x, y, 3.4, 0, TAU); ctx.fill();
    ctx.font = 'bold 10px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(label, x, y + r * 0.52);
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillText(value, x, y + r * 0.52 + 14);
  }

  drawCockpit(s) {
    const { ctx, W, H } = this;
    const p = s.plane;
    // Windscreen pillars at the frame edges.
    ctx.fillStyle = 'rgba(24,16,40,0.88)';
    ctx.beginPath();
    ctx.moveTo(0, H); ctx.lineTo(0, H * 0.42); ctx.lineTo(46, H * 0.58); ctx.lineTo(120, H);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(W, H); ctx.lineTo(W, H * 0.42); ctx.lineTo(W - 46, H * 0.58); ctx.lineTo(W - 120, H);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,205,150,0.35)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, H * 0.42); ctx.lineTo(46, H * 0.58); ctx.lineTo(120, H); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(W, H * 0.42); ctx.lineTo(W - 46, H * 0.58); ctx.lineTo(W - 120, H); ctx.stroke();
    // Instrument panel strip.
    const panelY = H - 92;
    const pg = ctx.createLinearGradient(0, panelY, 0, H);
    pg.addColorStop(0, '#2c2145'); pg.addColorStop(1, '#150e28');
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.moveTo(90, H); ctx.lineTo(190, panelY); ctx.lineTo(W - 190, panelY); ctx.lineTo(W - 90, H);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(201,168,106,0.7)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(190, panelY); ctx.lineTo(W - 190, panelY); ctx.stroke();

    const agl = Math.max(0, p.y - terrainHeight(p.x, p.z));
    this.gauge(W / 2 - 210, H - 46, 38, p.speed / 130, 'SPEED', `${Math.round(p.speed * 1.94)}kt`, '#7dffbe');
    this.gauge(W / 2 + 210, H - 46, 38, agl / 600, 'ALT AGL', `${Math.round(agl * 3.28)}ft`, '#8ecbff');
    // Artificial horizon.
    const hx = W / 2, hy = H - 46, hr = 38;
    ctx.save();
    ctx.beginPath(); ctx.arc(hx, hy, hr, 0, TAU); ctx.clip();
    ctx.translate(hx, hy); ctx.rotate(-p.roll); ctx.translate(0, p.pitch * 90);
    ctx.fillStyle = '#3a5a9e'; ctx.fillRect(-hr * 1.6, -hr * 1.6, hr * 3.2, hr * 1.6);
    ctx.fillStyle = '#7a4a34'; ctx.fillRect(-hr * 1.6, 0, hr * 3.2, hr * 1.6);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(-hr * 1.6, -1.2, hr * 3.2, 2.4);
    ctx.restore();
    ctx.strokeStyle = '#c9a86a'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(hx, hy, hr, 0, TAU); ctx.stroke();
    ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(hx - 22, hy); ctx.lineTo(hx - 7, hy); ctx.lineTo(hx, hy + 6);
    ctx.lineTo(hx + 7, hy); ctx.lineTo(hx + 22, hy); ctx.stroke();
    ctx.fillStyle = '#ffe9b8'; ctx.font = 'bold 10px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('HORIZON', hx, hy + hr * 0.52);
    // Throttle lever + warning lamps.
    const tx = W / 2 + 318;
    ctx.fillStyle = '#171226'; ctx.fillRect(tx - 9, H - 84, 18, 68);
    ctx.strokeStyle = '#c9a86a'; ctx.strokeRect(tx - 9, H - 84, 18, 68);
    const leverY = H - 20 - p.throttle * 56;
    ctx.fillStyle = '#e0686f'; ctx.fillRect(tx - 15, leverY - 5, 30, 10);
    ctx.fillStyle = '#ffe9b8'; ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.fillText('THR', tx, H - 4);
    const lamps = [
      ['STALL', s.stall, '#ff4444'], ['GEAR', agl < 60, '#7dffbe'],
      ['DROP', !!s.dropReady, '#ffd166'], ['WIND', Math.abs(s.wind) > 5, '#8ecbff'],
    ];
    lamps.forEach(([label, on, color], i) => {
      const lx = W / 2 - 404 + i * 40;
      ctx.fillStyle = on ? color : 'rgba(255,255,255,0.14)';
      ctx.beginPath(); ctx.arc(lx, H - 66, 7, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,233,184,0.85)'; ctx.font = 'bold 8.5px system-ui, sans-serif';
      ctx.fillText(label, lx, H - 50);
    });
  }

  panel(x, y, w, h) {
    const { ctx } = this;
    ctx.fillStyle = 'rgba(18,11,38,0.62)';
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(255,205,150,0.35)'; ctx.lineWidth = 1.4; ctx.stroke();
  }

  drawHud(s) {
    const { ctx, W } = this;
    const p = s.plane;
    ctx.textBaseline = 'alphabetic';
    // Score block, top-left.
    this.panel(16, 14, 252, 96);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffd166'; ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.fillText(s.route.name, 30, 38);
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 27px system-ui, sans-serif';
    ctx.fillText(`${s.score.toLocaleString()} pts`, 30, 70);
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.fillStyle = s.combo > 1 ? '#ffb35c' : 'rgba(255,255,255,0.65)';
    ctx.fillText(s.combo > 1 ? `COMBO ×${s.combo}` : 'combo ×1', 30, 94);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    const mm = Math.floor(s.timer / 60), ss = Math.floor(s.timer % 60);
    ctx.fillText(`⏱ ${mm}:${String(ss).padStart(2, '0')}  par ${Math.floor(s.route.par / 60)}:${String(s.route.par % 60).padStart(2, '0')}`, 140, 94);

    // Flight data, top-right.
    this.panel(W - 268, 14, 252, 96);
    const agl = Math.max(0, p.y - terrainHeight(p.x, p.z));
    const hdg = ((p.heading * 180 / Math.PI) % 360 + 360) % 360;
    ctx.fillStyle = '#8ecbff'; ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillText('ALTITUDE', W - 254, 36); ctx.fillText('AIRSPEED', W - 254, 64); ctx.fillText('HEADING', W - 254, 92);
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 21px system-ui, sans-serif'; ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(p.y * 3.28)} ft`, W - 30, 38);
    ctx.fillText(`${Math.round(p.speed * 1.94)} kt`, W - 30, 66);
    ctx.fillText(`${String(Math.round(hdg)).padStart(3, '0')}°`, W - 30, 94);
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = '12px system-ui, sans-serif';
    ctx.fillText(`AGL ${Math.round(agl * 3.28)}ft`, W - 254, 104 - 0);

    // Compass strip, top-centre.
    const cw = 430, cx0 = W / 2 - cw / 2;
    this.panel(cx0, 14, cw, 44);
    ctx.save();
    ctx.beginPath(); ctx.roundRect(cx0, 14, cw, 44, 10); ctx.clip();
    const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    ctx.textAlign = 'center';
    for (let deg = 0; deg < 360; deg += 5) {
      const d = ((deg - hdg + 540) % 360) - 180;
      if (Math.abs(d) > 70) continue;
      const x = W / 2 + d * 3.05;
      if (deg % 45 === 0) {
        ctx.fillStyle = deg === 0 ? '#ffd166' : '#ffffff';
        ctx.font = 'bold 17px system-ui, sans-serif';
        ctx.fillText(names[deg], x, 42);
      } else if (deg % 30 === 0) {
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.font = '12px system-ui, sans-serif';
        ctx.fillText(String(deg / 10), x, 40);
      } else {
        ctx.fillStyle = 'rgba(255,255,255,0.4)';
        ctx.fillRect(x - 0.7, 44, 1.4, 7);
      }
    }
    if (s.target) {
      let rel = (s.target.bearing * 180 / Math.PI - hdg + 540) % 360 - 180;
      const x = W / 2 + clamp(rel, -68, 68) * 3.05;
      ctx.fillStyle = '#7dffbe';
      ctx.beginPath();
      ctx.moveTo(x, 50); ctx.lineTo(x - 7, 60); ctx.lineTo(x + 7, 60);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.moveTo(W / 2, 12); ctx.lineTo(W / 2 - 8, 2); ctx.lineTo(W / 2 + 8, 2);
    ctx.closePath(); ctx.fill();

    // Next-target banner under the compass.
    if (s.target && s.mode === 'play') {
      const label = `${s.target.kind === 'ring' ? '◎' : s.target.kind === 'drop' ? '▼' : '🛬'} ${s.target.label} · ${Math.round(s.target.dist)} m`;
      ctx.font = 'bold 17px system-ui, sans-serif';
      const tw = ctx.measureText(label).width + 34;
      this.panel(W / 2 - tw / 2, 66, tw, 32);
      ctx.fillStyle = '#d8ffe9'; ctx.textAlign = 'center';
      ctx.fillText(label, W / 2, 88);
      // Off-screen direction arrow at screen centre ring.
      let rel = s.target.bearing - p.heading;
      while (rel > Math.PI) rel -= TAU; while (rel < -Math.PI) rel += TAU;
      if (Math.abs(rel) > 0.55) {
        ctx.save();
        ctx.translate(W / 2, 210); ctx.rotate(rel);
        ctx.fillStyle = 'rgba(125,255,190,0.9)';
        ctx.beginPath();
        ctx.moveTo(0, -26); ctx.lineTo(-13, 8); ctx.lineTo(0, 0); ctx.lineTo(13, 8);
        ctx.closePath(); ctx.fill();
        ctx.restore();
      }
    }

    // Hull + throttle, left edge.
    this.panel(16, 470, 128, 74);
    ctx.fillStyle = '#ffb3b3'; ctx.font = 'bold 12px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('HULL', 28, 492);
    ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(28, 500, 104, 12);
    ctx.fillStyle = s.hull > 45 ? '#7dffbe' : s.hull > 20 ? '#ffd166' : '#ff5c5c';
    ctx.fillRect(28, 500, 104 * clamp(s.hull / 100, 0, 1), 12);
    ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.font = '12px system-ui, sans-serif';
    ctx.fillText(`wind ${s.wind >= 0 ? '→' : '←'} ${Math.abs(s.wind).toFixed(0)} m/s`, 28, 532);

    this.drawMinimap(s);

    if (s.stall && s.mode === 'play') {
      ctx.fillStyle = (s.time % 0.5) < 0.3 ? '#ff4444' : '#ffffff';
      ctx.font = 'bold 34px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('⚠ STALL — nose down, add power', W / 2, 150);
    }
    if (s.message && s.messageT > 0) {
      ctx.globalAlpha = clamp(s.messageT, 0, 1);
      ctx.font = 'bold 30px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(18,11,38,0.55)';
      const w = ctx.measureText(s.message).width + 44;
      ctx.beginPath(); ctx.roundRect(W / 2 - w / 2, 168, w, 46, 12); ctx.fill();
      ctx.fillStyle = '#ffe9b8';
      ctx.fillText(s.message, W / 2, 201);
      ctx.globalAlpha = 1;
    }
    if (s.muted) {
      ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.font = 'bold 14px system-ui, sans-serif';
      ctx.textAlign = 'right'; ctx.fillText('🔇 muted (M)', W - 20, 132);
    }
  }

  drawMinimap(s) {
    const { ctx, W } = this;
    const mw = 172, mh = 196, mx = W - mw - 16, my = 348;
    this.panel(mx, my, mw, mh);
    const toMap = (x, z) => [
      mx + 10 + ((x + 1900) / 3800) * (mw - 20),
      my + mh - 12 - ((z + 500) / 5000) * (mh - 24),
    ];
    ctx.save();
    ctx.beginPath(); ctx.roundRect(mx, my, mw, mh, 10); ctx.clip();
    ctx.fillStyle = 'rgba(52,74,66,0.85)'; ctx.fillRect(mx, my, mw, mh);
    // River ribbon.
    ctx.strokeStyle = 'rgba(110,180,240,0.8)'; ctx.lineWidth = 3;
    ctx.beginPath();
    for (let z = -500; z <= 4500; z += 160) {
      const [x, y] = toMap(riverCenter(z), z);
      z === -500 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
    for (const v of s.scenery.villages) {
      const [x, y] = toMap(v.x, v.z);
      ctx.fillStyle = 'rgba(255,205,120,0.9)';
      ctx.beginPath(); ctx.arc(x, y, 3.4, 0, TAU); ctx.fill();
    }
    // Route line + objectives.
    ctx.strokeStyle = 'rgba(255,209,102,0.55)'; ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    let [rx, ry] = toMap(RUNWAY.x, RUNWAY.z);
    ctx.moveTo(rx, ry);
    for (const o of s.route.objectives) { const [x, y] = toMap(o.x, o.z); ctx.lineTo(x, y); }
    ctx.lineTo(rx, ry); ctx.stroke();
    ctx.setLineDash([]);
    s.route.objectives.forEach((o, i) => {
      const [x, y] = toMap(o.x, o.z);
      ctx.fillStyle = o.done ? 'rgba(255,255,255,0.35)' : i === s.objectiveIndex ? '#7dffbe' : '#ffd166';
      ctx.beginPath(); ctx.arc(x, y, i === s.objectiveIndex ? 5 : 3.6, 0, TAU); ctx.fill();
    });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(rx - 2, ry - 7, 4, 14);
    // Player arrow.
    const [px, py] = toMap(s.plane.x, s.plane.z);
    ctx.save(); ctx.translate(px, py); ctx.rotate(s.plane.heading);
    ctx.fillStyle = '#ffdf9e';
    ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(-6, 7); ctx.lineTo(0, 3); ctx.lineTo(6, 7);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.restore();
    ctx.fillStyle = 'rgba(255,233,184,0.9)'; ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'left'; ctx.fillText('MAP · N ↑', mx + 10, my + 17);
  }

  drawOverlay(s) {
    const { ctx, W, H } = this;
    ctx.textAlign = 'center';
    if (s.mode === 'title') {
      ctx.fillStyle = 'rgba(14,7,32,0.34)'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#ffd166'; ctx.font = 'bold 76px Georgia, serif';
      ctx.shadowColor = 'rgba(255,150,70,0.8)'; ctx.shadowBlur = 26;
      ctx.fillText('🏮 Lantern Courier', W / 2, 138);
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffe9b8'; ctx.font = 'italic 27px Georgia, serif';
      ctx.fillText('— Dusk Delivery Run —', W / 2, 180);
      ctx.fillStyle = 'rgba(255,255,255,0.94)'; ctx.font = '19px system-ui, sans-serif';
      const lines = [
        'Thread the glowing gates, drop lantern parcels on the green pads,',
        'then bring her home to the runway before the light is gone.',
        '',
        '← → / A D  bank      ↑ ↓ / W S  pitch      Shift / R  throttle up · Ctrl / F  down',
        'Space  drop parcel      P  pause      M  mute      Mouse also steers',
        '',
        'Mind the stall: slow + nose-high = falling. Wind pushes you sideways.',
      ];
      lines.forEach((l, i) => ctx.fillText(l, W / 2, 232 + i * 30));
      const pulse = 0.72 + 0.28 * Math.sin(s.time * 3.4);
      ctx.fillStyle = `rgba(125,255,190,${pulse})`;
      ctx.font = 'bold 30px system-ui, sans-serif';
      ctx.fillText('Press ENTER to fly Route 1', W / 2, 520);
      ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.font = '16px system-ui, sans-serif';
      ctx.fillText('3 routes · rising wind · tighter gates · best score is kept', W / 2, 556);
    } else if (s.mode === 'paused') {
      ctx.fillStyle = 'rgba(14,7,32,0.55)'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#ffe9b8'; ctx.font = 'bold 54px Georgia, serif';
      ctx.fillText('Paused', W / 2, H / 2 - 30);
      ctx.fillStyle = '#ffffff'; ctx.font = '21px system-ui, sans-serif';
      ctx.fillText('P or Enter to resume · R restarts the route', W / 2, H / 2 + 24);
    } else if (s.mode === 'complete' || s.mode === 'gameover') {
      ctx.fillStyle = 'rgba(14,7,32,0.52)'; ctx.fillRect(0, 0, W, H);
      const won = s.mode === 'complete';
      ctx.fillStyle = won ? '#7dffbe' : '#ff8a8a';
      ctx.font = 'bold 60px Georgia, serif';
      ctx.fillText(won ? (s.routeIndex >= 2 ? '🌅 All Routes Delivered!' : '🛬 Route Complete!') : '💥 Courier Down', W / 2, 190);
      ctx.fillStyle = '#ffffff'; ctx.font = '23px system-ui, sans-serif';
      const mm = Math.floor(s.timer / 60), ss = Math.floor(s.timer % 60);
      const rows = [
        s.endReason || '',
        `Score ${s.score.toLocaleString()} pts   ·   Best ${s.best.toLocaleString()} pts`,
        `Time ${mm}:${String(ss).padStart(2, '0')} (par ${Math.floor(s.route.par / 60)}:${String(s.route.par % 60).padStart(2, '0')})   ·   Hull ${Math.max(0, Math.round(s.hull))}%`,
        `Gates & deliveries ${s.route.objectives.filter(o => o.done).length}/${s.route.objectives.length}`,
      ];
      rows.forEach((l, i) => { if (l) ctx.fillText(l, W / 2, 258 + i * 40); });
      const pulse = 0.72 + 0.28 * Math.sin(s.time * 3.4);
      ctx.fillStyle = `rgba(125,255,190,${pulse})`;
      ctx.font = 'bold 27px system-ui, sans-serif';
      ctx.fillText(won && s.routeIndex < 2 ? 'Press ENTER for the next route' : 'Press ENTER to fly again', W / 2, 480);
    }
  }
}
