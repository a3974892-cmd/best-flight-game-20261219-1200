// Lantern Courier world: seeded terrain, villages, routes, rings, pads, runway.
// Coordinates: x = east (m), z = north (m), y = up (m). Heading 0 = north, clockwise.

export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

export const RUNWAY = { x: 0, z: 0, length: 540, width: 48, heading: 0 };
export const WORLD_R = 5200;

export function riverCenter(z) {
  return 620 * Math.sin(z * 0.00042) + 260 * Math.sin(z * 0.0011 + 1.7) - 700;
}

function smoothstep(a, b, t) {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
}

// Deterministic value noise from integer lattice hashes.
function hash2(ix, iz) {
  let h = (ix * 374761393 + iz * 668265263) | 0;
  h = (h ^ (h >> 13)) * 1274126177;
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}
function noise(x, z, scale) {
  const fx = x / scale, fz = z / scale;
  const ix = Math.floor(fx), iz = Math.floor(fz);
  const tx = fx - ix, tz = fz - iz;
  const sx = tx * tx * (3 - 2 * tx), sz = tz * tz * (3 - 2 * tz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

export function terrainHeight(x, z) {
  const dOrigin = Math.hypot(x, z);
  // Rolling farmland bowl, rising to mountain ridges at the rim.
  let h = 14 + 46 * noise(x, z, 900) + 18 * noise(x, z, 320) + 5 * noise(x, z, 110);
  const rim = smoothstep(2600, 5000, dOrigin);
  h += rim * rim * (340 + 260 * noise(x + 5000, z, 700));
  // A western ridge line so the horizon always has a silhouette.
  const ridge = smoothstep(-1500, -3400, x) * (150 + 140 * noise(x, z + 9000, 650));
  h += ridge;
  // Carve the river valley.
  const rd = Math.abs(x - riverCenter(z));
  const riverCut = smoothstep(210, 40, rd);
  h = h * (1 - riverCut * 0.82) + 3.5 * riverCut;
  // Flatten the airfield plateau around the runway.
  const flat = smoothstep(760, 330, Math.hypot(x - RUNWAY.x, z - RUNWAY.z - 60));
  h = h * (1 - flat) + 12 * flat;
  return h;
}

export function groundKind(x, z, h) {
  const rd = Math.abs(x - riverCenter(z));
  if (rd < 46) return 'water';
  if (rd < 78) return 'sand';
  if (h > 300) return 'snow';
  if (h > 190) return 'rock';
  if (h > 95) return 'forest';
  // Patchwork fields on the low ground: big cells, hashed crop colours.
  const cell = hash2(Math.floor(x / 260), Math.floor(z / 260));
  if (cell < 0.30) return 'fieldA';
  if (cell < 0.55) return 'fieldB';
  if (cell < 0.72) return 'fieldC';
  return 'meadow';
}

const VILLAGES = [
  { x: -520, z: 1150, r: 210, name: 'Emberwick' },
  { x: 780, z: 2050, r: 240, name: 'Tallowford' },
  { x: -980, z: 2950, r: 230, name: 'Moth Hollow' },
  { x: 420, z: 3850, r: 260, name: 'Cinder Bay' },
  { x: 1350, z: 950, r: 190, name: 'Pale Orchard' },
  { x: -1500, z: 1900, r: 200, name: 'Gloam Market' },
];

export function buildScenery(seed) {
  const rng = makeRng(seed * 7919 + 13);
  const houses = [], trees = [], clouds = [], birds = [], lamps = [];
  for (const v of VILLAGES) {
    const n = 26 + Math.floor(rng() * 14);
    for (let i = 0; i < n; i++) {
      const a = rng() * Math.PI * 2, d = Math.sqrt(rng()) * v.r;
      const x = v.x + Math.cos(a) * d, z = v.z + Math.sin(a) * d;
      houses.push({ x, z, y: terrainHeight(x, z), w: 14 + rng() * 16, h: 10 + rng() * 14,
                    rot: rng() * Math.PI, lit: 0.55 + rng() * 0.45 });
    }
    lamps.push({ x: v.x, z: v.z, y: terrainHeight(v.x, v.z) + 26, r: v.r * 0.9 });
  }
  for (let i = 0; i < 900; i++) {
    const a = rng() * Math.PI * 2, d = 500 + Math.sqrt(rng()) * 3800;
    const x = Math.cos(a) * d, z = Math.sin(a) * d + 1400;
    const h = terrainHeight(x, z);
    if (h > 210 || Math.abs(x - riverCenter(z)) < 70) continue;
    if (Math.hypot(x, z) < 560) continue;
    trees.push({ x, z, y: h, s: 9 + rng() * 13, tone: rng() });
  }
  for (let i = 0; i < 46; i++) {
    clouds.push({ x: (rng() - 0.5) * 7000, z: rng() * 6500 - 1200,
                  y: 330 + rng() * 260, s: 130 + rng() * 260, drift: 2 + rng() * 4 });
  }
  for (let i = 0; i < 7; i++) {
    birds.push({ x: (rng() - 0.5) * 2400, z: 600 + rng() * 3200, y: 150 + rng() * 130,
                 heading: rng() * Math.PI * 2, speed: 13 + rng() * 7, phase: rng() * 9 });
  }
  return { houses, trees, clouds, birds, lamps, villages: VILLAGES };
}

// A route is a chain of objectives ending back at the runway.
// kind: 'ring' (fly through) or 'drop' (release a lantern parcel over the pad).
export const ROUTES = [
  { name: 'Route 1 · Emberwick Post', wind: 2.5, ringR: 46, par: 150,
    legs: [ [-260, 900, 150, 'ring'], [-520, 1250, 0, 'drop'], [120, 1750, 190, 'ring'],
            [780, 2150, 0, 'drop'], [300, 1400, 210, 'ring'], [60, 720, 150, 'ring'] ] },
  { name: 'Route 2 · River Lanterns', wind: 6, ringR: 38, par: 190,
    legs: [ [-700, 800, 140, 'ring'], [-980, 1500, 170, 'ring'], [-1500, 2000, 0, 'drop'],
            [-700, 2600, 230, 'ring'], [-980, 3050, 0, 'drop'], [0, 3400, 260, 'ring'],
            [760, 2600, 210, 'ring'], [1350, 1050, 0, 'drop'], [240, 760, 150, 'ring'] ] },
  { name: 'Route 3 · Cinder Bay Express', wind: 10, ringR: 31, par: 230,
    legs: [ [520, 700, 130, 'ring'], [1350, 1050, 0, 'drop'], [900, 1900, 200, 'ring'],
            [780, 2150, 0, 'drop'], [150, 2900, 280, 'ring'], [420, 3950, 0, 'drop'],
            [-500, 3300, 300, 'ring'], [-980, 3050, 0, 'drop'], [-350, 2100, 240, 'ring'],
            [-520, 1250, 0, 'drop'], [80, 700, 150, 'ring'] ] },
];

export function buildRoute(index, seed) {
  const def = ROUTES[index];
  const rng = makeRng(seed * 104729 + index * 1299709);
  const objectives = def.legs.map(([x, z, y, kind], i) => {
    const jx = x + (rng() - 0.5) * 60, jz = z + (rng() - 0.5) * 60;
    const ground = terrainHeight(jx, jz);
    return {
      kind, x: jx, z: jz,
      y: kind === 'ring' ? Math.max(y, ground + 85) : ground,
      r: kind === 'ring' ? def.ringR : 58,
      label: kind === 'ring' ? `Gate ${i + 1}` : 'Delivery pad',
      done: false,
    };
  });
  // Ring facing: perpendicular to the incoming leg so it reads as a gate.
  let px = RUNWAY.x, pz = RUNWAY.z;
  for (const o of objectives) {
    o.heading = Math.atan2(o.x - px, o.z - pz);
    px = o.x; pz = o.z;
  }
  return { ...def, objectives, index };
}
