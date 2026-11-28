// Общий генератор мира (используется и сервером, и клиентом)
export const CHUNK = 16;
export const HEIGHT = 64;
export const WORLD_CHUNKS = 12;
export const WORLD_SIZE = CHUNK * WORLD_CHUNKS; // 192 x 192 блоков
export const SEA = 20;

export const B = {
  AIR: 0, GRASS: 1, DIRT: 2, STONE: 3, SAND: 4, WATER: 5, LOG: 6, LEAVES: 7,
  PLANKS: 8, COBBLE: 9, GLASS: 10, BRICK: 11, BEDROCK: 12, GRAVEL: 13, WOOL: 14, GOLD: 15,
};

// tex: [верх, низ, бок] — индексы тайлов в атласе
export const BLOCKS = [
  { name: 'Воздух', solid: false, transparent: true },
  { name: 'Трава', solid: true, tex: [0, 2, 1], hardness: 0.6, drop: B.DIRT },
  { name: 'Земля', solid: true, tex: [2, 2, 2], hardness: 0.5 },
  { name: 'Камень', solid: true, tex: [3, 3, 3], hardness: 1.5, drop: B.COBBLE },
  { name: 'Песок', solid: true, tex: [4, 4, 4], hardness: 0.5 },
  { name: 'Вода', solid: false, transparent: true, liquid: true, tex: [5, 5, 5] },
  { name: 'Бревно', solid: true, tex: [7, 7, 6], hardness: 1.0 },
  { name: 'Листва', solid: true, transparent: true, cutout: true, tex: [8, 8, 8], hardness: 0.2 },
  { name: 'Доски', solid: true, tex: [9, 9, 9], hardness: 1.0 },
  { name: 'Булыжник', solid: true, tex: [10, 10, 10], hardness: 1.7 },
  { name: 'Стекло', solid: true, transparent: true, cutout: true, tex: [11, 11, 11], hardness: 0.3 },
  { name: 'Кирпич', solid: true, tex: [12, 12, 12], hardness: 1.8 },
  { name: 'Бедрок', solid: true, tex: [13, 13, 13], hardness: Infinity, unbreakable: true },
  { name: 'Гравий', solid: true, tex: [14, 14, 14], hardness: 0.6 },
  { name: 'Шерсть', solid: true, tex: [15, 15, 15], hardness: 0.6 },
  { name: 'Золотой блок', solid: true, tex: [16, 16, 16], hardness: 2.5 },
];
export const PLACEABLE = [1, 2, 3, 9, 8, 6, 7, 10, 11, 4, 13, 14, 15];

