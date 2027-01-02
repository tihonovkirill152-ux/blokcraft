// Сервер игры «Мир Кирилла»: Express + WebSocket
import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';
import { backupNow } from './backup.js'; // до чтения сохранений
import { createGenerator, BLOCKS, B, CHUNK, HEIGHT, WORLD_SIZE, PLACEABLE, findPortalFrame, portalCells, SEA, WINTER, BED_DIRS, isBed, bedPartner } from './public/js/worldgen.js';
import { I, ITEMS, DIMS, DIM_IDS, isDim, canHarvest, dropFor, STARTER, RECIPES, canCraft, applyCraft, parseItem, itemName, GIVEABLE, isTool, isArmor, migrateInv, addToInv, takeFromInv, countsOf, countOf, clickSlot, returnCraftItems, wearHeld, wearStack, armorPoints, damageAfterArmor, registerModItems, NEW_FOOD, DRINKS, ANIMAL_EGGS, MAX_HEALTH, maxDur, maxStack, stack } from './public/js/items.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
registerModItems(readJSON(path.join(__dirname, 'mods.json'), null));
const PLAYERS_FILE = path.join(DATA_DIR, 'players.json');
const PW_FILE = path.join(DATA_DIR, 'admin-password.txt');

function readJSON(file, def) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return def; }
}
function writeJSONAtomic(file, obj) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj));
  fs.renameSync(tmp, file);
}

let ADMIN_PASSWORD = process.env.OWNER_KEY || process.env.ADMIN_PASSWORD;
if (!ADMIN_PASSWORD) {
  try { ADMIN_PASSWORD = fs.readFileSync(PW_FILE, 'utf8').trim(); } catch {}
  if (!ADMIN_PASSWORD) {
    ADMIN_PASSWORD = crypto.randomBytes(5).toString('hex');
    fs.writeFileSync(PW_FILE, ADMIN_PASSWORD + '\n');
  }
}
const SERVER_PASSWORD = process.env.SERVER_PASSWORD || '';
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const NICK_RE = /^[\p{L}\p{N}_\-\.]{2,16}$/u;
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const isInt = (v) => Number.isInteger(v);

// ---------- миры по измерениям ----------
function worldFile(dim) { return path.join(DATA_DIR, dim === 'overworld' ? 'world.json' : `world-${dim}.json`); }
const WORLD_COORD_LIMIT = 1_000_000;
function worldContains(dim, x, z) {
  return dim === 'overworld'
    ? Math.abs(x) <= WORLD_COORD_LIMIT && Math.abs(z) <= WORLD_COORD_LIMIT
    : x >= 0 && z >= 0 && x < WORLD_SIZE && z < WORLD_SIZE;
}
function makeWorld(dim, seed) {
  let data = readJSON(worldFile(dim), null);
  if (!data || typeof data.seed !== 'number') data = { seed: seed, edits: {} };
  if (!data.edits) data.edits = {};
  const gen = createGenerator(data.seed, dim);
  const chunkCache = new Map();
  const chunkEdits = new Map();
  function validBlock(x, y, z) { return worldContains(dim, x, z) && y >= 0 && y < HEIGHT; }
  function indexEdit(key, id) {
    const [x, y, z] = key.split(',').map(Number);
    if (![x, y, z, id].every(Number.isInteger) || !validBlock(x, y, z)) return;
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK), chunkKey = cx + ',' + cz;
    let edits = chunkEdits.get(chunkKey);
    if (!edits) chunkEdits.set(chunkKey, edits = new Map());
    edits.set((x - cx * CHUNK) + (z - cz * CHUNK) * CHUNK + y * CHUNK * CHUNK, id);
  }
  for (const [key, id] of Object.entries(data.edits)) indexEdit(key, id);
  const isMech = (id) => (id >= 63 && id <= 79) || id === B.DOOR || id === B.DOOR_OPEN;
  const mech = new Set(Object.keys(data.edits).filter((k) => isMech(data.edits[k]))); // где стоят механизмы и двери
  function baseBlock(x, y, z) {
    if (!validBlock(x, y, z)) return B.AIR;
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
    const k = cx + ',' + cz;
    let c = chunkCache.get(k);
    if (!c) {
      c = gen.generateChunk(cx, cz);
      chunkCache.set(k, c);
      if (chunkCache.size > 256) chunkCache.delete(chunkCache.keys().next().value);
    }
    return c[(x - cx * CHUNK) + (z - cz * CHUNK) * CHUNK + y * CHUNK * CHUNK];
  }
  function getBlock(x, y, z) {
    if (!validBlock(x, y, z)) return B.AIR;
    const e = data.edits[x + ',' + y + ',' + z];
    return e !== undefined ? e : baseBlock(x, y, z);
  }
  function setBlock(x, y, z, id) {
    if (!validBlock(x, y, z)) return;
    const key = x + ',' + y + ',' + z;
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
    const chunkKey = cx + ',' + cz;
    if (baseBlock(x, y, z) === id) {
      delete data.edits[key];
      const edits = chunkEdits.get(chunkKey);
      edits?.delete((x - cx * CHUNK) + (z - cz * CHUNK) * CHUNK + y * CHUNK * CHUNK);
      if (edits?.size === 0) chunkEdits.delete(chunkKey);
    } else {
      data.edits[key] = id;
      indexEdit(key, id);
    }
    if (isMech(id)) mech.add(key);
    scheduleSave();
  }
  function editsForChunk(cx, cz) { return [...(chunkEdits.get(cx + ',' + cz) || [])]; }
  return { dim, data, gen, getBlock, setBlock, editsForChunk, mech };
}

const overSeed = (readJSON(worldFile('overworld'), null) || {}).seed ?? Math.floor(Math.random() * 1e9);
const worlds = {
  overworld: makeWorld('overworld', overSeed),
  nether: makeWorld('nether', (overSeed + 901) | 0),
  end: makeWorld('end', (overSeed + 1703) | 0),
  heaven: makeWorld('heaven', (overSeed + 2600) | 0),
};
const W = (dim) => worlds[dim] || worlds.overworld;

// ---------- механизмы: 5 раз в секунду пересчитываем, где есть «искра» ----------
const MECH6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const buttons = new Map(), seen = new Map(), doorPow = new Map();
function tickMech(dim) {
  const w = W(dim);
  if (!w.mech.size) return;
  const cells = new Map(), changes = [];
  const set = (k, id) => {
    if (cells.get(k) === id) return;
    const [x, y, z] = k.split(',').map(Number);
    cells.set(k, id); w.setBlock(x, y, z, id); changes.push({ x, y, z, id });
  };
  for (const k of w.mech) {
    const id = w.getBlock(...k.split(',').map(Number));
    if ((id >= B.DUST && id <= B.SIGNAL_ON) || id === B.DOOR || id === B.DOOR_OPEN) cells.set(k, id);
    else { w.mech.delete(k); seen.delete(dim + k); doorPow.delete(dim + k); buttons.delete(dim + k); }
  }
  const at = (x, y, z) => x + ',' + y + ',' + z;
  const observerOut = new Set(); // куда наблюдатели отдают искру
  for (const [k, id] of cells) {
    const o = BLOCKS[id].observer;
    if (!o) continue;
    const [x, y, z] = k.split(',').map(Number), [fx, fz] = BED_DIRS[o.dir];
    const now = w.getBlock(x + fx, y, z + fz);
    const st = seen.get(dim + k) || { last: now, ticks: 0 };
    if (st.last !== now) { st.last = now; st.ticks = 2; }
    const on = st.ticks > 0; if (st.ticks) st.ticks--;
    seen.set(dim + k, st);
    set(k, B.OBSERVER + o.dir + (on ? 4 : 0));
    if (on) observerOut.add(at(x - fx, y, z - fz));
  }
  for (const [k, id] of cells) {
    if (id !== B.BUTTON_ON) continue;
    const left = (buttons.get(dim + k) || 1) - 1;
    buttons.set(dim + k, left);
    if (left <= 0) set(k, B.BUTTON);
  }
  const source = (k) => { const id = cells.get(k); return id === B.SPARK || id === B.LEVER_ON || id === B.BUTTON_ON; };
  const fed = (x, y, z) => observerOut.has(at(x, y, z)) || MECH6.some(([a, b, c]) => source(at(x + a, y + b, z + c)));
  const isDust = (id) => id === B.DUST || id === B.DUST_ON;
  const lit = new Set();
  let wave = [];
  for (const [k, id] of cells) if (isDust(id) && fed(...k.split(',').map(Number))) { lit.add(k); wave.push(k); }
  for (let step = 1; step < 15 && wave.length; step++) { // искра идёт по пыли на 15 клеток
    const next = [];
    for (const k of wave) {
      const [x, y, z] = k.split(',').map(Number);
      for (const [a, c] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const b of [-1, 0, 1]) {
        const n = at(x + a, y + b, z + c);
        if (!lit.has(n) && isDust(cells.get(n))) { lit.add(n); next.push(n); }
      }
    }
    wave = next;
  }
  for (const [k, id] of cells) if (isDust(id)) set(k, lit.has(k) ? B.DUST_ON : B.DUST);
  const powered = (x, y, z) => fed(x, y, z) || MECH6.some(([a, b, c]) => lit.has(at(x + a, y + b, z + c)));
  for (const [k, id] of cells) {
    const [x, y, z] = k.split(',').map(Number);
    if (id === B.SIGNAL || id === B.SIGNAL_ON) set(k, powered(x, y, z) ? B.SIGNAL_ON : B.SIGNAL);
    const isDoor = (q) => q === B.DOOR || q === B.DOOR_OPEN;
    if (!isDoor(id) || isDoor(cells.get(at(x, y - 1, z)))) continue; // дверь считаем по нижней половине
    const top = at(x, y + 1, z), on = powered(x, y, z) || powered(x, y + 1, z), was = doorPow.get(dim + k) || false;
    doorPow.set(dim + k, on);
    if (on === was || world2.doors[`${dim},${x},${y},${z}`]) continue; // запертую дверь схемой не открыть
    const to = on ? B.DOOR_OPEN : B.DOOR;
    set(k, to); if (isDoor(cells.get(top))) set(top, to);
  }
  if (changes.length) broadcast({ t: 'blocks', dim, list: changes }, null, dim);
}
setInterval(() => { for (const dim of DIM_IDS) tickMech(dim); }, 200).unref();
function useMech(c, parts) { // нажать кнопку или переключить рычаг
  const [x, y, z] = parts.slice(1).map(Number), w = W(c.dim);
  if (![x, y, z].every(Number.isInteger) || Math.hypot(x + 0.5 - c.pos.x, y - c.pos.y, z + 0.5 - c.pos.z) > 8 || claimBlocks(c.key, c.dim, x, z)) return;
  const id = w.getBlock(x, y, z);
  const to = id === B.BUTTON ? B.BUTTON_ON : id === B.LEVER ? B.LEVER_ON : id === B.LEVER_ON ? B.LEVER : null;
  if (to == null) return;
  if (to === B.BUTTON_ON) buttons.set(c.dim + [x, y, z], 6);
  w.setBlock(x, y, z, to); broadcast({ t: 'block', dim: c.dim, x, y, z, id: to }, null, c.dim);
}

// спавн: площадь 41×41 и отель на 4 этажа, строится при запуске сервера
const MID = Math.floor(WORLD_SIZE / 2);
const GROUND = Math.min(30, Math.max(SEA + 1, createGenerator(overSeed, 'overworld').heightAt(MID, MID)));
const SPAWN = { x: MID - 20, z: MID - 20, s: 41, y: GROUND - 8, h: 64 - GROUND + 8 };
// новогодняя ёлка на площади и подарки под ней
const TREE = { x: MID + 9, z: MID + 1 };
const GIFT_SPOTS = [[-5, 0], [5, 0], [0, -5], [0, 5], [-4, -3], [4, -3], [-4, 3], [4, 3]]
  .map(([dx, dz]) => ({ x: TREE.x + dx, y: GROUND + 1, z: TREE.z + dz }));
const isSpawnGift = (dim, x, y, z) => WINTER && dim === 'overworld' && GIFT_SPOTS.some((s) => s.x === x && s.y === y && s.z === z);
function buildTree(set) {
  const g = GROUND;
  for (let y = 1; y <= 2; y++) set(TREE.x, g + y, TREE.z, B.LOG);
  [4, 3, 4, 3, 2, 3, 2, 1, 2, 1, 0].forEach((r, i) => {
    const y = g + 3 + i;
    for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
      if (Math.abs(dx) + Math.abs(dz) > r + Math.floor(r / 2)) continue;
      const edge = Math.max(Math.abs(dx), Math.abs(dz)) === r && r > 1;
      const toy = edge && (((dx * 7 + dz * 13 + i * 5) % 9) + 9) % 9 === 0;
      set(TREE.x + dx, y, TREE.z + dz, toy ? (i % 2 ? B.LAMP : B.GOLD) : B.LEAVES);
    }
  });
  set(TREE.x, g + 14, TREE.z, B.GLOWSTONE); // звезда
  for (const s of GIFT_SPOTS) set(s.x, s.y, s.z, B.GIFT);
}
function openGift(c) {
  const prizes = [['100 монет', 0, 0, 100], ['торт', 253, 2, 0], ['пиццу', 252, 3, 0], ['3 золотых слитка', I.GOLD_INGOT, 3, 0], ['2 алмаза', I.DIAMOND, 2, 0], ['500 монет', 0, 0, 500]];
  const [text, id, n, coins] = prizes[crypto.randomInt(prizes.length)];
  if (coins) c.rec.coins += coins;
  if (id) addInv(c.rec, id, n);
  pushState(c.key);
  sysChat(`🎁 ${c.rec.nick} открыл подарок и получил ${text}! С наступающим!`, 'info');
}
// каждые 10 минут под ёлкой появляются новые подарки
if (WINTER) setInterval(() => {
  const w = W('overworld');
  for (const s of GIFT_SPOTS) if (w.getBlock(s.x, s.y, s.z) === B.AIR) {
    w.setBlock(s.x, s.y, s.z, B.GIFT);
    broadcast({ t: 'block', dim: 'overworld', ...s, id: B.GIFT }, null, 'overworld');
  }
}, 10 * 60000).unref();

// табло лидеров на площади: обновляется каждые 5 секунд
function boardData() {
  const top = (title, val) => ({ title, rows: Object.values(players).map((p) => [p.nick, val(p) || 0]).sort((a, b) => b[1] - a[1]).slice(0, 5) });
  return { t: 'board', pos: [MID - 9.5, GROUND + 4, MID + 3], cols: [top('Монеты', (p) => p.coins), top('Зомби', (p) => p.stats?.zombies), top('Боссы', (p) => p.stats?.bosses)] };
}
const sizeList = () => [...clients.values()].map((o) => [o.id, o.rec.size || 1]);
setInterval(() => broadcast({ t: 'sizes', list: sizeList() }), 2000).unref();
setInterval(() => { broadcast(boardData(), undefined, 'overworld'); broadcast({ t: 'time', shift: dayShift }); }, 5000).unref();

function buildSpawn() {
  const w = W('overworld');
  const set = (x, y, z, id) => { if (w.getBlock(x, y, z) !== id) w.setBlock(x, y, z, id); };
  const g = GROUND;
  // площадь
  for (let x = -20; x <= 20; x++) for (let z = -20; z <= 20; z++) {
    for (let y = g - 3; y < g; y++) set(MID + x, y, MID + z, B.STONE);
    set(MID + x, g, MID + z, Math.abs(x) <= 2 || Math.max(Math.abs(x), Math.abs(z)) === 20 ? B.BRICK : B.COBBLE);
    for (let y = g + 1; y < Math.min(64, g + 26); y++) set(MID + x, y, MID + z, B.AIR);
  }
  // фонари
  for (const x of [-18, -6, 6, 18]) for (const z of [-2, 18]) {
    for (let y = 1; y <= 3; y++) set(MID + x, g + y, MID + z, B.LOG);
    set(MID + x, g + 4, MID + z, B.LAMP);
  }
  if (WINTER) buildTree(set);
  // отель 21×13
  const x0 = MID - 10, z0 = MID - 19, W0 = 21, D = 13;
  const at = (x, y, z, id) => set(x0 + x, g + y, z0 + z, id);
  for (let f = 0; f < 4; f++) {
    const b = f * 5;
    for (let x = 0; x < W0; x++) for (let z = 0; z < D; z++) {
      at(x, b, z, B.PLANKS);
      const wx = x === 0 || x === W0 - 1, wz = z === 0 || z === D - 1;
      for (let y = 1; y <= 4; y++) if (wx || wz) at(x, b + y, z, wx && wz ? B.LOG : (y === 2 || y === 3) && (x + z) % 4 >= 2 ? B.GLASS : B.BRICK);
    }
    // номера
    for (let z = 1; z <= 5; z++) for (const x of [5, 10, 15]) for (let y = 1; y <= 4; y++) at(x, b + y, z, B.PLANKS);
    for (const x of [6, 11]) { at(x, b + 1, 1, B.BED_HEAD); at(x, b + 1, 2, B.BED_FOOT); at(x + 3, b + 1, 1, B.DESK); at(x + 3, b + 2, 1, B.LAMP); }
    for (const x of [4, 10, 16]) at(x, b + 4, 9, B.LAMP);
  }
  for (let x = 0; x < W0; x++) for (let z = 0; z < D; z++) at(x, 20, z, B.BRICK);
  // лестницы: по очереди слева и справа
  for (let f = 0; f < 3; f++) {
    const b = f * 5, xs = f % 2 ? [W0 - 3, W0 - 2] : [1, 2];
    for (const x of xs) {
      for (let z = 2; z <= 5; z++) at(x, b + 5, z, B.AIR);
      for (let i = 1; i <= 5; i++) at(x, b + i, i + 1, B.PLANKS);
    }
  }
  // вход
  for (let x = 9; x <= 11; x++) for (let y = 1; y <= 3; y++) at(x, y, D - 1, B.AIR);
  // подвал: кинотеатр
  for (let x = 0; x < W0; x++) for (let z = 0; z < D; z++) {
    const wall = x === 0 || x === W0 - 1 || z === 0 || z === D - 1;
    at(x, -7, z, B.WOOL);
    for (let y = -6; y <= -1; y++) at(x, y, z, wall ? B.BRICK : B.AIR);
  }
  for (const x of [1, 19]) for (const z of [2, 6, 10]) at(x, -2, z, B.LAMP);
  for (const z of [6, 8, 10]) for (let x = 5; x <= 15; x++) if (x !== 10) at(x, -6, z, B.POUF);
  // лестница вниз из холла
  for (let i = 1; i <= 6; i++) for (const z of [9, 10]) {
    at(19 - i, 0, z, B.AIR);
    for (let y = -6; y <= -i; y++) at(19 - i, y, z, B.PLANKS);
    for (let y = -i + 1; y < 0; y++) at(19 - i, y, z, B.AIR);
  }
  // большой экран 8×5
  const cells = [];
  for (let x = 6; x < 14; x++) for (let y = -6; y <= -2; y++) { at(x, y, 1, 38); cells.push([x0 + x, g + y, z0 + 1]); }
  if (!screens.some((s) => s.id === 1)) screens.push({
    id: 1, dim: 'overworld', cells, rot: 0, pos: [x0 + 10, g - 3.5, z0 + 2.02],
    pl: [null, null], dir: [0, 0], p: [0.5, 0.5], ball: [0.5, 0.5, 0.03, 0.02], score: [0, 0],
  });
}

function spawnPoint(dim = 'overworld', spread = 0) {
  if (dim === 'overworld') return { x: MID + 0.5 + (Math.random() * 2 - 1) * spread, y: GROUND + 1, z: MID + 6.5 };
  const w = W(dim);
  const c = Math.floor(WORLD_SIZE / 2);
  const ox = Math.round((Math.random() * 2 - 1) * spread), oz = Math.round((Math.random() * 2 - 1) * spread);
  const prefer = dim === 'nether' ? [B.NETHERRACK, B.SOUL_SAND, B.NETHER_BRICK]
    : dim === 'end' ? [B.END_STONE, B.OBSIDIAN]
    : [B.GRASS, B.SAND, B.DIRT, B.STONE];
  const okGround = (g) => prefer.includes(g) || BLOCKS[g]?.solid;
  for (let pass = 0; pass < 2; pass++) {
    const want = pass === 0 ? prefer : null;
    for (let r = 0; r < 80; r++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
      const x = c + ox + dx, z = c + oz + dz;
      if (x < 2 || z < 2 || x >= WORLD_SIZE - 2 || z >= WORLD_SIZE - 2) continue;
      let y = HEIGHT - 2;
      while (y > 0 && !BLOCKS[w.getBlock(x, y, z)]?.solid) y--;
      const g = w.getBlock(x, y, z);
      if ((!want || want.includes(g)) && okGround(g) && w.getBlock(x, y + 1, z) === B.AIR && w.getBlock(x, y + 2, z) === B.AIR && w.getBlock(x, y + 1, z) !== B.LAVA)
        return { x: x + 0.5, y: y + 1.01, z: z + 0.5 };
    }
  }
  return { x: c + 0.5, y: dim === 'end' ? 44 : 40, z: c + 0.5 };
}

// ---------- игроки ----------
const players = readJSON(PLAYERS_FILE, {});
let saveTimer = null;
function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(saveAll, 1000);
}
function saveAll() {
  clearTimeout(saveTimer); saveTimer = null;
  try {
    for (const dim of DIM_IDS) writeJSONAtomic(worldFile(dim), worlds[dim].data);
    writeJSONAtomic(PLAYERS_FILE, players);
  } catch (e) { console.error('Ошибка сохранения', e); }
}

function ensureInv(rec) {
  rec.inventory = migrateInv(rec.inventory);
  if (rec.health == null || !Number.isFinite(rec.health)) rec.health = MAX_HEALTH;
  if (!Number.isFinite(rec.food)) rec.food = 20;
  if (rec.sel == null) rec.sel = 0;
  if (rec.cursor === undefined) rec.cursor = null;
  rec.workOpen = !!rec.workOpen;
  return rec.inventory;
}
function addInv(rec, id, n = 1) {
  ensureInv(rec);
  if (n >= 0) addToInv(rec.inventory, id, n);
  else takeFromInv(rec.inventory, id, -n);
}
function giveKit(rec) {
  ensureInv(rec);
  if (rec.kit) return;
  rec.kit = true;
  for (const [id, n] of Object.entries(STARTER)) addToInv(rec.inventory, +id, n);
}
function armorIds(rec) {
  ensureInv(rec);
  return rec.inventory.armor.map((st) => (st ? st.id : 0));
}
function publicState(rec) {
  ensureInv(rec);
  return {
    food: rec.food,
    cheat: !!rec.cheat,
    nick: rec.nick, coins: rec.coins, admin: rec.admin, owner: !!rec.owner,
    creative: rec.creative, flight: rec.flight,
    inventory: countsOf(rec.inventory), bag: rec.inventory, cursor: rec.cursor,
    health: rec.health, sel: rec.sel, armor: armorIds(rec), workOpen: !!rec.workOpen,
    dim: rec.dim || 'overworld',
  };
}
for (const rec of Object.values(players)) ensureInv(rec);

