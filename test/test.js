// Автотест протокола: два+ клиента, правки мира, админ-команды, права, сохранение
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import WebSocket from 'ws';
import { createGenerator, B } from '../public/js/worldgen.js';

const PORT = 3100 + Math.floor(Math.random() * 500);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-test-'));
const PW = 'secret-test-pw';
let srv;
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
        if (m.t === 'inv') this.state.inventory = m.inventory;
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

const A = new Client('Кирилл'); const B2 = new Client('Гость');
console.log('Вход игроков');
const wa = await A.connect();
check('A вошёл', wa.t === 'welcome');
check('первый игрок — владелец и админ', A.state.owner && A.state.admin);
const wb = await B2.connect();
check('B вошёл', wb.t === 'welcome');
check('B — не админ', !B2.state.admin && !B2.state.owner);
check('B видит A в списке игроков', wb.players.some((p) => p.nick === 'Кирилл'));
const dup = await new Client('кирилл', 'другой-токен-0123456789').connect();
check('второй вход с тем же ником (онлайн) отклонён', dup.t === 'joinError');

console.log('Позиции');
A.send({ t: 'pos', x: 96.5, y: 40, z: 96.5, ry: 1, rx: 0, mv: 1 });
const pm = await B2.wait((m) => m.t === 'pos' && m.list.some((p) => p[0] === wa.id));
check('позиция A дошла до B', !!pm);

console.log('Правки мира');
const gen = createGenerator(wa.seed);
const x = 96, z = 96, h = gen.heightAt(x, z);
// поставим игроков рядом
A.send({ t: 'pos', x: x + 0.5, y: h + 1, z: z + 2.5, ry: 0, rx: 0 });
B2.send({ t: 'pos', x: x + 2.5, y: h + 1, z: z + 0.5, ry: 0, rx: 0 });
await sleep(100);
let got = B2.wait((m) => m.t === 'block' && m.x === x && m.y === h && m.z === z);
A.send({ t: 'break', x, y: h, z });
const bm = await got;
check('ломание блока A разослано B', bm && (bm.id === B.AIR || bm.id === B.WATER));
await sleep(100);
const invKeys = Object.keys(A.state.inventory);
check('в выживании блок попал в инвентарь A', invKeys.length === 1 && A.state.inventory[invKeys[0]] === 1);
const dropId = Number(invKeys[0]);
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
check('после перезапуска правки мира на месте', w2.edits[`${x},${h + 1},${z}`] === B.GOLD);
check('тот же seed мира', w2.seed === wa.seed);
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
