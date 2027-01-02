// Общий генератор мира (используется и сервером, и клиентом)
export const CHUNK = 16;
export const HEIGHT = 64;
export const WORLD_CHUNKS = 12;
export const WORLD_SIZE = CHUNK * WORLD_CHUNKS; // bounded size for the Nether and End
export const SEA = 20;
// Новогоднее оформление (снег, ёлка, подарки). После праздников поставьте false.
export const WINTER = true;

export const B = {
  AIR: 0, GRASS: 1, DIRT: 2, STONE: 3, SAND: 4, WATER: 5, LOG: 6, LEAVES: 7,
  PLANKS: 8, COBBLE: 9, GLASS: 10, BRICK: 11, BEDROCK: 12, GRAVEL: 13, WOOL: 14, GOLD: 15,
  COAL_ORE: 16, IRON_ORE: 17, DIAMOND_ORE: 18,
  NETHERRACK: 19, SOUL_SAND: 20, GLOWSTONE: 21, LAVA: 22, NETHER_BRICK: 23,
  END_STONE: 24, OBSIDIAN: 25, PORTAL: 26, END_PORTAL: 27,
  CRAFTING_TABLE: 28, GOLD_ORE: 29, ANCIENT_DEBRIS: 30, NETHERITE_BLOCK: 31,
  FIRE: 40, DOOR: 45, DOOR_OPEN: 46, ENCHANT: 44, GIFT: 47, CHAIR: 41, POUF: 42, WARDROBE: 43, TABLE: 61, SYSTEM_UNIT: 62, DUST: 63, DUST_ON: 64, SPARK: 65, BUTTON: 66, BUTTON_ON: 67, LEVER: 68, LEVER_ON: 69, OBSERVER: 70, SIGNAL: 78, SIGNAL_ON: 79, BED: 32, CHEST: 33, FURNACE: 34, BOOKSHELF: 35, DESK: 36, LAMP: 37,
};