// ---------- сеть ----------
const app = express();
app.use('/vendor', express.static(path.join(__dirname, 'node_modules/three/build')));
app.use(express.static(path.join(__dirname, 'public')));
app.get('/mods.json', (req, res) => res.sendFile(path.join(__dirname, 'mods.json')));
app.get('/config', (req, res) => res.json({ passwordRequired: !!SERVER_PASSWORD, contact: process.env.CONTACT_EMAIL || '' }));
app.get('/health', (req, res) => res.json({ ok: true, online: clients.size }));
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });

const clients = new Map();
let nextId = 1;

function send(ws, msg) { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); }
function broadcast(msg, except, dim) {
  const s = JSON.stringify(msg);
  for (const [ws, c] of clients) {
    if (ws === except || ws.readyState !== 1) continue;
    if (dim && c.dim !== dim) continue;
    ws.send(s);
  }
}
function sysChat(text, kind = 'sys') { broadcast({ t: 'chat', sys: true, kind, text }); }
function findOnline(key) { for (const [ws, c] of clients) if (c.key === key) return [ws, c]; return null; }
function othersIn(dim, except) {
  return [...clients.values()].filter((o) => o !== except && o.dim === dim)
    .map((o) => ({ id: o.id, nick: o.rec.nick, pos: o.pos, admin: o.rec.admin, owner: !!o.rec.owner, creative: o.rec.creative, dim: o.dim, armor: armorIds(o.rec) }));
}

function adminList() {
  return [...clients.values()].map((c) => ({ id: c.id, ...publicState(c.rec), key: c.key, online: true, dim: c.dim }))
    .sort((a, b) => a.nick.localeCompare(b.nick));
}
function pushAdminLists() {
  const list = adminList();
  for (const [ws, c] of clients) if (c.rec.admin) send(ws, { t: 'adminList', players: list });
}
function pushState(key) {
  const f = findOnline(key);
  if (f) send(f[0], { t: 'state', player: publicState(f[1].rec) });
  const rec = players[key];
  broadcast({ t: 'pinfo', id: f ? f[1].id : null, nick: rec.nick, admin: rec.admin, owner: !!rec.owner, creative: rec.creative, dim: rec.dim });
}
// в чит-режиме всё, что складывается в стопки, всегда по 999; оружие и инструменты не трогаем
const canPile = (id) => maxStack(id) > 1 && !AMMO[id] && !ITEMS[id]?.damage;
function fillCheat(rec) {
  const inv = ensureInv(rec);
  let changed = false;
  for (const s of [...inv.hotbar, ...inv.slots, inv.off]) if (s && canPile(s.id) && s.n !== 999) { s.n = 999; changed = true; }
  return changed;
}
function pushInv(ws, rec) {
  ensureInv(rec);
  if (rec.cheat) fillCheat(rec);
  send(ws, { t: 'inv', inventory: countsOf(rec.inventory), bag: rec.inventory, cursor: rec.cursor, health: rec.health, sel: rec.sel, workOpen: !!rec.workOpen, armor: armorIds(rec) });
}
function pushHealth(c) {
  const f = [...clients].find(([, x]) => x === c);
  if (f) send(f[0], { t: 'health', health: c.rec.health, armor: armorPoints(c.rec.inventory) });
}
function broadcastArmor(c) {
  broadcast({ t: 'armor', id: c.id, armor: armorIds(c.rec) }, null, c.dim);
}
function toolForBreak(rec, m) {
  ensureInv(rec);
  if (rec.creative) return Number.isInteger(m.tool) ? m.tool : 0;
  if (Number.isInteger(m.tool)) return countOf(rec.inventory, m.tool) > 0 ? m.tool : 0;
  const st = rec.inventory.hotbar[rec.sel | 0];
  return st ? st.id : 0;
}
function wearItem(inv, id, amount = 1) {
  if (!maxDur(id)) return;
  for (const bag of [inv.hotbar, inv.slots]) {
    for (let i = 0; i < bag.length; i++) {
      if (bag[i] && bag[i].id === id) { bag[i] = wearStack(bag[i], amount); return; }
    }
  }
}
function findClient(c) { return [...clients].find(([, x]) => x === c) || [null, c]; }
function hurt(c, raw, cause) {
  if (!c || c.rec.creative || c.rec.cheat) return false;
  ensureInv(c.rec);
  if (countOf(c.rec.inventory, 229)) raw = Math.ceil(raw * 0.4); // военная броня
  if (fx(c, 'def')) raw = Math.ceil(raw * 0.6);
  if (enchanted(c, 242)) raw = Math.ceil(raw * 0.7); // чары защиты
  if (c.rec.inventory.off?.id === 246) raw = Math.ceil(raw * 0.7); // щит
  const now = Date.now();
  if (now - (c.lastHurt || 0) < 450) return false;
  const dmg = damageAfterArmor(raw, c.rec.inventory);
  if (dmg <= 0) return false;
  for (let i = 0; i < 4; i++) if (c.rec.inventory.armor[i]) c.rec.inventory.armor[i] = wearStack(c.rec.inventory.armor[i], 1);
  c.rec.health = Math.max(0, +(c.rec.health - dmg).toFixed(1));
  c.lastHurt = now;
  const [ws] = findClient(c);
  if (ws) { pushHealth(c); pushInv(ws, c.rec); }
  broadcastArmor(c);
  if (c.rec.health <= 0 && c.rec.inventory.off?.id === 247) { // тотем бессмертия в левой руке
    const t = c.rec.inventory.off;
    c.rec.inventory.off = t.n > 1 ? { ...t, n: t.n - 1 } : null; c.rec.health = MAX_HEALTH;
    if (ws) { pushHealth(c); pushInv(ws, c.rec); send(ws, { t: 'chat', sys: true, kind: 'info', text: 'Тотем спас вам жизнь!' }); }
  } else if (c.rec.health <= 0) respawnPlayer(c, cause);
  return true;
}
function rayBoxDistance(origin, direction, pos, maxRange) {
  let near = 0, far = maxRange;
  const bounds = [
    [pos.x - 0.3, pos.x + 0.3, origin.x, direction.x],
    [pos.y, pos.y + 1.8, origin.y, direction.y],
    [pos.z - 0.3, pos.z + 0.3, origin.z, direction.z],
  ];
  for (const [min, max, start, dir] of bounds) {
    if (Math.abs(dir) < 1e-8) {
      if (start < min || start > max) return null;
      continue;
    }
    let a = (min - start) / dir, b = (max - start) / dir;
    if (a > b) [a, b] = [b, a];
    near = Math.max(near, a);
    far = Math.min(far, b);
    if (near > far) return null;
  }
  return near <= maxRange ? near : null;
}
function hasLineOfSight(w, origin, direction, distance) {
  for (let t = 0.2; t < distance - 0.2; t += 0.2) {
    const id = w.getBlock(
      Math.floor(origin.x + direction.x * t),
      Math.floor(origin.y + direction.y * t),
      Math.floor(origin.z + direction.z * t),
    );
    if (BLOCKS[id]?.solid) return false;
  }
  return true;
}
function shotBlockDistance(w, origin, direction, maxRange) {
  for (let distance = 0.1; distance <= maxRange; distance += 0.1) {
    const id = w.getBlock(
      Math.floor(origin.x + direction.x * distance),
      Math.floor(origin.y + direction.y * distance),
      Math.floor(origin.z + direction.z * distance),
    );
    if (BLOCKS[id]?.solid) return distance;
  }
  return maxRange;
}
function attackPlayer(ws, c, w) {
  ensureInv(c.rec);
  const item = c.rec.inventory.hotbar[c.rec.sel | 0];
  let weapon = item && ITEMS[item.id];
  if (c.rec.cheat && (!weapon?.damage || !weapon.range)) weapon = { damage: 1, range: 5 }; // в чит-режиме бьёт что угодно
  if (!weapon?.damage || !weapon.range) return;
  const now = Date.now();
  if (now - (c.lastAttack || 0) < (item.id === 224 ? 110 : item.id === 225 ? 1500 : 450)) return;
  c.lastAttack = now;
  let ammoText = '';
  if (safeAt(c)) return send(ws, { t: 'chat', sys: true, kind: 'error', text: 'Здесь драться нельзя' });
  const power = enchanted(c, weapon.weapon === 'ranged' ? 241 : 240) ? 1.5 : 1;
  const boost = c.rec.cheat ? 1e6 : power * (1 + 0.3 * fx(c, 'str'));
  if (weapon.weapon === 'ranged') {
    const [ammo, size, reload] = AMMO[item.id] || AMMO[I.PISTOL];
    const mag = c.rec.mag || (c.rec.mag = {});
    const free = c.rec.creative || c.rec.cheat;
    const fill = () => {
      const n = free ? size : Math.min(size, countOf(c.rec.inventory, ammo));
      if (n && !free) { takeFromInv(c.rec.inventory, ammo, n); pushInv(ws, c.rec); }
      mag[item.id] = n;
    };
    if (!mag[item.id]) fill();
    if (!mag[item.id]) return send(ws, { t: 'chat', sys: true, kind: 'error', text: `Нет патронов! ${itemName(ammo)}: купите в /buy` });
    mag[item.id]--;
    if (!mag[item.id]) { fill(); c.lastAttack = now + reload; }
    ammoText = `Магазин: ${mag[item.id]}/${size}` + (c.rec.creative ? '' : ` · запас ${countOf(c.rec.inventory, ammo)}`);
    scheduleSave();
  }

  const pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, c.pos.rx));
  const direction = {
    x: -Math.sin(c.pos.ry) * Math.cos(pitch),
    y: Math.sin(pitch),
    z: -Math.cos(c.pos.ry) * Math.cos(pitch),
  };
  const origin = { x: c.pos.x, y: c.pos.y + 1.62, z: c.pos.z };
  const shotDistance = shotBlockDistance(w, origin, direction, weapon.range);
  let nearest = null;
  let nearestDistance = shotDistance;
  for (const target of clients.values()) {
    if (target === c || target.dim !== c.dim || target.rec.health <= 0) continue;
    const distance = rayBoxDistance(origin, direction, target.pos, shotDistance);
    if (distance == null || distance >= nearestDistance ||
        !hasLineOfSight(w, origin, direction, distance)) continue;
    nearest = target;
    nearestDistance = distance;
  }
  let prey = null;
  for (const a of animals) {
    const d = a.dim === c.dim ? rayBoxDistance(origin, direction, a, nearestDistance) : null;
    if (d != null && d < nearestDistance && hasLineOfSight(w, origin, direction, d)) { prey = a; nearest = null; nearestDistance = d; }
  }
  if (prey && (prey.hp -= weapon.damage * boost) <= 0) {
    animals.splice(animals.indexOf(prey), 1);
    c.rec.coins += 5; scheduleSave(); pushState(c.key);
  }
  const boom = item.id === 225;
  if (!nearest) shootDragon(c, origin, direction, shotDistance, weapon.damage * boost * (boom ? 3 : 1) / (weapon.weapon === 'ranged' ? 10 : 1)); // огнестрел слабее в 10 раз
  if ((!boom || c.rec.cheat) && !nearest) shootZombie(c, origin, direction, shotDistance, weapon.damage * boost);
  if (boom) explode(w, c, {
    x: origin.x + direction.x * ((nearest || prey ? nearestDistance : shotDistance) + 0.3),
    y: origin.y + direction.y * ((nearest || prey ? nearestDistance : shotDistance) + 0.3),
    z: origin.z + direction.z * ((nearest || prey ? nearestDistance : shotDistance) + 0.3),
  });
  const hit = !!(nearest && !boom && !safeAt(nearest) && !sameClan(c, nearest) && hurt(nearest, Math.ceil(weapon.damage * boost), `от игрока ${c.rec.nick}`));
  if (hit && enchanted(c, 244)) ignite(c.dim, Math.floor(nearest.pos.x), Math.floor(nearest.pos.y), Math.floor(nearest.pos.z), 0);
  const distance = nearest || prey ? nearestDistance : shotDistance;
  broadcast({
    t: 'shot', boom, by: c.id, ammoText, melee: weapon.weapon !== 'ranged',
    from: origin,
    to: {
      x: origin.x + direction.x * distance,
      y: origin.y + direction.y * distance,
      z: origin.z + direction.z * distance,
    },
    hit,
  }, null, c.dim);
  if (!hit) return;
  if (weapon.dur) {
    wearItem(c.rec.inventory, item.id, 1);
    pushInv(ws, c.rec);
    scheduleSave();
  }
  const [targetWs] = findClient(nearest);
  send(ws, { t: 'chat', sys: true, kind: 'info', text: `Вы попали по игроку ${nearest.rec.nick}` });
  if (targetWs) send(targetWs, { t: 'chat', sys: true, kind: 'error', text: `Вас атаковал игрок ${c.rec.nick}` });
}
function respawnPlayer(c, cause) {
  c.rec.health = MAX_HEALTH; c.rec.food = 20; pushState(c.key);
  const reason = cause ? ` (${cause})` : '';
  sysChat(`${c.rec.nick} погиб(ла)${reason} и появился(ась) на точке возрождения`, 'info');
  const pos = spawnPoint('overworld');
  c.fallFrom = pos.y;
  if (c.dim !== 'overworld') setPlayerDim(c, 'overworld', pos, true);
  else {
    c.pos.x = pos.x; c.pos.y = pos.y; c.pos.z = pos.z;
    savePos(c);
    const [ws] = findClient(c);
    if (ws) send(ws, { t: 'teleport', pos, health: c.rec.health });
  }
  const [ws] = findClient(c);
  if (ws) { pushHealth(c); pushInv(ws, c.rec); }
  scheduleSave();
}
function tickSurvival(c) {
  if (!c || c.rec.creative) { c.fallFrom = c.pos.y; return; }
  if (c.pos.fly || vehicleOf(c)) { c.fallFrom = c.pos.y; return; }
  const w = W(c.dim);
  const bx = Math.floor(c.pos.x), bz = Math.floor(c.pos.z);
  const by = Math.floor(c.pos.y - 0.01);
  const solid = BLOCKS[w.getBlock(bx, by, bz)]?.solid;
  if (c.pos.y < -2) { hurt(c, 40, 'пустота'); return; }
  if (c.fallFrom == null) c.fallFrom = c.pos.y;
  if (c.noFall) { c.fallFrom = c.pos.y; if (solid) c.noFall = false; return; } // мягкая посадка после чита
  if (solid) {
    const dist = c.fallFrom - c.pos.y;
    c.fallFrom = c.pos.y;
    if (dist > 3) hurt(c, Math.floor(dist - 3), 'падение');
  } else if (c.pos.y > c.fallFrom) c.fallFrom = c.pos.y;
  const inLava = w.getBlock(bx, Math.floor(c.pos.y + 0.2), bz) === B.LAVA || w.getBlock(bx, Math.floor(c.pos.y + 1.1), bz) === B.LAVA;
  if (inLava) {
    if (!c.lavaAt) c.lavaAt = Date.now();
    if (Date.now() - c.lavaAt >= 1000) { c.lavaAt = Date.now(); hurt(c, 4, 'лава'); }
  } else c.lavaAt = 0;
}

function savePos(c) {
  const p = { x: c.pos.x, y: c.pos.y, z: c.pos.z };
  c.rec.pos = p;
  c.rec.posByDim = c.rec.posByDim || {};
  c.rec.posByDim[c.dim] = p;
  c.rec.dim = c.dim;
}

function dimPayload(c) {
  const w = W(c.dim);
  return { t: 'dimension', dim: c.dim, seed: w.data.seed, pos: c.pos, spawn: spawnPoint(c.dim), players: othersIn(c.dim, c) };
}

function setPlayerDim(c, dim, pos, silent) {
  if (!isDim(dim)) return { ok: false, error: 'Неизвестное измерение' };
  const ws = [...clients].find(([, x]) => x === c)?.[0];
  const old = c.dim;
  if (old && old !== dim) {
    savePos(c);
    broadcast({ t: 'pleave', id: c.id }, ws, old);
  }
  c.dim = dim;
  c.rec.dim = dim;
  const prev = c.rec.posByDim && c.rec.posByDim[dim];
  const p = pos || (prev && prev.y > 0 ? prev : spawnPoint(dim, dim === 'overworld' ? 2 : 0));
  c.pos = { x: p.x, y: p.y, z: p.z, ry: c.pos?.ry || 0, rx: c.pos?.rx || 0 };
  savePos(c);
  scheduleSave();
  if (ws) send(ws, dimPayload(c));
  if (old !== dim) {
    broadcast({ t: 'pjoin', id: c.id, nick: c.rec.nick, pos: c.pos, admin: c.rec.admin, owner: !!c.rec.owner, creative: c.rec.creative, dim, armor: armorIds(c.rec) }, ws, dim);
    if (!silent) sysChat(`${c.rec.nick} отправился(ась) в измерение «${DIMS[dim].name}»`, 'info');
    pushAdminLists();
  }
  return { ok: true };
}

// Построить рамку портала 4×5 (внутренность 2×3) в плоскости X у точки
function buildPortalAt(w, x, z) {
  x = Math.max(4, Math.min(WORLD_SIZE - 6, Math.floor(x)));
  z = Math.max(4, Math.min(WORLD_SIZE - 6, Math.floor(z)));
  let y = HEIGHT - 3;
  while (y > 2 && !BLOCKS[w.getBlock(x, y, z)]?.solid) y--;
  if (w.getBlock(x, y, z) === B.LAVA) { // платформа над лавой
    y += 1;
    for (let dx = -2; dx <= 3; dx++) for (let dz = -2; dz <= 2; dz++) w.setBlock(x + dx, y, z + dz, B.OBSIDIAN);
  }
  const y0 = y + 1;
  // рамка в плоскости XY (ось x), внутренность x0..x0+1, y0..y0+2
  const x0 = x, z0 = z;
  const changed = [];
  const put = (bx, by, bz, id) => { w.setBlock(bx, by, bz, id); changed.push({ x: bx, y: by, z: bz, id }); };
  for (let i = -1; i <= 2; i++) for (let j = -1; j <= 3; j++) {
    const edge = i === -1 || i === 2 || j === -1 || j === 3;
    if (edge) put(x0 + i, y0 + j, z0, B.OBSIDIAN);
    else put(x0 + i, y0 + j, z0, B.PORTAL);
  }
  // площадка перед порталом
  for (let dx = -1; dx <= 2; dx++) for (let dz = 1; dz <= 2; dz++) {
    if (!BLOCKS[w.getBlock(x0 + dx, y0 - 1, z0 + dz)]?.solid) put(x0 + dx, y0 - 1, z0 + dz, B.OBSIDIAN);
    put(x0 + dx, y0, z0 + dz, B.AIR);
    put(x0 + dx, y0 + 1, z0 + dz, B.AIR);
  }
  return { changes: changed, pos: { x: x0 + 1, y: y0, z: z0 + 1.5 } };
}

function lightFrame(w, frame, dim) {
  const cells = portalCells(frame);
  const changes = [];
  for (const [x, y, z] of cells) { w.setBlock(x, y, z, B.PORTAL); changes.push({ x, y, z, id: B.PORTAL }); }
  broadcast({ t: 'blocks', dim, list: changes }, null, dim);
  return cells;
}

function extinguishBroken(w, dim, x, y, z) {
  const changed = [];
  for (let dx = -4; dx <= 4; dx++) for (let dy = -5; dy <= 5; dy++) for (let dz = -4; dz <= 4; dz++) {
    const bx = x + dx, by = y + dy, bz = z + dz;
    if (w.getBlock(bx, by, bz) !== B.PORTAL) continue;
    const frame = findPortalFrame((i, j, k) => w.getBlock(i, j, k), bx, by, bz);
    if (!frame) { w.setBlock(bx, by, bz, B.AIR); changed.push({ x: bx, y: by, z: bz, id: B.AIR }); }
  }
  if (changed.length) broadcast({ t: 'blocks', dim, list: changed }, null, dim);
}

function travelThrough(c, fromBlock, at) {
  const dest = fromBlock === B.END_PORTAL
    ? (c.dim === 'end' ? 'overworld' : 'end')
    : (c.dim === 'nether' ? 'overworld' : 'nether');
  if (dest === 'end') return setPlayerDim(c, 'end', spawnPoint('end'));
  if (dest === 'overworld' && fromBlock === B.END_PORTAL) {
    const prev = c.rec.posByDim?.overworld;
    return setPlayerDim(c, 'overworld', prev && prev.y > 0 ? prev : spawnPoint('overworld'));
  }
  // Ад ↔ обычный мир, те же XZ
  const w = W(dest);
  const x = Math.max(4, Math.min(WORLD_SIZE - 5, Math.floor(at?.x ?? c.pos.x)));
  const z = Math.max(4, Math.min(WORLD_SIZE - 5, Math.floor(at?.z ?? c.pos.z)));
  // ищем уже существующий портал рядом
  let found = null;
  for (let r = 0; r < 16 && !found; r++) for (let dx = -r; dx <= r && !found; dx++) for (let dz = -r; dz <= r && !found; dz++) {
    for (let y = 3; y < HEIGHT - 3; y++) if (w.getBlock(x + dx, y, z + dz) === B.PORTAL) { found = { x: x + dx + 0.5, y, z: z + dz + 1.5 }; break; }
  }
  if (!found) {
    const built = buildPortalAt(w, x, z);
    broadcast({ t: 'blocks', dim: dest, list: built.changes }, null, dest);
    found = built.pos;
  }
  return setPlayerDim(c, dest, found);
}

