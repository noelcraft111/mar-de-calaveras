/* Mar de Calaveras: cuevas procedurales (CA + gusanos de ruido + isosuperficie).
   Script clásico: expone window.MDCCaves. Todo se calcula al crear la cueva. */
(function (root) {
'use strict';

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Ruido de valor 3D suave, en [-1, 1]
function noise3(x, y, z, s) {
  const h = (i, j, k) => {
    let n = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 1440662683) ^ s;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 2147483648 - 1;
  };
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  const f = t => t * t * (3 - 2 * t), L = (a, b, t) => a + (b - a) * t;
  const u = f(x - i), v = f(y - j), w = f(z - k);
  const row = (dj, dk) => L(h(i, j + dj, k + dk), h(i + 1, j + dj, k + dk), u);
  return L(L(row(0, 0), row(1, 0), v), L(row(0, 1), row(1, 1), v), w);
}

// 1 = pared, 0 = espacio. Fuera de la rejilla cuenta como pared.
function generateCACavern(w, h, fillProb, steps, seed) {
  const r = rng(seed);
  let g = new Uint8Array(w * h);
  for (let i = 0; i < g.length; i++) g[i] = r() < fillProb ? 1 : 0;
  for (let s = 0; s < steps; s++) {
    const n = g.slice();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let c = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const a = x + dx, b = y + dy;
        c += (a < 0 || b < 0 || a >= w || b >= h) ? 1 : g[b * w + a];
      }
      if (c >= 5) n[y * w + x] = 1; else if (c <= 3) n[y * w + x] = 0;
    }
    g = n;
  }
  return g;
}

// Línea curva guiada por ruido. Con "target" termina exactamente ahí.
function carvePerlinWorm(start, dir, length, step, radius, seed, target) {
  const pts = [{ x: start.x, y: start.y, z: start.z, r: radius }];
  let p = { ...start }, yaw = Math.atan2(dir.z, dir.x);
  const max = Math.ceil(length / step);
  for (let i = 1; i <= max; i++) {
    let dy = noise3(i * 0.21, 7.3, 0.5, seed) * 0.25;
    yaw += noise3(i * 0.17, 0.5, 3.1, seed) * 0.45;
    if (target) {
      const dx = target.x - p.x, dz = target.z - p.z, d = Math.hypot(dx, dz);
      if (d <= step) break;
      let turn = Math.atan2(dz, dx) - yaw;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      yaw += turn * Math.min(1, 0.25 + i / max);
      dy += (target.y - p.y) / Math.max(d / step, 1) / step;
    }
    dy = Math.max(-0.3, Math.min(0.3, dy)); // rampa caminable
    p = { x: p.x + Math.cos(yaw) * step, y: p.y + dy * step, z: p.z + Math.sin(yaw) * step };
    pts.push({ ...p, r: radius * (1 + 0.15 * noise3(i * 0.4, 1, 9, seed)) });
  }
  if (target) pts.push({ x: target.x, y: target.y, z: target.z, r: radius });
  return pts;
}

// Distancia a un segmento, con el radio y la altura interpolados
function segment(x, y, z, a, b) {
  const vx = b.x - a.x, vy = b.y - a.y, vz = b.z - a.z;
  let t = ((x - a.x) * vx + (y - a.y) * vy + (z - a.z) * vz) / (vx * vx + vy * vy + vz * vz || 1);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return { d: Math.hypot(x - a.x - vx * t, y - a.y - vy * t, z - a.z - vz * t),
           r: a.r + (b.r - a.r) * t, cy: a.y + vy * t };
}

/* Isosuperficie por marching tetrahedra (variante compacta de marching cubes).
   densidad > iso = roca. Las normales miran hacia el aire. */
