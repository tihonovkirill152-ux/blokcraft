// Сервер браузерного Майнкрафта: Express + WebSocket
import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';
import { createGenerator, BLOCKS, B, CHUNK, HEIGHT, WORLD_SIZE, PLACEABLE } from './public/js/worldgen.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const WORLD_FILE = path.join(DATA_DIR, 'world.json');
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

// ---------- пароль администратора ----------
let ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
if (!ADMIN_PASSWORD) {
  try { ADMIN_PASSWORD = fs.readFileSync(PW_FILE, 'utf8').trim(); } catch {}
  if (!ADMIN_PASSWORD) {
    ADMIN_PASSWORD = crypto.randomBytes(5).toString('hex');
    fs.writeFileSync(PW_FILE, ADMIN_PASSWORD + '\n');
  }
}

// Пароль для входа на сервер (приватный сервер). Пусто = вход открыт всем.
const SERVER_PASSWORD = process.env.SERVER_PASSWORD || '';
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

// ---------- мир ----------
const world = readJSON(WORLD_FILE, null) || { seed: Math.floor(Math.random() * 1e9), edits: {} };
const gen = createGenerator(world.seed);
const chunkCache = new Map();
function baseBlock(x, y, z) {
  const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
  const k = cx + ',' + cz;
  let c = chunkCache.get(k);
  if (!c) { c = gen.generateChunk(cx, cz); chunkCache.set(k, c); }
  return c[(x - cx * CHUNK) + (z - cz * CHUNK) * CHUNK + y * CHUNK * CHUNK];
}
function getBlock(x, y, z) {
  if (x < 0 || z < 0 || x >= WORLD_SIZE || z >= WORLD_SIZE || y < 0 || y >= HEIGHT) return B.AIR;
  const e = world.edits[x + ',' + y + ',' + z];
  return e !== undefined ? e : baseBlock(x, y, z);
}
function setBlock(x, y, z, id) {
  const key = x + ',' + y + ',' + z;
  if (baseBlock(x, y, z) === id) delete world.edits[key]; else world.edits[key] = id;
  scheduleSave();
}

// ---------- игроки ----------
const players = readJSON(PLAYERS_FILE, {}); // ключ: ник в нижнем регистре
let saveTimer = null;
function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(saveAll, 1000);
}
function saveAll() {
  clearTimeout(saveTimer); saveTimer = null;
  try {
    writeJSONAtomic(WORLD_FILE, world);
    writeJSONAtomic(PLAYERS_FILE, players);
  } catch (e) { console.error('Ошибка сохранения', e); }
}
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const NICK_RE = /^[\p{L}\p{N}_\-\.]{2,16}$/u;

function spawnPoint(spread = 0) {
  const c = Math.floor(WORLD_SIZE / 2);
  const ox = Math.round((Math.random() * 2 - 1) * spread), oz = Math.round((Math.random() * 2 - 1) * spread);
  for (const want of [[B.GRASS], [B.GRASS, B.SAND, B.DIRT, B.STONE]]) {
    for (let r = 0; r < 60; r++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
      const x = c + ox + dx, z = c + oz + dz;
      if (x < 2 || z < 2 || x >= WORLD_SIZE - 2 || z >= WORLD_SIZE - 2) continue;
      let y = HEIGHT - 1;
      while (y > 0 && getBlock(x, y, z) === B.AIR) y--;
      const g = getBlock(x, y, z);
      if (want.includes(g) && getBlock(x, y + 1, z) === B.AIR && getBlock(x, y + 2, z) === B.AIR)
        return { x: x + 0.5, y: y + 1.01, z: z + 0.5 };
    }
  }
  return { x: c + 0.5, y: HEIGHT - 2, z: c + 0.5 };
}

function publicState(rec) {
  return {
    nick: rec.nick, coins: rec.coins, admin: rec.admin, owner: !!rec.owner,
    creative: rec.creative, flight: rec.flight, inventory: rec.inventory,
  };
}