// Выполнение админ-команды
function adminAction(actorKey, action, targetName, value) {
  const actor = players[actorKey];
  if (!actor || !actor.admin) return { ok: false, error: 'У вас нет прав администратора' };
  const tKey = String(targetName || '').toLowerCase();
  const target = players[tKey];
  if (!target) return { ok: false, error: 'Игрок не найден: ' + targetName };
  if (actor.until?.admin && action === 'admin') return { ok: false, error: 'Временный админ не может раздавать права' };
  if (target.until) delete target.until[action];
  let text;
  switch (action) {
    case 'coins': {
      const amt = Math.trunc(Number(String(value).replace(/[.\s_]/g, ''))); // можно писать с точками: 100.000.000
      if (!Number.isFinite(amt) || amt === 0) return { ok: false, error: 'Неверная сумма' };
      const before = target.coins;
      target.coins = Math.max(0, target.coins + amt); // на счёте лимита нет
      const diff = target.coins - before;
      text = diff >= 0 ? `${actor.nick} выдал(а) ${diff} монет игроку ${target.nick}` : `${actor.nick} забрал(а) ${-diff} монет у игрока ${target.nick}`;
      break;
    }
    case 'creative':
      target.creative = !!value;
      text = `${actor.nick} ${target.creative ? 'включил(а)' : 'выключил(а)'} креатив для ${target.nick}`;
      break;
    case 'flight':
      target.flight = !!value;
      text = `${actor.nick} ${target.flight ? 'включил(а)' : 'выключил(а)'} полёт для ${target.nick}`;
      break;
    case 'admin': {
      const v = !!value;
      if (!v && target.owner) return { ok: false, error: 'Нельзя снять права администратора с владельца сервера' };
      target.admin = v;
      text = v ? `${actor.nick} выдал(а) права администратора игроку ${target.nick}` : `${actor.nick} снял(а) права администратора с игрока ${target.nick}`;
      break;
    }
    case 'give': {
      const want = value && typeof value === 'object' ? value : { id: value, n: 1 };
      let id = parseItem(want.id);
      if (!Number.isInteger(id)) id = SHOP[String(want.id).toLowerCase()]?.[0] ?? NaN; // названия как в /buy
      if (!Number.isInteger(id) || (!ITEMS[id] && !BLOCKS[id]) || id === B.AIR) return { ok: false, error: 'Неизвестный предмет' };
      let n = Math.trunc(Number(want.n ?? 1)) || 1;
      if (want.stacks) n = Math.trunc(Number(want.stacks)) * maxStack(id);
      n = Math.max(1, Math.min(n, 36 * maxStack(id))); // больше, чем влезает в инвентарь, не бывает
      ensureInv(target);
      const given = addToInv(target.inventory, id, n); // сколько поместилось
      if (given <= 0) return { ok: false, error: 'У игрока нет места в инвентаре' };
      text = `${actor.nick} выдал(а) «${itemName(id)}»${given > 1 ? ' × ' + given : ''} игроку ${target.nick}`;
      const f = findOnline(tKey);
      if (f) pushInv(f[0], target);
      break;
    }
    case 'heal': {
      target.health = MAX_HEALTH;
      text = `${actor.nick} восстановил(а) здоровье игрока ${target.nick}`;
      const f = findOnline(tKey);
      if (f) { f[1].fallFrom = f[1].pos.y; pushHealth(f[1]); send(f[0], { t: 'health', health: target.health, armor: armorPoints(target.inventory) }); }
      break;
    }
    case 'dim': {
      const dim = String(value || '').toLowerCase();
      const map = { overworld: 'overworld', world: 'overworld', мир: 'overworld', nether: 'nether', ад: 'nether', hell: 'nether', end: 'end', энд: 'end' };
      const d = map[dim];
      if (!d) return { ok: false, error: 'Измерение: overworld / nether / end (мир, ад, энд)' };
      const f = findOnline(tKey);
      if (!f) return { ok: false, error: 'Игрок не в сети' };
      setPlayerDim(f[1], d);
      text = `${actor.nick} телепортировал(а) ${target.nick} в измерение «${DIMS[d].name}»`;
      break;
    }
    default: return { ok: false, error: 'Неизвестная команда' };
  }
  scheduleSave();
  if (action !== 'dim') pushState(tKey);
  sysChat(text, 'admin');
  pushAdminLists();
  const f = findOnline(tKey);
  if (f && action === 'admin' && !target.admin) send(f[0], { t: 'adminList', players: [] });
  return { ok: true, text };
}

// Владелец всегда только один: тот, кто последним ввёл пароль владельца
function makeOwner(rec) {
  for (const p of Object.values(players)) if (p !== rec && p.owner) { p.owner = false; p.admin = false; }
  rec.owner = true; rec.admin = true;
}

const PROMO_FILE = path.join(DATA_DIR, 'promos.json');
const promos = readJSON(PROMO_FILE, {});

function parseReward(v) {
  const s = String(v).trim().toLowerCase().replace(/ё/g, 'е');
  let m;
  if ((m = s.match(/^(\d+)( монет[а-я]*)?$/))) return +m[1] > 0 && +m[1] <= 1e9 ? { coins: +m[1] } : null;
  if ((m = s.match(/^(админ[а-я]*|креатив|полет)( на)?( (\d{1,5}))?( мин[а-я]*)?$/)))
    return { right: m[1].startsWith('админ') ? 'admin' : m[1] === 'креатив' ? 'creative' : 'flight', min: +m[4] || 30 };
  m = s.match(/^(.+?)( (\d{1,3}))?$/);
  if (!m) return null;
  let id = parseItem(m[1]);
  if (!Number.isInteger(id)) id = GIVEABLE.find((i) => itemName(i).toLowerCase().replace(/ё/g, 'е') === m[1]);
  return GIVEABLE.includes(id) ? { id, n: +m[3] || 1 } : null;
}
// временные награды из промокодов заканчиваются сами
setInterval(() => {
  for (const [key, p] of Object.entries(players)) for (const [right, end] of Object.entries(p.until || {})) {
    if (Date.now() < end) continue;
    delete p.until[right];
    if (!p.owner) p[right] = false;
    scheduleSave(); pushState(key);
  }
}, 5000);

function ownerCommand(ws, c, cmd, parts, reply) {
  const nick = String(parts[1] || '').toLowerCase();
  if (cmd === 'promo') {
    const sub = nick;
    if (['create', 'delete', 'list'].includes(sub)) {
      if (!c.rec.owner) return reply('Только для владельца', 'error');
      if (sub === 'list') return reply('Промокоды: ' + (Object.keys(promos).join(', ') || 'нет'));
      const code = String(parts[2] || '').toUpperCase();
      if (!/^[A-ZА-ЯЁ0-9]{3,20}$/.test(code)) return reply('Код: 3–20 букв или цифр', 'error');
      if (sub === 'delete') delete promos[code];
      else {
        const reward = parts.slice(3).join(' ');
        if (!parseReward(reward)) return reply('Награда: «100 монет», «админ 30 минут», «креатив 10 минут», «полет 10 минут» или «алмаз 5»', 'error');
        promos[code] = reward;
      }
      writeJSONAtomic(PROMO_FILE, promos);
      return reply(`Готово: ${code}`);
    }
    const code = sub.toUpperCase();
    if (!Object.hasOwn(promos, code)) return reply('Такого промокода нет', 'error');
    c.rec.promos ||= [];
    if (c.rec.promos.includes(code)) return reply('Вы уже использовали этот код', 'error');
    c.rec.promos.push(code);
    const r = parseReward(promos[code]);
    if (!r) return reply('Промокод настроен неверно', 'error');
    if (r.coins) c.rec.coins += r.coins;
    else if (r.id != null) addInv(c.rec, r.id, r.n);
    else if (!c.rec[r.right] || c.rec.until?.[r.right]) { // постоянные права не укорачиваем
      c.rec[r.right] = true;
      (c.rec.until ||= {})[r.right] = Date.now() + r.min * 60000;
    }
    scheduleSave(); pushInv(ws, c.rec); pushState(c.key);
    return reply(`Получено: ${promos[code]}`);
  }
  if (!c.rec.owner) return reply('Только для владельца', 'error');
  const found = findOnline(nick);
  if (!found) return reply('Игрок не в сети', 'error');
  const [tws, t] = found;
  if (cmd === 'kill') respawnPlayer(t, 'команда владельца');
  else {
    t.rec.inventory = migrateInv({});
    t.rec.cursor = null;
    pushInv(tws, t.rec); broadcastArmor(t); scheduleSave();
    reply(`Инвентарь игрока ${t.rec.nick} очищен`);
  }
}

const animals = [];
let nextMob = 1;
const free = (w, x, y, z) => !BLOCKS[w.getBlock(x, y, z)].solid;
setInterval(() => {
  const dims = new Set([...clients.values()].map((c) => c.dim));
  for (const a of animals) {
    if (!dims.has(a.dim)) continue;
    const w = W(a.dim);
    if (free(w, Math.floor(a.x), Math.floor(a.y - 0.1), Math.floor(a.z))) { a.y = Math.max(1, a.y - 0.5); continue; }
    if (Math.random() < 0.05) { a.walk = Math.random() < 0.5 ? 0 : 1; a.ry = Math.random() * 6.28; }
    if (!a.walk) continue;
    const nx = a.x - Math.sin(a.ry) * 0.2, nz = a.z - Math.cos(a.ry) * 0.2, bx = Math.floor(nx), bz = Math.floor(nz), by = Math.floor(a.y);
    if (free(w, bx, by, bz)) { a.x = nx; a.z = nz; }
    else if (free(w, bx, by + 1, bz)) { a.x = nx; a.z = nz; a.y = by + 1; }
    else a.ry += 2;
  }
  for (const dim of dims) broadcast({ t: 'mobs', dim, list: animals.filter((a) => a.dim === dim).map((a) => [a.id, a.type, a.x, a.y, a.z, a.ry]) }, null, dim);
}, 200);

setInterval(() => {
  const near = [...clients.values()].filter((c) => c.dim === 'overworld');
  // убираем далёких диких зверей, чтобы рядом с игроками появлялись новые
  for (let i = animals.length - 1; i >= 0; i--) {
    const a = animals[i];
    if (a.wild && !near.some((c) => Math.hypot(c.pos.x - a.x, c.pos.z - a.z) < 60)) animals.splice(i, 1);
  }
  if (!near.length || animals.filter((a) => a.wild).length >= 14) return;
  const w = W('overworld'), c = near[Math.floor(Math.random() * near.length)], angle = Math.random() * 6.28, r = 16 + Math.random() * 30;
  const x = Math.floor(c.pos.x + Math.cos(angle) * r), z = Math.floor(c.pos.z + Math.sin(angle) * r);
  if (!worldContains('overworld', x, z)) return;
  let y = 60;
  while (y > 1 && free(w, x, y - 1, z)) y--;
  const ground = w.getBlock(x, y - 1, z);
  if (inBox(SPAWN, x, y, z) || ![B.GRASS, B.SAND, B.DIRT].includes(ground)) return;
  animals.push({ id: nextMob++, type: Math.floor(Math.random() * 11), dim: 'overworld', x: x + 0.5, y, z: z + 0.5, ry: 0, hp: 20, walk: 0, wild: true });
}, 3000);

// взрыв 9×9×9: бедрок и жидкости остаются
function explode(w, c, p) {
  const bx = Math.floor(p.x), by = Math.floor(p.y), bz = Math.floor(p.z);
  for (let x = bx - 4; x <= bx + 4; x++) for (let y = Math.max(1, by - 4); y <= Math.min(HEIGHT - 1, by + 4); y++) for (let z = bz - 4; z <= bz + 4; z++) {
    if (!worldContains(c.dim, x, z)) continue;
    const id = w.getBlock(x, y, z), d = BLOCKS[id];
    if (id === B.AIR || d?.unbreakable || d?.liquid || (c.dim === 'overworld' && inBox(SPAWN, x, y, z)) || protectedFrom(c.key, c.dim, x, y, z)) continue;
    w.setBlock(x, y, z, B.AIR);
    broadcast({ t: 'block', dim: c.dim, x, y, z, id: B.AIR }, null, c.dim);
  }
  const near = (q) => Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) < 6;
  if (c.dim === 'overworld') zombies = zombies.filter((q) => q.boss || !near(q));
  for (const t of clients.values()) if (t !== c && t.dim === c.dim && t.rec.health > 0 && !safeAt(t) && near(t.pos)) hurt(t, 100, `от взрыва игрока ${c.rec.nick}`);
  for (let i = animals.length - 1; i >= 0; i--) if (animals[i].dim === c.dim && near(animals[i])) animals.splice(i, 1);
}
// оружие: [патроны, размер магазина, перезарядка мс]
const AMMO = { [I.PISTOL]: [I.BULLET, 12, 1500], 223: [226, 5, 2000], 224: [227, 30, 2000], 225: [228, 1, 1500] };
const SHOP = { dust: [63, 16, 30], spark_block: [65, 1, 40], button: [66, 1, 10], lever: [68, 1, 10], observer: [70, 1, 60], signal_lamp: [78, 1, 40], lock: [317, 1, 50], doorkey: [284, 1, 20], door: [B.DOOR, 1, 40], system_unit: [B.SYSTEM_UNIT, 1, 250], egg_chicken: [309, 1, 20], egg_penguin: [310, 1, 20], egg_deer: [311, 1, 20], egg_hare: [312, 1, 20], egg_fox: [313, 1, 20], egg_bear: [314, 1, 20], egg_turtle: [315, 1, 20], egg_squirrel: [316, 1, 20], chips: [304, 1, 25], chips_onion: [305, 1, 25], chips_paprika: [306, 1, 25], chips_cheese: [307, 1, 25], chips_crab: [308, 1, 25], cola: [301, 1, 30], orange_soda: [302, 1, 30], snow_soda: [303, 1, 30], dumplings: [289, 1, 60], pancakes: [290, 1, 45], olivier: [291, 1, 70], mandarin: [292, 3, 20], gingerbread: [293, 3, 30], borsch: [294, 1, 70], tea: [295, 1, 15], cocoa: [296, 1, 30], compote: [297, 1, 20], lemonade: [298, 1, 25], milk: [299, 1, 20], juice: [300, 1, 25], dinner_table: [61, 1, 80], apple: [250, 5, 15], burger: [251, 3, 45], pizza: [252, 3, 60], cake: [253, 1, 50], carrot: [254, 8, 16], soup: [255, 2, 30], melon: [256, 6, 24], icecream: [257, 3, 30], shield: [246, 1, 300], totem: [247, 1, 1000], katana: [248, 1, 600], orbital: [249, 1, 2000], enchant_table: [44, 1, 400], sharpness: [240, 1, 500], power: [241, 1, 500], protection: [242, 1, 500], efficiency: [243, 1, 500], flame: [244, 1, 500], regen: [245, 1, 500], phone: [234, 1, 150], phone_white: [235, 1, 300], phone_red: [236, 1, 500], tablet: [237, 1, 400], bread: [231, 5, 20], meat: [232, 5, 40], car: [233, 1, 600], moto: [238, 1, 400], snowmobile: [239, 1, 500], boat: [258, 1, 300], helicopter: [259, 1, 3000], chair: [41, 1, 20], pouf: [42, 1, 20], wardrobe: [43, 1, 50], chest: [B.CHEST, 1, 30], flint: [I.FLINT_STEEL, 1, 30], armor: [229, 1, 400], tv: [38, 1, 200], computer: [39, 1, 300], ammo_rifle: [226, 10, 15], ammo_ak: [227, 60, 20], rocket: [228, 3, 50], ak47: [224, 1, 300], bazooka: [225, 1, 500], bullet: [I.BULLET, 16, 10], rifle: [223, 1, 200], pistol: [I.PISTOL, 1, 100], pig: [I.EGG_PIG, 1, 20], cow: [I.EGG_COW, 1, 20], sheep: [I.EGG_SHEEP, 1, 20] };
// аукцион: лоты лежат у продавца (players[key].lots) и сохраняются вместе с ним
function sendAuction(ws, c) {
  const lots = [];
  for (const [key, p] of Object.entries(players)) for (const l of p.lots || []) lots.push({ uid: l.uid, seller: p.nick, id: l.stack.id, n: l.stack.n, price: l.price, mine: key === c.key });
  send(ws, { t: 'ayk', lots, coins: c.rec.coins });
}
function auction(ws, c, parts, reply) {
  const act = parts[1], num = Number(parts[2]), inv = c.rec.inventory;
  const free = () => [...inv.hotbar, ...inv.slots].some((s) => !s);
  if (act === 'sell') {
    const sel = c.rec.sel | 0, item = inv.hotbar[sel];
    if (c.rec.creative) return reply('В креативе продавать нельзя', 'error');
    if (!item) return reply('Возьмите предмет в руку', 'error');
    if (!Number.isInteger(num) || num < 1 || num > 1000000) return reply('Цена: от 1 до 1000000', 'error');
    if ((c.rec.lots || []).length >= 5) return reply('Не больше 5 лотов', 'error');
    (c.rec.lots || (c.rec.lots = [])).push({ uid: Date.now(), stack: item, price: num });
    inv.hotbar[sel] = null;
  } else if (act === 'buy' || act === 'cancel') {
    const [key, p] = Object.entries(players).find(([, q]) => (q.lots || []).some((l) => l.uid === num)) || [];
    if (!p) return reply('Лот уже продан или снят', 'error');
    const lot = p.lots.find((l) => l.uid === num);
    if ((act === 'cancel') !== (key === c.key)) return reply('Нельзя', 'error');
    if (!free()) return reply('Инвентарь полон', 'error');
    if (act === 'buy') {
      if (c.rec.coins < lot.price) return reply('Не хватает монет', 'error');
      c.rec.coins -= lot.price; p.coins += lot.price; pushState(key);
    }
    inv.hotbar.includes(null) ? (inv.hotbar[inv.hotbar.indexOf(null)] = lot.stack) : (inv.slots[inv.slots.findIndex((s) => !s)] = lot.stack);
    p.lots.splice(p.lots.indexOf(lot), 1);
  }
  if (act) { pushInv(ws, c.rec); pushState(c.key); scheduleSave(); }
  sendAuction(ws, c);
}
function buy(c, name, reply, ws) {
  if (!name) return send(ws, { t: 'shop', items: Object.entries(SHOP).map(([k, [id, n, price]]) => ({ k, id, n, price })) });
  if (!Object.hasOwn(SHOP, name)) return reply('Магазин: ' + Object.entries(SHOP).map(([k, v]) => `/buy ${k} — ${v[2]} монет`).join(', '));
  const [id, n, price] = SHOP[name];
  if (!c.rec.owner && c.rec.coins < price) return reply('Не хватает монет', 'error');
  if (!c.rec.owner) c.rec.coins -= price;
  addInv(c.rec, id, n); scheduleSave(); pushState(c.key);
  reply('Куплено: ' + itemName(id));
}

// дома: [название, цена за день, ширина, высота]
const HOMES = { hut: ['Хижина', 100, 5, 4], house: ['Дом', 250, 7, 5], villa: ['Особняк', 600, 9, 6] };
const inBox = (h, x, y, z) => x >= h.x && x < h.x + h.s && z >= h.z && z < h.z + h.s && y >= h.y && y < h.y + h.h;
// чужой действующий дом защищает блоки от всех, кроме покупателя
// приваты: хранятся в claims.json
let claims = null;
const claimList = () => claims || (claims = readJSON(path.join(path.dirname(PLAYERS_FILE), 'claims.json'), []) || []);
const saveClaims = () => { try { fs.writeFileSync(path.join(path.dirname(PLAYERS_FILE), 'claims.json'), JSON.stringify(claimList())); } catch {} };
const claimAt = (dim, x, z) => claimList().find((q) => q.dim === dim && x >= q.x1 && x <= q.x2 && z >= q.z1 && z <= q.z2);
const safeAt = (t) => !!claimAt(t.dim, Math.floor(t.pos.x), Math.floor(t.pos.z))?.nopvp;
const claimBlocks = (key, dim, x, z) => { const q = claimAt(dim, x, z); return !!q && q.owner !== key && !q.members.includes(key); };
const protectedFrom = (key, dim, x, y, z) => claimBlocks(key, dim, x, z) || dim === 'overworld' && ((inBox(SPAWN, x, y, z) && !players[key]?.admin) ||
  Object.entries(players).some(([k, p]) => k !== key && (p.houses || []).some((h) => h.end > Date.now() && inBox(h, x, y, z))));