// tex: [верх, низ, бок] — индексы тайлов в атласе
// tool / needTool / minTier — правила добычи; drop — что падает (0 = ничего)
export const BLOCKS = [
  { name: 'Воздух', solid: false, transparent: true },
  { name: 'Трава', solid: true, tex: [0, 2, 1], hardness: 0.6, drop: B.DIRT, tool: 'shovel' },
  { name: 'Земля', solid: true, tex: [2, 2, 2], hardness: 0.5, tool: 'shovel' },
  { name: 'Камень', solid: true, tex: [3, 3, 3], hardness: 1.5, drop: B.COBBLE, tool: 'pickaxe', needTool: 'pickaxe' },
  { name: 'Песок', solid: true, tex: [4, 4, 4], hardness: 0.5, tool: 'shovel' },
  { name: 'Вода', solid: false, transparent: true, liquid: true, tex: [5, 5, 5] },
  { name: 'Бревно', solid: true, tex: [7, 7, 6], hardness: 1.0, tool: 'axe' },
  { name: 'Листва', solid: true, transparent: true, cutout: true, tex: [8, 8, 8], hardness: 0.2, tool: 'axe', drop: 0 },
  { name: 'Доски', solid: true, tex: [9, 9, 9], hardness: 1.0, tool: 'axe' },
  { name: 'Булыжник', solid: true, tex: [10, 10, 10], hardness: 1.7, tool: 'pickaxe', needTool: 'pickaxe' },
  { name: 'Стекло', solid: true, transparent: true, cutout: true, tex: [11, 11, 11], hardness: 0.3, drop: 0 },
  { name: 'Кирпич', solid: true, tex: [12, 12, 12], hardness: 1.8, tool: 'pickaxe', needTool: 'pickaxe' },
  { name: 'Бедрок', solid: true, tex: [13, 13, 13], hardness: Infinity, unbreakable: true },
  { name: 'Гравий', solid: true, tex: [14, 14, 14], hardness: 0.6, tool: 'shovel' },
  { name: 'Шерсть', solid: true, tex: [15, 15, 15], hardness: 0.6 },
  { name: 'Золотой блок', solid: true, tex: [16, 16, 16], hardness: 2.5, tool: 'pickaxe', needTool: 'pickaxe' },
  { name: 'Угольная руда', solid: true, tex: [17, 17, 17], hardness: 1.5, tool: 'pickaxe', needTool: 'pickaxe', drop: 130 }, // I.COAL
  { name: 'Железная руда', solid: true, tex: [18, 18, 18], hardness: 1.8, tool: 'pickaxe', needTool: 'pickaxe', minTier: 'stone' },
  { name: 'Алмазная руда', solid: true, tex: [19, 19, 19], hardness: 2.5, tool: 'pickaxe', needTool: 'pickaxe', drop: 132, minTier: 'iron' },
  { name: 'Адский камень', solid: true, tex: [20, 20, 20], hardness: 0.4, tool: 'pickaxe' },
  { name: 'Песок душ', solid: true, tex: [21, 21, 21], hardness: 0.5, tool: 'shovel' },
  { name: 'Светокамень', solid: true, tex: [22, 22, 22], hardness: 0.3, tool: 'pickaxe', emit: 1 },
  { name: 'Лава', solid: false, transparent: true, liquid: true, tex: [23, 23, 23] },
  { name: 'Адский кирпич', solid: true, tex: [24, 24, 24], hardness: 1.5, tool: 'pickaxe', needTool: 'pickaxe' },
  { name: 'Эндерняк', solid: true, tex: [25, 25, 25], hardness: 2.0, tool: 'pickaxe', needTool: 'pickaxe' },
  { name: 'Обсидиан', solid: true, tex: [26, 26, 26], hardness: 10, tool: 'pickaxe', needTool: 'pickaxe', minTier: 'diamond' },
  { name: 'Портал в Ад', solid: false, transparent: true, portal: 'nether', tex: [27, 27, 27] },
  { name: 'Портал в Энд', solid: false, transparent: true, portal: 'end', tex: [28, 28, 28] },
  { name: 'Верстак', solid: true, tex: [30, 9, 29], hardness: 2.5, tool: 'axe' },
  { name: 'Золотая руда', solid: true, tex: [31, 31, 31], hardness: 1.8, tool: 'pickaxe', needTool: 'pickaxe', minTier: 'iron' },
  { name: 'Древние обломки', solid: true, tex: [32, 32, 32], hardness: 30, tool: 'pickaxe', needTool: 'pickaxe', minTier: 'diamond' },
  { name: 'Незеритовый блок', solid: true, tex: [33, 33, 33], hardness: 50, tool: 'pickaxe', needTool: 'pickaxe', minTier: 'diamond' },
  { name: 'Кровать', solid: true, tex: [34, 8, 35], hardness: 0.5, tool: 'axe' },
  { name: 'Сундук', solid: true, tex: [36, 36, 37], hardness: 2.5, tool: 'axe' },
  { name: 'Печка', solid: true, tex: [38, 38, 39], hardness: 2, tool: 'pickaxe' },
  { name: 'Книжная полка', solid: true, tex: [8, 8, 40], hardness: 1.5, tool: 'axe' },
  { name: 'Стол', solid: true, tex: [41, 8, 42], hardness: 1.5, tool: 'axe' },
  { name: 'Лампа', solid: true, tex: [43, 43, 43], hardness: 0.5, emit: true },
  { name: 'Телевизор', solid: true, tex: [45, 45, 44], hardness: 1, tool: 'pickaxe' },
  { name: 'Компьютер', solid: true, tex: [45, 45, 46], hardness: 1, tool: 'pickaxe' },
  { name: 'Огонь', solid: false, transparent: true, emit: true, tex: [47, 47, 47], hardness: 0, drop: 0 },
  { name: 'Стул', solid: true, tex: [8, 8, 48], hardness: 1, tool: 'axe' },
  { name: 'Пуфик', solid: true, tex: [49, 49, 49], hardness: 0.5 },
  { name: 'Шкаф', solid: true, tex: [8, 8, 50], hardness: 2, tool: 'axe' },
  { name: 'Стол чар', solid: true, tex: [51, 8, 52], hardness: 2, tool: 'pickaxe', emit: true },
  { name: 'Дверь', solid: true, transparent: true, tex: [68, 69, 69], hardness: 3, tool: 'axe' },
  { name: 'Открытая дверь', solid: false, transparent: true, tex: [68, 69, 69], hardness: 3, tool: 'axe', drop: 45 },
  { name: 'Подарок', solid: true, tex: [55, 56, 56], hardness: 0.4, drop: 0 },
];
export const PLACEABLE = [1, 2, 3, 9, 8, 6, 7, 10, 11, 4, 13, 14, 15, 16, 17, 18, 19, 20, 21, 23, 24, 25, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 41, 42, 43, 44, 45, 47, 56, 57, 58, 59, 60, 61, 62, 63, 65, 66, 68, 70, 78];
// кровать в два блока: 48–51 изножье, 52–55 изголовье (по четырём направлениям от ног к голове)
export const BED_DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
B.BED_FOOT = 48; B.BED_HEAD = 52;
for (let part = 0; part < 2; part++) for (let dir = 0; dir < 4; dir++) {
  BLOCKS[48 + part * 4 + dir] = { name: 'Кровать', solid: true, transparent: true, tex: [57, 9, 57], hardness: 0.5, tool: 'axe', drop: B.BED, height: 0.56, bed: { part, dir } };
}
for (const d of BLOCKS) if (d?.name === 'Телевизор' || d?.name === 'Компьютер') d.transparent = true;
BLOCKS[B.TABLE] = { name: 'Обеденный стол', solid: true, transparent: true, height: 0.8, tex: [BLOCKS[B.PLANKS].tex[0], BLOCKS[B.PLANKS].tex[0], BLOCKS[B.PLANKS].tex[0]], hardness: 1, tool: 'axe' };
BLOCKS[B.SYSTEM_UNIT] = { name: 'Системный блок', solid: true, transparent: true, tex: [66, 45, 65], hardness: 1, tool: 'pickaxe' };
// механизмы: искровая пыль, кнопка, рычаг, искровой блок, наблюдатель, сигнальная лампа
const part = (name, tile, drop, extra = {}) => ({ name, solid: false, transparent: true, tex: [tile, tile, tile], hardness: 0.1, drop, ...extra });
BLOCKS[63] = part('Искровая пыль', 70, 63, { flat: 80 });
BLOCKS[64] = part('Искровая пыль', 71, 63, { flat: 80, emit: true });
BLOCKS[65] = { name: 'Искровой блок', solid: true, tex: [72, 72, 72], hardness: 1, tool: 'pickaxe' };
BLOCKS[66] = part('Кнопка', 73, 66, { flat: 81 });
BLOCKS[67] = part('Кнопка', 73, 66, { flat: 81 });
BLOCKS[68] = part('Рычаг', 73, 68, { flat: 82 });
BLOCKS[69] = part('Рычаг', 73, 68, { flat: 82 });
for (let i = 0; i < 8; i++) BLOCKS[70 + i] = { name: 'Наблюдатель', solid: true, transparent: true, tex: [74, 74, 75], hardness: 1.5, tool: 'pickaxe', drop: 70, observer: { dir: i % 4, on: i > 3 } };
BLOCKS[78] = { name: 'Сигнальная лампа', solid: true, tex: [78, 78, 78], hardness: 0.5 };
BLOCKS[79] = { name: 'Сигнальная лампа', solid: true, tex: [79, 79, 79], hardness: 0.5, drop: 78, emit: true };
export const MECH_ITEMS = [63, 65, 66, 68, 70, 78];
Object.assign(BLOCKS[B.BED], { transparent: true, height: 0.56, tex: [57, 9, 57] });
export const isBed = (id) => id === B.BED || !!BLOCKS[id]?.bed;
// кирпичики конструктора: 56–60
['Красный', 'Синий', 'Жёлтый', 'Зелёный', 'Белый'].forEach((color, i) => {
  BLOCKS[56 + i] = { name: `${color} кирпичик конструктора`, solid: true, tex: [59 + i, 59 + i, 59 + i], hardness: 0.6, drop: 56 + i, toy: true };
});
// где вторая половина кровати (или null)
export function bedPartner(id, x, y, z) {
  const bed = BLOCKS[id]?.bed;
  if (!bed) return null;
  const [dx, dz] = BED_DIRS[bed.dir], s = bed.part ? -1 : 1;
  return { x: x + dx * s, y, z: z + dz * s, id: (bed.part ? B.BED_FOOT : B.BED_HEAD) + bed.dir };
}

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