// ---------- сеть ----------
const app = express();
app.use('/vendor', express.static(path.join(__dirname, 'node_modules/three/build')));
app.use(express.static(path.join(__dirname, 'public')));
app.get('/config', (req, res) => res.json({ passwordRequired: !!SERVER_PASSWORD }));
app.get('/health', (req, res) => res.json({ ok: true, online: clients.size }));
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });

const clients = new Map(); // ws -> {id, key, rec, pos}
let nextId = 1;

function send(ws, msg) { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); }
function broadcast(msg, except) {
  const s = JSON.stringify(msg);
  for (const ws of clients.keys()) if (ws !== except && ws.readyState === 1) ws.send(s);
}
function sysChat(text, kind = 'sys') { broadcast({ t: 'chat', sys: true, kind, text }); }
function findOnline(key) { for (const [ws, c] of clients) if (c.key === key) return [ws, c]; return null; }

function adminList() {
  const online = [...clients.values()].map((c) => ({ id: c.id, ...publicState(c.rec), key: c.key, online: true }));
  return online.sort((a, b) => a.nick.localeCompare(b.nick));
}
function pushAdminLists() {
  const list = adminList();
  for (const [ws, c] of clients) if (c.rec.admin) send(ws, { t: 'adminList', players: list });
}
function pushState(key) {
  const f = findOnline(key);
  if (f) send(f[0], { t: 'state', player: publicState(f[1].rec) });
  broadcast({ t: 'pinfo', id: f ? f[1].id : null, nick: players[key].nick, admin: players[key].admin, owner: !!players[key].owner, creative: players[key].creative });
}

// Выполнение админ-команды (проверка прав на сервере)
function adminAction(actorKey, action, targetName, value) {
  const actor = players[actorKey];
  if (!actor || !actor.admin) return { ok: false, error: 'У вас нет прав администратора' };
  const tKey = String(targetName || '').toLowerCase();
  const target = players[tKey];
  if (!target) return { ok: false, error: 'Игрок не найден: ' + targetName };
  let text;
  switch (action) {
    case 'coins': {
      const amt = Math.trunc(Number(value));
      if (!Number.isFinite(amt) || amt === 0 || Math.abs(amt) > 1e9) return { ok: false, error: 'Неверная сумма' };
      const before = target.coins;
      target.coins = Math.max(0, Math.min(1e12, target.coins + amt));
      const diff = target.coins - before;
      text = diff >= 0 ? `${actor.nick} выдал(а) ${diff} монет игроку ${target.nick}` : `${actor.nick} забрал(а) ${-diff} монет у игрока ${target.nick}`;
      break;
    }
    case 'creative': {
      target.creative = !!value;
      text = `${actor.nick} ${target.creative ? 'включил(а)' : 'выключил(а)'} креатив для ${target.nick}`;
      break;
    }
    case 'flight': {
      target.flight = !!value;
      text = `${actor.nick} ${target.flight ? 'включил(а)' : 'выключил(а)'} полёт для ${target.nick}`;
      break;
    }
    case 'admin': {
      const v = !!value;
      if (!v && target.owner) return { ok: false, error: 'Нельзя снять права администратора с владельца сервера' };
      target.admin = v;
      text = v ? `${actor.nick} выдал(а) права администратора игроку ${target.nick}` : `${actor.nick} снял(а) права администратора с игрока ${target.nick}`;
      break;
    }
    default: return { ok: false, error: 'Неизвестная команда' };
  }
  scheduleSave();
  pushState(tKey);
  sysChat(text, 'admin');
  pushAdminLists();
  // если у цели забрали админку — закрыть ей панель
  const f = findOnline(tKey);
  if (f && action === 'admin' && !target.admin) send(f[0], { t: 'adminList', players: [] });
  return { ok: true, text };
}