function house(ws, c, parts, reply) {
  const type = parts[1], days = Number(parts[2]);
  const free = c.rec.admin || c.rec.owner;
  if (!type) return send(ws, { t: 'homes', free, items: Object.entries(HOMES).map(([k, v]) => ({ k, name: v[0], price: v[1] })) });
  if (!Object.hasOwn(HOMES, type) || !Number.isInteger(days) || days < 1 || days > 30) return reply('Укажите срок от 1 до 30 дней', 'error');
  if (c.dim !== 'overworld') return reply('Дом можно поставить только в обычном мире', 'error');
  const [name, price, s, h] = HOMES[type], cost = free ? 0 : price * days, w = W(c.dim);
  if (c.rec.coins < cost) return reply('Не хватает монет: нужно ' + cost, 'error');
  c.rec.houses = (c.rec.houses || []).filter((o) => o.end > Date.now());
  if (c.rec.houses.length >= 2) return reply('Не больше 2 домов', 'error');
  const off = s / 2 + 3;
  const box = {
    x: Math.floor(c.pos.x - Math.sin(c.pos.ry) * off - s / 2), y: Math.floor(c.pos.y) - 1,
    z: Math.floor(c.pos.z - Math.cos(c.pos.ry) * off - s / 2), s, h, end: Date.now() + days * 86400000,
  };
  const overlap = Object.values(players).some((p) => (p.houses || []).some((o) => o.end > Date.now() &&
    box.x < o.x + o.s && o.x < box.x + s && box.z < o.z + o.s && o.z < box.z + s));
  const onSpawn = box.x < SPAWN.x + SPAWN.s && SPAWN.x < box.x + s && box.z < SPAWN.z + SPAWN.s && SPAWN.z < box.z + s;
  if (overlap || onSpawn || box.y < 1 || box.y + h >= HEIGHT || !worldContains(c.dim, box.x, box.z) || !worldContains(c.dim, box.x + s - 1, box.z + s - 1))
    return reply('Здесь строить нельзя, отойдите в другое место', 'error');
  const mid = s >> 1;
  for (let dx = 0; dx < s; dx++) for (let dy = 0; dy < h; dy++) for (let dz = 0; dz < s; dz++) {
    const wx = dx === 0 || dx === s - 1, wz = dz === 0 || dz === s - 1;
    let id = dy === 0 || dy === h - 1 ? B.PLANKS : wx && wz ? B.LOG : wx || wz ? (dy === 2 && (dx === mid || dz === mid) ? B.GLASS : B.PLANKS) : B.AIR;
    if (dz === 0 && dx === mid && (dy === 1 || dy === 2)) id = B.AIR; // двери с двух сторон
    if (dz === s - 1 && dx === mid && (dy === 1 || dy === 2)) id = B.AIR;
    if (dy === 1 && dx === 1 && dz === 1) id = B.BED_HEAD;
    if (dy === 1 && dx === 1 && dz === 2) id = B.BED_FOOT;
    if (dy === 1 && dx === s - 2 && dz === 1) id = B.CHEST;
    if (dy === 1 && dx === s - 2 && dz === s - 2) id = B.FURNACE;
    w.setBlock(box.x + dx, box.y + dy, box.z + dz, id);
    broadcast({ t: 'block', dim: c.dim, x: box.x + dx, y: box.y + dy, z: box.z + dz, id }, null, c.dim);
  }
  c.rec.coins -= cost; c.rec.houses.push(box); scheduleSave(); pushState(c.key);
  reply(`${name} ваш на ${days} дн. за ${cost} монет`);
}
// печка: каждая переплавка тратит 1 уголь
const SMELT = [[B.IRON_ORE, I.IRON_INGOT], [B.GOLD_ORE, I.GOLD_INGOT], [B.SAND, B.GLASS], [B.COBBLE, B.STONE], [B.LOG, I.COAL]];
function furnace(ws, c, parts, reply) {
  const w = W(c.dim), px = Math.floor(c.pos.x), py = Math.floor(c.pos.y), pz = Math.floor(c.pos.z);
  let near = false;
  for (let x = -6; x <= 6; x++) for (let y = -4; y <= 5; y++) for (let z = -6; z <= 6; z++) if (w.getBlock(px + x, py + y, pz + z) === B.FURNACE) near = true;
  if (!near) return reply('Подойдите к печке', 'error');
  const r = SMELT[parts[1] === undefined ? -1 : Number(parts[1])], inv = c.rec.inventory;
  if (r) {
    const [from, to] = r;
    if (countOf(inv, from) < 1 || countOf(inv, I.COAL) < 1) return reply(`Нужно: ${itemName(from)} и уголь`, 'error');
    if (![...inv.hotbar, ...inv.slots].some((s) => !s || (s.id === to && s.n < maxStack(to)))) return reply('Инвентарь полон', 'error');
    takeFromInv(inv, from, 1); takeFromInv(inv, I.COAL, 1); addInv(c.rec, to, 1);
    pushInv(ws, c.rec); scheduleSave();
  }
  send(ws, { t: 'furnace', coal: countOf(inv, I.COAL), rows: SMELT.map(([from, to], i) => ({ i, from, to, have: countOf(inv, from) })) });
}

// приставка: стена 8×5 и общий пинг-понг
const screensFile = path.join(path.dirname(PLAYERS_FILE), 'screens.json'); // экраны переживают перезапуск
const screens = (readJSON(screensFile, []) || []).filter((s) => s.w !== 4).map((s) => ({ ...s, pl: [null, null], dir: [0, 0] })); // экраны 4×2 убраны
const saveScreens = () => { try { fs.writeFileSync(screensFile, JSON.stringify(screens)); } catch {} };
function bigtv(ws, c, reply, W0 = 8, H0 = 5, price = 500) {
  const cost = c.rec.admin || c.rec.owner ? 0 : price, w = W(c.dim);
  if (c.rec.coins < cost) return reply('Нужно 500 монет', 'error');
  if (screens.filter((s) => s.id !== 1).length >= 4) return reply('Уже стоит 4 экрана', 'error');
  const sx = Math.sin(c.pos.ry), cs = Math.cos(c.pos.ry), alongX = Math.abs(sx) > Math.abs(cs);
  const n = alongX ? [Math.sign(sx), 0] : [0, Math.sign(cs)]; // нормаль к игроку
  const fx = Math.floor(c.pos.x - n[0] * 6), fz = Math.floor(c.pos.z - n[1] * 6), y0 = Math.floor(c.pos.y);
  const cells = [];
  for (let i = -W0 / 2; i < W0 / 2; i++) for (let j = 0; j < H0; j++) cells.push([alongX ? fx : fx + i, y0 + j, alongX ? fz + i : fz]);
  if (cells.some(([x, y, z]) => y >= HEIGHT || !worldContains(c.dim, x, z) || w.getBlock(x, y, z) !== B.AIR || protectedFrom(c.key, c.dim, x, y, z)))
    return reply(`Нужно свободное место ${W0}×${H0} перед вами`, 'error');
  for (const [x, y, z] of cells) { w.setBlock(x, y, z, 38); broadcast({ t: 'block', dim: c.dim, x, y, z, id: 38 }, null, c.dim); }
  screens.push({
    id: Date.now(), dim: c.dim, cells, w: W0, h: H0, off: W0 === 4, pads: 0, rot: Math.atan2(n[0], n[1]),
    pos: [(alongX ? fx + 0.5 : fx) + n[0] * 0.52, y0 + H0 / 2, (alongX ? fz : fz + 0.5) + n[1] * 0.52],
    pl: [null, null], dir: [0, 0], p: [0.5, 0.5], ball: [0.5, 0.5, 0.03, 0.02], score: [0, 0],
  });
  c.rec.coins -= cost; scheduleSave(); saveScreens(); pushState(c.key);
  reply('Экран поставлен. Напишите /play, чтобы взять пульт');
}
function pad(ws, c, parts, reply) {
  if (parts[1] === 'open' || !parts[1]) {
    const [x, y, z] = parts.slice(2).map(Number);
    const far = (q) => Math.hypot(q.pos[0] - c.pos.x, q.pos[2] - c.pos.z);
    const s = parts[1] ? screens.find((q) => q.dim === c.dim && q.cells.some((a) => a[0] === x && a[1] === y && a[2] === z))
      : screens.filter((q) => q.dim === c.dim && far(q) < 25).sort((a, b) => far(a) - far(b))[0];
    if (!s) return parts[1] ? send(ws, { t: 'device', kind: 'Телевизор' }) : reply('Рядом нет большого экрана. Поставьте его: /bigtv', 'error');
    const online = (id) => [...clients.values()].some((o) => o.id === id);
    let i = s.pl.indexOf(c.id);
    if (i < 0) i = s.pl.findIndex((id) => id === null || !online(id));
    if (i < 0) return reply('Оба джойстика заняты, можно смотреть');
    if (!s.pl.some((id) => id !== null)) s.score = [0, 0];
    s.pl[i] = c.id;
    return send(ws, { t: 'pad', id: s.id, side: i });
  }
  if (parts[1] === 'yt') {
    const v = parts[2] || '';
    const s = screens.filter((q) => q.dim === c.dim && Math.hypot(q.pos[0] - c.pos.x, q.pos[2] - c.pos.z) < 25).pop();
    if (!s) return reply('Подойдите к большому экрану', 'error');
    if (v !== 'stop' && !/^(y:[\w-]{11}|r:[0-9a-f]{32}|v:-?\d+_\d+)$/.test(v)) return reply('Нужна ссылка на видео YouTube, VK или Rutube', 'error');
    s.video = v === 'stop' ? '' : v; s.since = Date.now(); saveScreens();
    return broadcast({ t: 'screen', id: s.id, pos: s.pos, rot: s.rot, p: s.p, ball: s.ball, score: s.score, game: s.game, obs: s.obs, video: s.video, vt: 0, w: s.w, h: s.h }, null, s.dim);
  }
  const s = screens.find((q) => q.id === Number(parts[1])), i = s ? s.pl.indexOf(c.id) : -1;
  if (i < 0) return;
  if (parts[2] === 'pong' || parts[2] === 'race') { s.game = parts[2]; s.score = [0, 0]; s.p = [0.5, 0.5]; s.obs = [[0.3, 0], [0.7, -0.5]]; return; }
  if (parts[2] === 'leave') { s.pl[i] = null; s.dir[i] = 0; } else s.dir[i] = Math.sign(Number(parts[2]) || 0);
}
let frame = 0;
function tickScreens() {
  frame++;
  for (let k = screens.length - 1; k >= 0; k--) {
    const s = screens[k], w = W(s.dim);
    if (s.cells.some(([x, y, z]) => w.getBlock(x, y, z) !== 38)) { screens.splice(k, 1); continue; }
    s.pl = s.pl.map((id) => [...clients.values()].some((o) => o.id === id) ? id : null);
    const active = s.pl.some((id) => id !== null);
    if (active && s.game === 'race') {
      for (let i = 0; i < 2; i++) {
        const o = s.obs[i];
        const d = s.pl[i] !== null ? s.dir[i] : Math.abs(o[0] - s.p[i]) < 0.25 ? (o[0] < 0.5 ? 1 : -1) * 0.6 : 0;
        s.p[i] = Math.max(0.15, Math.min(0.85, s.p[i] + d * 0.07));
        o[1] += 0.045;
        if (o[1] >= 0.85) { s.score[Math.abs(o[0] - s.p[i]) < 0.22 ? 1 - i : i]++; s.obs[i] = [0.15 + Math.random() * 0.7, 0]; }
      }
    } else if (active) {
      const b = s.ball;
      for (let i = 0; i < 2; i++) { // пустое место играет компьютер
        const d = s.pl[i] !== null ? s.dir[i] : Math.abs(b[1] - s.p[i]) < 0.06 ? 0 : Math.sign(b[1] - s.p[i]) * 0.5;
        s.p[i] = Math.max(0.1, Math.min(0.9, s.p[i] + d * 0.05));
      }
      b[0] += b[2]; b[1] += b[3];
      if (b[1] < 0.02 || b[1] > 0.98) b[3] = (b[1] < 0.5 ? 1 : -1) * Math.abs(b[3]);
      const i = b[0] < 0.05 ? 0 : b[0] > 0.95 ? 1 : -1;
      if (i >= 0) {
        if (Math.abs(b[1] - s.p[i]) < 0.12) { b[2] = (i ? -1 : 1) * Math.abs(b[2]); b[3] = (b[1] - s.p[i]) * 0.3; }
        else { s.score[1 - i]++; s.ball = [0.5, 0.5, i ? -0.03 : 0.03, 0.02]; }
      }
    } else if (frame % 20) continue;
    broadcast({ t: 'screen', id: s.id, pos: s.pos, rot: s.rot, p: s.p, ball: s.ball, score: s.score, active, w: s.w, h: s.h, off: s.off, game: s.game, obs: s.obs, video: s.video, vt: Math.floor((Date.now() - (s.since || 0)) / 1000) }, null, s.dim);
  }
}

// огонь горит несколько секунд и перекидывается на дерево, листву и шерсть
const fires = new Map();
const BURNS = () => [B.PLANKS, B.LOG, B.LEAVES, B.WOOL, B.BOOKSHELF];
function setFire(dim, x, y, z, id) {
  W(dim).setBlock(x, y, z, id);
  broadcast({ t: 'block', dim, x, y, z, id }, null, dim);
}
const canBurn = (dim, x, y, z) => worldContains(dim, x, z) && y > 0 && y < HEIGHT && !protectedFrom('', dim, x, y, z);
function ignite(dim, x, y, z, spread) {
  if (fires.size >= 60 || !canBurn(dim, x, y, z)) return;
  setFire(dim, x, y, z, B.FIRE);
  fires.set(`${dim},${x},${y},${z}`, { dim, x, y, z, spread, end: Date.now() + 4000 + Math.random() * 4000 });
}
function tickFires() {
  for (const [key, f] of fires) {
    const w = W(f.dim);
    if (w.getBlock(f.x, f.y, f.z) !== B.FIRE) { fires.delete(key); continue; }
    for (const c of clients.values()) if (c.dim === f.dim && Math.hypot(c.pos.x - f.x - 0.5, c.pos.y - f.y, c.pos.z - f.z - 0.5) < 0.9) hurt(c, 2, 'сгорел в огне');
    if (Date.now() < f.end) continue;
    fires.delete(key); setFire(f.dim, f.x, f.y, f.z, B.AIR);
    if (f.spread > 0) for (const [dx, dy, dz] of [[0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]]) {
      const x = f.x + dx, y = f.y + dy, z = f.z + dz;
      if (BURNS().includes(w.getBlock(x, y, z))) ignite(f.dim, x, y, z, f.spread - 1);
    }
  }
}

// инвентарь, рюкзак и сундуки: разделить, выбросить, переложить
const chestsFile = path.join(path.dirname(PLAYERS_FILE), 'chests.json');
const chests = readJSON(chestsFile, {}) || {};
function box(ws, c, parts, reply) {
  const [, kind = 'inv', act, num] = parts, inv = c.rec.inventory;
  let store = null;
  if (kind === 'pack') store = c.rec.pack || (c.rec.pack = Array(27).fill(null));
  else if (kind !== 'inv') {
    const [x, y, z] = kind.split(',').map(Number);
    if (![x, y, z].every(Number.isInteger) || ![B.CHEST, B.WARDROBE].includes(W(c.dim).getBlock(x, y, z)) || Math.hypot(x - c.pos.x, y - c.pos.y, z - c.pos.z) > 8) return reply('Подойдите к сундуку', 'error');
    if (protectedFrom(c.key, c.dim, x, y, z)) return reply('Это чужой сундук', 'error');
    store = chests[`${c.dim}:${kind}`] || (chests[`${c.dim}:${kind}`] = Array(27).fill(null));
  }
  const n = inv.hotbar.length, get = (i) => i < n ? inv.hotbar[i] : inv.slots[i - n];
  const set = (i, v) => { if (i < n) inv.hotbar[i] = v; else inv.slots[i - n] = v; };
  const all = () => [...inv.hotbar, ...inv.slots], i = Number(num), free = all().findIndex((s) => !s);
  if (act === 'put' && store) {
    const sel = c.rec.sel | 0, to = store.findIndex((s) => !s);
    if (!inv.hotbar[sel] || to < 0) return reply('Возьмите предмет в руку (или место кончилось)', 'error');
    store[to] = inv.hotbar[sel]; inv.hotbar[sel] = null;
  } else if (act === 'take' && store?.[i]) {
    if (free < 0) return reply('Инвентарь полон', 'error');
    set(free, store[i]); store[i] = null;
  } else if (act === 'drop' && !store && get(i)) set(i, null);
  else if (act === 'split' && !store && get(i)?.n > 1) {
    if (free < 0) return reply('Нет свободной ячейки', 'error');
    const half = Math.floor(get(i).n / 2);
    set(free, { ...get(i), n: half }); set(i, { ...get(i), n: get(i).n - half });
  }
  if (act) { pushInv(ws, c.rec); scheduleSave(); try { fs.writeFileSync(chestsFile, JSON.stringify(chests)); } catch {} }
  const rows = (store || all()).map((s, i) => s && { i, id: s.id, n: s.n }).filter(Boolean);
  send(ws, { t: 'box', kind, rows });
}
function eat(ws, c, reply) {
  const item = c.rec.inventory.hotbar[c.rec.sel | 0];
  const FOOD = { ...NEW_FOOD, 231: 4, 232: 8, 250: 3, 251: 9, 252: 10, 253: 12, 254: 2, 255: 7, 256: 4, 257: 5 };
  if (!item || !FOOD[item.id]) return;
  c.rec.food = Math.min(20, c.rec.food + FOOD[item.id]);
  c.rec.health = Math.min(MAX_HEALTH, c.rec.health + FOOD[item.id]);
  if (!c.rec.creative) takeFromInv(c.rec.inventory, item.id, 1);
  pushInv(ws, c.rec); pushState(c.key); scheduleSave();
}

// админ абьюз: пока идёт, каждые 5 минут все игроки получают награды
let abuseTimer = null;
function giveRewards() {
  for (const [ws, c] of clients) {
    if (!c?.rec) continue;
    const [id, n] = [[I.DIAMOND, 3], [I.GOLD_INGOT, 8], [232, 5], [I.BULLET, 32]][Math.floor(Math.random() * 4)];
    c.rec.coins += 500; addInv(c.rec, id, n); pushInv(ws, c.rec); pushState(c.key);
  }
  sysChat('🎁 Админ абьюз: всем по 500 монет и подарок!', 'info');
  scheduleSave();
}
function abuse(c, parts, reply) {
  if (!c.rec.owner) return reply('Только владелец', 'error');
  const hours = Number(parts[1]), min = hours * 60;
  if (parts[1] !== 'stop' && !(Number.isInteger(hours) && hours >= 1 && hours <= 999)) return reply('Укажите часы от 1 до 999', 'error');
  clearInterval(abuseTimer); abuseTimer = null;
  if (parts[1] === 'stop') return sysChat('Админ абьюз окончен', 'info');
  const end = Date.now() + min * 60000;
  sysChat(`🔥 Админ абьюз на ${hours} ч! Награды каждые 5 минут`, 'info');
  giveRewards();
  let next = Date.now() + 300000;
  abuseTimer = setInterval(() => {
    const now = Date.now();
    if (now >= next && next <= end) { giveRewards(); next += 300000; }
    if (now >= end) { clearInterval(abuseTimer); abuseTimer = null; sysChat('Админ абьюз окончен', 'info'); }
  }, 1000);
}

// зомби выходят ночью в обычном мире
let zombies = [], zid = 1, ztick = 0;
// монстры: 0 зомби, 1 сугробник, 2 многоног, 3 уголёк, 4 валун
const MONSTERS = [
  { by: 'от зомби', hp: 40, speed: 0.4, dmg: 3, coins: 20 },
  { by: 'от сугробника', hp: 60, speed: 0.28, dmg: 4, coins: 30 },
  { by: 'от многонога', hp: 24, speed: 0.65, dmg: 2, coins: 20 },
  { by: 'от уголька', hp: 30, speed: 0.48, dmg: 3, coins: 25 },
  { by: 'от валуна', hp: 120, speed: 0.22, dmg: 6, coins: 50 },
  { by: 'от привидения', hp: 35, speed: 0.34, dmg: 3, coins: 30 },
  { by: 'от колючки', hp: 45, speed: 0.38, dmg: 4, coins: 30 },
];
let dayShift = 0; // сколько секунд «проспали»
const dayTime = () => (Date.now() / 1000 + dayShift) % 1200;
const isNight = () => dayTime() > 600;
// ночь пропускается, когда спит хотя бы половина игроков обычного мира
const sleepers = () => { const all = [...clients.values()].filter((o) => o.dim === 'overworld'); return [all.filter((o) => o.sleeping).length, Math.max(1, Math.ceil(all.length / 2))]; };
function trySleep(ws, c, m) {
  const reply = (text) => send(ws, { t: 'chat', sys: true, kind: 'info', text });
  if (![m.x, m.y, m.z].every(isInt) || !isBed(W(c.dim).getBlock(m.x, m.y, m.z)) || Math.hypot(m.x + 0.5 - c.pos.x, m.z + 0.5 - c.pos.z) > 8) return;
  if (c.dim !== 'overworld') return reply('Здесь поспать не получится');
  if (!isNight()) return reply('Спать можно только ночью');
  c.sleeping = { x: m.x, z: m.z };
  const [n, need] = sleepers();
  sysChat(`🛏 ${c.rec.nick} лёг спать (${n}/${need})`, 'info');
  if (n < need) return;
  setTimeout(() => {
    const [now, min] = sleepers();
    if (now < min || !isNight()) return;
    dayShift += 1200 - dayTime() + 1;
    for (const [w2, o] of clients) if (o.sleeping) { o.sleeping = null; o.rec.health = MAX_HEALTH; pushHealth(o); }
    broadcast({ t: 'time', shift: dayShift });
    sysChat('☀️ Доброе утро!', 'info');
  }, 3000);
}
function tickZombies() {
  const w = W('overworld'), near = [...clients.values()].filter((c) => c.dim === 'overworld' && c.rec.health > 0 && !c.rec.creative);
  if (!isNight()) zombies = zombies.filter((z) => z.boss);
  else if (++ztick % 15 === 0 && near.length && zombies.length < 10) {
    const c = near[Math.floor(Math.random() * near.length)], a = Math.random() * 6.28, x = c.pos.x + Math.cos(a) * 18, z = c.pos.z + Math.sin(a) * 18;
    let y = 60;
    while (y > 1 && !BLOCKS[w.getBlock(Math.floor(x), y - 1, Math.floor(z))]?.solid) y--;
    if (worldContains('overworld', Math.floor(x), Math.floor(z)) && !inBox(SPAWN, Math.floor(x), y, Math.floor(z))) { const kind = Math.floor(Math.random() * MONSTERS.length); zombies.push({ id: zid++, kind, x, y, z, ry: 0, hp: MONSTERS[kind].hp, hit: 0 }); }
  }
  const solid = (x, y, z) => BLOCKS[w.getBlock(Math.floor(x), Math.floor(y), Math.floor(z))]?.solid;
  for (const q of zombies) {
    let best = null, dist = 30;
    for (const c of near) { if (c.rec.ghost || fx(c, 'inv')) continue; const d = Math.hypot(c.pos.x - q.x, c.pos.z - q.z); if (d < dist) { best = c; dist = d; } }
    if (!best) continue;
    q.ry = Math.atan2(q.x - best.pos.x, q.z - best.pos.z);
    if (dist < 1.3 && Math.abs(best.pos.y - q.y) < 2) {
      if (Date.now() - q.hit > 1200) { q.hit = Date.now(); hurt(best, q.boss ? 8 : MONSTERS[q.kind || 0].dmg, q.boss ? 'от босса' : MONSTERS[q.kind || 0].by); }
      continue;
    }
    const step = q.boss ? 0.4 : MONSTERS[q.kind || 0].speed;
    const nx = q.x + (best.pos.x - q.x) / dist * step, nz = q.z + (best.pos.z - q.z) / dist * step;
    let ny = Math.floor(q.y);
    if (solid(nx, ny, nz)) ny++;
    if (solid(nx, ny, nz) || solid(nx, ny + 1, nz)) continue;
    while (ny > 1 && !solid(nx, ny - 1, nz)) ny--;
    if (!inBox(SPAWN, Math.floor(nx), ny, Math.floor(nz))) Object.assign(q, { x: nx, y: ny, z: nz });
  }
  broadcast({ t: 'zombies', list: zombies.map((q) => [q.id, q.x, q.y, q.z, q.ry, q.boss ? 2.5 : 1, q.kind || 0]) }, null, 'overworld');
}
function shootZombie(c, o, d, range, dmg) {
  if (c.dim !== 'overworld') return false;
  for (const q of zombies) {
    const t = (q.x - o.x) * d.x + (q.y + 1 - o.y) * d.y + (q.z - o.z) * d.z;
    if (t < 0 || t > range || Math.hypot(o.x + d.x * t - q.x, o.y + d.y * t - q.y - (q.boss ? 2.4 : 1), o.z + d.z * t - q.z) > (q.boss ? 2.2 : 0.9)) continue;
    hitZombie(c, q, dmg);
    return true;
  }
  return false;
}

