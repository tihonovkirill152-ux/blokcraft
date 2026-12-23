// Автотест протокола: два+ клиента, правки мира, админ-команды, права, сохранение
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import WebSocket from 'ws';
import { createGenerator, B, HEIGHT, findPortalFrame, portalCells } from '../public/js/worldgen.js';
import { I, ITEMS, dropFor, canHarvest, breakMultiplier, applyCraft, RECIPES, STARTER, emptyInv, stack, clickSlot, shiftMove, peekCraft, damageAfterArmor, armorPoints, armorSpeedBonus, countOf, addToInv, migrateInv, registerModItems, parseItem, TIER } from '../public/js/items.js';

const PORT = 3100 + Math.floor(Math.random() * 500);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-test-'));
const PW = 'secret-test-pw';
let srv;
fs.writeFileSync(path.join(DATA, 'world.json'), JSON.stringify({ seed: 1, edits: {} }));
registerModItems(JSON.parse(fs.readFileSync(new URL('../mods.json', import.meta.url), 'utf8')));
function startServer(extra = {}) {
  return new Promise((res) => {
    srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT, DATA_DIR: DATA, ADMIN_PASSWORD: PW, ...extra }, stdio: ['ignore', 'pipe', 'inherit'] });
    srv.stdout.on('data', (d) => { if (String(d).includes('Сервер запущен')) res(); });
  });
}
const stopServer = () => new Promise((res) => { srv.on('exit', res); srv.kill('SIGTERM'); });

let pass = 0, fail = 0;
function check(name, cond) { if (cond) { pass++; console.log('  ✔', name); } else { fail++; console.log('  ✘', name); } }