function handleCommand(ws, c, text) {
  const parts = text.slice(1).trim().split(/\s+/);
  const cmd = (parts[0] || '').toLowerCase();
  const reply = (t, kind = 'info') => send(ws, { t: 'chat', sys: true, kind, text: t });
  const res = (r) => { if (!r.ok) reply(r.error, 'error'); };
  const onOff = (s) => /^(on|1|вкл|да|true)$/i.test(s || '');
  switch (cmd) {
    case 'help': case 'помощь':
      reply('Команды: /login <пароль>, /list, /spawn' + (c.rec.admin ? ', /coins <ник> <±сумма>, /creative <ник> on|off, /fly <ник> on|off, /op <ник>, /deop <ник>' : ''));
      break;
    case 'login':
      if (parts[1] && safeEq(parts[1], ADMIN_PASSWORD)) {
        c.rec.admin = true; c.rec.owner = true; scheduleSave();
        reply('Пароль верный — вы владелец и администратор сервера', 'admin');
        pushState(c.key); pushAdminLists();
      } else reply('Неверный пароль', 'error');
      break;
    case 'list':
      reply('Онлайн: ' + [...clients.values()].map((x) => x.rec.nick).join(', '));
      break;
    case 'spawn':
      send(ws, { t: 'teleport', pos: spawnPoint(2) });
      break;
    case 'coins': res(adminAction(c.key, 'coins', parts[1], parts[2])); break;
    case 'creative': case 'gm': res(adminAction(c.key, 'creative', parts[1], onOff(parts[2]))); break;
    case 'fly': res(adminAction(c.key, 'flight', parts[1], onOff(parts[2]))); break;
    case 'op': res(adminAction(c.key, 'admin', parts[1], true)); break;
    case 'deop': res(adminAction(c.key, 'admin', parts[1], false)); break;
    default: reply('Неизвестная команда. Напишите /help', 'error');
  }
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const isInt = (v) => Number.isInteger(v);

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
      const first = !Object.values(players).some((p) => p.owner);
      if (!rec) {
        rec = players[key] = { nick, coins: 0, admin: false, owner: false, creative: false, flight: false, inventory: {}, pos: null, created: Date.now() };
      }
      rec.tokenHash = sha(token);
      if (first || pwOk) { rec.owner = true; rec.admin = true; }
      rec.lastSeen = Date.now();
      scheduleSave();
      const pos = rec.pos && rec.pos.y > 0 ? rec.pos : spawnPoint(4);
      c = { id: nextId++, key, rec, pos: { x: pos.x, y: pos.y, z: pos.z, ry: 0, rx: 0 } };
      clients.set(ws, c);
      const others = [...clients.values()].filter((o) => o !== c).map((o) => ({ id: o.id, nick: o.rec.nick, pos: o.pos, admin: o.rec.admin, owner: !!o.rec.owner, creative: o.rec.creative }));
      send(ws, { t: 'welcome', id: c.id, seed: world.seed, edits: world.edits, player: publicState(rec), pos: c.pos, players: others, spawn: spawnPoint() });
      broadcast({ t: 'pjoin', id: c.id, nick: rec.nick, pos: c.pos, admin: rec.admin, owner: !!rec.owner, creative: rec.creative }, ws);
      sysChat(`${rec.nick} зашёл(ла) в игру`, 'join');
      if (first) send(ws, { t: 'chat', sys: true, kind: 'admin', text: 'Вы первый игрок — теперь вы владелец и администратор сервера! Нажмите P, чтобы открыть админ-панель.' });
      pushAdminLists();
      return;
    }

    switch (m.t) {
      case 'pos': {
        const p = c.pos;
        p.x = Math.max(-5, Math.min(WORLD_SIZE + 5, num(m.x)));
        p.y = Math.max(-50, Math.min(HEIGHT + 100, num(m.y)));
        p.z = Math.max(-5, Math.min(WORLD_SIZE + 5, num(m.z)));
        p.ry = num(m.ry); p.rx = num(m.rx);
        p.moving = !!m.mv; p.fly = !!m.fl;
        c.rec.pos = { x: p.x, y: p.y, z: p.z };
        c.dirty = true;
        break;
      }
      case 'break': {
        const { x, y, z } = m;
        if (![x, y, z].every(isInt)) return;
        const id = getBlock(x, y, z);
        const def = BLOCKS[id];
        const near = Math.hypot(x + 0.5 - c.pos.x, y + 0.5 - (c.pos.y + 1.6), z + 0.5 - c.pos.z) < 10;
        if (!near || id === B.AIR || def.liquid || (def.unbreakable && !c.rec.creative) || x < 0 || z < 0 || x >= WORLD_SIZE || z >= WORLD_SIZE || y < 0 || y >= HEIGHT) {
          return send(ws, { t: 'block', x, y, z, id });
        }
        // если рядом вода — дыра заполняется водой (простая имитация)
        let nb = B.AIR;
        if (y <= 20) for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]]) if (getBlock(x + dx, y + dy, z + dz) === B.WATER) nb = B.WATER;
        setBlock(x, y, z, nb);
        broadcast({ t: 'block', x, y, z, id: nb });
        if (!c.rec.creative) {
          const drop = def.drop ?? id;
          if (id !== B.BEDROCK) {
            c.rec.inventory[drop] = (c.rec.inventory[drop] || 0) + 1;
            send(ws, { t: 'inv', inventory: c.rec.inventory });
          }
        }
        break;
      }
      case 'place': {
        const { x, y, z, id } = m;
        if (![x, y, z, id].every(isInt)) return;
        const cur = getBlock(x, y, z);
        const near = Math.hypot(x + 0.5 - c.pos.x, y + 0.5 - (c.pos.y + 1.6), z + 0.5 - c.pos.z) < 10;
        const inside = x >= 0 && z >= 0 && x < WORLD_SIZE && z < WORLD_SIZE && y >= 0 && y < HEIGHT;
        if (!inside || !near || !PLACEABLE.includes(id) || (cur !== B.AIR && cur !== B.WATER)) return send(ws, { t: 'block', x, y, z, id: cur });
        if (!c.rec.creative) {
          if (!(c.rec.inventory[id] > 0)) { send(ws, { t: 'inv', inventory: c.rec.inventory }); return send(ws, { t: 'block', x, y, z, id: cur }); }
          c.rec.inventory[id]--;
          if (c.rec.inventory[id] <= 0) delete c.rec.inventory[id];
          send(ws, { t: 'inv', inventory: c.rec.inventory });
        }
        setBlock(x, y, z, id);
        broadcast({ t: 'block', x, y, z, id });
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
      case 'ping': send(ws, { t: 'pong', ts: m.ts }); break;
    }
  });
  ws.on('close', () => {
    if (!c) return;
    clients.delete(ws);
    c.rec.lastSeen = Date.now();
    scheduleSave();
    broadcast({ t: 'pleave', id: c.id });
    sysChat(`${c.rec.nick} вышел(ла) из игры`, 'join');
    pushAdminLists();
  });
});

// рассылка позиций 15 раз в секунду
setInterval(() => {
  const list = [];
  for (const c of clients.values()) if (c.dirty) { c.dirty = false; const p = c.pos; list.push([c.id, +p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2), +p.ry.toFixed(2), +p.rx.toFixed(2), p.moving ? 1 : 0, p.fly ? 1 : 0]); }
  if (list.length) broadcast({ t: 'pos', list });
}, 66);

// keepalive
setInterval(() => { for (const ws of wss.clients) { if (ws.isAlive === false) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); } }, 30000);
wss.on('connection', (ws) => { ws.isAlive = true; ws.on('pong', () => (ws.isAlive = true)); });

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { saveAll(); process.exit(0); });

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Сервер запущен: http://localhost:${PORT}`);
  console.log(SERVER_PASSWORD ? 'Приватный сервер: вход по паролю (SERVER_PASSWORD)' : 'Открытый сервер: пароль для входа не нужен');
  if (process.env.ADMIN_PASSWORD) console.log('Пароль администратора задан через ADMIN_PASSWORD');
  else console.log(`Пароль администратора: ${ADMIN_PASSWORD} (команда в чате: /login ${ADMIN_PASSWORD})`);
});