// стол чар: книга тратится, чар остаётся на предмете
function enchanted(c, book) {
  const inv = c.rec.inventory;
  const worn = [inv.hotbar[c.rec.sel | 0], ...(inv.armor || []), ...[...inv.hotbar, ...inv.slots].filter((s) => s?.id === 229)];
  return worn.some((s) => s?.ench?.includes(book));
}
const BOOK_FOR = (id) => id === 229 || isArmor(id) ? [242, 245] : ITEMS[id]?.weapon === 'ranged' ? [241, 244] : isTool(id) || ITEMS[id]?.damage ? [240, 243, 244] : [];
function enchant(ws, c, parts, reply) {
  const inv = c.rec.inventory, all = () => [...inv.hotbar, ...inv.slots];
  const w = W(c.dim), px = Math.floor(c.pos.x), py = Math.floor(c.pos.y), pz = Math.floor(c.pos.z);
  let near = false;
  for (let x = -6; x <= 6; x++) for (let y = -4; y <= 5; y++) for (let z = -6; z <= 6; z++) if (w.getBlock(px + x, py + y, pz + z) === B.ENCHANT) near = true;
  if (!near) return reply('Подойдите к столу чар', 'error');
  if (parts[1] !== undefined) {
    const item = all()[Number(parts[1])], book = Number(parts[2]);
    if (!item || !BOOK_FOR(item.id).includes(book) || item.ench?.includes(book) || !countOf(inv, book)) return reply('Так зачаровать нельзя', 'error');
    takeFromInv(inv, book, 1); item.ench = [...(item.ench || []), book];
    pushInv(ws, c.rec); scheduleSave(); reply('Зачаровано!');
  }
  const rows = [];
  all().forEach((s, i) => { if (s) for (const b of BOOK_FOR(s.id)) if (!s.ench?.includes(b) && countOf(inv, b)) rows.push({ i, id: s.id, book: b }); });
  send(ws, { t: 'ench', rows });
}

// баны, телепортация и орбитальный удар
const bansFile = path.join(path.dirname(PLAYERS_FILE), 'bans.json');
let bans = readJSON(bansFile, []) || [];
const tpRequests = new Map();
const findEntry = (nick) => [...clients].find(([, o]) => o.rec.nick.toLowerCase() === String(nick || '').toLowerCase());
const isBoss = (c) => c.rec.owner || (c.rec.admin && !c.rec.until?.admin);
const goTo = (c, t) => setPlayerDim(c, t.dim, { x: t.pos.x, y: t.pos.y, z: t.pos.z });
function social(ws, c, cmd, parts, reply) {
  const name = String(parts[1] || ''), key = name.toLowerCase(), target = findEntry(name);
  if (cmd === 'ban' || cmd === 'unban') {
    if (!isBoss(c)) return reply('Только владелец и постоянные админы', 'error');
    if (!name) return reply('Напишите ник', 'error');
    const p = players[key];
    if (cmd === 'ban' && (key === c.key || p?.owner || (p?.admin && !c.rec.owner))) return reply('Этого игрока банить нельзя', 'error');
    bans = bans.filter((b) => b !== key);
    if (cmd === 'ban') bans.push(key);
    try { fs.writeFileSync(bansFile, JSON.stringify(bans)); } catch {}
    if (cmd === 'ban' && target) { send(target[0], { t: 'joinError', error: 'Вы заблокированы' }); target[0].close(); }
    return reply(cmd === 'ban' ? `${name} заблокирован` : `${name} разблокирован`);
  }
  if (cmd === 'tpaccept') {
    const req = tpRequests.get(c.key), from = req && req.end > Date.now() && findEntry(req.from);
    tpRequests.delete(c.key);
    if (!from) return reply('Нет активных запросов', 'error');
    goTo(from[1], c);
    return reply('Игрок телепортирован к вам');
  }
  if (!target || target[1] === c) return reply('Игрок не найден', 'error');
  if (cmd === 'tp') return c.rec.admin || c.rec.owner ? goTo(c, target[1]) : reply('Для игроков: /tpa ник', 'error');
  tpRequests.set(target[1].key, { from: c.rec.nick, end: Date.now() + 60000 });
  send(target[0], { t: 'chat', sys: true, kind: 'info', text: `${c.rec.nick} хочет телепортироваться к вам: /tpaccept (60 сек)` });
  reply('Запрос отправлен');
}
// кратер 25×25 до самого дна, вместе с бедроком; спавн и дома целы
function crater(w, dim, cx, top, cz) {
  const list = [];
  for (let x = cx - 12; x <= cx + 12; x++) for (let z = cz - 12; z <= cz + 12; z++) {
    if (!worldContains(dim, x, z) || (dim === 'overworld' && inBox(SPAWN, x, SPAWN.y, z))) continue;
    for (let y = top; y >= 0; y--) {
      if (w.getBlock(x, y, z) === B.AIR || protectedFrom('', dim, x, y, z)) continue;
      w.setBlock(x, y, z, B.AIR); list.push({ x, y, z, id: B.AIR });
    }
  }
  for (let i = 0; i < list.length; i += 2000) broadcast({ t: 'blocks', dim, list: list.slice(i, i + 2000) }, null, dim);
  const near = (q) => Math.abs(q.x - cx) <= 12.5 && Math.abs(q.z - cz) <= 12.5;
  for (const t of clients.values()) if (t.dim === dim && t.rec.health > 0 && !safeAt(t) && near(t.pos)) hurt(t, 100, 'от орбитального удара');
  for (let i = animals.length - 1; i >= 0; i--) if (animals[i].dim === dim && near(animals[i])) animals.splice(i, 1);
  if (dim === 'overworld') zombies = zombies.filter((q) => q.boss || !near(q));
}
let lastOrbital = 0;
function orbital(c, parts, reply) {
  const x = Math.floor(Number(parts[1])), z = Math.floor(Number(parts[2])), boss = c.rec.admin || c.rec.owner;
  if (parts.length < 3 || !Number.isFinite(x) || !Number.isFinite(z) || !worldContains(c.dim, x, z)) return reply('Неверные координаты', 'error');
  if (!countOf(c.rec.inventory, 249)) return reply('Нужен предмет «Орбитальный удар»', 'error');
  if (Date.now() - lastOrbital < 30000) return reply('Перезарядка 30 секунд', 'error');
  if (!boss && c.rec.coins < 500) return reply('Удар стоит 500 монет', 'error');
  if (!boss) { c.rec.coins -= 500; pushState(c.key); scheduleSave(); }
  lastOrbital = Date.now();
  sysChat(`☄️ ${c.rec.nick} вызвал орбитальный удар по ${x}, ${z}. 5 секунд!`, 'info');
  const dim = c.dim;
  setTimeout(() => {
    const w = W(dim);
    let y = HEIGHT - 1;
    while (y > 1 && !BLOCKS[w.getBlock(x, y, z)]?.solid) y--;
    crater(w, dim, x, Math.min(HEIGHT - 1, y + 12), z);
    broadcast({ t: 'boom', x, y, z }, null, dim);
  }, 5000);
}