export function createGenerator(seed, dim = 'overworld') {
  const rnd = mulberry(seed + (dim === 'nether' ? 901 : dim === 'end' ? 1703 : 0));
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
    const k = `${x},${z}`;
    let h = hCache.get(k);
    if (h !== undefined) return h;
    if (dim === 'nether') {
      h = Math.floor(18 + fbm(x * 0.025 + 0.5, z * 0.025 + 0.5, 4) * 22 + fbm(x * 0.08, z * 0.08, 2) * 6);
      h = Math.max(8, Math.min(50, h));
    } else if (dim === 'end') {
      const cx = WORLD_SIZE / 2, d = Math.hypot(x - cx, z - cx);
      const island = 36 + fbm(x * 0.05, z * 0.05, 3) * 8;
      h = d < island ? Math.floor(40 + fbm(x * 0.04, z * 0.04, 3) * 6) : 0;
    } else {
      const base = fbm(x * 0.008 + 100.5, z * 0.008 + 100.5, 4);
      const hills = fbm(x * 0.03 + 0.5, z * 0.03 + 0.5, 3);
      const mount = Math.max(0, fbm(x * 0.006 + 300.5, z * 0.006 + 300.5, 3) - 0.05) * 60;
      h = Math.floor(SEA + 3 + base * 16 + hills * 5 + mount);
      h = Math.max(3, Math.min(HEIGHT - 10, h));
    }
    hCache.set(k, h);
    if (hCache.size > 8192) hCache.delete(hCache.keys().next().value);
    return h;
  }

  function treeAt(x, z) {
    if (dim !== 'overworld') return 0;
    const h = heightAt(x, z);
    if (h <= SEA + 1 || h > SEA + 26) return 0;
    const forest = fbm(x * 0.02 + 50.5, z * 0.02 + 50.5, 2);
    const chance = forest > 0.12 ? 0.05 : 0.008;
    if (hash2(x, z, seed) < chance) return 4 + Math.floor(hash2(x + 7, z - 3, seed) * 3);
    return 0;
  }

  function oreAt(x, y, z, h) {
    if (y >= h - 3 || y < 2) return B.STONE;
    if (y <= 14 && hash2(x, y * 7, z + seed + 91) < 0.012) return B.DIAMOND_ORE;
    if (y <= 32 && hash2(x, y * 6, z + seed + 64) < 0.02) return B.GOLD_ORE;
    if (y <= 36 && hash2(x, y * 5, z + seed + 52) < 0.035) return B.IRON_ORE;
    if (y <= 50 && hash2(x, y * 3, z + seed + 17) < 0.07) return B.COAL_ORE;
    if (y <= 12 && hash2(x, y, z + seed + 77) < 0.008) return B.OBSIDIAN;
    return B.STONE;
  }

  const structureSpacing = 128;
  const structureCache = new Map();
  function structureSite(cellX, cellZ) {
    const key = `${cellX},${cellZ}`;
    if (structureCache.has(key)) return structureCache.get(key);
    const roll = hash2(cellX, cellZ, seed + 781);
    if (dim !== 'overworld' || roll >= 0.65) {
      structureCache.set(key, null);
      if (structureCache.size > 2048) structureCache.delete(structureCache.keys().next().value);
      return null;
    }
    let site = null;
    for (let attempt = 0; attempt < 8 && !site; attempt++) {
      const x = cellX * structureSpacing + 18 + Math.floor(hash2(cellX + attempt * 17, cellZ, seed + 782) * 92);
      const z = cellZ * structureSpacing + 18 + Math.floor(hash2(cellX, cellZ + attempt * 29, seed + 783) * 92);
      let min = HEIGHT, max = 0;
      for (let dx = -8; dx <= 8; dx++) for (let dz = -8; dz <= 8; dz++) {
        const h = heightAt(x + dx, z + dz);
        min = Math.min(min, h); max = Math.max(max, h);
      }
      if (min > SEA + 1 && max < HEIGHT - 16 && max - min <= 6) {
        site = { x, z, y: max, type: roll < 0.2 ? 'village' : roll < 0.4 ? 'tower' : 'ruins' };
      }
    }
    structureCache.set(key, site);
    if (structureCache.size > 2048) structureCache.delete(structureCache.keys().next().value);
    return site;
  }
  function structureSitesForChunk(cx, cz) {
    if (dim !== 'overworld') return [];
    const minX = cx * CHUNK, maxX = minX + CHUNK - 1;
    const minZ = cz * CHUNK, maxZ = minZ + CHUNK - 1;
    const firstX = Math.floor((minX - 24) / structureSpacing), lastX = Math.floor((maxX + 24) / structureSpacing);
    const firstZ = Math.floor((minZ - 24) / structureSpacing), lastZ = Math.floor((maxZ + 24) / structureSpacing);
    const sites = [];
    for (let sx = firstX; sx <= lastX; sx++) for (let sz = firstZ; sz <= lastZ; sz++) {
      const site = structureSite(sx, sz);
      if (site && Math.abs(site.x - (minX + maxX) / 2) <= 24 && Math.abs(site.z - (minZ + maxZ) / 2) <= 24) sites.push(site);
    }
    return sites;
  }
  function buildStructure(site, set) {
    const clear = (x, z, width, depth, height) => {
      for (let dx = 0; dx < width; dx++) for (let dz = 0; dz < depth; dz++) {
        const ground = heightAt(x + dx, z + dz);
        for (let y = ground + 1; y < site.y; y++) set(x + dx, y, z + dz, B.COBBLE, false);
        for (let y = site.y; y <= site.y + height; y++) set(x + dx, y, z + dz, B.AIR, false);
        set(x + dx, site.y - 1, z + dz, B.COBBLE, false);
      }
    };
    if (site.type === 'village') {
      for (const [dx, dz] of [[-10, -8], [4, -8], [-3, 7]]) {
        const hx = site.x + dx, hz = site.z + dz, y = site.y;
        clear(hx - 3, hz - 3, 7, 7, 7);
        for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) {
          const edge = Math.abs(x) === 3 || Math.abs(z) === 3;
          set(hx + x, y, hz + z, B.PLANKS, false);
          if (edge) for (let h = 1; h <= 3; h++) {
            const door = x === 0 && z === 3 && h <= 2;
            const window = h === 2 && ((Math.abs(x) === 3 && z === 0) || (Math.abs(z) === 3 && x === 2));
            if (door) continue;
            set(hx + x, y + h, hz + z, window ? B.GLASS : (Math.abs(x) === 3 && Math.abs(z) === 3 ? B.LOG : B.PLANKS), false);
          }
          set(hx + x, y + 4 + Math.floor((3 - Math.max(Math.abs(x), Math.abs(z))) / 2), hz + z, B.BRICK, false);
        }
      }
      const cx = site.x, cz = site.z, y = site.y;
      for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) {
        if (Math.max(Math.abs(x), Math.abs(z)) === 2) set(cx + x, y, cz + z, B.COBBLE, false);
      }
      set(cx, y, cz, B.WATER, false);
      for (let i = -10; i <= 10; i++) {
        for (const dz of [-1, 0, 1]) {
          set(cx + i, y, cz + dz, B.GRAVEL, false);
          set(cx + dz, y, cz + i, B.GRAVEL, false);
        }
      }
    } else if (site.type === 'tower') {
      const x = site.x, z = site.z, y = site.y;
      clear(x - 4, z - 4, 9, 9, 16);
      for (let level = 0; level < 3; level++) {
        const base = y + level * 5;
        for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) {
          const edge = Math.abs(dx) === 3 || Math.abs(dz) === 3;
          if (level === 0 || level === 2) set(x + dx, base, z + dz, B.COBBLE, false);
          if (edge) for (let h = 1; h <= 4; h++) {
            const window = h === 2 && (dx === 0 || dz === 0) && (level === 1 || level === 2);
            set(x + dx, base + h, z + dz, window ? B.GLASS : (Math.abs(dx) === 3 && Math.abs(dz) === 3 ? B.LOG : B.BRICK), false);
          }
        }
      }
      for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) {
        if (Math.abs(dx) === 4 || Math.abs(dz) === 4) set(x + dx, y + 15, z + dz, B.BRICK, false);
      }
    } else {
      const x = site.x, z = site.z, y = site.y;
      clear(x - 6, z - 6, 13, 13, 9);
      for (let dx = -5; dx <= 5; dx++) for (let dz = -5; dz <= 5; dz++) {
        const height = 2 + Math.floor(hash2(x + dx, z + dz, seed + 784) * 5);
        const wall = Math.abs(dx) === 5 || Math.abs(dz) === 5;
        if (!wall || hash2(x + dx * 3, z + dz * 7, seed + 785) < 0.28) continue;
        for (let h = 0; h < height; h++) {
          const block = hash2(dx + h, dz - h, seed + 786) < 0.48 ? B.BRICK : B.COBBLE;
          set(x + dx, y + 1 + h, z + dz, block, false);
        }
      }
      for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) set(x + dx, y + 1, z + dz, B.GOLD, false);
    }
  }

  function generateChunk(cx, cz) {
    const data = new Uint8Array(CHUNK * CHUNK * HEIGHT);
    const idx = (x, y, z) => x + z * CHUNK + y * CHUNK * CHUNK;
    const set = (bx, by, bz, b, onlyAir) => {
      const lx = bx - cx * CHUNK, lz = bz - cz * CHUNK;
      if (lx < 0 || lz < 0 || lx >= CHUNK || lz >= CHUNK || by < 0 || by >= HEIGHT) return;
      const i = idx(lx, by, lz);
      if (onlyAir && data[i] !== B.AIR) return;
      data[i] = b;
    };

    if (dim === 'nether') {
      for (let lx = 0; lx < CHUNK; lx++) for (let lz = 0; lz < CHUNK; lz++) {
        const x = cx * CHUNK + lx, z = cz * CHUNK + lz;
        const h = heightAt(x, z);
        const soul = hash2(x >> 2, z >> 2, seed + 5) < 0.18;
        for (let y = 0; y < HEIGHT; y++) {
          let b = B.AIR;
          if (y === 0 || y === HEIGHT - 1) b = B.BEDROCK;
          else if (y === 1 || y === HEIGHT - 2) b = hash2(x, y, z + seed) < 0.6 ? B.BEDROCK : B.NETHERRACK;
          else if (y < h) {
            b = (soul && y > h - 3) ? B.SOUL_SAND : B.NETHERRACK;
            if (y >= 8 && y <= 22 && hash2(x, y * 11, z + seed + 70) < 0.004) b = B.ANCIENT_DEBRIS;
            if (y > 2 && y < 20 && hash2(x, y, z + seed + 8) < 0.015) b = B.LAVA;
          } else if (y <= 16) b = B.LAVA;
          else if (y > 50 && y < HEIGHT - 3 && hash2(x, y, z + seed + 3) < 0.04) b = B.NETHERRACK;
          data[idx(lx, y, lz)] = b;
        }
      }
      // светокамень под потолком
      for (let lx = 0; lx < CHUNK; lx++) for (let lz = 0; lz < CHUNK; lz++) {
        const x = cx * CHUNK + lx, z = cz * CHUNK + lz;
        if (hash2(x, z, seed + 40) < 0.02) {
          const top = HEIGHT - 3;
          const len = 1 + Math.floor(hash2(x + 1, z, seed) * 3);
          for (let i = 0; i < len; i++) set(x, top - i, z, B.GLOWSTONE, true);
          for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (hash2(x + dx, z + dz, seed + 41) < 0.5) set(x + dx, top, z + dz, B.GLOWSTONE, true);
        }
      }
      return data;
    }

    if (dim === 'heaven') { // Рай: зелёные острова на облаках, золотые колонны
      const cc = WORLD_SIZE / 2;
      for (let lx = 0; lx < CHUNK; lx++) for (let lz = 0; lz < CHUNK; lz++) {
        const x = cx * CHUNK + lx, z = cz * CHUNK + lz;
        const land = Math.hypot(x - cc, z - cc) < 24 || Math.sin(x * 0.11) + Math.sin(z * 0.13) > 0.7;
        const cloud = Math.sin(x * 0.23 + 2) + Math.sin(z * 0.19) > 0.9;
        const pillar = land && x % 12 === 0 && z % 12 === 0;
        if (land) { for (let y = 27; y < 30; y++) data[idx(lx, y, lz)] = B.WOOL; data[idx(lx, 30, lz)] = B.GRASS; }
        else if (cloud) data[idx(lx, 28, lz)] = B.WOOL;
        if (pillar) { for (let y = 31; y < 36; y++) data[idx(lx, y, lz)] = B.GOLD_BLOCK ?? B.GLASS; data[idx(lx, 36, lz)] = B.LAMP; }
      }
      return data;
    }
    if (dim === 'end') {
      const cc = WORLD_SIZE / 2;
      for (let lx = 0; lx < CHUNK; lx++) for (let lz = 0; lz < CHUNK; lz++) {
        const x = cx * CHUNK + lx, z = cz * CHUNK + lz;
        const h = heightAt(x, z);
        for (let y = 0; y < HEIGHT; y++) {
          let b = B.AIR;
          if (h > 0 && y <= h && y >= h - 8) b = B.END_STONE;
          else if (h > 0 && y < h - 8 && y > h - 16 && hash2(x, y, z) < 0.7) b = B.END_STONE;
          data[idx(lx, y, lz)] = b;
        }
      }
      // столбы обсидиана по кругу
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2 + 0.2;
        const px = Math.round(cc + Math.cos(ang) * 22), pz = Math.round(cc + Math.sin(ang) * 22);
        const ph = 48 + (i % 3) * 3;
        for (let y = 41; y < ph; y++) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
          if (Math.abs(dx) + Math.abs(dz) === 2 && y < ph - 1) continue;
          set(px + dx, y, pz + dz, B.OBSIDIAN, false);
        }
        set(px, ph, pz, B.GLOWSTONE, false);
      }
      // портал обратно в центре
      if (cx === Math.floor(cc / CHUNK) && cz === Math.floor(cc / CHUNK) ||
          Math.abs(cx * CHUNK + 8 - cc) < 20 && Math.abs(cz * CHUNK + 8 - cc) < 20) {
        for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
          set(cc + dx, 41, cc + dz, B.END_STONE, false);
          if (Math.max(Math.abs(dx), Math.abs(dz)) === 2) set(cc + dx, 42, cc + dz, B.OBSIDIAN, false);
        }
        set(cc, 42, cc, B.END_PORTAL, false);
      }
      return data;
    }

    // обычный мир
    for (let lx = 0; lx < CHUNK; lx++) for (let lz = 0; lz < CHUNK; lz++) {
      const x = cx * CHUNK + lx, z = cz * CHUNK + lz;
      const h = heightAt(x, z);
      const beach = h <= SEA + 1;
      const gravel = h < SEA - 3 && hash2(x >> 2, z >> 2, seed + 9) < 0.3;
      for (let y = 0; y < HEIGHT; y++) {
        let b = B.AIR;
        if (y === 0) b = B.BEDROCK;
        else if (y === 1 && hash2(x, z, seed + 1) < 0.5) b = B.BEDROCK;
        else if (y < h - 3) b = oreAt(x, y, z, h);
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
    for (const site of structureSitesForChunk(cx, cz)) buildStructure(site, set);
    // портал в Энд — небольшая площадка в дальнем углу
    const ex = 160, ez = 160, eh = heightAt(ex, ez);
    if (eh > SEA && cx * CHUNK - 4 <= ex && (cx + 1) * CHUNK + 4 > ex && cz * CHUNK - 4 <= ez && (cz + 1) * CHUNK + 4 > ez) {
      for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
        set(ex + dx, eh, ez + dz, B.END_STONE, false);
        if (Math.max(Math.abs(dx), Math.abs(dz)) === 2) set(ex + dx, eh + 1, ez + dz, B.OBSIDIAN, false);
      }
      set(ex, eh + 1, ez, B.END_PORTAL, false);
    }
    return data;
  }
  return { heightAt, generateChunk, structureSitesForChunk, seed, dim };
}

