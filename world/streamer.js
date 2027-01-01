// Mar de Calaveras — WorldStreamer determinista (Fase D)
// Gestiona el ciclo de vida de chunks (unloaded -> loading -> active -> cooling -> unloaded)
// con cola por prioridad y presupuesto de trabajo por frame para evitar tirones en Android.

export const CHUNK_STATES = Object.freeze({
  UNLOADED: 'unloaded',
  LOADING: 'loading',
  ACTIVE: 'active',
  COOLING: 'cooling',
});

export function hashChunkSeed(worldSeed, cx, cz, worldVersion = 1) {
  let h = (worldSeed | 0) ^ Math.imul(worldVersion | 0, 0x9e3779b1);
  h ^= Math.imul(cx | 0, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= Math.imul(cz | 0, 0x27d4eb2f);
  return (h ^ (h >>> 16)) >>> 0;
}

export function createSeededRng(seed) {
  let x = seed | 0;
  return () => {
    x = (x + 0x6d2b79f5) | 0;
    let t = Math.imul(x ^ (x >>> 15), 1 | x);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class WorldStreamer {
  /**
   * @param {object} opts
   * @param {number} [opts.worldSeed=42077]
   * @param {number} [opts.worldVersion=1]
   * @param {number} [opts.chunkSize=520]
   * @param {number} [opts.activeRadius=2]
   * @param {number} [opts.maxBuildPerFrame=1]
   * @param {(key:string, cx:number, cz:number, rng:()=>number)=>any} opts.onCreate
   * @param {(record:any)=>void} [opts.onDispose]
   */
  constructor(opts) {
    this.worldSeed = opts.worldSeed ?? 42077;
    this.worldVersion = opts.worldVersion ?? 1;
    this.chunkSize = opts.chunkSize ?? 520;
    this.activeRadius = opts.activeRadius ?? 2;
    this.maxBuildPerFrame = Math.max(1, opts.maxBuildPerFrame ?? 1);
    this.onCreate = opts.onCreate;
    this.onDispose = opts.onDispose ?? (() => {});

    this.chunks = new Map(); // key -> { key, cx, cz, state, data, coolingTimer }
    this.queue = [];         // [{ key, cx, cz, distSq }]
    this.centerKey = '';
  }

  keyOf(cx, cz) {
    return `${cx},${cz}`;
  }

  update(worldX, worldZ, dt = 0.016) {
    const cx = Math.floor(worldX / this.chunkSize);
    const cz = Math.floor(worldZ / this.chunkSize);
    const newCenter = this.keyOf(cx, cz);

    if (newCenter !== this.centerKey) {
      this.centerKey = newCenter;
      this.queue.length = 0;
      const needed = new Set();

      for (let dx = -this.activeRadius; dx <= this.activeRadius; dx++) {
        for (let dz = -this.activeRadius; dz <= this.activeRadius; dz++) {
          const x = cx + dx;
          const z = cz + dz;
          const key = this.keyOf(x, z);
          needed.add(key);

          const existing = this.chunks.get(key);
          if (!existing) {
            this.queue.push({ key, cx: x, cz: z, distSq: dx * dx + dz * dz });
          } else if (existing.state === CHUNK_STATES.COOLING) {
            existing.state = CHUNK_STATES.ACTIVE;
            existing.coolingTimer = 0;
          }
        }
      }

      this.queue.sort((a, b) => a.distSq - b.distSq);

      for (const [key, rec] of this.chunks) {
        if (!needed.has(key) && rec.state === CHUNK_STATES.ACTIVE) {
          rec.state = CHUNK_STATES.COOLING;
          rec.coolingTimer = 4.0;
        }
      }
    }

    // Procesar presupuesto de generación por frame
    let built = 0;
    while (built < this.maxBuildPerFrame && this.queue.length > 0) {
      const next = this.queue.shift();
      if (this.chunks.has(next.key)) continue;
      const seed = hashChunkSeed(this.worldSeed, next.cx, next.cz, this.worldVersion);
      const rng = createSeededRng(seed);
      const data = this.onCreate(next.key, next.cx, next.cz, rng, seed);
      this.chunks.set(next.key, {
        key: next.key,
        cx: next.cx,
        cz: next.cz,
        seed,
        state: CHUNK_STATES.ACTIVE,
        data,
        coolingTimer: 0,
      });
      built++;
    }

    // Enfriar y liberar chunks fuera de rango
    for (const [key, rec] of this.chunks) {
      if (rec.state === CHUNK_STATES.COOLING) {
        rec.coolingTimer -= dt;
        if (rec.coolingTimer <= 0) {
          this.onDispose(rec.data);
          this.chunks.delete(key);
        }
      }
    }
  }

  getStats() {
    let active = 0;
    let cooling = 0;
    for (const rec of this.chunks.values()) {
      if (rec.state === CHUNK_STATES.ACTIVE) active++;
      else if (rec.state === CHUNK_STATES.COOLING) cooling++;
    }
    return {
      worldSeed: this.worldSeed,
      worldVersion: this.worldVersion,
      active,
      cooling,
      queued: this.queue.length,
    };
  }
}