// помощник Искорка: идёт за хозяином, отвечает и выдаёт простые вещи
const BOT_PRICE = 100000000;
const botBoss = (c) => (c.rec.bot ? c.key : c.rec.botOf && players[c.rec.botOf]?.bot ? c.rec.botOf : null);
const botBanned = (id) => /(алмазн|незерит).*(меч|кирк|топор|лопат|мотыг|шлем|нагрудник|поножи|ботинк)|слиток|пульт|орбитальн/i.test(itemName(id).replace(/ё/g, 'е'));
const HINTS = [[/привет/, 'Привет! Спросите про игру или попросите вещь.'], [/печк|переплав/, 'Поставьте печку и нажмите по ней ■. Нужен уголь.'], [/чар/, 'Нужны стол чар, книга и предмет.'], [/дом/, '/buy → Дома.'], [/зомби|ноч/, 'Зомби выходят ночью, за каждого 20 монет.'], [/телик|видео|кино/, '/play ставит экран и даёт пульт.'], [/монет|деньг/, 'Монеты: зомби, аукцион /ayk и промокоды.']];
async function askAI(q) {
  const { AI_URL, AI_KEY, AI_MODEL } = process.env;
  if (!AI_URL || !AI_KEY || !AI_MODEL) return HINTS.find(([re]) => re.test(q.toLowerCase()))?.[1] || 'Пока я знаю только про эту игру. Спросите про печку, чары, дом, зомби, видео или монеты.';
  try {
    const res = await fetch(AI_URL, {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${AI_KEY}` },
      body: JSON.stringify({ model: AI_MODEL, max_tokens: 200, messages: [{ role: 'system', content: 'Ты помощник в детской игре. Отвечай по-русски, коротко и безопасно.' }, { role: 'user', content: q.slice(0, 300) }] }),
    });
    return (await res.json()).choices?.[0]?.message?.content?.slice(0, 400) || 'Не получилось ответить';
  } catch { return 'Не получилось ответить'; }
}
function bot(ws, c, cmd, parts, reply) {
  const have = () => reply('У вас есть Искорка! Пишите /бот вопрос или /бот название вещи');
  if (cmd === 'добавить' || cmd === 'удалить') {
    if (!c.rec.bot) return reply('Это может только хозяин помощника', 'error');
    const key = String(parts[1] || '').toLowerCase(), p = players[key];
    if (!p || key === c.key) return reply('Игрок не найден', 'error');
    if (cmd === 'добавить') p.botOf = c.key; else if (p.botOf === c.key) delete p.botOf;
    scheduleSave();
    const f = findOnline(key);
    if (f) send(f[0], { t: 'chat', sys: true, kind: 'info', text: cmd === 'добавить' ? 'Вас подключили к Искорке: /бот вопрос' : 'Вас отключили от Искорки' });
    return reply(cmd === 'добавить' ? `${p.nick} подключён` : `${p.nick} отключён`);
  }
  const q = parts.slice(1).join(' ').trim();
  if (q === 'взять' && c.rec.owner) { c.rec.bot = true; scheduleSave(); return have(); }
  if (q === 'купить') {
    if (c.rec.bot) return have();
    if (c.rec.coins < BOT_PRICE) return reply('Искорка стоит 100000000 монет', 'error');
    c.rec.coins -= BOT_PRICE; c.rec.bot = true; pushState(c.key); scheduleSave(); return have();
  }
  if (!botBoss(c)) return reply('Вас не подключили к Искорке, пользоваться ею вы не можете', 'error');
  if (players[botBoss(c)]?.botOff) return reply('Искорка выключена: /настройки', 'error');
  if (!q) return have();
  if (Date.now() - (c.botAt || 0) < 5000) return reply('Подождите пару секунд');
  c.botAt = Date.now();
  if (/^имя /i.test(q)) return reply('Имя меняется в /настройки');
  const norm = (t) => t.toLowerCase().replace(/ё/g, 'е');
  const id = GIVEABLE.find((i) => norm(itemName(i)) === norm(q));
  if (id !== undefined) {
    if (botBanned(id)) return reply('Искорка: это я выдавать не могу');
    addInv(c.rec, id, 1); pushInv(ws, c.rec); scheduleSave();
    return reply(`Искорка: держите, ${itemName(id)}`);
  }
  askAI(q).then((a) => reply(`${players[botBoss(c)]?.botName || 'Искорка'}: ${a}`));
}
setInterval(() => { // кто сейчас гуляет с помощником
  const ids = [...clients.values()].filter((c) => c.rec.bot && !c.rec.botOff).map((c) => c.id);
  broadcast({ t: 'bots', ids });
}, 2000);
function dm(ws, c, parts, reply) {
  const target = findEntry(parts[1]), text = parts.slice(2).join(' ').slice(0, 200);
  if (!target || !text) return reply('Друг не в игре', 'error');
  const msg = { t: 'dm', from: c.rec.nick, to: target[1].rec.nick, text };
  send(ws, msg); if (target[1] !== c) send(target[0], msg);
}

// зелья: id -> [эффект, уровень, секунды]
const POTIONS = { 270: ['str', 1, 180], 271: ['str', 2, 180], 272: ['str', 3, 180], 273: ['str', 4, 180], 274: ['str', 5, 180], 275: ['inv', 1, 60], 276: ['inv', 1, 300], 277: ['inv', 1, 600], 278: ['spd', 1, 120], 279: ['spd', 1, 300], 280: ['spd', 1, 1200], 281: ['reg', 1, 120], 282: ['def', 1, 300] };
const fx = (c, name) => (c.fx?.[name]?.end > Date.now() ? c.fx[name].lvl : 0);
function drink(ws, c, reply) {
  const item = c.rec.inventory.hotbar[c.rec.sel | 0], p = item && POTIONS[item.id];
  if (item && DRINKS[item.id]) {
    c.rec.health = Math.min(MAX_HEALTH, c.rec.health + DRINKS[item.id]);
    c.rec.food = Math.min(20, c.rec.food + 1);
    if (!c.rec.creative) takeFromInv(c.rec.inventory, item.id, 1);
    pushInv(ws, c.rec); pushState(c.key); scheduleSave(); return reply(`Выпито: ${itemName(item.id)}`);
  }
  if (!p) return;
  const [name, lvl, sec] = p;
  (c.fx ||= {})[name] = { lvl, end: Date.now() + sec * 1000 };
  if (!c.rec.creative) takeFromInv(c.rec.inventory, item.id, 1);
  pushInv(ws, c.rec); scheduleSave(); reply(`Выпито: ${itemName(item.id)}`);
  if (name === 'spd') send(ws, { t: 'speed', sec });
}
setInterval(() => {
  for (const c of clients.values()) if (fx(c, 'reg') && c.rec.health > 0 && c.rec.health < MAX_HEALTH) { c.rec.health++; pushState(c.key); }
  broadcast({ t: 'hidden', ids: [...clients.values()].filter((c) => c.rec.ghost || fx(c, 'inv')).map((c) => c.id) });
}, 1000);

// двери с замком и машины с ключами
const locksFile = path.join(path.dirname(PLAYERS_FILE), 'locks.json');
const world2 = { doors: {}, cars: [], ...(readJSON(locksFile, {}) || {}) };
const saveLocks = () => { try { fs.writeFileSync(locksFile, JSON.stringify(world2)); } catch {} };
const newId = () => 1000 + crypto.randomInt(999000);
function door(ws, c, parts, reply) {
  const act = parts[1], [x, y, z] = parts.slice(2).map(Number), w = W(c.dim), inv = c.rec.inventory, sel = c.rec.sel | 0, item = inv.hotbar[sel];
  if (![x, y, z].every(Number.isInteger) || Math.hypot(x - c.pos.x, y - c.pos.y, z - c.pos.z) > 8) return;
  const put = (yy, id) => { w.setBlock(x, yy, z, id); broadcast({ t: 'block', dim: c.dim, x, y: yy, z, id }, null, c.dim); };
  if (act === 'place') {
    if (item?.id !== B.DOOR || protectedFrom(c.key, c.dim, x, y, z) || y < 1 || y + 1 >= HEIGHT || w.getBlock(x, y, z) !== B.AIR || w.getBlock(x, y + 1, z) !== B.AIR) return reply('Здесь дверь не поставить', 'error');
    put(y, B.DOOR); put(y + 1, B.DOOR); delete world2.doors[`${c.dim},${x},${y},${z}`];
    if (!c.rec.creative) { takeFromInv(inv, B.DOOR, 1); pushInv(ws, c.rec); }
    return saveLocks();
  }
  const isDoor = (yy) => [B.DOOR, B.DOOR_OPEN].includes(w.getBlock(x, yy, z));
  if (!isDoor(y)) return;
  const base = isDoor(y - 1) ? y - 1 : y, key = `${c.dim},${x},${base},${z}`;
  if (item?.id === 317) { // замок вешается кликом; ключ берётся из инвентаря или выдаётся сразу
    if (world2.doors[key]) return reply('На этой двери уже есть замок', 'error');
    if (protectedFrom(c.key, c.dim, x, y, z)) return reply('Это чужая территория, дом или спавн', 'error');
    if (!c.rec.creative) takeFromInv(inv, 317, 1);
    let k = [...inv.hotbar, ...inv.slots].find((q) => q?.id === 284), made = false;
    if (!k && addToInv(inv, 284, 1)) { k = [...inv.hotbar, ...inv.slots].find((q) => q?.id === 284); made = true; }
    if (!k) { if (!c.rec.creative) addToInv(inv, 317, 1); pushInv(ws, c.rec); return reply('Освободите место для ключа', 'error'); }
    k.lock ||= newId(); world2.doors[key] = k.lock; saveLocks(); pushInv(ws, c.rec); scheduleSave();
    return reply(made ? `Замок повешен. Вам выдан ключ ID ${k.lock}` : `Замок повешен, ключ ID ${k.lock}`);
  }
  if (world2.doors[key]) { // без замка дверь открывает кто угодно
    if (item?.id !== 284) return reply('Дверь заперта: нужен ключ', 'error');
    if (item.lock !== world2.doors[key]) return reply('Ключ не подходит', 'error');
  }
  const next = w.getBlock(x, base, z) === B.DOOR ? B.DOOR_OPEN : B.DOOR;
  put(base, next); put(base + 1, next);
}
function duplicate(ws, c, parts, reply) {
  const inv = c.rec.inventory, item = inv.hotbar[c.rec.sel | 0], n = Number(parts[1]);
  if (!item || (item.id !== 284 && item.id !== 283) || !item.lock) return reply('Возьмите в руку привязанный ключ', 'error');
  if (!Number.isInteger(n) || n < 1 || n > 10) return reply('/дубликат от 1 до 10', 'error');
  let made = 0;
  for (const list of [inv.hotbar, inv.slots]) for (let i = 0; i < list.length && made < n; i++) if (!list[i]) { list[i] = { ...item }; made++; }
  pushInv(ws, c.rec); scheduleSave(); reply(`Сделано ключей: ${made}. Отдайте их другу через /ayk`);
}
// транспорт: предмет -> вид (0 машина, 1 мотоцикл, 2 снегоход, 3 лодка, 4 вертолёт)
const VEH_ITEMS = { 233: 0, 238: 1, 239: 2, 258: 3, 259: 4 };
const VEH = [['Машина', 3], ['Мотоцикл', 1], ['Снегоход', 1], ['Лодка', 2], ['Вертолёт', 3]]; // название, мест для пассажиров
const vehicleOf = (c) => world2.cars.find((q) => q.driver === c.id || q.riders?.includes(c.id));
function car(ws, c, parts, reply) {
  const inv = c.rec.inventory, sel = c.rec.sel | 0, item = inv.hotbar[sel];
  const mine = world2.cars.find((q) => q.driver === c.id || q.riders?.includes(c.id));
  if (mine) { // выйти может и водитель, и пассажир
    if (mine.kind === 4) { // из вертолёта выходят только на земле
      const w = W(c.dim), x = Math.floor(mine.x), z = Math.floor(mine.z);
      if (![0, 1, 2].some((d) => BLOCKS[w.getBlock(x, Math.floor(mine.y - 0.01) - d, z)]?.solid)) return reply('Сначала приземлитесь', 'error');
    }
    if (mine.driver === c.id) mine.driver = null; else mine.riders = mine.riders.filter((i) => i !== c.id);
    return saveLocks();
  }
  if (parts[1] === 'exit') return;
  if (parts[1] === 'sit') { // первый с ключом — водитель, следующие без ключа — пассажиры
    const around = world2.cars.filter((v) => v.dim === c.dim && Math.hypot(v.x - c.pos.x, v.z - c.pos.z) < 5);
    const hasKey = (v) => [...inv.hotbar, ...inv.slots].some((k) => k?.id === 283 && k.lock === v.lock);
    const own = around.find((v) => !v.driver && hasKey(v));
    if (own) { own.riders = (own.riders || []).filter((i) => i !== c.id); own.driver = c.id; return; }
    const ride = around.find((v) => v.driver && (v.riders?.length || 0) < VEH[v.kind || 0][1]);
    if (ride) { (ride.riders ||= []).push(c.id); return; }
    return reply(around.length ? 'Сначала должен сесть водитель с ключом (или мест нет)' : 'Подойдите к транспорту', 'error');
  }
  if (parts[1] === 'place') {
    const kind = VEH_ITEMS[item?.id];
    if (kind === undefined) return;
    if (world2.cars.length >= 30) return reply('Слишком много транспорта', 'error');
    const lock = newId();
    world2.cars.push({ id: newId(), kind, lock, dim: c.dim, x: c.pos.x - Math.sin(c.pos.ry) * 3, y: c.pos.y, z: c.pos.z - Math.cos(c.pos.ry) * 3, ry: c.pos.ry, driver: null });
    inv.hotbar[sel] = { id: 283, n: 1, lock };
    pushInv(ws, c.rec); scheduleSave(); saveLocks();
    return reply(`${VEH[kind][0]}: готово. Ключ ID ${lock} у вас в руке: подойдите и нажмите 🚗`);
  }
  if (item?.id !== 283) return;
  const q = world2.cars.find((v) => v.lock === item.lock && v.dim === c.dim && !v.driver && Math.hypot(v.x - c.pos.x, v.z - c.pos.z) < 6);
  if (!q) return reply('Подойдите к своему транспорту', 'error');
  q.driver = c.id;
}
setInterval(() => {
  for (const q of world2.cars) {
    q.riders = (q.riders || []).filter((id) => [...clients.values()].some((o) => o.id === id && o.dim === q.dim));
    if (!q.driver) continue;
    const c = [...clients.values()].find((o) => o.id === q.driver);
    if (!c || c.dim !== q.dim) q.driver = null; else Object.assign(q, { x: c.pos.x, y: c.pos.y, z: c.pos.z, ry: c.pos.ry });
  }
  broadcast({ t: 'cars', list: world2.cars.map((q) => [q.id, q.dim, q.x, q.y, q.z, q.ry, q.driver, q.riders || [], q.kind || 0]) });
}, 200);

// Pro+: 1000 монет за игровой день (20 минут), помощник бьёт зомби рядом с хозяином
function payPro(c) {
  if ((c.rec.proUntil || 0) > Date.now()) return true;
  if (c.rec.coins < 1000) { c.rec.pro = false; return false; }
  c.rec.coins -= 1000; c.rec.proUntil = Date.now() + 1200000; pushState(c.key); scheduleSave();
  return true;
}
setInterval(() => {
  for (const [ws, c] of clients) {
    if (!c.rec.bot || !c.rec.pro || c.rec.botOff) continue;
    if (!payPro(c)) { send(ws, { t: 'chat', sys: true, kind: 'error', text: 'Pro+ отключена: не хватает монет' }); continue; }
    if (c.dim !== 'overworld') continue;
    const q = zombies.find((z) => Math.hypot(z.x - c.pos.x, z.y - c.pos.y, z.z - c.pos.z) < 10);
    if (!q) continue;
    broadcast({ t: 'zap', by: c.id, to: [q.x, q.y + 1, q.z] }, null, c.dim);
    hitZombie(c, q, 10);
  }
}, 1000);

// сломать дверь по ID ключа: нужен сам ключ в инвентаре или права админа
function breakDoor(c, parts, reply) {
  const id = Number(parts[1]), inv = c.rec.inventory;
  if (!id) return reply('Напишите /дверь ID', 'error');
  if (!c.rec.admin && !c.rec.owner && ![...inv.hotbar, ...inv.slots].some((s) => s?.lock === id)) return reply('У вас нет ключа с этим ID', 'error');
  let n = 0;
  for (const [key, lock] of Object.entries(world2.doors)) {
    if (lock !== id) continue;
    const [dim, x, y, z] = key.split(','), w = W(dim);
    for (const yy of [+y, +y + 1]) {
      if (![B.DOOR, B.DOOR_OPEN].includes(w.getBlock(+x, yy, +z))) continue;
      w.setBlock(+x, yy, +z, B.AIR); broadcast({ t: 'block', dim, x: +x, y: yy, z: +z, id: B.AIR }, null, dim);
    }
    delete world2.doors[key]; n++;
  }
  saveLocks(); reply(n ? `Сломано дверей: ${n}` : 'Дверь с таким ID не найдена', n ? 'info' : 'error');
}

function territory(ws, c, cmd, parts, reply) {
  const px = Math.floor(c.pos.x), pz = Math.floor(c.pos.z);
  if (cmd === '/post1') { c.p1 = { dim: c.dim, x: px, z: pz }; return reply(`Точка 1: X ${px}, Z ${pz}. Идите в другой угол и введите //post2`); }
  if (cmd === '/post2') { c.p2 = { dim: c.dim, x: px, z: pz }; return reply(`Точка 2: X ${px}, Z ${pz}. Теперь /приват`); }
  if (cmd === 'приват') {
    const a = c.p1, b = c.p2;
    if (!a || !b || a.dim !== b.dim) return reply('Сначала //post1 и //post2 в двух углах', 'error');
    const q = { dim: a.dim, x1: Math.min(a.x, b.x), x2: Math.max(a.x, b.x), z1: Math.min(a.z, b.z), z2: Math.max(a.z, b.z), owner: c.key, members: [], nopvp: false };
    if (!c.rec.owner && (q.x2 - q.x1 > 63 || q.z2 - q.z1 > 63)) return reply('Не больше 64×64', 'error');
    if (!c.rec.owner && claimList().filter((o) => o.owner === c.key).length >= 3) return reply('Не больше 3 территорий', 'error');
    const cross = (o) => o.x1 <= q.x2 && q.x1 <= o.x2 && o.z1 <= q.z2 && q.z1 <= o.z2;
    const spawn = q.dim === 'overworld' && cross({ x1: SPAWN.x, x2: SPAWN.x + SPAWN.s - 1, z1: SPAWN.z, z2: SPAWN.z + SPAWN.s - 1 });
    if (spawn || claimList().some((o) => o.dim === q.dim && cross(o))) return reply('Здесь спавн или чужая территория', 'error');
    claimList().push(q); saveClaims(); c.p1 = c.p2 = null;
    return reply(`Территория ${q.x2 - q.x1 + 1}×${q.z2 - q.z1 + 1} ваша. Настройки: /excited`);
  }
  const q = claimAt(c.dim, px, pz);
  if (!q || (q.owner !== c.key && !c.rec.owner)) return reply('Встаньте на свою территорию', 'error');
  const act = parts[1], key = String(parts[2] || '').toLowerCase();
  if (act === 'pvp') q.nopvp = !q.nopvp;
  if (act === 'add') { if (!players[key]) return reply('Игрок не найден', 'error'); if (!q.members.includes(key)) q.members.push(key); }
  if (act === 'del') q.members = q.members.filter((m) => m !== key);
  if (act === 'remove') { claims = claimList().filter((o) => o !== q); saveClaims(); return reply('Приват снят'); }
  if (act) saveClaims();
  send(ws, { t: 'claim', nopvp: q.nopvp, members: q.members.map((m) => players[m]?.nick || m), size: `${q.x2 - q.x1 + 1}×${q.z2 - q.z1 + 1}` });
}

// выброшенные вещи лежат на земле, пока их не подберут
let drops = [], dropId = 1;
function dropItem(c, stack) {
  const w = W(c.dim), x = c.pos.x - Math.sin(c.pos.ry) * 3, z = c.pos.z - Math.cos(c.pos.ry) * 3;
  const solid = (y) => BLOCKS[w.getBlock(Math.floor(x), y, Math.floor(z))]?.solid;
  let y = Math.max(1, Math.floor(c.pos.y));
  while (y < HEIGHT - 1 && solid(y)) y++;
  while (y > 1 && !solid(y - 1)) y--;
  drops.push({ id: dropId++, dim: c.dim, x, y, z, stack, at: Date.now() });
  if (drops.length > 200) drops.shift();
}
setInterval(() => {
  const now = Date.now();
  drops = drops.filter((d) => {
    if (now - d.at > 300000) return false;
    if (now - d.at < 1500) return true;
    for (const [ws, c] of clients) {
      if (c.dim !== d.dim || c.rec.health <= 0 || Math.hypot(c.pos.x - d.x, c.pos.y - d.y, c.pos.z - d.z) > 1.4) continue;
      const inv = c.rec.inventory, list = [inv.hotbar, inv.slots].find((l) => l.some((v) => !v));
      if (!list) continue;
      list[list.findIndex((v) => !v)] = d.stack; pushInv(ws, c.rec); scheduleSave();
      return false;
    }
    return true;
  });
  broadcast({ t: 'drops', list: drops.map((d) => [d.id, d.dim, d.x, d.y, d.z, d.stack.id]) });
}, 250);

// вёдра и инструменты строителя
function setMany(dim, list) { for (let i = 0; i < list.length; i += 2000) broadcast({ t: 'blocks', dim, list: list.slice(i, i + 2000) }, null, dim); }
function bucket(ws, c, parts, reply) {
  const [x, y, z] = parts.slice(1).map(Number), inv = c.rec.inventory, sel = c.rec.sel | 0, item = inv.hotbar[sel], w = W(c.dim);
  if (![x, y, z].every(Number.isInteger) || Math.hypot(x - c.pos.x, y - c.pos.y, z - c.pos.z) > 8) return;
  const swap = (id) => { if (c.rec.creative) return; if (item.n > 1) { item.n--; addInv(c.rec, id, 1); } else inv.hotbar[sel] = { id, n: 1 }; pushInv(ws, c.rec); scheduleSave(); };
  if (item?.id === 285) { // зачерпнуть воду или лаву в нажатом месте или рядом
    for (const [dx, dy, dz] of [[0, 0, 0], [0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]) {
      const id = w.getBlock(x + dx, y + dy, z + dz);
      if ((id !== B.WATER && id !== B.LAVA) || flows.has(`${c.dim},${x + dx},${y + dy},${z + dz}`) || protectedFrom(c.key, c.dim, x + dx, y + dy, z + dz)) continue;
      w.setBlock(x + dx, y + dy, z + dz, B.AIR); setMany(c.dim, [{ x: x + dx, y: y + dy, z: z + dz, id: B.AIR }]);
      return swap(id === B.WATER ? 286 : 287);
    }
    return reply('Здесь нет воды или лавы', 'error');
  }
  if (item?.id !== 286 && item?.id !== 287) return;
  if (!worldContains(c.dim, x, z) || y < 1 || y >= HEIGHT || (w.getBlock(x, y, z) !== B.AIR && !flows.has(`${c.dim},${x},${y},${z}`)) || protectedFrom(c.key, c.dim, x, y, z)) return reply('Сюда вылить нельзя', 'error');
  const id = item.id === 286 ? B.WATER : B.LAVA;
  putFluid(c.dim, x, y, z, id); swap(285);
}
function builder(ws, c, cmd, parts, reply) {
  if (!c.rec.owner && !(c.rec.admin && !c.rec.until?.admin)) return reply('Только владелец и админы', 'error');
  const inv = c.rec.inventory;
  if (cmd === '/id') return send(ws, { t: 'ids' });
  if (cmd === '/wand') {
    const list = [inv.hotbar, inv.slots].find((l) => l.some((v) => !v));
    if (!list) return reply('Инвентарь полон', 'error');
    list[list.findIndex((v) => !v)] = { id: 288, n: 1 }; pushInv(ws, c.rec); scheduleSave();
    return reply('Топорик выдан: тапните по двум углам, затем //set 0 или //set #номер');
  }
  if (cmd === '/pos') {
    if (inv.hotbar[c.rec.sel | 0]?.id !== 288) return;
    const [x, y, z] = parts.slice(1).map(Number);
    if (![x, y, z].every(Number.isInteger)) return;
    const n = c.wandNext === 2 ? 2 : 1;
    (c.wand ||= {})[n] = { dim: c.dim, x, y, z }; c.wandNext = n === 1 ? 2 : 1;
    return reply(`Точка ${n}: ${x} ${y} ${z}`);
  }
  const a = c.wand?.[1], b = c.wand?.[2], id = Number(String(parts[1] ?? '').replace('#', ''));
  if (!a || !b || a.dim !== b.dim) return reply('Сначала отметьте две точки топориком (//wand)', 'error');
  if (parts[1] === undefined || !Number.isInteger(id) || !BLOCKS[id] || id === B.PORTAL || id === B.END_PORTAL) return reply('Нет такого блока. Номера показывает //ID', 'error');
  const lo = (k) => Math.min(a[k], b[k]), hi = (k) => Math.max(a[k], b[k]);
  if ((hi('x') - lo('x') + 1) * (hi('y') - lo('y') + 1) * (hi('z') - lo('z') + 1) > 32768) return reply('Слишком большая область (до 32768 блоков)', 'error');
  const w = W(a.dim), list = [];
  for (let x = lo('x'); x <= hi('x'); x++) for (let y = lo('y'); y <= hi('y'); y++) for (let z = lo('z'); z <= hi('z'); z++) {
    if (y < 0 || y >= HEIGHT || !worldContains(a.dim, x, z) || w.getBlock(x, y, z) === id) continue;
    w.setBlock(x, y, z, id); list.push({ x, y, z, id });
  }
  setMany(a.dim, list); reply(`Изменено блоков: ${list.length}`);
}

// течение жидкостей. В flows только «текущие» клетки (уровень 1..7); всё остальное — источники
const flowsFile = path.join(path.dirname(PLAYERS_FILE), 'flows.json');
const flows = new Map(readJSON(flowsFile, []) || []);
let active = new Set(), flowTick = 0, flowsDirty = false;
const SIDES = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
const isFluid = (id) => id === B.WATER || id === B.LAVA;
function touch(dim, x, y, z) {
  const w = W(dim), cells = [[0, 0, 0], [0, 1, 0], [0, -1, 0], ...SIDES];
  for (const [dx, dy, dz] of cells) if (active.size < 4000 && isFluid(w.getBlock(x + dx, y + dy, z + dz))) active.add(`${dim},${x + dx},${y + dy},${z + dz}`);
}
function watchFluids() {
  for (const dim of Object.keys(worlds)) {
    const w = W(dim), original = w.setBlock;
    w.setBlock = (x, y, z, id) => { if (!isFluid(id)) flowsDirty = flows.delete(`${dim},${x},${y},${z}`) || flowsDirty; original(x, y, z, id); touch(dim, x, y, z); };
  }
}
function putFluid(dim, x, y, z, id, level = 0) {
  const key = `${dim},${x},${y},${z}`;
  if (level) flows.set(key, level); else flows.delete(key);
  flowsDirty = true;
  W(dim).setBlock(x, y, z, id);
  broadcast({ t: 'block', dim, x, y, z, id }, null, dim);
}
function stepFluid(key) {
  const [dim, sx, sy, sz] = key.split(','), x = +sx, y = +sy, z = +sz, w = W(dim), id = w.getBlock(x, y, z);
  if (!isFluid(id)) return;
  if (id === B.LAVA && flowTick % 3) return active.add(key); // лава течёт медленнее
  const max = id === B.WATER ? 7 : 3, other = id === B.WATER ? B.LAVA : B.WATER;
  const at = (dx, dy, dz) => w.getBlock(x + dx, y + dy, z + dz);
  let level = flows.get(key) || 0;
  if (level) { // текущая клетка живёт, пока её что-то питает
    let next = at(0, 1, 0) === id ? 1 : 99;
    for (const [dx, , dz] of SIDES) if (next > 1 && at(dx, 0, dz) === id) next = Math.min(next, (flows.get(`${dim},${x + dx},${y},${z + dz}`) || 0) + 1);
    if (next > max) return putFluid(dim, x, y, z, B.AIR);
    if (next !== level) { level = next; flows.set(key, level); touch(dim, x, y, z); }
  }
  if (id === B.LAVA && [...SIDES, [0, 1, 0], [0, -1, 0]].some(([dx, dy, dz]) => at(dx, dy, dz) === B.WATER))
    return putFluid(dim, x, y, z, level ? B.COBBLE : B.OBSIDIAN);
  const free = (tx, ty, tz) => ty > 0 && worldContains(dim, tx, tz) && w.getBlock(tx, ty, tz) === B.AIR && claimAt(dim, tx, tz) === claimAt(dim, x, z) && !(dim === 'overworld' && inBox(SPAWN, tx, ty, tz) && !inBox(SPAWN, x, y, z));
  const meets = (tx, ty, tz) => [...SIDES, [0, -1, 0]].some(([dx, dy, dz]) => w.getBlock(tx + dx, ty + dy, tz + dz) === other);
  const flow = (tx, ty, tz, lv) => putFluid(dim, tx, ty, tz, id === B.LAVA && meets(tx, ty, tz) ? B.COBBLE : id, id === B.LAVA && meets(tx, ty, tz) ? 0 : lv);
  if (free(x, y - 1, z)) { flow(x, y - 1, z, 1); if (level) return; }
  if (level && at(0, -1, 0) === id) return;
  if (level < max) for (const [dx, , dz] of SIDES) if (free(x + dx, y, z + dz)) flow(x + dx, y, z + dz, level + 1);
}
function tickFluids() {
  flowTick++;
  const now = [...active].slice(0, 300);
  for (const key of now) active.delete(key);
  for (const key of now) stepFluid(key);
  if (flowsDirty && flowTick % 20 === 0) { flowsDirty = false; try { fs.writeFileSync(flowsFile, JSON.stringify([...flows])); } catch {} }
}
// готовый генератор булыжника: вода слева, яма под вторую клетку, лава справа
function generator(c, reply) {
  if (!c.rec.admin && !c.rec.owner) return reply('Команда для админов. Соберите сами: вода, яма, пустая клетка, лава', 'error');
  const w = W(c.dim), x0 = Math.floor(c.pos.x) - 2, y = Math.floor(c.pos.y) - 1, z0 = Math.floor(c.pos.z) - 3;
  if (y < 3 || protectedFrom(c.key, c.dim, x0, y, z0) || protectedFrom(c.key, c.dim, x0 + 3, y, z0)) return reply('Здесь строить нельзя', 'error');
  const put = (x, yy, z, id) => { w.setBlock(x, yy, z, id); broadcast({ t: 'block', dim: c.dim, x, y: yy, z, id }, null, c.dim); };
  for (let x = x0 - 1; x <= x0 + 4; x++) for (let z = z0 - 1; z <= z0 + 2; z++) { for (let yy = y - 2; yy <= y; yy++) put(x, yy, z, B.STONE); put(x, y + 1, z, B.AIR); }
  for (let x = x0; x < x0 + 4; x++) put(x, y, z0, B.AIR);
  put(x0 + 1, y - 1, z0, B.AIR); put(x0 + 2, y, z0 + 1, B.AIR);
  putFluid(c.dim, x0, y, z0, B.WATER); putFluid(c.dim, x0 + 3, y, z0, B.LAVA);
  reply('Генератор готов: копайте булыжник, стоя в ямке перед ним');
}

// кланы, лидеры, задания, подарок и босс
// ----- жалобы и удаление аккаунта -----
const reportsFile = path.join(path.dirname(PLAYERS_FILE), 'reports.json');
let reports = readJSON(reportsFile, []) || [];
const saveReports = () => { try { fs.writeFileSync(reportsFile, JSON.stringify(reports)); } catch {} };
function addReport(ws, c, m) {
  const target = String(m.nick || '').toLowerCase();
  const note = (text, kind = 'info') => send(ws, { t: 'chat', sys: true, kind, text });
  if (!players[target] || target === c.key) return note('Игрок не найден', 'error');
  if (Date.now() - (c.lastReport || 0) < 15000) return note('Жалобу можно отправлять раз в 15 секунд', 'error');
  c.lastReport = Date.now();
  const r = { at: new Date().toISOString(), from: c.key, target, reason: String(m.reason || '').slice(0, 40), text: String(m.text || '').slice(0, 200) };
  reports.push(r); reports = reports.slice(-200); saveReports();
  console.log('ЖАЛОБА', JSON.stringify(r));
  for (const [w2, o] of clients) if (o.rec.admin || o.rec.owner) send(w2, { t: 'chat', sys: true, kind: 'admin', text: `Новая жалоба на ${players[target].nick}. Посмотреть: /reports` });
  note('Жалоба отправлена');
}
function showReports(ws, c) {
  const note = (text) => send(ws, { t: 'chat', sys: true, kind: 'admin', text });
  if (!c.rec.admin && !c.rec.owner) return note('Только для админов');
  if (!reports.length) return note('Жалоб нет');
  for (const r of reports.slice(-10)) note(`${r.at.slice(5, 16).replace('T', ' ')} на ${r.target} от ${r.from}: ${r.reason}${r.text ? ` «${r.text}»` : ''}`);
  note('Наказать: /ban ник');
}
function deleteAccount(ws, c) {
  const key = c.key;
  c.gone = true;
  delete players[key];
  for (const p of Object.values(players)) if (p.botOf === key) delete p.botOf;
  const list = claimList();
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].owner === key) list.splice(i, 1);
    else list[i].members = list[i].members.filter((k) => k !== key);
  }
  try { fs.writeFileSync(path.join(path.dirname(PLAYERS_FILE), 'claims.json'), JSON.stringify(list)); } catch {}
  for (const [name, q] of Object.entries(clans)) {
    q.members = q.members.filter((k) => k !== key);
    q.invites = (q.invites || []).filter((k) => k !== key);
    if (!q.members.length) delete clans[name]; else if (q.leader === key) q.leader = q.members[0];
  }
  saveClans();
  reports = reports.filter((r) => r.target !== key);
  for (const r of reports) if (r.from === key) r.from = 'удалённый игрок';
  saveReports();
  saveAll();
  backupNow();
  send(ws, { t: 'accountDeleted' });
  ws.close();
}

// ----- предметы на обеденных столах -----
const platesFile = path.join(path.dirname(PLAYERS_FILE), 'plates.json');
const plates = readJSON(platesFile, {}) || {};
const savePlates = () => { try { fs.writeFileSync(platesFile, JSON.stringify(plates)); } catch {} };
function giveBack(rec, st) {
  const inv = ensureInv(rec);
  for (const list of [inv.hotbar, inv.slots]) { const i = list.findIndex((s) => !s); if (i >= 0) { list[i] = st; return true; } }
  const same = [...inv.hotbar, ...inv.slots].find((s) => s.id === st.id && s.n < maxStack(st.id));
  if (same && maxStack(st.id) > 1) { same.n++; return true; }
  return false;
}
const platesFor = (dim) => Object.entries(plates).filter(([k]) => k.startsWith(dim + ',')).map(([k, st]) => [...k.split(',').slice(1).map(Number), st.id]);
function sendPlates(dim) { broadcast({ t: 'plates', dim, list: platesFor(dim) }, null, dim); }
function useTable(ws, c, m) {
  const { x, y, z } = m, key = `${c.dim},${x},${y},${z}`, inv = c.rec.inventory, sel = c.rec.sel | 0;
  if (![x, y, z].every(Number.isInteger) || Math.hypot(x + 0.5 - c.pos.x, y - c.pos.y, z + 0.5 - c.pos.z) > 8 || W(c.dim).getBlock(x, y, z) !== B.TABLE) return;
  const note = (text) => send(ws, { t: 'chat', sys: true, kind: 'error', text });
  if (protectedFrom(c.key, c.dim, x, y, z)) return note('Это чужая территория, дом или спавн');
  if (plates[key]) {
    if (!giveBack(c.rec, plates[key])) return note('В инвентаре нет места');
    delete plates[key];
  } else {
    const item = inv.hotbar[sel];
    if (!item) return;
    plates[key] = { ...item, n: 1 };
    if (!c.rec.creative && --item.n <= 0) inv.hotbar[sel] = null;
  }
  pushInv(ws, c.rec); scheduleSave(); savePlates(); sendPlates(c.dim);
}
setInterval(() => { // убрать вещи со сломанных столов и напомнить всем, что где лежит
  let changed = false;
  for (const k of Object.keys(plates)) {
    const [dim, x, y, z] = k.split(',');
    if (W(dim).getBlock(+x, +y, +z) !== B.TABLE) { delete plates[k]; changed = true; }
  }
  if (changed) savePlates();
  for (const dim of new Set([...clients.values()].map((c) => c.dim))) sendPlates(dim);
}, 1000);

// ----- голод: в выживании убывает на 1 каждые 30 секунд -----
let hungerTick = 0;
setInterval(() => {
  hungerTick++;
  for (const c of clients.values()) {
    const rec = c.rec;
    if (rec.health <= 0) continue;
    ensureInv(rec);
    if (rec.cheat) { // что бы ни потратили, снова 999
      const full = rec.food === 20 && rec.health === MAX_HEALTH;
      rec.food = 20; rec.health = MAX_HEALTH;
      if (fillCheat(rec) || !full) { pushState(c.key); const f = findOnline(c.key); if (f) pushInv(f[0], rec); }
      continue;
    }
    if (rec.creative) continue;
    const food = rec.food, health = rec.health;
    if (hungerTick % 15 === 0) rec.food = Math.max(0, rec.food - 1);
    if (hungerTick % 2 === 0) { // раз в 4 секунды
      if (rec.food >= 18 && rec.health < MAX_HEALTH) rec.health++;
      else if (rec.food === 0 && rec.health > 6) rec.health--; // голод не убивает
    }
    if (rec.food !== food || rec.health !== health) { pushState(c.key); scheduleSave(); }
  }
}, 2000);

// ----- Звёздный дракон в мире Энд -----
const DRAGON_HP = 800;
const DRAGON_REWARD = 1e8; // 100.000.000 монет каждому победителю
let dragon = null, dragonBack = 0;
// кристаллы на вершинах восьми столбов (столбы строятся в worldgen.js)
const CRYSTALS = [...Array(8)].map((_, i) => {
  const a = (i / 8) * Math.PI * 2 + 0.2, c = WORLD_SIZE / 2;
  return { x: Math.round(c + Math.cos(a) * 22) + 0.5, y: 48 + (i % 3) * 3 + 1.8, z: Math.round(c + Math.sin(a) * 22) + 0.5, alive: true };
});
const crystalMask = () => CRYSTALS.reduce((m, q, i) => m | (q.alive ? 1 << i : 0), 0);
function breakCrystal(c, i) {
  const q = CRYSTALS[i];
  if (!dragon || !q?.alive) return;
  q.alive = false;
  const left = CRYSTALS.filter((k) => k.alive).length;
  broadcast({ t: 'chat', sys: true, kind: 'info', text: `💎 ${c.rec.nick} разбил(а) кристалл. Осталось: ${left}` }, null, 'end');
}
const dragonHome = { x: Math.floor(WORLD_SIZE / 2) + 0.5, z: Math.floor(WORLD_SIZE / 2) + 0.5 };
setInterval(() => {
  const here = [...clients.values()].filter((c) => c.dim === 'end');
  if (!here.length) return;
  const now = Date.now();
  if (!dragon) {
    if (now < dragonBack) return;
    for (const q of CRYSTALS) q.alive = true;
    dragon = { x: dragonHome.x, y: 60, z: dragonHome.z, ry: 0, hp: DRAGON_HP, a: 0, t: 0, hit: 0, dmg: {} };
    broadcast({ t: 'chat', sys: true, kind: 'info', text: '🐉 Звёздный дракон проснулся!' }, null, 'end');
  }
  const d = dragon;
  const prey = here.filter((c) => c.rec.health > 0 && !c.rec.creative && !safeAt(c));
  d.t++;
  if (d.t % 5 === 0) d.hp = Math.min(DRAGON_HP, d.hp + 2 * CRYSTALS.filter((q) => q.alive).length); // лечение от кристаллов
  // 8 секунд кружит, потом 5 секунд пикирует на ближайшего игрока
  let tx, ty, tz, speed = 1.1;
  const target = d.t % 65 > 40 && prey.sort((p, q) => Math.hypot(p.pos.x - d.x, p.pos.z - d.z) - Math.hypot(q.pos.x - d.x, q.pos.z - d.z))[0];
  if (target) { tx = target.pos.x; ty = target.pos.y + 0.5; tz = target.pos.z; speed = 1.4; }
  else { d.a += 0.06; tx = dragonHome.x + Math.cos(d.a) * 22; tz = dragonHome.z + Math.sin(d.a) * 22; ty = 58 + Math.sin(d.a * 2) * 4; }
  const dx = tx - d.x, dy = ty - d.y, dz = tz - d.z, len = Math.hypot(dx, dy, dz);
  if (len > 2) { const k = Math.min(speed, len - 2) / len; d.x += dx * k; d.y += dy * k; d.z += dz * k; d.ry = Math.atan2(-dx, -dz); }
  if (now - d.hit > 1500) {
    const victim = prey.find((c) => Math.hypot(c.pos.x - d.x, c.pos.y + 1 - d.y, c.pos.z - d.z) < 4);
    if (victim) { d.hit = now; hurt(victim, 6, 'от Звёздного дракона'); }
  }
  broadcast({ t: 'dragon', d: [d.x, d.y, d.z, d.ry, Math.ceil(d.hp), DRAGON_HP, crystalMask()] }, null, 'end');
}, 200);
function hitDragon(c, dmg) {
  const d = dragon;
  if (!d || c.dim !== 'end') return;
  dmg = Math.min(dmg, d.hp);
  d.hp -= dmg; d.dmg[c.key] = (d.dmg[c.key] || 0) + dmg;
  if (d.hp > 0) return;
  dragon = null; dragonBack = Date.now() + 10 * 60 * 1000;
  broadcast({ t: 'dragon', d: null }, null, 'end');
  const names = [];
  for (const [ws, o] of clients) {
    if (!d.dmg[o.key]) continue;
    const st = (o.rec.stats ||= {});
    st.dragons = (st.dragons || 0) + 1;
    o.rec.coins += DRAGON_REWARD; pushState(o.key);
    names.push(o.rec.nick);
    if (st.dragons === 1) sysChat(`🏅 ${o.rec.nick} получил(а) достижение «Покоритель Звёздного дракона»!`, 'info');
  }
  sysChat(`🐉 Звёздный дракон повержен! Победители: ${names.join(', ')}. Каждому по 100.000.000 монет`, 'info');
  scheduleSave();
}
// луч удара или выстрела задевает дракона
function shootDragon(c, o, d, range, dmg) {
  const q = dragon;
  if (!q || c.dim !== 'end') return;
  CRYSTALS.forEach((k, i) => { // удар или выстрел разбивает кристалл на пути
    const u = (k.x - o.x) * d.x + (k.y - o.y) * d.y + (k.z - o.z) * d.z;
    if (k.alive && u >= 0 && u <= range && Math.hypot(o.x + d.x * u - k.x, o.y + d.y * u - k.y, o.z + d.z * u - k.z) < 1.2) breakCrystal(c, i);
  });
  const t = (q.x - o.x) * d.x + (q.y - o.y) * d.y + (q.z - o.z) * d.z;
  if (t < 0 || t > range + 2 || Math.hypot(o.x + d.x * t - q.x, o.y + d.y * t - q.y, o.z + d.z * t - q.z) > 3) return;
  hitDragon(c, dmg);
}

const clansFile = path.join(path.dirname(PLAYERS_FILE), 'clans.json');
const clans = readJSON(clansFile, {}) || {};
const saveClans = () => { try { fs.writeFileSync(clansFile, JSON.stringify(clans)); } catch {} };
const clanOf = (key) => Object.keys(clans).find((n) => clans[n].members.includes(key));
const sameClan = (a, b) => { const n = clanOf(a.key); return !!n && clans[n].members.includes(b.key); };
const today = () => new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10); // по Москве
const QUESTS = [['zombie', 'Победить 10 зомби', 10, 500], ['dig', 'Сломать 30 блоков', 30, 300], ['time', 'Играть 15 минут', 15, 400]];
function daily(rec) { if (rec.daily?.date !== today()) rec.daily = { date: today(), n: {}, done: {} }; return rec.daily; }
function quest(c, kind) {
  const d = daily(c.rec), q = QUESTS.find((v) => v[0] === kind);
  d.n[kind] = Math.min(q[2], (d.n[kind] || 0) + 1);
  if (d.n[kind] === q[2] && !d.done[kind]) {
    d.done[kind] = true; c.rec.coins += q[3]; pushState(c.key);
    for (const [ws, o] of clients) if (o === c) send(ws, { t: 'chat', sys: true, kind: 'info', text: `Задание «${q[1]}» выполнено: +${q[3]} монет` });
  }
  scheduleSave();
}
setInterval(() => { for (const c of clients.values()) quest(c, 'time'); }, 60000);
function spawnBoss() {
  if (zombies.some((z) => z.boss)) return false;
  const w = W('overworld'), x = Math.min(WORLD_SIZE - 3, SPAWN.x + SPAWN.s + 6), z = MID;
  let y = HEIGHT - 2;
  while (y > 1 && !BLOCKS[w.getBlock(x, y - 1, z)]?.solid) y--;
  zombies.push({ id: zid++, x: x + 0.5, y, z: z + 0.5, ry: 0, hp: 600, hit: 0, boss: true, dmg: {} });
  sysChat(`👹 Босс появился! X ${x}, Z ${z}. Победите вместе`, 'info');
  return true;
}
let bossHour = new Date().getHours();
setInterval(() => { const h = new Date().getHours(); if (h !== bossHour && clients.size) { bossHour = h; spawnBoss(); } }, 15000);
function hitZombie(c, q, dmg) {
  dmg = Math.min(dmg, q.hp);
  q.hp -= dmg;
  if (q.boss) q.dmg[c.key] = (q.dmg[c.key] || 0) + dmg;
  if (q.hp > 0) return;
  zombies = zombies.filter((z) => z !== q);
  const st = (c.rec.stats ||= {});
  if (!q.boss) { st.zombies = (st.zombies || 0) + 1; c.rec.coins += MONSTERS[q.kind || 0].coins; quest(c, 'zombie'); pushState(c.key); return; }
  st.bosses = (st.bosses || 0) + 1;
  const best = Object.entries(q.dmg).sort((a, b) => b[1] - a[1])[0]?.[0];
  for (const [ws, o] of clients) {
    if (!q.dmg[o.key]) continue;
    o.rec.coins += 2000; if (o.key === best) { addInv(o.rec, 247, 1); pushInv(ws, o.rec); }
    pushState(o.key);
  }
  sysChat(`🏆 Босс повержен! Участникам по 2000 монет, лучшему бойцу ${players[best]?.nick || ''} тотем`, 'info');
  scheduleSave();
}
function community(ws, c, cmd, parts, reply) {
  const info = (title, rows) => send(ws, { t: 'info', title, rows });
  const arg = String(parts[2] || '').toLowerCase();
  if (cmd === 'boss') return c.rec.owner ? (spawnBoss() || reply('Босс уже на карте')) : reply('Босс приходит каждый час');
  if (cmd === 'size' || cmd === 'side') {
    const size = Number(String(parts[1] || '').replace(',', '.'));
    if (!(size >= 0.5 && size <= 2)) return reply('Напишите размер от 0.5 до 2, например: /size 0.5 (обычный: 1)');
    c.rec.size = size;
    broadcast({ t: 'sizes', list: sizeList() });
    return reply(`Ваш размер теперь ${size}`);
  }
  if (cmd === 'top') {
    const list = Object.entries(players);
    const top = (title, val) => [[title], ...list.map(([, p]) => [p.nick, val(p) || 0]).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([n, v], i) => [`${i + 1}. ${n} — ${v}`])];
    const cl = Object.entries(clans).map(([n, q]) => [n, q.members.reduce((s, k) => s + (players[k]?.stats?.zombies || 0), 0)]).sort((a, b) => b[1] - a[1]).slice(0, 5);
    return info('Таблица лидеров', [...top('💰 Монеты', (p) => p.coins), ...top('🧟 Зомби', (p) => p.stats?.zombies), ...top('👹 Боссы', (p) => p.stats?.bosses), ['🛡 Кланы по зомби'], ...cl.map(([n, v], i) => [`${i + 1}. ${n} — ${v}`])]);
  }
  if (cmd === 'daily' || cmd === 'подарок') {
    if (c.rec.giftDate === today()) return reply('Подарок уже получен. Приходите завтра');
    const [id, n] = [[232, 5], [I.DIAMOND, 2], [I.BULLET, 32], [I.IRON_INGOT, 8]][crypto.randomInt(4)];
    c.rec.giftDate = today(); c.rec.coins += 300; addInv(c.rec, id, n); pushInv(ws, c.rec); pushState(c.key); scheduleSave();
    return reply(`🎁 Подарок: 300 монет и ${itemName(id)} ×${n}`);
  }
  if (cmd === 'quests' || cmd === 'задания') {
    const d = daily(c.rec);
    return info('Задания на сегодня', [...QUESTS.map(([k, t, need, coins]) => [`${d.done[k] ? '✅' : '▫️'} ${t}: ${d.n[k] || 0}/${need} (+${coins})`]), ['🎁 Ежедневный подарок', 'Забрать', '/daily']]);
  }
  const mine = clanOf(c.key);
  if (cmd === 'c') {
    if (!mine) return reply('Вы не в клане', 'error');
    const msg = parts.slice(1).join(' ').slice(0, 200);
    for (const [w2, o] of clients) if (clans[mine].members.includes(o.key)) send(w2, { t: 'chat', sys: true, kind: 'info', text: `[${mine}] ${c.rec.nick}: ${msg}` });
    return;
  }
  const act = parts[1], name = String(parts[2] || '').slice(0, 16);
  if (act === 'create') {
    if (mine || !/^[a-zа-яё0-9_]{2,16}$/i.test(name) || Object.hasOwn(clans, name) || name in {}) return reply('Вы уже в клане или название занято (2–16 букв)', 'error');
    if (c.rec.coins < 5000) return reply('Создать клан стоит 5000 монет', 'error');
    c.rec.coins -= 5000; pushState(c.key); scheduleSave();
    clans[name] = { leader: c.key, members: [c.key], invites: [] };
  } else if (act === 'invite') {
    if (!mine || clans[mine].leader !== c.key || !players[arg]) return reply('Приглашает только лидер, игрок должен быть известен серверу', 'error');
    clans[mine].invites.push(arg);
    const f = findOnline(arg);
    if (f) send(f[0], { t: 'chat', sys: true, kind: 'info', text: `Вас зовут в клан: /clan join ${mine}` });
  } else if (act === 'join') {
    if (mine || !Object.hasOwn(clans, name) || !clans[name].invites.includes(c.key)) return reply('Нет приглашения или вы уже в клане', 'error');
    clans[name].invites = clans[name].invites.filter((k) => k !== c.key); clans[name].members.push(c.key);
  } else if (act === 'leave' && mine) {
    const q = clans[mine]; q.members = q.members.filter((k) => k !== c.key);
    if (!q.members.length) delete clans[mine]; else if (q.leader === c.key) q.leader = q.members[0];
  }
  saveClans();
  const now = clanOf(c.key);
  if (!now) return info('Кланы', [['Создать (5000 монет): /clan create название'], ['Вступить по приглашению: /clan join название']]);
  info(`Клан ${now}`, [...clans[now].members.map((k) => [`${clans[now].leader === k ? '👑 ' : ''}${players[k]?.nick || k}`]), ['Пригласить: /clan invite ник'], ['Чат клана: /c сообщение'], ['Выйти из клана', 'Выйти', '/clan leave']]);
}