function buildCaveMeshMC(nx, ny, nz, densityFn, iso) {
  const val = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++)
    val[i + nx * (j + ny * k)] = densityFn(i, j, k) - iso;
  const pos = [], index = [], cache = new Map();
  const xyz = n => [n % nx, Math.floor(n / nx) % ny, Math.floor(n / (nx * ny))];
  const vertex = (a, b) => {
    const key = a < b ? a * val.length + b : b * val.length + a;
    let id = cache.get(key);
    if (id === undefined) {
      const t = val[a] / (val[a] - val[b]), A = xyz(a), B = xyz(b);
      id = pos.length / 3;
      for (let c = 0; c < 3; c++) pos.push(A[c] + (B[c] - A[c]) * t);
      cache.set(key, id);
    }
    return id;
  };
  const tri = (a, b, c, out) => {
    const u = [0, 1, 2].map(n => pos[b * 3 + n] - pos[a * 3 + n]);
    const v = [0, 1, 2].map(n => pos[c * 3 + n] - pos[a * 3 + n]);
    const dot = (u[1] * v[2] - u[2] * v[1]) * out[0] + (u[2] * v[0] - u[0] * v[2]) * out[1]
              + (u[0] * v[1] - u[1] * v[0]) * out[2];
    if (dot >= 0) index.push(a, b, c); else index.push(a, c, b);
  };
  const tets = [[0,1,3,7],[0,3,2,7],[0,2,6,7],[0,6,4,7],[0,4,5,7],[0,5,1,7]];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const cube = [];
    for (let c = 0; c < 8; c++)
      cube.push(i + (c & 1) + nx * (j + ((c >> 1) & 1) + ny * (k + (c >> 2))));
    for (const tet of tets) {
      const ins = [], air = [];
      for (const c of tet) (val[cube[c]] > 0 ? ins : air).push(cube[c]);
      if (!ins.length || !air.length) continue;
      const mean = l => l.map(xyz).reduce((s, p) => s.map((q, n) => q + p[n] / l.length), [0, 0, 0]);
      const M = mean(ins), out = mean(air).map((q, n) => q - M[n]);
      if (ins.length === 2) {
        const [a, b] = ins, [c, d] = air;
        const q = [vertex(a, c), vertex(a, d), vertex(b, d), vertex(b, c)];
        tri(q[0], q[1], q[2], out); tri(q[0], q[2], q[3], out);
      } else {
        const one = ins.length === 1 ? ins : air, rest = ins.length === 1 ? air : ins;
        const q = rest.map(o => vertex(one[0], o));
        tri(q[0], q[1], q[2], out);
      }
    }
  }
  return { positions: pos, indices: index };
}

// Diseño: entrada -> pasillo estrecho -> cámara -> salida + grieta en el techo
function planCave(seed, quality) {
  const [nx, ny, nz] = quality === 'alto' ? [18, 12, 18] : [16, 10, 16];
  const r = rng(seed), cy = ny * 0.38;
  const entry = { x: 0, y: cy - 0.5, z: nz * (0.25 + r() * 0.15) };
  const room = { x: nx * 0.56, y: cy, z: nz * 0.52 };
  const exit = { x: nx - 1, y: cy + 1, z: nz * (0.65 + r() * 0.15) };
  const a = carvePerlinWorm(entry, { x: 1, z: 0 }, nx, 0.8, 1.45, seed + 1, room);
  const b = carvePerlinWorm(room, { x: 1, z: 0.4 }, nx, 0.8, 1.6, seed + 2, exit);
  const crack = [{ ...room, r: 0.9 }, { x: room.x + 1, y: ny, z: room.z - 1, r: 0.8 }];
  const mask = generateCACavern(nx, nz, 0.42, 5, seed + 3);
  const R = nx * 0.3, height = ny * 0.38, floor = room.y - 0.9;
  const spikes = [];
  for (let i = 0; i < 9; i++) {
    const ang = r() * 6.283, d = R * (0.35 + r() * 0.55), up = i % 2;
    spikes.push({ x: room.x + Math.cos(ang) * d, z: room.z + Math.sin(ang) * d,
      y: up ? floor : room.y + height, s: up ? 1 : -1, h: 1.2 + r() * 2.5, w: 0.5 + r() * 0.6 });
  }
  const open = (x, z) => {
    const i = Math.floor(x), k = Math.floor(z), u = x - i, v = z - k;
    const m = (p, q) => (p < 0 || q < 0 || p >= nx || q >= nz) ? 0 : 1 - mask[q * nx + p];
    return (m(i, k) * (1 - u) + m(i + 1, k) * u) * (1 - v) + (m(i, k + 1) * (1 - u) + m(i + 1, k + 1) * u) * v;
  };
  const paths = [a, b];
  // > 0 roca, < 0 aire
  function density(x, y, z) {
    const n = noise3(x * 0.55, y * 0.55, z * 0.55, seed) * 0.55;
    let d = 3, core = 3;
    for (const path of paths) for (let i = 1; i < path.length; i++) {
      const s = segment(x, y, z, path[i - 1], path[i]), ground = s.cy - 0.9 - y;
      d = Math.min(d, Math.max(s.d - s.r + n, ground + n * 0.3));
      core = Math.min(core, Math.max(s.d - s.r * 0.8, ground)); // ruta garantizada
    }
    const c = segment(x, y, z, crack[0], crack[1]);
    d = Math.min(d, c.d - c.r + n * 0.4);
    const radial = Math.hypot(x - room.x, z - room.z) / R;
    if (radial < 1.2) {
      const roof = room.y + height * Math.sqrt(Math.max(0, 1.44 - radial * radial)) / 1.2;
      const wall = radial < 0.55 ? -1 : Math.max((0.5 - open(x, z)) * 2, (radial - 1) * R);
      d = Math.min(d, Math.max(wall + n, y - roof + n, floor - y + n * 0.5));
    }
    for (const p of spikes) {
      const t = (y - p.y) * p.s / p.h;
      if (t > -0.5 && t < 1) d = Math.max(d, p.w * (1 - Math.max(t, 0)) - Math.hypot(x - p.x, z - p.z));
    }
    return Math.min(d, core);
  }
  return { nx, ny, nz, density, paths, entry, room, exit, crack: crack[1] };
}

