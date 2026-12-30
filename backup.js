// Сохранение папки data в секретный GitHub Gist: переживает перезапуски на бесплатном Render.
// Включается переменными BACKUP_GIST_ID и BACKUP_TOKEN. Без них ничего не делает.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const DIR = process.env.DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), 'data');
const ID = process.env.BACKUP_GIST_ID, TOKEN = process.env.BACKUP_TOKEN;
const URL_ = `https://api.github.com/gists/${ID}`;
let ready = false, last = '';

async function api(method, body) {
  const r = await fetch(URL_, {
    method, body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000),
    headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'blokcraft' },
  });
  if (!r.ok) throw new Error(`GitHub ответил ${r.status}`);
  return r.json();
}

async function restore() {
  const gist = await api('GET');
  fs.mkdirSync(DIR, { recursive: true });
  for (const [name, f] of Object.entries(gist.files)) {
    if (!/^[\w-]+\.json$/.test(name)) continue;
    let text = f.content;
    if (f.truncated) { // большие файлы GitHub отдаёт отдельной ссылкой
      const r = await fetch(f.raw_url, { signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error(`не удалось скачать ${name}: ${r.status}`);
      text = await r.text();
    }
    JSON.parse(text); // повреждённую копию не загружаем
    fs.writeFileSync(path.join(DIR, name), text);
  }
}

export async function backupNow() {
  if (!ready) return;
  try {
    const files = {};
    for (const name of fs.readdirSync(DIR).sort()) {
      if (name.endsWith('.json')) files[name] = { content: fs.readFileSync(path.join(DIR, name), 'utf8') };
    }
    const snapshot = JSON.stringify(files);
    if (snapshot === last || snapshot === '{}') return;
    await api('PATCH', { files });
    last = snapshot;
  } catch (e) { console.error('Копия мира не сохранена:', e.message); }
}

if (ID && TOKEN) {
  try {
    await restore();
    ready = true; // сохраняем только после удачной загрузки, чтобы не затереть копию пустым миром
    console.log('Копия мира загружена, автосохранение в Gist включено');
    setInterval(backupNow, 2 * 60000).unref();
  } catch (e) { console.error('!!! КОПИЯ МИРА НЕ ЗАГРУЖЕНА, сохранение в Gist выключено:', e.message); }
}