function cheat(ws, c, reply) {
  const rec = c.rec;
  if (!rec.admin && !rec.owner) return reply('Только для админа. Войдите: /login пароль', 'error');
  rec.cheat = !rec.cheat;
  if (rec.cheat) {
    rec.flightBefore = !!rec.flight; rec.flight = true;
    rec.health = MAX_HEALTH; rec.food = 20;
    fillCheat(rec);
    reply('Чит-режим включён: 999 предметов, бессмертие, без голода, удар насмерть и полёт. Выключить: /cheat');
  } else {
    rec.flight = !!rec.flightBefore; delete rec.flightBefore;
    const inv = ensureInv(rec);
    for (const s of [...inv.hotbar, ...inv.slots, inv.off]) if (s && s.n > maxStack(s.id)) s.n = maxStack(s.id);
    c.noFall = true;
    reply('Чит-режим выключен');
  }
  pushState(c.key); pushInv(ws, rec); pushHealth(c); scheduleSave();
}
function handleCommand(ws, c, text) {
  const parts = text.slice(1).trim().split(/\s+/);
  const cmd = (parts[0] || '').toLowerCase();
  const reply = (t, kind = 'info') => send(ws, { t: 'chat', sys: true, kind, text: t });
  const res = (r) => { if (!r.ok) reply(r.error, 'error'); };
  const onOff = (s) => /^(on|1|вкл|да|true)$/i.test(s || '');
  const parseDim = (s) => ({ overworld: 'overworld', world: 'overworld', мир: 'overworld', nether: 'nether', ад: 'nether', hell: 'nether', end: 'end', энд: 'end' }[String(s || '').toLowerCase()]);
  switch (cmd) {
    case 'promo': case 'kill': case 'clear': ownerCommand(ws, c, cmd, parts, reply); break;
    case 'reports': showReports(ws, c); break;
    case 'cheat': cheat(ws, c, reply); break;
    case 'buy': buy(c, String(parts[1] || '').toLowerCase(), reply, ws); break;
    case 'ayk': auction(ws, c, parts, reply); break;
    case 'house': house(ws, c, parts, reply); break;
    case 'bigtv': bigtv(ws, c, reply); break;
    case 'бот': case 'добавить': case 'удалить': bot(ws, c, cmd, parts, reply); break;
    case 'dm': dm(ws, c, parts, reply); break;
    case 'drink': drink(ws, c, reply); break;
    case 'door': door(ws, c, parts, reply); break;
    case 'mech': useMech(c, parts); break;
    case 'top': case 'clan': case 'c': case 'daily': case 'подарок': case 'quests': case 'задания': case 'boss': case 'size': case 'side': community(ws, c, cmd, parts, reply); break;
    case 'генератор': generator(c, reply); break;
    case 'bucket': bucket(ws, c, parts, reply); break;
    case '/wand': case '/pos': case '/set': case '/id': builder(ws, c, cmd, parts, reply); break;
    case '/post1': case '/post2': case 'приват': case 'excited': territory(ws, c, cmd, parts, reply); break;
    case 'невидимость': c.rec.ghost = true; scheduleSave(); reply('Вы невидимы. Вернуться: /не невидимый'); break;
    case 'не': if (/^невидим/i.test(parts[1] || '')) { c.rec.ghost = false; delete c.fx?.inv; scheduleSave(); reply('Вы снова видимы'); } break;
    case 'дверь': breakDoor(c, parts, reply); break;
    case 'car': car(ws, c, parts, reply); break;
    case 'дубликат': duplicate(ws, c, parts, reply); break;
    case 'настройки': case 'settings': {
      if (parts[1] === 'name' && c.rec.bot) c.rec.botName = parts.slice(2).join(' ').slice(0, 16) || 'Искорка', scheduleSave();
      if (parts[1] === 'pro' && c.rec.bot) {
        c.rec.pro = parts[2] === 'on';
        if (c.rec.pro && !payPro(c)) reply('Для Pro+ нужно 1000 монет', 'error');
        scheduleSave();
      }
      if (parts[1] === 'bot' && c.rec.bot) { c.rec.botOff = parts[2] === 'off'; scheduleSave(); }
      send(ws, { t: 'settings', pro: !!c.rec.pro, name: c.rec.botName || 'Искорка', has: !!c.rec.bot, on: !c.rec.botOff, shared: !c.rec.bot && !!botBoss(c) });
      break;
    }
    case 'ban': case 'unban': case 'tp': case 'tpa': case 'tpaccept': social(ws, c, cmd, parts, reply); break;
    case 'orbital': orbital(c, parts, reply); break;
    case 'ench': enchant(ws, c, parts, reply); break;
    case 'box': box(ws, c, parts, reply); break;
    case 'eat': eat(ws, c, reply); break;
    case 'ray': { const d = c.dim === 'heaven' ? 'overworld' : 'heaven'; setPlayerDim(c, d, spawnPoint(d)); break; }
    case 'play': {
      if (parts[1] === 'game') { pad(ws, c, ['pad'], reply); break; }
      const near = () => screens.some((q) => q.dim === c.dim && Math.hypot(q.pos[0] - c.pos.x, q.pos[2] - c.pos.z) < 25);
      if (!near()) bigtv(ws, c, reply);
      if (!near()) break;
      if (!countOf(c.rec.inventory, 230)) { addInv(c.rec, 230, 1); pushInv(ws, c.rec); scheduleSave(); }
      reply('Пульт в инвентаре. Возьмите его в руку и тапните по экрану');
      break;
    }
    case 'pad': pad(ws, c, parts, reply); break;
    case 'phone': reply('Телефон: купите в /buy или возьмите в креативе, затем тапните по экрану с ним в руке'); break;
    case 'abuse': abuse(c, parts, reply); break;
    case 'furnace': furnace(ws, c, parts, reply); break;
    case 'help': case 'помощь': {
      const list = ['— Команды —', '/help — этот список', '/настройки — помощник и скин', '/login пароль — вход владельца', '/list — кто в игре', '/spawn — на спавн', '/ray — в Рай и обратно',
        '/buy — магазин', '/ayk — аукцион', '/promo код — промокод', '/play — большой телевизор и пульт', '/bigtv — большой экран', '/tpa ник — просьба телепорта', '/tpaccept — принять', '/box pack — рюкзак', '/phone — как получить телефон', '/бот вопрос или вещь — Искорка', '/добавить ник — дать Искорку другу', '/удалить ник — забрать', '/дубликат число — копии ключа', '/дверь ID — сломать свою дверь', '/top — лидеры', '/clan — клан', '/c текст — чат клана', '/quests — задания', '/daily — подарок дня', '/генератор — генератор булыжника (админы)', '//post1 и //post2 — углы территории', '/приват — закрыть территорию', '/excited — настройки территории', '/невидимость — стать невидимым', '/не невидимый — стать видимым'];
      if (c.rec.admin) list.push('— Админ —', '/tp ник', '/coins ник сумма', '/creative ник on|off', '/fly ник on|off', '/op ник', '/deop ник', '/give ник предмет', '/heal ник', '/dim ник мир|ад|энд', '/ban ник', '/unban ник');
      if (c.rec.owner) list.push('— Владелец —', '/kill ник', '/clear ник', '/promo create код награда', '/promo delete код', '/promo list', '/abuse часы или stop', '/бот взять', '//wand — топорик', '//set 0 или #номер', '//ID — номера блоков');
      send(ws, { t: 'help', list });
      break;
    }
    case 'login':
      if (parts[1] && safeEq(parts[1], ADMIN_PASSWORD)) {
        makeOwner(c.rec); scheduleSave();
        reply('Пароль верный — вы владелец и администратор сервера', 'admin');
        pushState(c.key); pushAdminLists();
      } else reply('Неверный пароль', 'error');
      break;
    case 'list':
      reply('Онлайн: ' + [...clients.values()].map((x) => `${x.rec.nick} (${DIMS[x.dim].short})`).join(', '));
      break;
    case 'spawn':
      send(ws, { t: 'teleport', pos: spawnPoint(c.dim) });
      break;
    case 'coins': res(adminAction(c.key, 'coins', parts[1], parts[2])); break;
    case 'creative': case 'gm': res(adminAction(c.key, 'creative', parts[1], onOff(parts[2]))); break;
    case 'fly': res(adminAction(c.key, 'flight', parts[1], onOff(parts[2]))); break;
    case 'op': res(adminAction(c.key, 'admin', parts[1], true)); break;
    case 'deop': res(adminAction(c.key, 'admin', parts[1], false)); break;
    case 'give': case 'выдать': { // /give ник предмет [количество | стак | 3 стака]
      const words = parts.slice(2), want = { n: 1 };
      if (words.length > 1 && /^стак(а|ов)?$|^stacks?$/i.test(words.at(-1))) { words.pop(); want.stacks = words.length > 1 && /^\d+$/.test(words.at(-1)) ? Number(words.pop()) : 1; }
      else if (words.length > 1 && /^\d+$/.test(words.at(-1))) want.n = Number(words.pop());
      want.id = words.join('_');
      res(adminAction(c.key, 'give', parts[1], want));
      break;
    }
    case 'heal': case 'хил': {
      const who = parts[1] || c.rec.nick;
      res(adminAction(c.key, 'heal', who, true));
      break;
    }
    case 'dim': case 'измерение': {
      const a = parts[1], b = parts[2];
      const d1 = parseDim(a), d2 = parseDim(b);
      if (d1 && !b) res(adminAction(c.key, 'dim', c.rec.nick, d1));
      else if (d2) res(adminAction(c.key, 'dim', a, d2));
      else reply('Использование: /dim [ник] мир|ад|энд', 'error');
      break;
    }
    default: reply('Неизвестная команда. Напишите /help', 'error');
  }
}