class Client {
  constructor(nick, token, password, serverPassword) { this.nick = nick; this.token = token || 'tok-' + nick + '-0123456789abcdef'; this.password = password; this.serverPassword = serverPassword; this.msgs = []; this.waiters = []; }
  connect() {
    return new Promise((res, rej) => {
      this.ws = new WebSocket(`ws://localhost:${PORT}/ws`);
      this.ws.on('open', () => this.ws.send(JSON.stringify({ t: 'join', nick: this.nick, token: this.token, password: this.password, serverPassword: this.serverPassword })));
      this.ws.on('message', (d) => {
        const m = JSON.parse(d); this.msgs.push(m);
        if (m.t === 'welcome') { this.welcome = m; this.state = m.player; res(m); }
        if (m.t === 'joinError') res(m);
        if (m.t === 'state') this.state = m.player;
        if (m.t === 'inv') { this.state.inventory = m.inventory; if (m.bag) this.state.bag = m.bag; this.state.cursor = m.cursor; if (m.health != null) this.state.health = m.health; }
        if (m.t === 'health') this.state.health = m.health;
        if (m.t === 'dimension') this.dim = m.dim;
        this.waiters = this.waiters.filter((w) => { if (w.f(m)) { w.res(m); return false; } return true; });
      });
      this.ws.on('error', rej);
    });
  }
  send(m) { this.ws.send(JSON.stringify(m)); }
  wait(f, ms = 2000) {
    return new Promise((res) => {
      const w = { f, res }; this.waiters.push(w);
      setTimeout(() => { this.waiters = this.waiters.filter((x) => x !== w); res(null); }, ms);
    });
  }
  close() { return new Promise((r) => { this.ws.on('close', r); this.ws.close(); }); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await startServer();
console.log('Сервер на порту', PORT, 'данные в', DATA);
const modsResponse = await fetch(`http://localhost:${PORT}/mods.json`);
const mods = await modsResponse.json();
check('сервер раздаёт описание дополнительных предметов', mods.weapons.some((item) => item.id === 'sword_steel'));
check('название предмета из mods.json принимается для /give', parseItem('sword_steel') === I.STEEL_SWORD);

const A = new Client('Кирилл'); const B2 = new Client('Гость');
console.log('Вход игроков');
const wa = await A.connect();
check('A вошёл', wa.t === 'welcome');
check('первый игрок — владелец и админ', A.state.owner && A.state.admin);
const wb = await B2.connect();
check('B вошёл', wb.t === 'welcome');
check('B — не админ', !B2.state.admin && !B2.state.owner);
check('B видит A в списке игроков', wb.players.some((p) => p.nick === 'Кирилл'));
check('подключение не передаёт все правки мира', !Object.hasOwn(wa, 'edits'));
{
  const cx = Math.floor(wa.pos.x / 16), cz = Math.floor(wa.pos.z / 16);
  const chunkWait = A.wait((m) => m.t === 'chunk' && m.cx === cx && m.cz === cz);
  A.send({ t: 'chunks', list: [[cx, cz]] });
  const chunk = await chunkWait;
  check('сервер отдаёт правки запрошенного чанка', !!chunk && Array.isArray(chunk.edits));
}

console.log('Дополнительные предметы и атака');
const modChest = B2.wait((m) => m.t === 'inv');
A.send({ t: 'admin', action: 'give', target: 'Гость', value: 'chest_iron' });
await modChest;
const chestSlot = B2.state.bag.hotbar.findIndex((st) => st?.id === I.MOD_IRON_CHEST);
check('админ выдаёт нагрудник из mods.json', chestSlot >= 0);
if (chestSlot >= 0) {
  const lifted = B2.wait((m) => m.t === 'inv');
  B2.send({ t: 'invClick', where: 'hotbar', index: chestSlot });
  await lifted;
  const equipped = B2.wait((m) => m.t === 'inv');
  B2.send({ t: 'invClick', where: 'armor', index: 1 });
  await equipped;
}
const modSword = A.wait((m) => m.t === 'inv');
A.send({ t: 'admin', action: 'give', target: 'Кирилл', value: 'sword_steel' });
await modSword;
const swordSlot = A.state.bag.hotbar.findIndex((st) => st?.id === I.STEEL_SWORD);
check('админ выдаёт стальной меч', swordSlot >= 0);
A.send({ t: 'pos', x: 96.5, y: 80, z: 100.5, ry: 0, rx: 0 });
B2.send({ t: 'pos', x: 96.5, y: 80, z: 96.5, ry: 0, rx: 0 });
if (swordSlot >= 0) A.send({ t: 'sel', sel: swordSlot });
await sleep(80);
const swordHit = B2.wait((m) => m.t === 'health' && m.health === 5);
const swordShot = A.wait((m) => m.t === 'shot' && m.hit);
A.send({ t: 'attack' });
check('стальной меч наносит урон с учётом защиты нагрудника', !!(await swordHit));
check('сервер подтверждает попадание меча выстрелом-эффектом', !!(await swordShot));
if (chestSlot >= 0) {
  const liftedArmor = B2.wait((m) => m.t === 'inv');
  B2.send({ t: 'invClick', where: 'armor', index: 1 });
  await liftedArmor;
  const stowedArmor = B2.wait((m) => m.t === 'inv');
  B2.send({ t: 'invClick', where: 'hotbar', index: chestSlot });
  await stowedArmor;
}
{
  const modArmor = emptyInv();
  modArmor.armor[1] = stack(I.MOD_IRON_CHEST);
  check('нагрудник добавляет 10 защиты и 1 скорости', armorPoints(modArmor) === 10 && armorSpeedBonus(modArmor) === 1);
  check('броня из mods.json снижает урон меча до 15', damageAfterArmor(25, modArmor) === 15);
}
check('пистолет наносит 35 урона на расстоянии до 20 блоков', ITEMS[I.PISTOL]?.damage === 35 && ITEMS[I.PISTOL]?.range === 20);
  const modPistol = A.wait((m) => m.t === 'inv');
  A.send({ t: 'admin', action: 'give', target: 'Кирилл', value: 'gun_pistol' });
  await modPistol;
  const pistolSlot = A.state.bag.hotbar.findIndex((st) => st?.id === I.PISTOL);
  check('админ выдаёт пистолет', pistolSlot >= 0);
  if (pistolSlot >= 0) A.send({ t: 'sel', sel: pistolSlot });
  const healedGuest = B2.wait((m) => m.t === 'health' && m.health === 20);
  A.send({ t: 'admin', action: 'heal', target: 'Гость', value: true });
  await healedGuest;
  A.send({ t: 'pos', x: 96.5, y: 80, z: 130.5, ry: 0, rx: 0 });
  B2.send({ t: 'pos', x: 96.5, y: 80, z: 109.5, ry: 0, rx: 0 });
  await sleep(500);
  const distantShot = A.wait((m) => m.t === 'shot' && !m.hit);
  A.send({ t: 'attack' });
  await sleep(100);
  check('пистолет не попадает за пределами 20 блоков', B2.state.health === 20);
  check('промах пистолета всё равно отображает выстрел', !!(await distantShot));
  B2.send({ t: 'pos', x: 96.5, y: 80, z: 112.5, ry: 0, rx: 0 });
  await sleep(500);
  const pistolHit = B2.wait((m) => m.t === 'health' && m.health === 0);
  const pistolShot = A.wait((m) => m.t === 'shot' && m.hit);
  A.send({ t: 'attack' });
  check('пистолет поражает игрока в пределах своей дальности', !!(await pistolHit));
  check('попадание пистолета подтверждается эффектом выстрела', !!(await pistolShot));
const safeHeldSlot = A.state.bag.hotbar.findIndex((st) => st?.id === I.STICK);
if (safeHeldSlot >= 0) A.send({ t: 'sel', sel: safeHeldSlot });
const dup = await new Client('кирилл', 'другой-токен-0123456789').connect();
check('второй вход с тем же ником (онлайн) отклонён', dup.t === 'joinError');

console.log('Позиции');
A.send({ t: 'pos', x: 96.5, y: 40, z: 96.5, ry: 1, rx: 0, mv: 1 });
const pm = await B2.wait((m) => m.t === 'pos' && m.list.some((p) => p[0] === wa.id));
check('позиция A дошла до B', !!pm);

console.log('Правки мира');
const gen = createGenerator(wa.seed);
const farChunk = gen.generateChunk(18, -7);
check('обычный мир генерируется за прежней границей и на отрицательных координатах', farChunk instanceof Uint8Array && gen.heightAt(300, -96) > 0);
{
  let site = null;
  const types = new Set();
  for (let cz = -10; cz <= 10; cz++) for (let cx = -10; cx <= 10; cx++) {
    for (const found of gen.structureSitesForChunk(cx, cz)) {
      site ||= found;
      types.add(found.type);
    }
  }
  check('генератор создаёт деревни, башни и руины', ['village', 'tower', 'ruins'].every((type) => types.has(type)));
  if (site) {
    const sameSite = createGenerator(wa.seed).structureSitesForChunk(Math.floor(site.x / 16), Math.floor(site.z / 16));
    check('структура генерируется детерминированно', sameSite.some((s) => s.x === site.x && s.z === site.z && s.type === site.type));
  }
}
const x = 96, z = 96, h = gen.heightAt(x, z);
// поставим игроков рядом
A.send({ t: 'pos', x: x + 0.5, y: h + 1, z: z + 2.5, ry: 0, rx: 0 });
B2.send({ t: 'pos', x: x + 2.5, y: h + 1, z: z + 0.5, ry: 0, rx: 0 });
await sleep(100);
const invBefore = { ...A.state.inventory };
let got = B2.wait((m) => m.t === 'block' && m.x === x && m.y === h && m.z === z);
A.send({ t: 'break', x, y: h, z });
const bm = await got;
check('ломание блока A разослано B', bm && (bm.id === B.AIR || bm.id === B.WATER));
await sleep(100);
const added = Object.keys(A.state.inventory).map(Number).filter((k) => (A.state.inventory[k] || 0) > (invBefore[k] || 0));
check('в выживании блок попал в инвентарь A', added.length === 1 && A.state.inventory[added[0]] === (invBefore[added[0]] || 0) + 1);
const dropId = added[0];
got = B2.wait((m) => m.t === 'block' && m.x === x && m.y === h && m.z === z && m.id === dropId);
A.send({ t: 'place', x, y: h, z, id: dropId });
check('установка блока A разослана B', !!(await got));
await sleep(100);
check('установка списала блок из инвентаря', !A.state.inventory[dropId]);
got = B2.wait((m) => m.t === 'block' && m.x === x && m.y === h + 1 && m.z === z);
B2.send({ t: 'place', x, y: h + 1, z, id: B.BRICK });
const rej = await got;
check('установка без блоков в выживании отклонена', rej && rej.id !== B.BRICK);
const bad = B2.wait((m) => m.t === 'block' && m.x === 5 && m.y === 30);
B2.send({ t: 'place', x: 5, y: 30, z: 5, id: B.BRICK });
const far = await bad;
check('слишком далёкая установка отклонена', far && far.id !== B.BRICK);

console.log('Админ-команды от не-админа отклоняются');
for (const [action, value] of [['coins', 100], ['coins', -5], ['creative', true], ['flight', true], ['admin', true]]) {
  const r = B2.wait((m) => m.t === 'adminResult');
  B2.send({ t: 'admin', action, target: 'Гость', value });
  const res = await r;
  check(`не-админ: ${action}=${value} отклонено`, res && !res.ok);
}
const r0 = B2.wait((m) => m.t === 'adminResult');
B2.send({ t: 'admin', action: 'admin', target: 'Кирилл', value: false });
check('не-админ не может снять админа с владельца', !(await r0).ok);
B2.send({ t: 'chat', text: '/coins Гость 999' });
await sleep(200);
check('не-админ не может выдать монеты через /coins', B2.state.coins === 0 && !B2.state.admin && !B2.state.creative && !B2.state.flight);
B2.send({ t: 'adminList' });
const al = await B2.wait((m) => m.t === 'adminList' || m.t === 'adminResult');
check('не-админ не получает список игроков админки', al && al.t === 'adminResult' && !al.ok);

console.log('Админ-команды от владельца');
const act = async (action, target, value) => { const s = B2.wait((m) => m.t === 'state'); const r = A.wait((m) => m.t === 'adminResult'); A.send({ t: 'admin', action, target, value }); return [await r, await s]; };
let [r, s] = await act('coins', 'Гость', 100);
check('выдать 100 монет', r.ok && s && s.player.coins === 100);
[r, s] = await act('coins', 'Гость', -30);
check('забрать 30 монет', r.ok && s && s.player.coins === 70);
[r, s] = await act('coins', 'Гость', -1000);
check('баланс не уходит в минус', r.ok && s && s.player.coins === 0);
[r, s] = await act('creative', 'Гость', true);
check('включить креатив', r.ok && s && s.player.creative === true);
got = A.wait((m) => m.t === 'block' && m.x === x && m.y === h + 1 && m.z === z && m.id === B.GOLD);
B2.send({ t: 'place', x, y: h + 1, z, id: B.GOLD });
check('в креативе можно ставить без инвентаря', !!(await got));
[r, s] = await act('creative', 'Гость', false);
check('выключить креатив', r.ok && s && s.player.creative === false);
[r, s] = await act('flight', 'Гость', true);
check('включить полёт', r.ok && s && s.player.flight === true);
[r, s] = await act('flight', 'Гость', false);
check('выключить полёт', r.ok && s && s.player.flight === false);
const chatAnn = B2.msgs.filter((m) => m.t === 'chat' && m.kind === 'admin').length;
check('админ-действия объявляются в чате', chatAnn >= 7);
[r, s] = await act('admin', 'Гость', true);
check('выдать права админа', r.ok && s && s.player.admin === true);
const bl = B2.wait((m) => m.t === 'adminList');
B2.send({ t: 'adminList' });
check('новый админ получает список игроков', !!(await bl));
const r2 = B2.wait((m) => m.t === 'adminResult');
B2.send({ t: 'admin', action: 'admin', target: 'Кирилл', value: false });
const rr = await r2;
check('админ не может снять права с владельца', rr && !rr.ok);
const r3 = A.wait((m) => m.t === 'state');
const r3b = B2.wait((m) => m.t === 'adminResult');
B2.send({ t: 'admin', action: 'coins', target: 'Кирилл', value: 50 });
check('новый админ может выдать монеты другому', (await r3b).ok && (await r3).player.coins === 50);
[r, s] = await act('admin', 'Гость', false);
check('снять права админа', r.ok && s && s.player.admin === false);
const r4 = B2.wait((m) => m.t === 'adminResult');
B2.send({ t: 'admin', action: 'coins', target: 'Гость', value: 10 });
check('после снятия прав команды отклоняются', !(await r4).ok);
// цель — сам себя
const self = A.wait((m) => m.t === 'state');
A.send({ t: 'admin', action: 'creative', target: 'Кирилл', value: true });
check('админ может включить креатив себе', (await self).player.creative === true);
const self2 = A.wait((m) => m.t === 'state');
A.send({ t: 'admin', action: 'admin', target: 'Кирилл', value: false });
const sr = await A.wait((m) => m.t === 'adminResult', 500);
check('владелец не может случайно снять права с себя', A.state.admin === true);
void self2; void sr;
// чат-команды
const cmd = B2.wait((m) => m.t === 'state');
A.send({ t: 'chat', text: '/fly Гость on' });
check('команда /fly работает', (await cmd)?.player.flight === true);
const chatMsg = B2.wait((m) => m.t === 'chat' && m.from === 'Кирилл');
A.send({ t: 'chat', text: 'Привет!' });
check('чат доставляется', (await chatMsg)?.text === 'Привет!');

console.log('Инструменты и крафт');
A.send({ t: 'admin', action: 'creative', target: 'Кирилл', value: false });
await A.wait((m) => m.t === 'state' && m.player.creative === false);
check('стартовый набор: деревянная кирка', (A.state.inventory[I.WOOD_PICK] || 0) >= 1);
check('камень рукой не дропается', dropFor(B.STONE, 0, false) == null && !canHarvest(0, B.STONE, false));
check('камень деревянной киркой даёт булыжник', dropFor(B.STONE, I.WOOD_PICK, false) === B.COBBLE);
check('алмазная руда деревянной киркой не добывается', !canHarvest(I.WOOD_PICK, B.DIAMOND_ORE, false));
check('алмазная руда железной киркой даёт алмаз', dropFor(B.DIAMOND_ORE, I.IRON_PICK, false) === I.DIAMOND);
check('алмазная кирка быстрее руки', breakMultiplier(I.DIA_PICK, B.STONE) > breakMultiplier(0, B.STONE));
const planks0 = A.state.inventory[B.PLANKS] || 0, sticks0 = A.state.inventory[I.STICK] || 0;
A.send({ t: 'craft', recipe: 'sticks' });
await A.wait((m) => m.t === 'inv');
check('крафт палок из досок', (A.state.inventory[I.STICK] || 0) === sticks0 + 4 && (A.state.inventory[B.PLANKS] || 0) === planks0 - 2);
const cob0 = A.state.inventory[B.COBBLE] || 0;
let stoneX = null, stoneZ = null, stoneY = null;
for (let px = 80; px < 112 && stoneY == null; px++) for (let pz = 80; pz < 112 && stoneY == null; pz++) {
  if (px === x && pz === z) continue;
  const ch = gen.generateChunk(Math.floor(px / 16), Math.floor(pz / 16)), lx = px & 15, lz = pz & 15;
  for (let y = gen.heightAt(px, pz) - 4; y > 3; y--) {
    if (ch[lx + lz * 16 + y * 256] === B.STONE && ch[lx + lz * 16 + (y - 1) * 256] === B.STONE) {
      stoneX = px; stoneZ = pz; stoneY = y; break;
    }
  }
}
A.send({ t: 'pos', x: stoneX + 0.5, y: stoneY + 1, z: stoneZ + 0.5, ry: 0, rx: 0 });
await sleep(80);
const bareBlock = A.wait((m) => m.t === 'block' && m.x === stoneX && m.y === stoneY && m.z === stoneZ);
A.send({ t: 'break', x: stoneX, y: stoneY, z: stoneZ, tool: 0 }); // без кирки
check('без кирки блок ломается без дропа булыжника', (await bareBlock)?.id === B.AIR &&
  (A.state.inventory[B.COBBLE] || 0) === cob0);
A.send({ t: 'break', x: stoneX, y: stoneY - 1, z: stoneZ, tool: I.WOOD_PICK });
await A.wait((m) => m.t === 'inv' && A.state.inventory[B.COBBLE] > cob0, 1500);
check('камень киркой даёт булыжник', (A.state.inventory[B.COBBLE] || 0) >= cob0 + 1);
const g0 = B2.state.inventory[I.DIA_PICK] || 0;
const gv = B2.wait((m) => m.t === 'inv');
A.send({ t: 'chat', text: '/give Гость diamond_pick' });
await gv;
check('админ /give выдаёт инструмент', (B2.state.inventory[I.DIA_PICK] || 0) === g0 + 1);
B2.send({ t: 'chat', text: '/give Кирилл stick' });
await sleep(200);
check('не-админ /give отклоняется', (A.state.inventory[I.STICK] || 0) === sticks0 + 4);


console.log('Инвентарь, верстак, броня, незерит');
check('золотая кирка быстрая, но не добывает железо', TIER.gold.speed > TIER.diamond.speed && !canHarvest(I.GOLD_PICK, B.IRON_ORE, false) && canHarvest(I.GOLD_PICK, B.STONE, false));
check('незеритовая кирка быстрее алмазной и добывает древние обломки', TIER.netherite.speed > TIER.diamond.speed && canHarvest(I.NETH_PICK, B.ANCIENT_DEBRIS, false) && canHarvest(I.DIA_PICK, B.ANCIENT_DEBRIS, false));
{
  const inv = emptyInv();
  inv.work[0] = stack(I.IRON_INGOT); inv.work[1] = stack(I.IRON_INGOT); inv.work[2] = stack(I.IRON_INGOT);
  inv.work[4] = stack(I.STICK); inv.work[7] = stack(I.STICK);
  check('рецепт железной кирки на верстаке 3×3', peekCraft(inv, true)?.id === I.IRON_PICK);
  check('в сетке 2×2 кирка не крафтится', peekCraft(inv, false) == null);
  const r = clickSlot(inv, null, 'wresult', 0, 0, false);
  check('клик по результату верстака выдаёт кирку', r.cursor?.id === I.IRON_PICK && !inv.work[0]);
}
{
  const inv = emptyInv();
  inv.work[0] = stack(I.IRON_INGOT); inv.work[1] = stack(I.IRON_INGOT); inv.work[2] = stack(I.IRON_INGOT);
  inv.work[3] = stack(I.IRON_INGOT); inv.work[5] = stack(I.IRON_INGOT);
  check('рецепт железного шлема на верстаке', peekCraft(inv, true)?.id === I.IRON_HELM);
}
{
  const inv = emptyInv();
  inv.work[0] = stack(I.DIA_PICK); inv.work[1] = stack(I.NETHERITE_INGOT);
  check('улучшение алмазной кирки до незеритовой', peekCraft(inv, true)?.id === I.NETH_PICK);
}
{
  const iron = emptyInv();
  iron.armor[0] = stack(I.IRON_HELM); iron.armor[1] = stack(I.IRON_CHEST); iron.armor[2] = stack(I.IRON_LEGS); iron.armor[3] = stack(I.IRON_BOOTS);
  check('полная железная броня даёт 15 очков', armorPoints(iron) === 15);
  check('броня снижает урон (10 → меньше 10)', damageAfterArmor(10, iron) < 10 && damageAfterArmor(10, emptyInv()) === 10);
}
{
  const inv = emptyInv(); inv.slots[0] = stack(B.DIRT, 64); inv.slots[1] = stack(B.DIRT, 10);
  check('shift-клик переносит стопку в хотбар', shiftMove(inv, 'slots', 1) && inv.hotbar[0]?.n === 10 && !inv.slots[1]);
}

const bag0 = A.state.bag;
check('сервер отдаёт инвентарь слотами (27+9+4)', !!bag0 && bag0.slots.length === 27 && bag0.hotbar.length === 9 && bag0.armor.length === 4);
const pickSlot = bag0.hotbar.findIndex((st) => st && st.id === I.WOOD_PICK);
check('кирка в хотбаре после набора', pickSlot >= 0);
A.send({ t: 'invClick', where: 'hotbar', index: pickSlot, button: 0 });
await A.wait((m) => m.t === 'inv');
check('клик поднимает предмет в курсор', A.state.cursor && A.state.cursor.id === I.WOOD_PICK && !A.state.bag.hotbar[pickSlot]);
A.send({ t: 'invClick', where: 'slots', index: 5, button: 0 });
await A.wait((m) => m.t === 'inv');
check('клик кладёт предмет в сетку инвентаря', A.state.bag.slots[5]?.id === I.WOOD_PICK && !A.state.cursor);
A.send({ t: 'invClick', where: 'slots', index: 5, shift: true });
await A.wait((m) => m.t === 'inv');
check('shift-клик возвращает кирку в хотбар', A.state.bag.hotbar.some((st) => st && st.id === I.WOOD_PICK) && !A.state.bag.slots[5]);

const n0 = A.state.inventory[I.NETH_PICK] || 0;
A.send({ t: 'admin', action: 'give', target: 'Кирилл', value: I.DIA_PICK });
await A.wait((m) => m.t === 'inv');
A.send({ t: 'admin', action: 'give', target: 'Кирилл', value: I.NETHERITE_INGOT });
await A.wait((m) => m.t === 'inv');
A.send({ t: 'craft', recipe: 'netherite_pick' });
await A.wait((m) => m.t === 'inv');
check('крафт-улучшение: алмазная кирка + незеритовый слиток', (A.state.inventory[I.NETH_PICK] || 0) === n0 + 1);

for (const id of [I.IRON_HELM, I.IRON_CHEST, I.IRON_LEGS, I.IRON_BOOTS]) {
  A.send({ t: 'admin', action: 'give', target: 'Кирилл', value: id });
  await A.wait((m) => m.t === 'inv');
}
for (const where of ['hotbar', 'slots']) {
  const arr = A.state.bag[where];
  for (let i = 0; i < arr.length; i++) {
    if (arr[i] && [I.IRON_HELM, I.IRON_CHEST, I.IRON_LEGS, I.IRON_BOOTS].includes(arr[i].id)) {
      A.send({ t: 'invClick', where, index: i, shift: true });
      await A.wait((m) => m.t === 'inv');
    }
  }
}
check('shift-клик надевает полный железный комплект', A.state.bag.armor.filter((st) => st).length === 4 && armorPoints(A.state.bag) === 15);

A.send({ t: 'admin', action: 'flight', target: 'Кирилл', value: false });
await A.wait((m) => m.t === 'state');
A.send({ t: 'admin', action: 'creative', target: 'Кирилл', value: false });
await A.wait((m) => m.t === 'state' && m.player.creative === false);
const groundYAt = (px, pz) => {
  const ch = gen.generateChunk(Math.floor(px / 16), Math.floor(pz / 16)), lx = px & 15, lz = pz & 15;
  for (let y = HEIGHT - 2; y >= 0; y--) {
    const id = ch[lx + lz * 16 + y * 256];
    if (id !== B.AIR && id !== B.WATER && id !== B.LAVA) return y;
  }
  return 1;
};
async function prepareFallPlatform(client, nick, px, pz) {
  const platformY = groundYAt(px, pz) + 1;
  A.send({ t: 'admin', action: 'creative', target: nick, value: true });
  await client.wait((m) => m.t === 'state' && m.player.creative === true);
  client.send({ t: 'pos', x: px + 0.5, y: platformY, z: pz + 0.5, ry: 0, rx: 0, fl: 0 });
  await sleep(50);
  const placed = client.wait((m) => m.t === 'block' && m.x === px && m.y === platformY && m.z === pz && m.id === B.OBSIDIAN);
  client.send({ t: 'place', x: px, y: platformY, z: pz, id: B.OBSIDIAN });
  await placed;
  A.send({ t: 'admin', action: 'creative', target: nick, value: false });
  await client.wait((m) => m.t === 'state' && m.player.creative === false);
  client.send({ t: 'pos', x: px + 0.5, y: platformY + 1, z: pz + 0.5, ry: 0, rx: 0, fl: 0 });
  await sleep(50);
  return platformY;
}
const fallPlatformA = await prepareFallPlatform(A, 'Кирилл', x, z);
A.send({ t: 'admin', action: 'heal', target: 'Кирилл', value: true });
await A.wait((m) => m.t === 'health' && m.health === 20, 1500);
const htP = A.wait((m) => m.t === 'health' || (m.t === 'inv' && m.health != null && m.health < 20), 2500);
const fallA = A.wait((m) => m.t === 'health' && m.health < 20, 2500);
A.send({ t: 'pos', x: x + 0.5, y: fallPlatformA + 16, z: z + 0.5, ry: 0, rx: 0, fl: 0 });
await sleep(80);
A.send({ t: 'pos', x: x + 0.5, y: fallPlatformA + 1, z: z + 0.5, ry: 0, rx: 0, fl: 0 });
await htP;
await fallA;
await sleep(80);
const hpA = A.state.health;
check('падение в броне наносит урон, но не убивает', hpA != null && hpA < 20 && hpA > 0);
const dmgA = 20 - (hpA ?? 20);

A.send({ t: 'admin', action: 'flight', target: 'Гость', value: false });
await B2.wait((m) => m.t === 'state', 1500);
const fallPlatformB = await prepareFallPlatform(B2, 'Гость', x + 2, z);
A.send({ t: 'admin', action: 'heal', target: 'Гость', value: true });
await B2.wait((m) => m.t === 'health' && m.health === 20, 1500);
const ht2P = B2.wait((m) => m.t === 'health' || (m.t === 'inv' && m.health != null && m.health < 20), 2500);
const fallB = B2.wait((m) => m.t === 'health' && m.health < 20, 2500);
B2.send({ t: 'pos', x: x + 2.5, y: fallPlatformB + 16, z: z + 0.5, ry: 0, rx: 0, fl: 0 });
await sleep(80);
B2.send({ t: 'pos', x: x + 2.5, y: fallPlatformB + 1, z: z + 0.5, ry: 0, rx: 0, fl: 0 });
await ht2P;
await fallB;
await sleep(80);
const hpB = B2.state.health;
const dmgB = 20 - (hpB ?? 20);
check('без брони падение наносит больше урона', hpB != null && hpB < 20 && dmgB > dmgA);
A.send({ t: 'admin', action: 'flight', target: 'Гость', value: true });
await B2.wait((m) => m.t === 'state' && m.player.flight === true, 1500);

B2.send({ t: 'chat', text: '/give Гость netherite_helmet' });
await sleep(200);
check('не-админ не выдаёт незеритовую броню', !((B2.state.inventory || {})[I.NETH_HELM]));
const gv2 = B2.wait((m) => m.t === 'inv');
A.send({ t: 'chat', text: '/give Гость netherite_helmet' });
await gv2;
check('админ /give выдаёт незеритовый шлем', (B2.state.inventory[I.NETH_HELM] || 0) >= 1);

console.log('Измерения');
const dimA = A.wait((m) => m.t === 'dimension' && m.dim === 'nether');
const leaveB = B2.wait((m) => m.t === 'pleave' && m.id === wa.id);
A.send({ t: 'chat', text: '/dim ад' });
const dm = await dimA;
check('админ /dim отправляет в Ад', dm && dm.dim === 'nether' && dm.seed !== wa.seed);
check('второй игрок в обычном мире видит уход', !!(await leaveB));
check('в приветствии Ада есть seed без передачи всех правок', !Object.hasOwn(dm, 'edits') && typeof dm.seed === 'number');
// блок в Аду не должен прийти B, который в обычном мире
const netherGen = createGenerator(dm.seed, 'nether');
const nh = netherGen.heightAt(96, 96);
A.send({ t: 'pos', x: 96.5, y: nh + 2, z: 96.5, ry: 0, rx: 0 });
await sleep(80);
const leak = B2.wait((m) => m.t === 'block' && m.x === 96 && m.y === nh + 3 && m.z === 96, 400);
A.send({ t: 'place', x: 96, y: nh + 3, z: 96, id: B.NETHERRACK }); // A в креативе с этого момента? нет — но нetherrack может не быть в инвентаре
await sleep(100);
// включим креатив, поставим, проверим отсутствие утечки и наличие у самого A
A.send({ t: 'admin', action: 'creative', target: 'Кирилл', value: true });
await A.wait((m) => m.t === 'state' && m.player.creative);
const selfBlock = A.wait((m) => m.t === 'block' && m.x === 96 && m.y === nh + 4 && m.z === 96 && m.id === B.GLOWSTONE);
A.send({ t: 'place', x: 96, y: nh + 4, z: 96, id: B.GLOWSTONE });
check('постановка в Аду применяется', !!(await selfBlock));
const leaked = await leak;
check('правка в Аду не приходит игроку в обычном мире', !leaked);
B2.send({ t: 'chat', text: '/dim nether' });
await sleep(200);
check('не-админ /dim отклоняется', !B2.dim);
const dimB = B2.wait((m) => m.t === 'dimension' && m.dim === 'nether');
const joinA = A.wait((m) => m.t === 'pjoin' && m.nick === 'Гость');
A.send({ t: 'admin', action: 'dim', target: 'Гость', value: 'nether' });
check('админ телепортирует другого в Ад', (await dimB)?.dim === 'nether');
check('в Аду игроки видят друг друга', !!(await joinA));
// обратно и в Энд
const back = A.wait((m) => m.t === 'dimension' && m.dim === 'overworld');
A.send({ t: 'chat', text: '/dim мир' });
check('возврат в обычный мир', (await back)?.dim === 'overworld');
const toEnd = A.wait((m) => m.t === 'dimension' && m.dim === 'end');
A.send({ t: 'chat', text: '/dim энд' });
check('телепорт в Энд', (await toEnd)?.dim === 'end');
A.send({ t: 'chat', text: '/dim мир' });
await A.wait((m) => m.t === 'dimension' && m.dim === 'overworld');
A.send({ t: 'admin', action: 'creative', target: 'Кирилл', value: true });
await A.wait((m) => m.t === 'state' && m.player.creative);
{
  const x = -16, y = 60, z = 96;
  A.send({ t: 'pos', x: x + 0.5, y, z: z + 0.5, ry: 0, rx: 0 });
  await sleep(80);
  const placed = A.wait((m) => m.t === 'block' && m.x === x && m.y === y && m.z === z && m.id === B.GOLD);
  A.send({ t: 'place', x, y, z, id: B.GOLD });
  check('в обычном мире можно ставить блоки на отрицательных координатах', !!(await placed));
  A.send({ t: 'pos', x: 205.5, y: 40, z: 96.5, ry: 0, rx: 0 });
  await sleep(80);
  const beyondBoundary = A.wait((m) => m.t === 'chunk' && m.cx === 12 && m.cz === 6);
  A.send({ t: 'chunks', list: [[12, 6]] });
  check('сервер отдаёт чанки обычного мира за старой границей', !!(await beyondBoundary));
  A.send({ t: 'pos', x: 96.5, y: 40, z: 96.5, ry: 0, rx: 0 });
  await sleep(80);
}
// рамка портала
{
  const map = {};
  const get = (x, y, z) => map[x+','+y+','+z] ?? B.AIR;
  for (let i = -1; i <= 2; i++) for (let j = -1; j <= 3; j++) if (i === -1 || i === 2 || j === -1 || j === 3) map[(10+i)+','+(10+j)+',20'] = B.OBSIDIAN;
  const fr = findPortalFrame(get, 10, 10, 20);
  check('рамка портала 4×5 распознаётся', !!fr && fr.w === 2 && fr.h === 3 && portalCells(fr).length === 6);
}

console.log('Защита ника и вход по паролю');
await B2.close();
await sleep(100);
const thief = await new Client('Гость', 'чужой-токен-0123456789abc').connect();
check('чужой токен для занятого ника отклонён', thief.t === 'joinError');
const wrongPw = await new Client('Гость', 'чужой-токен-0123456789abc', 'wrong').connect();
check('неверный пароль админа отклонён', wrongPw.t === 'joinError');
const C = new Client('Новичок');
await C.connect();
check('новый игрок не админ', !C.state.admin);
const lg = C.wait((m) => m.t === 'state');
C.send({ t: 'chat', text: '/login ' + PW });
const lgs = await lg;
check('/login <пароль> делает владельцем и админом', lgs?.player.admin && lgs?.player.owner);
const D = new Client('Гость', 'восстановленный-токен-0123', PW);
const dw = await D.connect();
check('вход с паролем админа восстанавливает доступ к нику', dw.t === 'welcome' && D.state.admin);

console.log('Сохранение после перезапуска');
await Promise.all([A.close(), C.close(), D.close()]);
await sleep(200);
await stopServer();
const players = JSON.parse(fs.readFileSync(path.join(DATA, 'players.json'), 'utf8'));
check('players.json сохранён', players['кирилл'] && players['кирилл'].coins === 50 && players['гость'].flight === true);
await startServer();
const A2 = new Client('Кирилл');
const w2 = await A2.connect();
check('после перезапуска данные игрока на месте', w2.player.coins === 50 && w2.player.owner && w2.player.creative);
const restoredChunkWait = A2.wait((m) => m.t === 'chunk' && m.cx === Math.floor(x / 16) && m.cz === Math.floor(z / 16));
A2.send({ t: 'chunks', list: [[Math.floor(x / 16), Math.floor(z / 16)]] });
const restoredChunk = await restoredChunkWait;
const restoredIndex = (x & 15) + (z & 15) * 16 + (h + 1) * 256;
check('после перезапуска правки мира на месте', restoredChunk?.edits.some(([index, id]) => index === restoredIndex && id === B.GOLD));
const negativeChunkWait = A2.wait((m) => m.t === 'chunk' && m.cx === -1 && m.cz === 6);
A2.send({ t: 'chunks', list: [[-1, 6]] });
const negativeChunk = await negativeChunkWait;
check('правки обычного мира на отрицательных координатах сохраняются', negativeChunk?.edits.some(([index, id]) => index === 60 * 256 && id === B.GOLD));
check('тот же seed мира', w2.seed === wa.seed);
const netherFile = JSON.parse(fs.readFileSync(path.join(DATA, 'world-nether.json'), 'utf8'));
check('мир Ада сохранился отдельно', netherFile.edits['96,' + (nh + 4) + ',96'] === B.GLOWSTONE);
await A2.close();
await stopServer();

console.log('Приватный сервер (SERVER_PASSWORD)');
await startServer({ SERVER_PASSWORD: 'friends-only' });
const cfg = await (await fetch(`http://localhost:${PORT}/config`)).json();
check('/config сообщает, что нужен пароль', cfg.passwordRequired === true);
const np = await new Client('Чужак').connect();
check('вход без пароля сервера отклонён', np.t === 'joinError' && /пароль сервера/.test(np.error));
const wp = await new Client('Чужак', null, undefined, 'nope').connect();
check('вход с неверным паролем сервера отклонён', wp.t === 'joinError' && /Неверный пароль сервера/.test(wp.error));
const F = new Client('Друг2', null, undefined, 'friends-only');
check('вход с верным паролем сервера разрешён', (await F.connect()).t === 'welcome' && !F.state.admin);
const O = new Client('Кирилл', null, PW);
check('пароль админа тоже пускает на приватный сервер', (await O.connect()).t === 'welcome' && O.state.owner);
await Promise.all([F.close(), O.close()]);
await stopServer();
await startServer();
const cfg2 = await (await fetch(`http://localhost:${PORT}/config`)).json();
check('без SERVER_PASSWORD сервер открыт', cfg2.passwordRequired === false);
await stopServer();
fs.rmSync(DATA, { recursive: true, force: true });
console.log(`\nИтог: ${pass} пройдено, ${fail} провалено`);
process.exit(fail ? 1 : 0);
