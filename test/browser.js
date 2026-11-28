// Браузерный тест: два игрока в headless Chrome, админ-панель через UI, ломание блока мышью
import { chromium } from 'playwright-core';
const URL = process.env.URL || 'http://localhost:3000';
const shot = process.env.SHOT || '/workspace/minecraft-game-screenshot.png';
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
const errors = [];
let pass = 0, fail = 0;
const check = (n, c) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘', n); };
async function open(nick) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(nick + ' [' + m.type() + '] ' + m.text()); });
  page.on('pageerror', (e) => errors.push(nick + ' [pageerror] ' + e.message));
  await page.goto(URL);
  await page.fill('#nick', nick);
  if (process.env.SERVER_PW) {
    await page.waitForSelector('#serverPw', { state: 'visible' });
    if (!open.checkedWrong) {
      open.checkedWrong = true;
      await page.fill('#serverPw', 'wrong');
      await page.click('#playBtn');
      await page.waitForFunction(() => /пароль сервера/i.test(document.getElementById('joinError').textContent));
      check('приватный сервер: поле «Пароль сервера» видно, неверный пароль отклонён', true);
    }
    await page.fill('#serverPw', process.env.SERVER_PW);
  }
  await page.click('#playBtn');
  await page.waitForFunction(() => window.__game && window.__game.ready, null, { timeout: 120000 });
  return page;
}
const a = await open(process.env.NICK1 || 'Тестер');
const b = await open('Гость');
await a.waitForTimeout(1500);
check('игра загрузилась, второй игрок виден', await a.evaluate(() => window.__game.remotes.size === 1));
check('игрок стоит на земле (физика)', await a.evaluate(() => window.__game.P.onGround));
// чат
await b.click('#resumeBtn').catch(() => {});
await a.click('#resumeBtn');
const locked = await a.evaluate(() => !!document.pointerLockElement);
console.log('  pointer lock:', locked);
await a.keyboard.press('KeyT'); await a.keyboard.type('Привет всем!'); await a.keyboard.press('Enter');
await b.waitForTimeout(500);
check('чат дошёл до второго игрока', (await b.evaluate(() => document.getElementById('chatLog').innerText)).includes('Привет всем!'));
// ломание блока мышью (смотрим вниз)
await a.waitForTimeout(1500);
if (await a.isVisible('#pause')) await a.click('#resumeBtn');
console.log('  pointer lock после чата:', await a.evaluate(() => !!document.pointerLockElement));
if (locked) {
  await a.evaluate(() => { window.__game.P.pitch = -1.5; });
  await a.waitForTimeout(200);
  console.log('  FPS (программный рендер):', await a.evaluate(() => window.__game.fps));
  await a.mouse.down(); await a.waitForTimeout(3000); await a.mouse.up();
  await a.waitForTimeout(400);
  const inv = await a.evaluate(() => window.__game.me.inventory);
  check('ломание блока мышью: блок в инвентаре (выживание)', Object.values(inv).reduce((x, y) => x + y, 0) >= 1);
}
// админ-панель через UI
await a.keyboard.press('Escape').catch(() => {});
await a.evaluate(() => document.getElementById('adminBtn').click());
await a.waitForSelector('.arow');
const row = a.locator('.arow', { hasText: 'Гость' });
await row.locator('.amt').fill('250');
await row.locator('.give').click();
await b.waitForTimeout(500);
check('UI: выдать 250 монет → у Гостя 250 в HUD', (await b.textContent('#coinVal')).replace(/\s/g, '') === '250');
await a.locator('.arow', { hasText: 'Гость' }).locator('.take').click();
await b.waitForTimeout(500);
check('UI: забрать монеты → 0', (await b.textContent('#coinVal')).trim() === '0');
await a.locator('.arow', { hasText: 'Гость' }).locator('.tcr').click();
await b.waitForTimeout(500);
check('UI: креатив включён у Гостя', (await b.textContent('#modeChip')).includes('Креатив'));
await a.locator('.arow', { hasText: 'Гость' }).locator('.tfl').click();
await b.waitForTimeout(500);
check('UI: полёт включён у Гостя', (await b.textContent('#flyChip')).includes('разрешён'));
await a.locator('.arow', { hasText: 'Гость' }).locator('.tad').click();
await b.waitForTimeout(500);
check('UI: Гость стал админом, видит кнопку панели', await b.isVisible('#adminBtn'));
await b.waitForTimeout(300);
await b.screenshot({ path: '/tmp/guest.png' });
await a.locator('.arow', { hasText: 'Гость' }).locator('.tad').click();
await b.waitForTimeout(500);
check('UI: права админа сняты', !(await b.isVisible('#adminBtn')));
check('кнопка снятия админки с владельца заблокирована', await a.locator('.arow', { hasText: 'Владелец' }).locator('.tad').isDisabled());
await a.screenshot({ path: '/tmp/admin.png' });
// админ включает полёт сам себе
await a.locator('.arow', { hasText: 'Это вы' }).locator('.tfl').click();
await a.waitForTimeout(500);
check('UI: админ включил полёт себе', (await a.textContent('#flyChip')).includes('разрешён'));
await a.click('#adminClose');
// красивый скриншот
await a.evaluate(() => { document.getElementById('pause').classList.add('hidden'); const g = window.__game; g.P.flying = true; g.P.pos.y += 14; g.P.pitch = -0.35; g.P.yaw = 0.8; });
await a.waitForTimeout(800);
await a.screenshot({ path: shot });
check('нет ошибок в консоли', errors.length === 0);
if (errors.length) console.log(errors.join('\n'));
console.log(`Итог: ${pass} пройдено, ${fail} провалено`);
await browser.close();
process.exit(fail ? 1 : 0);