wss.on('connection', (ws) => {
  let c = null;
  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;

    if (!c) {
      if (m.t !== 'join') return;
      const nick = String(m.nick || '').trim();
      if (!NICK_RE.test(nick)) return send(ws, { t: 'joinError', error: 'Ник: 2–16 символов, буквы, цифры, _ - .' });
      const key = nick.toLowerCase();
      if (bans.includes(key)) return send(ws, { t: 'joinError', error: 'Вы заблокированы на этом сервере' });
      if (findOnline(key)) return send(ws, { t: 'joinError', error: 'Игрок с таким ником уже в игре' });
      const token = String(m.token || '');
      if (token.length < 16) return send(ws, { t: 'joinError', error: 'Ошибка клиента (нет токена)' });
      const pwOk = m.password ? safeEq(m.password, ADMIN_PASSWORD) : false;
      if (m.password && !pwOk) return send(ws, { t: 'joinError', error: 'Неверный пароль администратора' });
      if (SERVER_PASSWORD && !pwOk && !safeEq(m.serverPassword || '', SERVER_PASSWORD))
        return send(ws, { t: 'joinError', error: m.serverPassword ? 'Неверный пароль сервера' : 'Это приватный сервер: введите пароль сервера' });
      let rec = players[key];
      if (rec && rec.tokenHash && rec.tokenHash !== sha(token) && !pwOk)
        return send(ws, { t: 'joinError', error: 'Этот ник уже занят другим игроком. Выберите другой.' });
      const first = false;
      if (!rec) {
        rec = players[key] = { nick, coins: 0, admin: false, owner: false, creative: false, flight: false, inventory: {}, pos: null, dim: 'overworld', posByDim: {}, created: Date.now() };
      }
      rec.posByDim = rec.posByDim || {};
      rec.dim = isDim(rec.dim) ? rec.dim : 'overworld';
      rec.tokenHash = sha(token);
      if (pwOk) makeOwner(rec);
      rec.lastSeen = Date.now();
      ensureInv(rec);
      giveKit(rec);
      scheduleSave();
      const dim = rec.dim;
      const pos = rec.posByDim[dim] && rec.posByDim[dim].y > 0 ? rec.posByDim[dim] : (rec.pos && rec.pos.y > 0 && dim === 'overworld' ? rec.pos : spawnPoint(dim));
      c = { id: nextId++, key, rec, dim, pos: { x: pos.x, y: pos.y, z: pos.z, ry: 0, rx: 0 } };
      clients.set(ws, c);
      const w = W(dim);
      send(ws, { t: 'welcome', id: c.id, dim, seed: w.data.seed, player: publicState(rec), pos: c.pos, players: othersIn(dim, c), spawn: spawnPoint(dim) });
      broadcast({ t: 'pjoin', id: c.id, nick: rec.nick, pos: c.pos, admin: rec.admin, owner: !!rec.owner, creative: rec.creative, dim, armor: armorIds(rec) }, ws, dim);
      sysChat(`${rec.nick} зашёл(ла) в игру`, 'join');
      if (first) send(ws, { t: 'chat', sys: true, kind: 'admin', text: 'Вы первый игрок — теперь вы владелец и администратор сервера! Нажмите P, чтобы открыть админ-панель.' });
      pushAdminLists();
      return;
    }

    if (c.gone) return;
    const w = W(c.dim);
    switch (m.t) {
      case 'report': addReport(ws, c, m); break;
      case 'table': useTable(ws, c, m); break;
      case 'crystal': { // разбить кликом
        const q = CRYSTALS[m.i];
        if (q && c.dim === 'end' && Math.hypot(q.x - c.pos.x, q.y - c.pos.y - 1.6, q.z - c.pos.z) < 8) breakCrystal(c, m.i);
        break;
      }
      case 'anim':
        if (Date.now() - (c.lastAnim || 0) > 800) { c.lastAnim = Date.now(); broadcast({ t: 'anim', id: c.id, kind: m.kind === 'drink' ? 'drink' : 'eat' }, ws, c.dim); }
        break;
      case 'deleteAccount': deleteAccount(ws, c); break;
      case 'skin': {
        const v = String(m.skin || '');
        if (v.length < 20000 && /^(c:[0-9a-f]{6},[0-9a-f]{6}|data:image\/png;base64,[A-Za-z0-9+\/=]+)$/.test(v)) { c.skin = v; broadcast({ t: 'skin', id: c.id, skin: v }); }
        for (const o of clients.values()) if (o !== c && o.skin) send(ws, { t: 'skin', id: o.id, skin: o.skin });
        break;
      }
      case 'chunks': {
        if (!Array.isArray(m.list) || m.list.length > 64) return;
        const centerX = Math.floor(c.pos.x / CHUNK), centerZ = Math.floor(c.pos.z / CHUNK);
        for (const coords of m.list) {
          if (!Array.isArray(coords) || coords.length !== 2 || !coords.every(isInt)) continue;
          const [cx, cz] = coords;
          if (Math.max(Math.abs(cx - centerX), Math.abs(cz - centerZ)) > 8) continue;
          const x = cx * CHUNK, z = cz * CHUNK;
          if (!worldContains(c.dim, x, z) || !worldContains(c.dim, x + CHUNK - 1, z + CHUNK - 1)) continue;
          send(ws, { t: 'chunk', dim: c.dim, cx, cz, edits: w.editsForChunk(cx, cz) });
        }
        break;
      }
      case 'pos': {
        const p = c.pos;
        const xLimit = c.dim === 'overworld' ? WORLD_COORD_LIMIT : WORLD_SIZE;
        p.x = Math.max(c.dim === 'overworld' ? -xLimit : -5, Math.min(xLimit + (c.dim === 'overworld' ? 0 : 5), num(m.x)));
        p.y = Math.max(-50, Math.min(HEIGHT + 100, num(m.y)));
        p.z = Math.max(c.dim === 'overworld' ? -xLimit : -5, Math.min(xLimit + (c.dim === 'overworld' ? 0 : 5), num(m.z)));
        p.ry = num(m.ry); p.rx = num(m.rx);
        if (c.sleeping && Math.hypot(p.x - c.sleeping.x - 0.5, p.z - c.sleeping.z - 0.5) > 1.7) c.sleeping = null;
        p.moving = !!m.mv; p.fly = !!m.fl;
        c.dirty = true;
        tickSurvival(c);
        break;
      }
      case 'sleep': trySleep(ws, c, m); break;
      case 'break': {
        const { x, y, z } = m;
        if (![x, y, z].every(isInt)) return;
        const id = w.getBlock(x, y, z);
        if ((id === B.CHEST || id === B.WARDROBE) && chests[`${c.dim}:${x},${y},${z}`]?.some(Boolean)) { send(ws, { t: 'chat', sys: true, kind: 'error', text: 'Сначала заберите вещи из сундука' }); return send(ws, { t: 'block', dim: c.dim, x, y, z, id }); }
        if (id === B.DOOR || id === B.DOOR_OPEN) {
          const lock = world2.doors[`${c.dim},${x},${y},${z}`] || world2.doors[`${c.dim},${x},${y - 1},${z}`];
          if (lock && !c.rec.owner && ![...c.rec.inventory.hotbar, ...c.rec.inventory.slots].some((s) => s?.lock === lock)) return send(ws, { t: 'block', dim: c.dim, x, y, z, id });
        }
        if (!isSpawnGift(c.dim, x, y, z) && protectedFrom(c.key, c.dim, x, y, z)) { send(ws, { t: 'chat', sys: true, kind: 'error', text: 'Это чужая территория, дом или спавн' }); return send(ws, { t: 'block', dim: c.dim, x, y, z, id }); }
        if (id !== B.AIR && !c.rec.creative) quest(c, 'dig');
        const def = BLOCKS[id];
        const near = Math.hypot(x + 0.5 - c.pos.x, y + 0.5 - (c.pos.y + 1.6), z + 0.5 - c.pos.z) < 10;
        if (!near || id === B.AIR || def?.liquid || (def?.unbreakable && !c.rec.creative) || !worldContains(c.dim, x, z) || y < 0 || y >= HEIGHT) {
          return send(ws, { t: 'block', dim: c.dim, x, y, z, id });
        }
        const tool = toolForBreak(c.rec, m);
        const plateKey = `${c.dim},${x},${y},${z}`;
        if (id === B.TABLE && plates[plateKey] && giveBack(c.rec, plates[plateKey])) { delete plates[plateKey]; savePlates(); pushInv(ws, c.rec); }
        let nb = B.AIR;
        if (id !== B.LAVA && y <= 20) for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]]) {
          const n = w.getBlock(x + dx, y + dy, z + dz);
          if (n === B.WATER) nb = B.WATER;
          if (n === B.LAVA) nb = B.LAVA;
        }
        w.setBlock(x, y, z, nb);
        broadcast({ t: 'block', dim: c.dim, x, y, z, id: nb }, null, c.dim);
        const other = bedPartner(id, x, y, z); // вторая половина кровати исчезает вместе с первой
        if (other && w.getBlock(other.x, other.y, other.z) === other.id) {
          w.setBlock(other.x, other.y, other.z, B.AIR);
          broadcast({ t: 'block', dim: c.dim, x: other.x, y: other.y, z: other.z, id: B.AIR }, null, c.dim);
        }
        if (id === B.OBSIDIAN || id === B.PORTAL) extinguishBroken(w, c.dim, x, y, z);
        if (!c.rec.creative) {
          let drop = dropFor(id, tool, false);
          if (id === B.GRAVEL && drop === B.GRAVEL && Math.random() < 0.15) drop = I.FLINT;
          if (drop) addInv(c.rec, drop, 1);
          if (id === B.GIFT) openGift(c);
          if (isTool(tool) || tool === I.FLINT_STEEL) wearItem(c.rec.inventory, tool, 1);
          pushInv(ws, c.rec);
          scheduleSave();
        }
        break;
      }
      case 'attack': {
        attackPlayer(ws, c, w);
        break;
      }
      case 'place': {
        const { x, y, z, id } = m;
        if (![x, y, z, id].every(isInt)) return;
        const cur = w.getBlock(x, y, z);
        if (protectedFrom(c.key, c.dim, x, y, z)) { pushInv(ws, c.rec); return send(ws, { t: 'block', dim: c.dim, x, y, z, id: cur }); }
        const near = Math.hypot(x + 0.5 - c.pos.x, y + 0.5 - (c.pos.y + 1.6), z + 0.5 - c.pos.z) < 10;
        const inside = worldContains(c.dim, x, z) && y >= 0 && y < HEIGHT;
        if (!inside || !near || !PLACEABLE.includes(id) || (cur !== B.AIR && cur !== B.WATER && cur !== B.LAVA && cur !== B.PORTAL)) return send(ws, { t: 'block', dim: c.dim, x, y, z, id: cur });
        let head = null;
        if (id === B.BED) {
          const dir = [0, 1, 2, 3].includes(m.dir) ? m.dir : 0, [dx, dz] = BED_DIRS[dir];
          head = { x: x + dx, y, z: z + dz, id: B.BED_HEAD + dir, foot: B.BED_FOOT + dir };
          const there = w.getBlock(head.x, y, head.z);
          if ((there !== B.AIR && there !== B.WATER) || !worldContains(c.dim, head.x, head.z) || protectedFrom(c.key, c.dim, head.x, y, head.z)) {
            pushInv(ws, c.rec);
            send(ws, { t: 'block', dim: c.dim, x: head.x, y, z: head.z, id: there });
            return send(ws, { t: 'block', dim: c.dim, x, y, z, id: cur });
          }
        }
        if (!c.rec.creative) {
          if (countOf(c.rec.inventory, id) < 1) { pushInv(ws, c.rec); return send(ws, { t: 'block', dim: c.dim, x, y, z, id: cur }); }
          addInv(c.rec, id, -1);
          pushInv(ws, c.rec);
        }
        if ((id === B.DUST || id === B.BUTTON || id === B.LEVER) && !BLOCKS[w.getBlock(x, y - 1, z)].solid) return send(ws, { t: 'block', dim: c.dim, x, y, z, id: cur });
        const placed = head ? head.foot : id === B.OBSERVER ? B.OBSERVER + ([0, 1, 2, 3].includes(m.dir) ? m.dir : 0) : id;
        w.setBlock(x, y, z, placed);
        broadcast({ t: 'block', dim: c.dim, x, y, z, id: placed }, null, c.dim);
        if (head) {
          w.setBlock(head.x, y, head.z, head.id);
          broadcast({ t: 'block', dim: c.dim, x: head.x, y, z: head.z, id: head.id }, null, c.dim);
        }
        break;
      }
      case 'use': {
        const { x, y, z } = m;
        if (![x, y, z].every(isInt)) return;
        const near = Math.hypot(x + 0.5 - c.pos.x, y + 0.5 - (c.pos.y + 1.6), z + 0.5 - c.pos.z) < 10;
        if (!near) return;
        const id = w.getBlock(x, y, z);
        const item = c.rec.creative ? (m.item || 0) : (Number.isInteger(m.item) && (countOf(c.rec.inventory, m.item) > 0 || m.item === 0) ? m.item : 0);
        const type = [I.EGG_PIG, I.EGG_COW, I.EGG_SHEEP, ...ANIMAL_EGGS].indexOf(item);
        if (type >= 0) {
          if (animals.length >= 30 || !free(w, x, y + 1, z)) return;
          animals.push({ id: nextMob++, type, dim: c.dim, x: x + 0.5, y: y + 1, z: z + 0.5, ry: 0, hp: 50, walk: 0 });
          if (!c.rec.creative) { addInv(c.rec, item, -1); pushInv(ws, c.rec); scheduleSave(); }
          return;
        }
        if (id === B.CRAFTING_TABLE) {
          c.rec.workOpen = true;
          send(ws, { t: 'workbench', open: true });
          pushInv(ws, c.rec);
          return;
        }
        if (id === B.END_PORTAL || id === B.PORTAL) { travelThrough(c, id, { x, z }); return; }
        const canLight = c.rec.creative || item === I.FLINT_STEEL || item === 0;
        if (canLight) {
          const frame = findPortalFrame((i, j, k) => w.getBlock(i, j, k), x, y, z);
          if (frame) {
            lightFrame(w, frame, c.dim);
            send(ws, { t: 'chat', sys: true, kind: 'info', text: 'Портал в Ад зажжён!' });
          } else if (item === I.FLINT_STEEL && w.getBlock(x, y + 1, z) === B.AIR) ignite(c.dim, x, y + 1, z, 3);
          else if (item === I.FLINT_STEEL && BURNS().includes(id)) ignite(c.dim, x, y, z, 3);
        }
        break;
      }
      case 'enterPortal': {
        const bx = Math.floor(c.pos.x), by = Math.floor(c.pos.y), bz = Math.floor(c.pos.z);
        const ids = [w.getBlock(bx, by, bz), w.getBlock(bx, by + 1, bz)];
        const p = ids.find((id) => id === B.PORTAL || id === B.END_PORTAL);
        if (p) travelThrough(c, p, c.pos);
        break;
      }
      case 'craft': {
        const recipe = RECIPES.find((r) => r.id === m.recipe);
        if (!recipe) return send(ws, { t: 'chat', sys: true, kind: 'error', text: 'Неизвестный рецепт' });
        if (!applyCraft(c.rec.inventory, recipe, c.rec.creative)) return send(ws, { t: 'chat', sys: true, kind: 'error', text: 'Не хватает материалов' });
        pushInv(ws, c.rec);
        scheduleSave();
        send(ws, { t: 'chat', sys: true, kind: 'info', text: 'Скрафчено: ' + recipe.name });
        break;
      }
      case 'chat': {
        const text = String(m.text || '').slice(0, 200).trim();
        if (!text) return;
        if (text.startsWith('/')) return handleCommand(ws, c, text);
        broadcast({ t: 'chat', from: c.rec.nick, admin: c.rec.admin, text });
        break;
      }
      case 'admin': {
        const r = adminAction(c.key, m.action, m.target, m.value);
        send(ws, { t: 'adminResult', ok: r.ok, error: r.error, text: r.text });
        break;
      }
      case 'adminList': {
        if (c.rec.admin) send(ws, { t: 'adminList', players: adminList() });
        else send(ws, { t: 'adminResult', ok: false, error: 'У вас нет прав администратора' });
        break;
      }
      case 'sel': {
        c.rec.sel = Math.max(0, Math.min(8, m.sel | 0));
        break;
      }
      case 'invClick': {
        ensureInv(c.rec);
        const where = String(m.where || '');
        const index = m.index | 0;
        const button = m.button | 0;
        const shift = !!m.shift;
        if (where === 'work' || where === 'wresult') {
          if (!c.rec.workOpen && !c.rec.creative) return;
        }
        const before = armorIds(c.rec).join();
        const r = clickSlot(c.rec.inventory, c.rec.cursor, where, index, button, shift);
        c.rec.cursor = r.cursor || null;
        if (r.dropped) dropItem(c, r.dropped);
        pushInv(ws, c.rec);
        if (armorIds(c.rec).join() !== before) broadcastArmor(c);
        scheduleSave();
        break;
      }
      case 'invClose': {
        ensureInv(c.rec);
        returnCraftItems(c.rec.inventory);
        if (c.rec.cursor) {
          const left = c.rec.cursor.n - addToInv(c.rec.inventory, c.rec.cursor.id, c.rec.cursor.n, c.rec.cursor.dur);
          c.rec.cursor = left > 0 ? stack(c.rec.cursor.id, left, c.rec.cursor.dur) : null;
        }
        c.rec.workOpen = false;
        pushInv(ws, c.rec);
        scheduleSave();
        break;
      }
      case 'invCreative': {
        if (!c.rec.creative) return;
        const id = parseItem(m.id);
        if (!Number.isInteger(id) || id === B.AIR || (!ITEMS[id] && !BLOCKS[id])) return;
        const n = m.button === 2 ? 1 : maxStack(id);
        c.rec.cursor = stack(id, n);
        pushInv(ws, c.rec);
        break;
      }
      case 'setHotbar': {
        if (!c.rec.creative) return;
        const i = Math.max(0, Math.min(8, m.index | 0));
        const id = parseItem(m.id);
        if (!Number.isInteger(id) || id === 0) { c.rec.inventory.hotbar[i] = null; }
        else if (ITEMS[id] || BLOCKS[id]) c.rec.inventory.hotbar[i] = stack(id, maxStack(id) > 1 ? 64 : 1);
        pushInv(ws, c.rec);
        break;
      }
      case 'ping': send(ws, { t: 'pong', ts: m.ts }); break;
    }
  });
  ws.on('close', () => {
    if (!c) return;
    savePos(c);
    clients.delete(ws);
    c.rec.lastSeen = Date.now();
    scheduleSave();
    broadcast({ t: 'pleave', id: c.id }, null, c.dim);
    sysChat(`${c.rec.nick} вышел(ла) из игры`, 'join');
    pushAdminLists();
  });
});

setInterval(() => {
  const byDim = {};
  for (const c of clients.values()) if (c.dirty) {
    c.dirty = false;
    const p = c.pos;
    (byDim[c.dim] ||= []).push([c.id, +p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2), +p.ry.toFixed(2), +p.rx.toFixed(2), p.moving ? 1 : 0, p.fly ? 1 : 0]);
  }
  for (const [dim, list] of Object.entries(byDim)) broadcast({ t: 'pos', dim, list }, null, dim);
}, 66);

setInterval(() => { for (const ws of wss.clients) { if (ws.isAlive === false) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); } }, 30000);
wss.on('connection', (ws) => { ws.isAlive = true; ws.on('pong', () => (ws.isAlive = true)); });

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { saveAll(); await backupNow(); process.exit(0); });

setInterval(tickScreens, 100);
setInterval(tickFires, 500);
setInterval(tickZombies, 200);
setInterval(() => { // чары регенерации
  for (const c of clients.values()) if (c.rec.health > 0 && c.rec.health < MAX_HEALTH && enchanted(c, 245)) { c.rec.health = Math.min(MAX_HEALTH, c.rec.health + 1); pushState(c.key); }
}, 3000);
buildSpawn(); // после объявления сохранения
watchFluids();
setInterval(tickFluids, 350);
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Сервер запущен: http://localhost:${PORT}`);
  console.log(SERVER_PASSWORD ? 'Приватный сервер: вход по паролю (SERVER_PASSWORD)' : 'Открытый сервер: пароль для входа не нужен');
  if (process.env.OWNER_KEY || process.env.ADMIN_PASSWORD) console.log('Пароль администратора задан через ADMIN_PASSWORD');
  else console.log(`Пароль администратора: ${ADMIN_PASSWORD} (команда в чате: /login ${ADMIN_PASSWORD})`);
});