// Рамка портала в Ад: внутренность 2×3 (рамка 4×5) в плоскости XY или ZY
export function findPortalFrame(get, x, y, z) {
  for (const axis of ['x', 'z']) {
    const hor = axis === 'x' ? (v) => [v, 0] : (v) => [0, v];
    for (const w of [2, 3]) for (const h of [3, 4, 5]) {
      for (let ox = -w; ox <= 0; ox++) for (let oy = -h; oy <= 0; oy++) {
        const x0 = x + (axis === 'x' ? ox : 0), z0 = z + (axis === 'z' ? ox : 0), y0 = y + oy;
        // клик должен попадать во внутренность или на рамку
        const onFrameOrIn = (axis === 'x' ? (x >= x0 - 1 && x <= x0 + w) : (z >= z0 - 1 && z <= z0 + w)) && y >= y0 - 1 && y <= y0 + h;
        if (!onFrameOrIn) continue;
        let ok = true;
        for (let i = -1; i <= w && ok; i++) for (let j = -1; j <= h && ok; j++) {
          const [dx, dz] = hor(i);
          const id = get(x0 + dx, y0 + j, z0 + dz);
          const edge = i === -1 || i === w || j === -1 || j === h;
          if (edge) { if (id !== B.OBSIDIAN) ok = false; }
          else if (id !== B.AIR && id !== B.PORTAL) ok = false;
        }
        if (ok) return { axis, x0, y0, z0, w, h };
      }
    }
  }
  return null;
}
export function portalCells(frame) {
  const cells = [];
  for (let i = 0; i < frame.w; i++) for (let j = 0; j < frame.h; j++) {
    const x = frame.x0 + (frame.axis === 'x' ? i : 0);
    const z = frame.z0 + (frame.axis === 'z' ? i : 0);
    cells.push([x, frame.y0 + j, z]);
  }
  return cells;
}