/* Crea la cueva. Coordenadas locales de "group"; cell = tamaño de celda.
   El material se comparte: dispose() libera solo la geometría. */
function createCave(THREE, { seed = 1, quality = 'medio', cell = 1.8, material }) {
  const plan = planCave(seed, quality), group = new THREE.Group();
  let geo;
  if (quality === 'bajo') {
    geo = new THREE.TorusGeometry(1.8, 0.45, 5, 10, Math.PI);
    for (const path of plan.paths) for (let i = 1; i < path.length; i += 3) {
      const p = path[i], q = path[i - 1], m = new THREE.Mesh(geo, material);
      m.position.set(p.x * cell, (p.y - 0.9) * cell, p.z * cell);
      m.rotation.y = Math.atan2(p.x - q.x, p.z - q.z);
      m.scale.setScalar(cell);
      group.add(m);
    }
  } else {
    const { positions, indices } = buildCaveMeshMC(plan.nx, plan.ny, plan.nz, plan.density, 0);
    const uv = [];
    for (let i = 0; i < positions.length; i += 3)
      uv.push((positions[i] + positions[i + 2] * 0.5) / 3, (positions[i + 1] + positions[i + 2] * 0.5) / 3);
    geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions.map(v => v * cell), 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('uv2', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    group.add(new THREE.Mesh(geo, material));
  }
  const world = p => new THREE.Vector3(p.x * cell, p.y * cell, p.z * cell);
  return {
    group, paths: plan.paths.map(path => path.map(world)),
    entry: world(plan.entry), treasure: world(plan.room), exit: world(plan.exit), crack: world(plan.crack),
    isSolid: (x, y, z) => plan.density(x / cell, y / cell, z / cell) > 0,
    dispose() { group.removeFromParent(); geo.dispose(); group.clear(); }
  };
}

// Pool fijo de luces que salta a los anclajes {position, color} más cercanos
function createLightPool(THREE, scene, size = 3) {
  const lights = Array.from({ length: Math.min(size, 3) }, () => {
    const l = new THREE.PointLight(0xffffff, 0, 14, 2);
    scene.add(l);
    return l;
  });
  const best = [], dist = [];
  return {
    update(eye, anchors, intensity = 18) {
      best.length = dist.length = 0;
      for (const a of anchors) {
        const d = eye.distanceToSquared(a.position);
        let i = best.length;
        while (i > 0 && dist[i - 1] > d) i--;
        if (i < lights.length) {
          best.splice(i, 0, a); dist.splice(i, 0, d);
          if (best.length > lights.length) { best.pop(); dist.pop(); }
        }
      }
      lights.forEach((l, i) => {
        const a = best[i];
        l.intensity = a ? intensity : 0;
        if (a) { l.position.copy(a.position); l.color.set(a.color); }
      });
    },
    dispose() { lights.forEach(l => l.removeFromParent()); }
  };
}

// Montaña hueca: roca exterior y túneles en un solo campo. Unidades de mundo, y=0 es el suelo.
function planMountain(seed) {
  const r = rng(seed), R = 18, H = 18, a = r() * 6.283, b = a + 3.14 + (r() - 0.5);
  const at = (ang, q) => ({ x: Math.cos(ang) * q, y: 1, z: Math.sin(ang) * q });
  const room = { x: 0, y: 1, z: 0 }, entry = at(a, R + 5), exit = at(b, R + 5);
  const worm = (from, to, n) => carvePerlinWorm(from, { x: to.x - from.x, z: to.z - from.z }, 45, 1.6, 2.6, seed + n, to)
    .map((p, i, l) => ({ ...p, y: 1, r: i > 3 && i < l.length * 0.6 ? 2.2 : 3.1 })); // tramo estrecho
  const paths = [worm(entry, room, 1), worm(room, exit, 2)];
  const mask = generateCACavern(20, 20, 0.4, 5, seed + 3);
  function density(x, y, z) {
    const q = Math.hypot(x, z), n = noise3(x * 0.22, y * 0.22, z * 0.22, seed), f = noise3(x * 0.7, y * 0.7, z * 0.7, seed + 9);
    const k = q / (R * (1 + 0.16 * noise3(x / (q || 1) * 2, z / (q || 1) * 2, 0.5, seed)));
    const rock = H * (1 - k * k) - y + n * 4 + f;
    if (rock < -3) return rock;
    let air = 9, core = 9;
    for (const path of paths) for (let i = 1; i < path.length; i++) {
      const s = segment(x, s_y(y), z, path[i - 1], path[i]);
      air = Math.min(air, s.d - s.r + n * 0.8 + f * 0.3);
      core = Math.min(core, s.d - s.r * 0.75);
    }
    const open = mask[Math.max(0, Math.min(19, Math.round(z + 10))) * 20 + Math.max(0, Math.min(19, Math.round(x + 10)))];
    const dome = Math.hypot(x / 9, (y - 1) / 8, z / 9);
    air = Math.min(air, (dome - 1) * 8 + (open && q > 5 ? 1.5 : 0) + n);
    if (y > 5) air = Math.min(air, Math.hypot(x - 1, z + 1) - 1.6 + f * 0.4); // grieta al cielo
    return Math.min(rock, air, core);
  }
  // En la vertical los túneles se estiran para dar techo alto
  function s_y(y) { return 1 + (y - 1) * 0.75; }
  const blocked = (x, z) => [[0, 0], [0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]]
    .some(([dx, dz]) => [0.4, 1.2, 2].some(y => density(x + dx, y, z + dz) > 0));
  return { R, H, density, blocked, paths, entry, exit, room };
}

function createMountain(THREE, { seed, material, cell = 1.4 }) {
  const plan = planMountain(seed), half = 24, n = Math.round(half * 2 / cell) + 1, ny = Math.round((plan.H + 7) / cell) + 1;
  const { positions, indices } = buildCaveMeshMC(n, ny, n, (i, j, k) => plan.density(i * cell - half, j * cell - 2, k * cell - half), 0);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions.map((v, i) => v * cell - (i % 3 === 1 ? 2 : half)), 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const p = geo.attributes.position, nr = geo.attributes.normal, uv = [];
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(nr.getX(i)), ay = Math.abs(nr.getY(i)), az = Math.abs(nr.getZ(i));
    uv.push((ax > ay && ax > az ? p.getZ(i) : p.getX(i)) / 6, (ay >= ax && ay >= az ? p.getZ(i) : p.getY(i)) / 6);
  }
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('uv2', new THREE.Float32BufferAttribute(uv, 2));
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = mesh.receiveShadow = true;
  return { ...plan, mesh, geo };
}

const api = { planMountain, createMountain, generateCACavern, carvePerlinWorm, buildCaveMeshMC, planCave, createCave, createLightPool };
root.MDCCaves = api;
if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