function mulberry(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash2(x, z, seed) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263) + Math.imul(seed | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function createGenerator(seed) {
  const rnd = mulberry(seed);
  const perm = new Uint8Array(512);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const grad = (h, x, y) => { switch (h & 7) { case 0: return x + y; case 1: return -x + y; case 2: return x - y; case 3: return -x - y; case 4: return x; case 5: return -x; case 6: return y; default: return -y; } };
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  function noise(x, y) {
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255;
    x -= Math.floor(x); y -= Math.floor(y);
    const u = fade(x), v = fade(y);
    const a = perm[X] + Y, b = perm[X + 1] + Y;
    const l1 = grad(perm[a], x, y) + u * (grad(perm[b], x - 1, y) - grad(perm[a], x, y));
    const l2 = grad(perm[a + 1], x, y - 1) + u * (grad(perm[b + 1], x - 1, y - 1) - grad(perm[a + 1], x, y - 1));
    return l1 + v * (l2 - l1);
  }
  function fbm(x, y, oct) { let s = 0, a = 1, f = 1, n = 0; for (let i = 0; i < oct; i++) { s += a * noise(x * f, y * f); n += a; a *= 0.5; f *= 2; } return s / n; }

  const hCache = new Map();
  function heightAt(x, z) {
    const k = x * 4096 + z;
    let h = hCache.get(k);
    if (h !== undefined) return h;
    const base = fbm(x * 0.008 + 100.5, z * 0.008 + 100.5, 4);
    const hills = fbm(x * 0.03 + 0.5, z * 0.03 + 0.5, 3);
    const mount = Math.max(0, fbm(x * 0.006 + 300.5, z * 0.006 + 300.5, 3) - 0.05) * 60;
    h = Math.floor(SEA + 3 + base * 16 + hills * 5 + mount);
    const cx = WORLD_SIZE / 2, d = Math.max(Math.abs(x - cx), Math.abs(z - cx)) / cx;
    if (d > 0.82) h = Math.floor(h - (d - 0.82) * 80);
    h = Math.max(3, Math.min(HEIGHT - 10, h));
    hCache.set(k, h);
    return h;
  }

  function treeAt(x, z) {
    if (x < 3 || z < 3 || x > WORLD_SIZE - 4 || z > WORLD_SIZE - 4) return 0;
    const h = heightAt(x, z);
    if (h <= SEA + 1 || h > SEA + 26) return 0;
    const forest = fbm(x * 0.02 + 50.5, z * 0.02 + 50.5, 2);
    const chance = forest > 0.12 ? 0.05 : 0.008;
    if (hash2(x, z, seed) < chance) return 4 + Math.floor(hash2(x + 7, z - 3, seed) * 3);
    return 0;
  }

  function generateChunk(cx, cz) {
    const data = new Uint8Array(CHUNK * CHUNK * HEIGHT);
    const idx = (x, y, z) => x + z * CHUNK + y * CHUNK * CHUNK;
    for (let lx = 0; lx < CHUNK; lx++) for (let lz = 0; lz < CHUNK; lz++) {
      const x = cx * CHUNK + lx, z = cz * CHUNK + lz;
      const h = heightAt(x, z);
      const beach = h <= SEA + 1;
      const gravel = h < SEA - 3 && hash2(x >> 2, z >> 2, seed + 9) < 0.3;
      for (let y = 0; y < HEIGHT; y++) {
        let b = B.AIR;
        if (y === 0) b = B.BEDROCK;
        else if (y === 1 && hash2(x, z, seed + 1) < 0.5) b = B.BEDROCK;
        else if (y < h - 3) b = B.STONE;
        else if (y < h) b = beach ? (gravel ? B.GRAVEL : B.SAND) : B.DIRT;
        else if (y === h) b = beach ? (gravel ? B.GRAVEL : B.SAND) : (h > SEA + 30 ? B.STONE : B.GRASS);
        else if (y <= SEA) b = B.WATER;
        data[idx(lx, y, lz)] = b;
      }
    }
    for (let x = cx * CHUNK - 2; x < cx * CHUNK + CHUNK + 2; x++) for (let z = cz * CHUNK - 2; z < cz * CHUNK + CHUNK + 2; z++) {
      const th = treeAt(x, z);
      if (!th) continue;
      const base = heightAt(x, z) + 1;
      const top = base + th;
      const set = (bx, by, bz, b, onlyAir) => {
        const lx = bx - cx * CHUNK, lz = bz - cz * CHUNK;
        if (lx < 0 || lz < 0 || lx >= CHUNK || lz >= CHUNK || by < 0 || by >= HEIGHT) return;
        const i = idx(lx, by, lz);
        if (onlyAir && data[i] !== B.AIR) return;
        data[i] = b;
      };
      for (let y = top - 3; y <= top; y++) {
        const r = y >= top - 1 ? 1 : 2;
        for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
          if (Math.abs(dx) === r && Math.abs(dz) === r && (r === 1 ? y === top : hash2(x + dx * 3 + y, z + dz * 5, seed) < 0.5)) continue;
          set(x + dx, y, z + dz, B.LEAVES, true);
        }
      }
      for (let y = base; y < top; y++) set(x, y, z, B.LOG, false);
      set(x, base - 1, z, B.DIRT, false);
    }
    return data;
  }
  return { heightAt, generateChunk, seed };
}
