// Процедурные пиксельные текстуры (рисуются на canvas, без сторонних ассетов)
import { WINTER } from './worldgen.js';

export const TILE = 16, COLS = 8, ROWS = 11;

function rng(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
function rgb(r, g, b, a = 255) { return [r, g, b, a]; }
function jitter(c, r, amt) { const k = (r() - 0.5) * amt; return [clamp(c[0] + k), clamp(c[1] + k), clamp(c[2] + k), c[3]]; }
const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));

function paint(fn, seed) {
  const r = rng(seed), px = [];
  for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) px.push(fn(x, y, r));
  return px;
}

const T = [];
// 0 трава сверху
T[0] = paint((x, y, r) => jitter(rgb(95, 159, 53), r, 40), 1);
// 2 земля
T[2] = paint((x, y, r) => { const v = r(); return v < 0.12 ? jitter(rgb(110, 78, 52), r, 20) : v > 0.9 ? jitter(rgb(150, 110, 78), r, 20) : jitter(rgb(134, 96, 67), r, 25); }, 2);
// 1 трава сбоку
{ const edge = rng(77); const depth = Array.from({ length: 16 }, () => 3 + Math.floor(edge() * 3));
  T[1] = paint((x, y, r) => (y < depth[x] ? jitter(rgb(95, 159, 53), r, 40) : T[2][y * 16 + x]), 3); }
// 3 камень
T[3] = paint((x, y, r) => { const v = r(); return v < 0.15 ? jitter(rgb(100, 100, 100), r, 15) : v > 0.92 ? rgb(150, 150, 150) : jitter(rgb(127, 127, 127), r, 22); }, 4);
// 4 песок
T[4] = paint((x, y, r) => jitter(r() < 0.1 ? rgb(200, 186, 125) : rgb(219, 207, 142), r, 22), 5);
// 5 вода
T[5] = paint((x, y, r) => { const w = Math.sin((x + y * 0.5) * 0.8) * 10; return [clamp(48 + w), clamp(100 + w), clamp(220 + w), 175]; }, 6);
// 6 бревно сбоку
T[6] = paint((x, y, r) => { const s = x % 4 === 0 || (x + 2) % 7 === 0; return jitter(s ? rgb(80, 60, 34) : rgb(107, 81, 49), r, 18); }, 7);
// 7 бревно сверху
T[7] = paint((x, y, r) => { const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)); if (d > 6.5) return jitter(rgb(107, 81, 49), r, 15); return jitter(Math.floor(d) % 2 ? rgb(184, 148, 95) : rgb(160, 126, 78), r, 14); }, 8);
// 8 листва (с прозрачными дырками)
T[8] = paint((x, y, r) => { const v = r(); if (v < 0.18) return rgb(0, 0, 0, 0); return jitter(v > 0.8 ? rgb(70, 140, 50) : rgb(52, 112, 38), r, 30); }, 9);
// 9 доски
T[9] = paint((x, y, r) => { if (y % 4 === 3) return rgb(110, 85, 50); const seam = (Math.floor(y / 4) % 2 ? 4 : 12); if (x === seam) return rgb(120, 92, 55); return jitter(rgb(162, 130, 78), r, 18); }, 10);
// 10 булыжник
{ const cells = []; const cr = rng(11); for (let i = 0; i < 9; i++) cells.push([cr() * 16, cr() * 16, 90 + cr() * 60]);
  T[10] = paint((x, y, r) => { let b = 1e9, b2 = 1e9, c = 0; for (const p of cells) for (const ox of [-16, 0, 16]) for (const oy of [-16, 0, 16]) { const d = Math.hypot(x - p[0] - ox, y - p[1] - oy); if (d < b) { b2 = b; b = d; c = p[2]; } else if (d < b2) b2 = d; } if (b2 - b < 1.2) return rgb(60, 60, 60); return jitter(rgb(c, c, c), r, 20); }, 12); }
// 11 стекло
T[11] = paint((x, y) => { if (x === 0 || y === 0 || x === 15 || y === 15) return rgb(220, 240, 245, 255); if ((x - y === 3 || x - y === 4) && x > 4 && x < 12) return rgb(255, 255, 255, 200); return rgb(200, 230, 240, 0); }, 13);
// 12 кирпич
T[12] = paint((x, y, r) => { const row = Math.floor(y / 4); const off = row % 2 ? 4 : 0; if (y % 4 === 3 || (x + off) % 8 === 7) return jitter(rgb(170, 160, 150), r, 15); return jitter(rgb(150, 70, 55), r, 25); }, 14);
// 13 бедрок
T[13] = paint((x, y, r) => { const v = r(); return v < 0.3 ? rgb(30, 30, 30) : v < 0.6 ? rgb(85, 85, 85) : jitter(rgb(60, 60, 60), r, 30); }, 15);
// 14 гравий
T[14] = paint((x, y, r) => { const v = r(); return v < 0.2 ? rgb(110, 100, 95) : v < 0.4 ? rgb(160, 150, 145) : jitter(rgb(130, 125, 122), r, 30); }, 16);
// 15 шерсть
T[15] = paint((x, y, r) => jitter(rgb(230, 230, 230), r, (x + y) % 3 === 0 ? 30 : 12), 17);
// 16 золото
T[16] = paint((x, y, r) => { if (x === 0 || y === 0) return rgb(255, 250, 160); if (x === 15 || y === 15) return rgb(200, 150, 20); return jitter((x + y) % 7 === 0 ? rgb(255, 245, 120) : rgb(245, 210, 50), r, 18); }, 18);


// 17 уголь
T[17] = paint((x, y, r) => { const base = T[3][y * 16 + x]; if (r() < 0.18) return jitter(rgb(20, 20, 20), r, 15); return base; }, 20);
// 18 железо
T[18] = paint((x, y, r) => { const base = T[3][y * 16 + x]; if (r() < 0.16) return jitter(rgb(216, 175, 147), r, 20); return base; }, 21);
// 19 алмазы
T[19] = paint((x, y, r) => { const base = T[3][y * 16 + x]; if (r() < 0.14) return jitter(rgb(80, 230, 230), r, 25); return base; }, 22);
// 20 адский камень
T[20] = paint((x, y, r) => { const v = r(); return v < 0.15 ? jitter(rgb(60, 20, 20), r, 15) : jitter(rgb(110, 40, 32), r, 28); }, 23);
// 21 песок душ
T[21] = paint((x, y, r) => jitter(r() < 0.15 ? rgb(40, 28, 22) : rgb(72, 55, 43), r, 18), 24);
// 22 светокамень
T[22] = paint((x, y, r) => { if (x === 0 || y === 0) return rgb(255, 240, 160); return jitter((x + y) % 5 === 0 ? rgb(255, 230, 100) : rgb(230, 180, 50), r, 30); }, 25);
// 23 лава
T[23] = paint((x, y, r) => { const w = Math.sin((x * 0.9 + y * 0.4) ) * 20; return [clamp(220 + w), clamp(80 + w * 0.5), clamp(16), 230]; }, 26);
// 24 адский кирпич
T[24] = paint((x, y, r) => { const row = Math.floor(y / 4); const off = row % 2 ? 4 : 0; if (y % 4 === 3 || (x + off) % 8 === 7) return jitter(rgb(50, 20, 20), r, 10); return jitter(rgb(80, 28, 28), r, 20); }, 27);
// 25 эндерняк
T[25] = paint((x, y, r) => { const v = r(); return v < 0.2 ? rgb(200, 200, 150) : jitter(rgb(220, 220, 160), r, 22); }, 28);
// 26 обсидиан
T[26] = paint((x, y, r) => { const v = r(); return v < 0.25 ? rgb(8, 0, 20) : v < 0.5 ? rgb(40, 10, 70) : jitter(rgb(20, 5, 40), r, 20); }, 29);
// 27 портал в Ад
T[27] = paint((x, y, r) => { const w = Math.sin(x * 0.8 + y * 0.5) * 40; return [clamp(90 + w), 0, clamp(160 + w), 200]; }, 30);
// 28 портал в Энд
T[28] = paint((x, y, r) => { if (r() < 0.08) return rgb(200, 220, 255, 255); return rgb(10, 8, 25, 220); }, 31);


// 29 верстак сбоку, 30 верстак сверху
T[29] = paint((x, y, r) => { if (y < 3) return jitter(rgb(140, 100, 55), r, 15); return T[9][y * 16 + x]; }, 32);
T[30] = paint((x, y, r) => { if (x % 5 === 0 || y % 5 === 0) return rgb(90, 60, 30); return jitter(rgb(170, 130, 75), r, 18); }, 33);
// 31 золотая руда
T[31] = paint((x, y, r) => { const base = T[3][y * 16 + x]; if (r() < 0.16) return jitter(rgb(250, 210, 50), r, 20); return base; }, 34);
// 32 древние обломки
T[32] = paint((x, y, r) => { const v = r(); if (v < 0.2) return rgb(90, 55, 40); return jitter(v < 0.5 ? rgb(30, 22, 20) : rgb(55, 40, 35), r, 18); }, 35);
// 33 незеритовый блок
T[33] = paint((x, y, r) => { if (x === 0 || y === 0) return rgb(80, 70, 75); return jitter((x + y) % 6 === 0 ? rgb(70, 55, 60) : rgb(40, 32, 36), r, 14); }, 36);
// мебель
const wood = (r) => jitter(rgb(165, 120, 65), r, 14), dark = (r) => jitter(rgb(90, 60, 30), r, 10);
const edge = (x, y) => x === 0 || y === 0 || x === 15 || y === 15;
T[34] = paint((x, y, r) => y < 5 ? jitter(rgb(235, 235, 235), r, 8) : jitter(rgb(180, 35, 35), r, 12), 37);
T[35] = paint((x, y, r) => y < 8 ? jitter(rgb(180, 35, 35), r, 12) : y < 12 || x < 3 || x > 12 ? wood(r) : dark(r), 38);
T[36] = paint((x, y, r) => edge(x, y) ? dark(r) : wood(r), 39);
T[37] = paint((x, y, r) => x >= 7 && x <= 8 && y >= 4 && y <= 8 ? rgb(210, 210, 215) : edge(x, y) || y === 5 ? dark(r) : wood(r), 40);
T[38] = paint((x, y, r) => jitter(edge(x, y) ? rgb(80, 80, 80) : rgb(130, 130, 130), r, 14), 41);
T[39] = paint((x, y, r) => x > 3 && x < 12 && y > 7 && y < 14 ? (y > 11 ? jitter(rgb(255, 140, 20), r, 40) : rgb(30, 30, 30)) : jitter(rgb(125, 125, 125), r, 16), 42);
T[40] = paint((x, y, r) => y === 0 || y === 7 || y === 8 || y === 15 ? wood(r) : x % 3 === 0 ? dark(r) : jitter([rgb(160, 40, 40), rgb(40, 90, 160), rgb(50, 130, 60)][Math.floor(x / 3) % 3], r, 10), 43);
T[41] = paint((x, y, r) => edge(x, y) ? dark(r) : wood(r), 44);
T[42] = paint((x, y, r) => y < 3 || x < 3 || x > 12 ? wood(r) : dark(r), 45);
T[43] = paint((x, y, r) => edge(x, y) || x === 7 || y === 7 ? dark(r) : jitter(rgb(255, 225, 130), r, 18), 46);
T[44] = paint((x, y, r) => edge(x, y) || y > 12 ? rgb(25, 25, 25) : x > 5 && x < 11 && y > 3 && y < 10 && x - 6 <= 3 - Math.abs(y - 6.5) ? rgb(255, 255, 255) : jitter(rgb(200, 30, 30), r, 10), 47);
T[45] = paint((x, y, r) => jitter(rgb(45, 45, 50), r, 8), 48);
T[46] = paint((x, y, r) => y < 11 && !edge(x, y) ? jitter(rgb(40, 120, 220), r, 10) : y > 12 && x % 2 ? rgb(200, 200, 200) : rgb(35, 35, 40), 49);

// улучшенные текстуры: ограниченная палитра и объёмные пятна, свои, не из Minecraft
const pal = (list, seed, cell = 1) => { const r = rng(seed), n = 16 / cell, g = Array.from({ length: n * n }, () => list[Math.floor(r() * list.length)]);
  return paint((x, y) => rgb(...g[Math.floor(y / cell) * n + Math.floor(x / cell)]), seed); };
T[0] = pal([[94, 157, 52], [106, 170, 60], [82, 141, 45], [118, 181, 70], [94, 157, 52]], 101);
T[2] = pal([[134, 96, 67], [121, 85, 58], [150, 108, 76], [134, 96, 67], [100, 70, 48]], 102);
{ const e = rng(103), d = Array.from({ length: 16 }, () => 3 + Math.floor(e() * 3));
  T[1] = paint((x, y) => y < d[x] ? T[0][y * 16 + x] : y === d[x] ? rgb(96, 68, 46) : T[2][y * 16 + x], 103); }
{ const s = pal([[127, 127, 127], [127, 127, 127], [116, 116, 116], [138, 138, 138]], 104);
  T[3] = paint((x, y) => s[y * 16 + ((x >> 1) * 2 + (y % 3)) % 16], 104); }
T[4] = pal([[219, 207, 142], [228, 217, 156], [208, 195, 130], [219, 207, 142]], 105);
const ore = (main, light, dark) => { const px0 = T[3].slice();
  for (const [ox, oy] of [[2, 2], [10, 3], [5, 8], [11, 11], [2, 12]])
    [[0, 0, light], [1, 0, main], [2, 0, dark], [0, 1, main], [1, 1, main], [2, 1, dark], [1, 2, dark]].forEach(([dx, dy, c]) => { px0[(oy + dy) * 16 + ox + dx] = rgb(...c); });
  return px0; };
T[17] = ore([45, 45, 45], [80, 80, 80], [22, 22, 22]);
T[18] = ore([216, 175, 147], [240, 210, 185], [160, 120, 95]);
T[19] = ore([80, 225, 220], [200, 255, 250], [35, 150, 160]);
T[31] = ore([250, 210, 60], [255, 245, 150], [190, 140, 30]);
T[9] = paint((x, y, r) => { const row = y >> 2, seam = (row * 5 + 3) % 16; if (y % 4 === 3 || x === seam) return rgb(104, 80, 46);
  return jitter(y % 4 === 0 ? rgb(184, 150, 94) : rgb(162, 130, 78), r, 10); }, 106);

// телевизор: тонкая рамка, экран с картинкой и подставка
T[44] = paint((x, y) => (y >= 12 ? (y === 12 && x > 6 && x < 9) || (y === 13 && x > 3 && x < 12) ? rgb(150, 150, 155) : rgb(45, 45, 50)
  : x < 1 || x > 14 || y < 1 || y > 10 ? rgb(10, 10, 12) : y > 7 ? rgb(60, 170, 70) : Math.hypot(x - 11, y - 3) < 2 ? rgb(255, 225, 60) : rgb(90, 180, 245)), 110);
// компьютер: монитор с окнами и клавиатура
T[46] = paint((x, y) => (y > 11 ? (y > 12 && x > 1 && x < 14 ? (x + y) % 2 ? rgb(230, 230, 230) : rgb(150, 150, 155) : rgb(60, 60, 66))
  : x < 1 || x > 14 || y < 1 || y > 10 ? rgb(190, 190, 195) : y === 10 ? rgb(30, 40, 90) : x > 3 && x < 11 && y > 2 && y < 8 ? (y === 3 ? rgb(40, 110, 220) : rgb(245, 245, 245)) : rgb(40, 150, 170)), 111);
// новые экраны: на телевизоре закат над горами, на компьютере окна и значки
T[44] = paint((x, y) => {
  if (Math.hypot(x - 11, y - 5) < 2.6) return rgb(255, 235, 120);
  if (y > 12) return y === 13 && x % 5 < 3 ? rgb(255, 170, 110) : rgb(45, 60, 130);
  if (y > 12 - Math.max(0, 5 - Math.abs(x - 4))) return rgb(70, 40, 95);
  if (y > 12 - Math.max(0, 4 - Math.abs(x - 12))) return rgb(105, 55, 115);
  return y < 3 ? rgb(90, 60, 160) : y < 6 ? rgb(180, 80, 150) : y < 9 ? rgb(240, 110, 100) : rgb(255, 165, 85);
}, 110);
T[46] = paint((x, y) => {
  if (y > 13) return x < 3 ? rgb(90, 220, 140) : x > 12 ? rgb(230, 230, 240) : rgb(25, 30, 50);
  if (x > 4 && x < 15 && y > 1 && y < 11) return y === 2 ? (x === 13 ? rgb(240, 80, 80) : rgb(70, 90, 150)) : y % 2 && x > 5 && x < 6 + ((y * 5) % 8) ? rgb(110, 230, 160) : rgb(22, 26, 40);
  if (x > 0 && x < 3 && y % 4 < 2 && y < 11) return [rgb(255, 210, 80), rgb(110, 200, 255), rgb(255, 120, 140)][(y / 4) | 0];
  return y < 7 ? rgb(40, 130, 190) : rgb(30, 105, 170);
}, 111);
T[47] = paint((x, y, r) => { const h = 4 + Math.abs(((x * 5) % 11) - 5) + r() * 3;
  return y < h ? rgb(0, 0, 0, 0) : y > 12 ? rgb(255, 235, 90) : y > 8 ? rgb(255, 150, 20) : rgb(220, 60, 15); }, 112);

T[48] = paint((x, y, r) => y < 2 || (y > 7 && y < 10) || x === 2 || x === 3 || ((x === 12 || x === 13) && y > 7) ? jitter(rgb(165, 115, 60), r, 12) : rgb(70, 50, 35), 120);
T[49] = paint((x, y, r) => (x === 5 || x === 10) && (y === 5 || y === 10) ? rgb(250, 220, 90) : jitter(rgb(140, 60, 160), r, 14), 121);
T[50] = paint((x, y, r) => x === 0 || x === 15 || y === 0 || y === 15 || x === 8 ? rgb(80, 52, 28) : (x === 6 || x === 10) && y > 6 && y < 10 ? rgb(215, 215, 220) : jitter(rgb(150, 105, 58), r, 10), 122);

T[51] = paint((x, y, r) => x < 2 || x > 13 || y < 2 || y > 13 ? rgb(35, 20, 50) : x > 4 && x < 11 && y > 4 && y < 11 ? (x === 7 || x === 8 ? rgb(120, 60, 160) : rgb(235, 225, 195)) : jitter(rgb(170, 35, 45), r, 12), 130);
T[52] = paint((x, y, r) => y < 4 ? jitter(rgb(170, 35, 45), r, 12) : (x === 4 || x === 11) && y === 9 ? rgb(90, 230, 230) : jitter(rgb(35, 20, 50), r, 10), 131);

T[53] = paint((x, y, r) => x === 12 && y > 6 && y < 10 ? rgb(240, 200, 60) : x === 0 || x === 15 || x % 5 === 0 ? rgb(90, 60, 30) : jitter(rgb(155, 110, 60), r, 10), 140);
T[54] = paint((x, y, r) => x < 3 ? jitter(rgb(155, 110, 60), r, 10) : rgb(0, 0, 0, 0), 141);

// 55, 56 — подарок: крышка и бок с лентой
T[55] = paint((x, y, r) => (x === 7 || x === 8 || y === 7 || y === 8) ? rgb(250, 205, 60) : jitter(rgb(200, 35, 50), r, 14), 150);
T[56] = paint((x, y, r) => (x === 7 || x === 8) ? rgb(250, 205, 60) : y < 3 ? jitter(rgb(165, 25, 40), r, 10) : jitter(rgb(200, 35, 50), r, 14), 151);
if (WINTER) {
  const snow = (r) => jitter(rgb(238, 244, 250), r, 16);
  T[0] = paint((x, y, r) => snow(r), 160);
  { const edge = rng(78); const depth = Array.from({ length: 16 }, () => 3 + Math.floor(edge() * 3));
    T[1] = paint((x, y, r) => (y < depth[x] ? snow(r) : T[2][y * 16 + x]), 161); }
  const leaves = T[8];
  T[8] = paint((x, y, r) => { const p = leaves[y * 16 + x]; return p[3] && r() < 0.28 ? snow(r) : p; }, 162);
}

// 57 — одеяло, 58 — подушка
T[57] = paint((x, y, r) => (y % 8 === 0 || x % 8 === 0) ? jitter(rgb(150, 28, 40), r, 8) : jitter(rgb(190, 40, 52), r, 12), 152);
T[58] = paint((x, y, r) => x === 0 || x === 15 || y === 0 || y === 15 ? rgb(200, 205, 215) : jitter(rgb(240, 242, 246), r, 8), 153);

// 59–63 — гладкий цветной пластик для кирпичиков конструктора
[[214, 52, 52], [44, 105, 214], [245, 196, 36], [52, 160, 82], [232, 234, 238]].forEach((c, i) => {
  T[59 + i] = paint((x, y) => {
    const k = x === 0 || y === 0 ? 1.14 : x === 15 || y === 15 ? 0.72 : 1;
    return rgb(...c.map((v) => Math.min(255, Math.round(v * k))));
  }, 170 + i);
});

export const HD = 2; // во сколько раз атлас детальнее исходного рисунка
const FLAT = new Set([34, 35, 44, 46, 64, 51, 59, 60, 61, 62, 63]); // экраны и гладкий пластик — без зерна
function enhance(px, i) {
  const S = TILE * HD, out = new Array(S * S), r = rng(900 + i);
  const at = (x, y) => px[((y + TILE) % TILE) * TILE + ((x + TILE) % TILE)];
  const same = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) + Math.abs(a[3] - b[3]) < 24;
  const lum = (p) => p[0] * 0.3 + p[1] * 0.6 + p[2] * 0.1;
  for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
    const p = at(x, y), u = at(x, y - 1), d = at(x, y + 1), l = at(x - 1, y), rt = at(x + 1, y);
    // Scale2x: ступеньки превращаются в диагонали
    const q = [!same(l, rt) && !same(u, d) && same(l, u) ? l : p, !same(l, rt) && !same(u, d) && same(u, rt) ? rt : p,
      !same(l, rt) && !same(u, d) && same(l, d) ? l : p, !same(l, rt) && !same(u, d) && same(d, rt) ? rt : p];
    const relief = FLAT.has(i) ? 0 : Math.max(-22, Math.min(22, (lum(p) - (lum(u) + lum(l)) / 2) * 0.35));
    q.forEach((c, k) => {
      const grain = FLAT.has(i) ? 0 : (r() - 0.5) * 11;
      const light = relief * (k === 0 ? 1 : k === 3 ? -0.6 : 0.2) + grain;
      out[(y * 2 + (k >> 1)) * S + x * 2 + (k & 1)] = [clamp(c[0] + light), clamp(c[1] + light), clamp(c[2] + light), c[3]];
    });
  }
  return out;
}

// системный блок «Мир Кирилла»: окно с фиолетовым вентилятором, мозаика «ночные горы»
T[64] = paint((x, y) => {
  if (x === 0 || x === 15 || y === 0 || y === 15) return rgb(24, 24, 30);
  const d = Math.hypot(x - 7.5, y - 5.5);
  if (d < 1.2) return rgb(235, 225, 255);
  if (d < 4.6) return d > 3.4 ? rgb(190, 90, 255) : (Math.floor((Math.atan2(y - 5.5, x - 7.5) + Math.PI) * 1.6) % 2 ? rgb(120, 60, 180) : rgb(45, 25, 70));
  if (y === 12 && x > 2 && x < 13) return x % 2 ? rgb(90, 220, 255) : rgb(40, 110, 140);
  return rgb(38, 30, 52);
}, 220);
T[65] = paint((x, y, r) => {
  const gx = x >> 1, gy = y >> 1, peak = 3 + Math.abs(gx - 3) * 0.9;
  if (gy >= peak) return jitter(gy < peak + 1 ? rgb(232, 240, 250) : rgb(62, 82, 140), r, 22);
  return (gx * 5 + gy * 3) % 13 === 0 ? rgb(255, 225, 120) : jitter(rgb(30, 28, 66), r, 16);
}, 221);
T[66] = paint((x, y) => x === 0 || x === 15 || y === 0 || y === 15 ? rgb(24, 24, 30) : y > 3 && y < 12 && x > 3 && x < 12 && y % 2 ? rgb(15, 15, 20) : rgb(48, 48, 58), 222);
// помехи на экране телевизора
{ const r = rng(223); T[67] = Array.from({ length: 32 * 32 }, () => jitter(rgb(112, 114, 135), r, 80)); } // сразу мелкая рябь

// дверь «Мир Кирилла»: тёмная вишня, круглое окно-иллюминатор, кованые петли и латунное кольцо
const doorTile = (top, seed) => { const r = rng(seed); return Array.from({ length: 32 * 32 }, (_, i) => {
  const x = i % 32, y = Math.floor(i / 32), iron = [48, 46, 54], brass = [232, 188, 80];
  const solid = (c, k = 8) => jitter(rgb(...c), r, k);
  const strapY = top ? 25 : 6;
  if (y >= strapY && y < strapY + 3 && x < 20 - (y === strapY + 1 ? 0 : 2)) return solid((x === 3 || x === 15) && y === strapY + 1 ? [150, 150, 165] : iron); // петля
  if (top) {
    const d = Math.hypot(x - 15.5, y - 13);
    if (d < 7) return Math.abs(x - 15.5) < 1 || Math.abs(y - 13) < 1 ? solid(iron) : rgb(0, 0, 0, 0); // окно
    if (d < 9.5) return solid(y < 13 ? [205, 165, 70] : [160, 120, 45]);
  } else {
    const d = Math.hypot(x - 25, y - 4);
    if (d > 1.6 && d < 3.4) return solid(brass); // кольцо-ручка
  }
  if (x < 2 || x > 29 || (top ? y < 2 : y > 29)) return solid([74, 32, 30]); // рама
  const board = Math.floor((x - 2) / 7), seam = (x - 2) % 7 === 0;
  return solid(seam ? [86, 36, 32] : [[142, 66, 50], [128, 56, 44], [150, 74, 54], [134, 62, 48]][board % 4], seam ? 6 : 16);
}); };
T[68] = doorTile(true, 230);
T[69] = doorTile(false, 231);

// механизмы: свои рисунки, «искра» бирюзовая
{
  const dust = (c, seed) => paint((x, y, r) => jitter(rgb(...c), r, r() < 0.25 ? 90 : 25), seed);
  T[70] = dust([34, 98, 108], 240);
  T[71] = dust([90, 240, 230], 241);
  T[72] = paint((x, y, r) => { const d = Math.abs(x - 7.5) + Math.abs(y - 7.5); return x === 0 || y === 0 || x === 15 || y === 15 ? rgb(20, 70, 82) : d < 3 ? rgb(225, 255, 250) : d < 6 ? jitter(rgb(70, 220, 215), r, 30) : jitter(rgb(32, 120, 132), r, 24); }, 242);
  T[73] = paint((x, y, r) => jitter(rgb(150, 150, 156), r, 18), 243);
  const body = (x, y, r) => (x === 0 || y === 0 || x === 15 || y === 15 ? rgb(52, 54, 66) : jitter(rgb(100, 104, 120), r, 14));
  T[74] = paint(body, 244);
  T[75] = paint((x, y, r) => (y === 5 || y === 10) && x > 2 && x < 13 ? rgb(60, 62, 76) : body(x, y, r), 245);
  const eye = (x, y, r) => { const d = Math.hypot(x - 7.5, y - 7.5); return d < 2 ? rgb(20, 24, 34) : d < 4 ? rgb(90, 240, 230) : d < 5.5 ? rgb(40, 44, 56) : body(x, y, r); };
  T[76] = paint(eye, 246); // перед: объектив
  const out = (c) => (x, y, r) => (x > 5 && x < 10 && y > 5 && y < 10 ? rgb(...c) : body(x, y, r));
  T[77] = paint(out([40, 70, 78]), 247);
  T[83] = paint(out([120, 255, 240]), 248);
  const lamp = (frame, glass) => (x, y, r) => (x === 0 || y === 0 || x === 15 || y === 15 || x === 7 || x === 8 || y === 7 || y === 8 ? rgb(...frame) : jitter(rgb(...glass), r, 22));
  T[78] = paint(lamp([60, 50, 44], [96, 84, 70]), 249);
  T[79] = paint(lamp([150, 110, 50], [255, 235, 150]), 250);
  // значки в инвентаре
  const clear = rgb(0, 0, 0, 0);
  T[80] = paint((x, y, r) => (Math.hypot(x - 7.5, (y - 9) * 1.6) < 5.5 + r() * 2 ? jitter(rgb(70, 220, 215), r, 70) : clear), 251);
  T[81] = paint((x, y) => (x > 3 && x < 12 && y > 5 && y < 11 ? (y === 6 ? rgb(200, 200, 208) : y === 10 ? rgb(90, 90, 98) : rgb(150, 150, 158)) : clear), 252);
  T[82] = paint((x, y) => (y > 10 && y < 15 && x > 3 && x < 12 ? rgb(130, 130, 138) : Math.abs(x - (17 - y) * 0.9 - 1) < 1.2 && y > 2 && y < 11 ? rgb(150, 105, 60) : Math.hypot(x - 13, y - 3) < 2 ? rgb(90, 240, 230) : clear), 253);
}

// булыжник рисуется сразу крупно: круглые камни разных оттенков, свет сверху слева, тёмные швы
const COBBLE = (() => {
  const S = TILE * HD, r = rng(210), out = [];
  // камни по сдвинутой сетке, чтобы были похожего размера, но не в ряд
  const tones = [[142, 142, 146], [122, 122, 126], [160, 157, 152], [108, 110, 116], [134, 130, 126]];
  const cells = [];
  for (let gy = 0; gy < 3; gy++) for (let gx = 0; gx < 3; gx++) cells.push({ x: (gx + (gy % 2) * 0.5 + 0.25 + r() * 0.5) * S / 3, y: (gy + 0.25 + r() * 0.5) * S / 3, c: tones[(gx + gy * 2) % tones.length] });
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let a = 1e9, b = 1e9, best, bx = 0, by = 0;
    for (const p of cells) for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      const dx = x - p.x - ox, dy = y - p.y - oy, d = Math.hypot(dx, dy);
      if (d < a) { b = a; a = d; best = p; bx = dx; by = dy; } else if (d < b) b = d;
    }
    const gap = b - a, noise = (r() - 0.5) * 14;
    if (gap < 1.6) { const v = clamp(58 + noise); out.push([v, v, v + 3, 255]); continue; } // шов
    const light = -(bx + by) * 3.2 * Math.max(0, 1 - (gap - 1.6) / 7) + (gap < 3 ? -8 : 0) - (bx + by) * 0.6 + noise;
    out.push([...best.c.map((v) => clamp(v + light)), 255]);
  }
  return out;
})();

export function makeAtlas() {
  const c = document.createElement('canvas');
  const S = TILE * HD;
  c.width = S * COLS; c.height = S * ROWS;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(c.width, c.height);
  T.forEach((px, i) => {
    if (!px) return;
    const ox = (i % COLS) * S, oy = Math.floor(i / COLS) * S, big = i === 10 ? COBBLE : px.length > TILE * TILE ? px : enhance(px, i);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const p = big[y * S + x], o = ((oy + y) * c.width + ox + x) * 4;
      img.data[o] = p[0]; img.data[o + 1] = p[1]; img.data[o + 2] = p[2]; img.data[o + 3] = p[3];
    }
  });
  ctx.putImageData(img, 0, 0);
  return c;
}

// Изометрическая иконка блока для хотбара/инвентаря
export function blockIcon(atlas, def) {
  const c = document.createElement('canvas'); c.width = 48; c.height = 48;
  const ctx = c.getContext('2d'); ctx.imageSmoothingEnabled = false;
  if (def.flat != null) { // плоский значок
    const S = TILE * HD;
    ctx.drawImage(atlas, (def.flat % COLS) * S, Math.floor(def.flat / COLS) * S, S, S, 0, 0, 48, 48);
    return c;
  }
  if (def.tex[0] === 68) {
    const S = TILE * HD;
    [68, 69].forEach((t, i) => ctx.drawImage(atlas, (t % COLS) * S, Math.floor(t / COLS) * S, S, S, 12, i * 24, 24, 24));
    return c;
  }
  const draw = (tile, m, shade) => {
    ctx.setTransform(...m);
    ctx.drawImage(atlas, (tile % COLS) * TILE * HD, Math.floor(tile / COLS) * TILE * HD, TILE * HD, TILE * HD, 0, 0, TILE, TILE);
    if (shade) { ctx.globalCompositeOperation = 'source-atop'; ctx.fillStyle = `rgba(0,0,0,${shade})`; ctx.fillRect(0, 0, TILE, TILE); ctx.globalCompositeOperation = 'source-over'; }
  };
  const [top, , side] = def.tex;
  draw(side, [22 / 16, 11 / 16, 0, 1.5, 2, 13], 0.25);
  draw(side, [22 / 16, -11 / 16, 0, 1.5, 24, 24], 0.45);
  draw(top, [22 / 16, 11 / 16, -22 / 16, 11 / 16, 24, 2], 0);
  return c;
}

// Текстуры трещин (10 стадий)
export function crackTextures() {
  const out = [];
  const r = rng(99);
  const pts = Array.from({ length: 60 }, () => [Math.floor(r() * 16), Math.floor(r() * 16)]);
  for (let s = 0; s < 10; s++) {
    const c = document.createElement('canvas'); c.width = c.height = 16;
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    const n = Math.floor((s + 1) * 6);
    // «трещины» из случайных ломаных от центра
    let x = 8, y = 8;
    for (let i = 0; i < n; i++) { const p = pts[i]; ctx.fillRect(p[0], p[1], 1, 1); x += Math.sign(p[0] - x); y += Math.sign(p[1] - y); ctx.fillRect(x, y, 1, 1); }
    out.push(c);
  }
  return out;
}


import { I, ITEMS, isTool } from './items.js';

const MAT = {
  wood: [154, 110, 62], stone: [140, 140, 140], iron: [216, 216, 216], gold: [250, 210, 50], diamond: [50, 230, 220], netherite: [62, 52, 55],
  stick: [90, 62, 32], dark: [40, 28, 14],
};
function px(ctx, x, y, c) { ctx.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`; ctx.fillRect(x, y, 1, 1); }
function handle(ctx, x0, y0, x1, y1, c) {
  let x = x0, y = y0;
  while (true) { px(ctx, x, y, c); px(ctx, x + 1, y, MAT.dark); if (x === x1 && y === y1) break; x += Math.sign(x1 - x); y += Math.sign(y1 - y); }
}
function headP(ctx, c) { // кирка
  for (const [x, y] of [[7, 2], [8, 2], [9, 2], [10, 3], [11, 4], [12, 5], [6, 3], [5, 4], [4, 5], [8, 3], [9, 3], [10, 4]]) px(ctx, x, y, c);
}
function headA(ctx, c) { // топор
  for (const [x, y] of [[8, 2], [9, 2], [10, 2], [11, 3], [11, 4], [10, 5], [9, 5], [8, 4], [9, 3], [10, 3], [10, 4]]) px(ctx, x, y, c);
}
function headS(ctx, c) { // лопата
  for (const [x, y] of [[8, 2], [9, 2], [10, 2], [8, 3], [9, 3], [10, 3], [9, 4]]) px(ctx, x, y, c);
}
function headW(ctx, c) { // меч — клинок от рукояти вверх-вправо
  for (let i = 0; i < 9; i++) { px(ctx, 6 + i, 11 - i, c); px(ctx, 7 + i, 11 - i, c); }
  for (const [x, y] of [[5, 10], [6, 10], [7, 10], [5, 11], [4, 11], [8, 11]]) px(ctx, x, y, MAT.stick);
}

// инструменты 24×24: рукоять с обмоткой и головка с тенью и бликом
function hdTool(kind, tier) {
  const N = 24, src = document.createElement('canvas'); src.width = src.height = N;
  const ctx = src.getContext('2d'), m = MAT[tier] || MAT.wood;
  const tone = (c, k) => c.map((v) => clamp(v + k));
  const seg = (x, y, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))); return [Math.hypot(x - ax - dx * t, y - ay - dy * t), t]; };
  const grid = new Array(N * N).fill(null);
  const line = (ax, ay, bx, by, w, color) => { for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const [d, t] = seg(x, y, ax, ay, bx, by), wd = typeof w === 'function' ? w(t) : w; if (d <= wd) { const side = (x - ax) * (by - ay) - (y - ay) * (bx - ax); grid[y * N + x] = color(t, side, d / wd); } } };
  const wood = (t, side) => tone(MAT.stick, side > 0 ? 38 : side < 0 ? -8 : 16);
  const metal = (t, side, k) => tone(m, k < 0.35 ? 8 : side > 0 ? 45 : -45);
  const wrap = (t) => (Math.floor(t * 6) % 2 ? [120, 45, 40] : [170, 70, 55]);
  if (kind === 'sword') {
    line(8, 15, 20, 3, (t) => (t > 0.8 ? 2.1 * (1 - t) * 5 : 2.1), metal); // клинок с остриём
    line(5, 12, 11, 18, 1.3, () => [225, 180, 60]);                           // гарда
    line(3, 20, 7, 16, 1.2, wrap);
    line(2.5, 20.5, 2.5, 20.5001, 1.7, () => [225, 180, 60]);
  } else {
    line(3, 20, 15, 8, 1.2, wood);
    line(3, 20, 7, 16, 1.25, wrap);
    if (kind === 'pickaxe') { // дуга из трёх отрезков с острыми концами
      line(6, 5, 12, 3, (t) => 0.4 + 1.4 * t, metal); line(12, 3, 18, 6, 1.8, metal); line(18, 6, 21, 12, (t) => 1.8 - 1.4 * t, metal);
      line(16, 7, 16, 7.001, 1.5, () => tone(m, -70));
    } else if (kind === 'axe') {
      line(15, 7, 11, 4, (t) => 2 + 1.6 * t, metal); line(15, 8, 18, 11, 1.4, metal);
      line(12.5, 2.5, 9, 7, 0.8, () => tone(m, 70)); // лезвие
    } else { // лопата
      line(15, 8, 19, 4, (t) => (t > 0.85 ? 2.4 : 2.9), metal); line(15, 8, 19, 4, 0.5, () => tone(m, -55));
    }
  }
  const on = (x, y) => x >= 0 && x < N && y >= 0 && y < N && grid[y * N + x];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (on(x, y)) px(ctx, x, y, grid[y * N + x]);
    else if (on(x - 1, y) || on(x + 1, y) || on(x, y - 1) || on(x, y + 1)) px(ctx, x, y, [28, 20, 16]);
  }
  const c = document.createElement('canvas'); c.width = c.height = 48;
  const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(src, 0, 0, 48, 48);
  return c;
}

export function toolIcon(id) {
  const c = document.createElement('canvas'); c.width = 48; c.height = 48;
  const src = document.createElement('canvas'); src.width = src.height = 16;
  const ctx = src.getContext('2d');
  const it = ITEMS[id];
  if (!it) return c;
  if (['pickaxe', 'axe', 'shovel', 'sword'].includes(it.tool) && !it.armor && !it.weapon?.includes?.('ranged')) return hdTool(it.tool, it.tier);
  const egg = { [I.EGG_PIG]: [240, 150, 160], [I.EGG_COW]: [120, 80, 50], [I.EGG_SHEEP]: [230, 230, 225] }[id];
  if (egg) { for (let y = 2; y < 14; y++) { const w = y < 4 ? 2 : y < 6 ? 3 : y < 12 ? 4 : 3; for (let x = 8 - w; x < 8 + w; x++) px(ctx, x, y, (x * 3 + y * 5) % 11 ? egg : [70, 60, 60]); } }
  else if (id >= 309 && id <= 316) {
    const box = (x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) px(ctx, x, y, c); };
    const [shell, mark] = [[[250, 246, 232], [215, 50, 40]], [[40, 48, 66], [245, 245, 240]], [[165, 108, 60], [240, 225, 185]], [[220, 214, 204], [240, 150, 165]],
      [[228, 115, 42], [250, 245, 235]], [[108, 68, 38], [196, 154, 108]], [[92, 160, 72], [50, 100, 40]], [[196, 98, 42], [250, 190, 110]]][id - 309];
    for (let y = 2; y < 13; y++) { const w = y < 3 ? 2 : y < 5 ? 3 : y < 11 ? 4 : 3; box(8 - w, y, 7 + w, y, shell); }
    // у каждого своя примета: гребешок, брюшко, рога, ушки, мордочка, уши, панцирь, хвост
    const art = [[[7, 0], [8, 0], [8, 1], [7, 1]], [[7, 6], [8, 6], [6, 7], [7, 7], [8, 7], [9, 7], [6, 8], [7, 8], [8, 8], [9, 8], [6, 9], [7, 9], [8, 9], [9, 9], [7, 10], [8, 10]],
      [[4, 0], [4, 1], [5, 2], [11, 0], [11, 1], [10, 2], [3, 1], [12, 1]], [[5, 0], [5, 1], [5, 2], [10, 0], [10, 1], [10, 2]], [[5, 8], [6, 9], [7, 10], [8, 10], [9, 9], [10, 8], [7, 9], [8, 9]],
      [[4, 2], [5, 2], [4, 3], [10, 2], [11, 2], [11, 3], [7, 8], [8, 8], [7, 9], [8, 9]], [[6, 5], [9, 5], [7, 6], [8, 6], [5, 8], [10, 8], [7, 9], [8, 9], [6, 10], [9, 10]], [[12, 4], [13, 5], [13, 6], [13, 7], [12, 8], [12, 9], [14, 6]]][id - 309];
    for (const [x, y] of art) px(ctx, x, y, mark);
    px(ctx, 6, 5, [20, 20, 20]); px(ctx, 9, 5, [20, 20, 20]);
    box(2, 13, 13, 13, [200, 160, 70]); box(3, 14, 12, 14, [160, 120, 45]); px(ctx, 1, 12, [200, 160, 70]); px(ctx, 14, 12, [200, 160, 70]);
  }
  else if (id === 226 || id === 227) { const col = id === 226 ? [60, 160, 70] : [160, 80, 45]; for (const x of [4, 7, 10]) for (let y = 2; y < 14; y++) { px(ctx, x, y, y < 6 ? col : [225, 185, 60]); px(ctx, x + 1, y, y < 6 ? col : [180, 140, 40]); } }
  else if (id === 229) { for (let y = 2; y < 15; y++) for (let x = 2; x < 14; x++) if (!(y < 5 && x > 5 && x < 10) && !(y > 6 && (x < 4 || x > 11))) px(ctx, x, y, [[75, 95, 45], [105, 110, 60], [60, 55, 35]][(x * 7 + y * 3 + (x >> 2)) % 3]); }
  else if (id === 231) { for (let y = 5; y < 12; y++) for (let x = 2; x < 14; x++) if (!((x < 3 || x > 12) && (y < 6 || y > 10))) px(ctx, x, y, y < 8 ? [205, 140, 60] : [235, 190, 110]); }
  else if (id === 232) { for (let y = 3; y < 11; y++) for (let x = 6; x < 13; x++) px(ctx, x, y, [150, 75, 35]); for (let i = 2; i < 7; i++) px(ctx, i, 15 - i, [240, 235, 220]); }
  else if (id === 233) { for (let y = 6; y < 11; y++) for (let x = 1; x < 15; x++) px(ctx, x, y, [210, 40, 40]); for (let y = 3; y < 6; y++) for (let x = 4; x < 12; x++) px(ctx, x, y, [150, 210, 240]); for (const x of [3, 4, 11, 12]) for (const y of [11, 12]) px(ctx, x, y, [30, 30, 30]); }
  else if ([238, 239, 258, 259].includes(id)) {
    const box = (x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) px(ctx, x, y, c); };
    const dark = [30, 30, 30];
    if (id === 238) { box(2, 10, 5, 13, dark); box(11, 10, 14, 13, dark); box(4, 8, 12, 10, [31, 111, 208]); box(8, 6, 12, 7, dark); box(3, 5, 4, 9, [160, 160, 160]); box(1, 4, 5, 4, dark); }
    if (id === 239) { box(3, 8, 13, 11, [240, 138, 36]); box(4, 6, 6, 7, [154, 212, 245]); box(8, 6, 12, 7, dark); box(6, 12, 13, 13, dark); box(1, 14, 7, 14, [150, 150, 150]); }
    if (id === 258) { box(1, 8, 14, 9, [166, 111, 56]); box(2, 10, 13, 11, [138, 90, 43]); box(4, 12, 11, 12, [109, 69, 31]); box(0, 13, 15, 14, [60, 130, 220]); }
    if (id === 259) { box(1, 2, 14, 2, dark); box(7, 3, 8, 5, dark); box(3, 6, 10, 11, [47, 158, 91]); box(3, 7, 5, 9, [154, 212, 245]); box(11, 7, 14, 8, [36, 122, 70]); box(14, 5, 14, 10, dark); box(2, 13, 11, 13, dark); }
  }
  else if (id >= 304 && id <= 308) {
    const box = (x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) px(ctx, x, y, c); };
    for (let x = 3; x <= 12; x++) { px(ctx, x, x % 2 ? 1 : 2, [200, 205, 215]); px(ctx, x, x % 2 ? 14 : 13, [200, 205, 215]); }
    const [body, light, dark] = [[[60, 150, 60], [110, 195, 90], [35, 105, 40]], [[235, 235, 225], [255, 255, 250], [150, 190, 130]], [[200, 50, 35], [240, 95, 70], [135, 25, 20]], [[240, 185, 40], [255, 220, 100], [180, 125, 20]], [[45, 105, 200], [90, 155, 240], [25, 65, 140]]][id - 304];
    box(3, 3, 12, 12, body); box(3, 3, 3, 12, light); box(12, 3, 12, 12, dark);
    box(5, 6, 10, 10, [255, 240, 190]); box(6, 7, 9, 9, [240, 190, 60]); box(8, 6, 9, 6, [240, 190, 60]); box(7, 8, 7, 8, [200, 140, 35]); box(5, 4, 10, 4, [255, 250, 235]);
  }
  else if (id >= 301 && id <= 303) {
    const [body, dark, light] = [[[112, 52, 150], [70, 28, 100], [160, 100, 200]], [[250, 140, 20], [190, 95, 10], [255, 185, 80]], [[30, 170, 175], [15, 110, 125], [110, 220, 220]]][id - 301];
    const box = (x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) px(ctx, x, y, c); };
    box(5, 1, 10, 1, [170, 175, 185]); box(4, 2, 11, 2, [215, 220, 228]); box(7, 0, 9, 0, [120, 125, 135]);
    box(4, 3, 11, 13, body); box(4, 3, 4, 13, light); box(11, 3, 11, 13, dark);
    box(4, 14, 11, 14, [190, 195, 205]); box(5, 15, 10, 15, [130, 135, 145]);
    const dots = (list, c) => { for (const [x, y] of list) px(ctx, x, y, c); };
    if (id === 301) { box(4, 11, 11, 11, [245, 200, 60]); dots([[7, 5], [8, 5], [7, 6], [8, 6], [5, 7], [6, 7], [7, 7], [8, 7], [9, 7], [10, 7], [7, 8], [8, 8], [6, 9], [9, 9]], [255, 220, 80]); }
    if (id === 302) { box(6, 6, 9, 9, [255, 250, 225]); box(5, 7, 10, 8, [255, 250, 225]); dots([[7, 7], [8, 8], [6, 8], [9, 7], [7, 9], [8, 6]], [255, 165, 40]); dots([[8, 4], [9, 4], [9, 3]], [70, 165, 60]); }
    if (id === 303) dots([[7, 5], [7, 6], [7, 7], [7, 8], [7, 9], [7, 10], [7, 11], [5, 8], [6, 8], [8, 8], [9, 8], [10, 8], [5, 6], [6, 7], [8, 9], [9, 10], [9, 6], [8, 7], [6, 9], [5, 10]], [245, 252, 255]);
  }
  else if (id >= 289 && id <= 300) {
    const box = (x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) px(ctx, x, y, c); };
    const bowl = (soup, rim) => { box(2, 8, 13, 9, soup); box(2, 10, 13, 11, rim); box(3, 12, 12, 12, rim); box(5, 13, 10, 13, rim); };
    const cup = (liquid, body) => { box(3, 5, 11, 6, liquid); box(3, 7, 11, 13, body); box(12, 7, 13, 7, body); box(14, 8, 14, 10, body); box(12, 11, 13, 11, body); };
    const glass = (liquid) => { box(4, 3, 11, 4, [225, 240, 250]); box(5, 5, 10, 13, liquid); box(4, 5, 4, 14, [200, 225, 240]); box(11, 5, 11, 14, [200, 225, 240]); box(5, 14, 10, 14, [200, 225, 240]); };
    if (id === 289) { bowl([240, 225, 170], [70, 120, 200]); for (const x of [3, 7, 10]) { box(x, 6, x + 2, 8, [250, 240, 210]); box(x + 1, 5, x + 1, 5, [235, 215, 170]); } }
    if (id === 290) { for (let i = 0; i < 4; i++) { box(2, 5 + i * 2, 13, 5 + i * 2, [240, 180, 70]); box(2, 6 + i * 2, 13, 6 + i * 2, [190, 120, 45]); } box(6, 3, 9, 4, [250, 235, 130]); }
    if (id === 291) { bowl([240, 232, 190], [235, 235, 240]); box(4, 6, 11, 8, [240, 232, 190]); for (const [x, y, c] of [[5, 6, [80, 170, 80]], [8, 7, [240, 140, 40]], [10, 6, [80, 170, 80]], [6, 8, [230, 100, 110]], [11, 8, [240, 140, 40]]]) box(x, y, x, y, c); }
    if (id === 292) { box(4, 6, 11, 13, [250, 145, 25]); box(3, 8, 12, 11, [250, 145, 25]); box(5, 7, 6, 8, [255, 190, 90]); box(7, 4, 7, 5, [110, 75, 30]); box(8, 3, 11, 4, [70, 160, 60]); }
    if (id === 293) { box(6, 2, 9, 5, [170, 105, 50]); box(2, 6, 13, 8, [170, 105, 50]); box(5, 9, 10, 10, [170, 105, 50]); box(4, 11, 6, 14, [170, 105, 50]); box(9, 11, 11, 14, [170, 105, 50]); for (const [x, y] of [[7, 3], [9, 3], [8, 7], [8, 9], [3, 7], [12, 7]]) box(x, y, x, y, [255, 250, 240]); }
    if (id === 294) { bowl([175, 30, 45], [240, 240, 230]); box(6, 7, 9, 8, [250, 250, 245]); box(4, 8, 4, 8, [80, 160, 70]); box(11, 9, 11, 9, [80, 160, 70]); }
    if (id === 295) { cup([180, 110, 40], [220, 60, 60]); box(9, 2, 9, 5, [240, 240, 240]); box(8, 1, 10, 2, [250, 220, 80]); }
    if (id === 296) { cup([110, 65, 35], [70, 130, 210]); box(5, 4, 8, 5, [250, 245, 235]); box(5, 1, 5, 2, [210, 210, 215]); box(8, 0, 8, 2, [210, 210, 215]); }
    if (id === 297) { glass([190, 50, 80]); box(6, 9, 6, 9, [110, 20, 50]); box(9, 11, 9, 11, [240, 190, 80]); }
    if (id === 298) { glass([245, 225, 80]); box(10, 1, 13, 4, [255, 240, 120]); box(8, 0, 8, 8, [230, 70, 70]); }
    if (id === 299) { glass([250, 250, 252]); }
    if (id === 300) { glass([250, 150, 30]); box(10, 2, 13, 5, [255, 170, 40]); box(11, 3, 12, 4, [255, 215, 130]); }
  }
  else if (id === 234) { for (let y = 1; y < 15; y++) for (let x = 4; x < 12; x++) px(ctx, x, y, y < 2 || y > 12 || x === 4 || x === 11 ? [30, 30, 35] : [70, 160, 240]); for (const y of [4, 7]) for (const x of [6, 9]) px(ctx, x, y, y === 4 ? [255, 200, 40] : [80, 210, 100]); px(ctx, 7, 13, [200, 200, 200]); }
  else if (id >= 235 && id <= 237) { const c = id === 235 ? [72, 76, 80] : id === 236 ? [128, 24, 48] : [90, 90, 100], w = id === 237 ? 2 : 4;
    for (let y = 1; y < 15; y++) for (let x = w; x < 16 - w; x++) px(ctx, x, y, y < 3 || y > 12 || x === w || x === 15 - w ? c : [70, 160, 240]); px(ctx, 7, 2, [20, 20, 20]); }
  else if (id >= 240 && id <= 245) { const gem = [[230, 60, 60], [255, 160, 30], [80, 150, 255], [80, 220, 120], [255, 110, 20], [255, 100, 180]][id - 240];
    for (let y = 2; y < 14; y++) for (let x = 3; x < 13; x++) px(ctx, x, y, x > 10 ? [235, 225, 195] : x < 5 ? [85, 40, 110] : [140, 70, 180]);
    for (let y = 6; y < 10; y++) for (let x = 6; x < 9; x++) px(ctx, x, y, gem); }
  else if (id === 246) { for (let y = 1; y < 15; y++) for (let x = 3; x < 13; x++) if (y < 10 || (x > y - 7 && x < 22 - y)) px(ctx, x, y, x === 7 || x === 8 || y === 5 ? [210, 210, 215] : [130, 90, 50]); }
  else if (id === 247) { for (let y = 2; y < 15; y++) for (let x = 4; x < 12; x++) if (!(y > 9 && (x < 6 || x > 9))) px(ctx, x, y, (y === 4 && (x === 6 || x === 9)) ? [40, 160, 90] : [240, 200, 60]); for (const x of [2, 3, 12, 13]) for (let y = 7; y < 9; y++) px(ctx, x, y, [240, 200, 60]); }
  else if (id === 248) { for (let i = 5; i < 15; i++) { px(ctx, i, 15 - i, [225, 232, 240]); px(ctx, i, 14 - i, [160, 170, 185]); } for (let i = 1; i < 5; i++) px(ctx, i, 15 - i, [150, 30, 40]); px(ctx, 4, 9, [30, 30, 30]); px(ctx, 6, 11, [30, 30, 30]); }
  else if (id === 249) { for (let y = 5; y < 14; y++) for (let x = 3; x < 13; x++) px(ctx, x, y, [55, 60, 75]); for (let y = 7; y < 11; y++) for (let x = 6; x < 10; x++) px(ctx, x, y, [240, 50, 50]); for (let y = 1; y < 5; y++) px(ctx, 11, y, [200, 200, 210]); }
  else if (id >= 250 && id <= 257) { // еда
    const dot = (cx, cy, rx, ry, c) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) px(ctx, x, y, c); };
    if (id === 250) { dot(8, 9, 5, 5, [215, 40, 40]); dot(9, 3, 2, 1, [60, 160, 60]); }
    if (id === 251) { dot(8, 6, 6, 3, [215, 150, 60]); dot(8, 9, 6, 1, [70, 160, 60]); dot(8, 10, 6, 1, [110, 55, 30]); dot(8, 12, 6, 1.5, [215, 150, 60]); }
    if (id === 252) { dot(8, 8, 7, 7, [210, 140, 60]); dot(8, 8, 5.5, 5.5, [250, 205, 80]); for (const [x, y] of [[6, 6], [10, 7], [7, 10]]) dot(x, y, 1.3, 1.3, [200, 45, 35]); }
    if (id === 253) { for (let y = 7; y < 14; y++) for (let x = 2; x < 14; x++) px(ctx, x, y, y < 9 || y === 11 ? [250, 235, 240] : [190, 110, 60]); dot(8, 5, 1.5, 1.5, [220, 30, 60]); }
    if (id === 254) { for (let i = 0; i < 9; i++) for (let j = 0; j < 3 - i / 4; j++) px(ctx, 3 + i + j, 13 - i, [245, 130, 20]); dot(12, 4, 2, 2, [60, 170, 60]); }
    if (id === 255) { dot(8, 9, 7, 5, [140, 90, 50]); dot(8, 7, 6, 2, [235, 140, 40]); }
    if (id === 256) { dot(8, 7, 7, 7, [40, 140, 50]); dot(8, 6, 6, 5.5, [230, 60, 70]); for (let y = 0; y < 6; y++) for (let x = 0; x < 16; x++) ctx.clearRect(x, y, 1, 1); for (const x of [5, 8, 11]) px(ctx, x, 9, [20, 20, 20]); }
    if (id === 257) { dot(8, 5, 4, 4, [250, 170, 200]); for (let y = 9; y < 15; y++) for (let x = 5 + (y - 9) / 2; x < 11 - (y - 9) / 2; x++) px(ctx, Math.floor(x), y, [215, 160, 90]); }
  }
  else if (id >= 262 && id <= 268) { const olive = [75, 90, 40], dark = [50, 58, 28];
    const box = (x0, y0, x1, y1) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) px(ctx, x, y, (x * 3 + y * 5) % 7 < 2 ? dark : olive); };
    if (id === 262) { box(4, 4, 11, 7); box(3, 8, 4, 11); box(11, 8, 12, 11); }
    if (id === 263) { box(3, 3, 5, 5); box(10, 3, 12, 5); box(3, 6, 12, 13); }
    if (id === 264) { box(4, 2, 11, 5); box(4, 6, 6, 13); box(9, 6, 11, 13); }
    if (id === 265) { box(3, 7, 6, 13); box(9, 7, 12, 13); }
    if (id >= 266) { const top = id === 268 ? 4 : 2; for (let i = 0; i < 8; i++) px(ctx, id === 268 ? 11 - Math.floor(i * i / 12) : 8 + (7 - i) / 2 | 0, top + i, [220, 228, 236]);
      for (let y = 10; y < 15; y++) px(ctx, id === 268 ? 7 : 8, y, id === 267 ? [70, 90, 200] : [40, 30, 25]); if (id === 267) for (let y = 9; y < 15; y++) px(ctx, 10, y, [70, 90, 200]); } }
  else if (id >= 270 && id <= 282) { const col = id < 275 ? [220, 50, 50] : id < 278 ? [200, 200, 230] : id < 281 ? [80, 200, 255] : id === 281 ? [255, 110, 180] : [240, 190, 50];
    for (let y = 6; y < 15; y++) for (let x = 4; x < 12; x++) if (!((y === 6 || y === 14) && (x === 4 || x === 11))) px(ctx, x, y, y > 8 ? col : [215, 235, 245]);
    for (let y = 3; y < 6; y++) for (let x = 6; x < 10; x++) px(ctx, x, y, y === 3 ? [130, 90, 50] : [215, 235, 245]); }
  else if (id === 317) { // навесной замок
    const box = (x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) px(ctx, x, y, c); };
    box(5, 2, 10, 3, MAT.iron); box(4, 3, 5, 7, MAT.iron); box(10, 3, 11, 7, MAT.iron);
    box(3, 7, 12, 13, [225, 175, 60]); box(7, 9, 8, 11, [60, 40, 20]);
  }
  else if (id === 283 || id === 284) { const col = id === 283 ? [200, 205, 215] : [240, 200, 60];
    for (let y = 2; y < 7; y++) for (let x = 2; x < 7; x++) if (x === 2 || x === 6 || y === 2 || y === 6) px(ctx, x, y, col);
    for (let i = 6; i < 14; i++) { px(ctx, i, i, col); px(ctx, i + 1, i, col); } px(ctx, 11, 13, col); px(ctx, 13, 15, col); px(ctx, 10, 12, col); }
  else if (id >= 285 && id <= 287) { for (let y = 4; y < 14; y++) for (let x = 3 + (y > 9 ? 1 : 0); x < 13 - (y > 9 ? 1 : 0); x++) px(ctx, x, y, y < 7 && x > 4 && x < 11 ? (id === 286 ? [50, 110, 230] : id === 287 ? [255, 120, 20] : [90, 90, 98]) : [195, 198, 205]); for (let x = 5; x < 11; x++) px(ctx, x, 2, [120, 120, 128]); px(ctx, 4, 3, [120, 120, 128]); px(ctx, 11, 3, [120, 120, 128]); }
  else if (id === 288) { for (let i = 3; i < 14; i++) px(ctx, 16 - i, i, [130, 90, 50]); for (let y = 2; y < 8; y++) for (let x = 8; x < 14; x++) if (x + y > 12 && x + y < 19) px(ctx, x, y, [180, 140, 80]); }
  else if (id === 230) { for (let y = 2; y < 15; y++) for (let x = 5; x < 11; x++) px(ctx, x, y, [45, 45, 52]); px(ctx, 7, 3, [230, 50, 50]); for (const y of [6, 8, 10, 12]) for (const x of [6, 9]) px(ctx, x, y, [200, 200, 205]); }
  else if (id === 228) { for (let y = 2; y < 14; y++) for (let x = 6; x <= 9; x++) px(ctx, x, y, y < 5 ? [200, 40, 40] : [90, 110, 50]); for (const x of [4, 5, 10, 11]) for (let y = 11; y < 14; y++) px(ctx, x, y, [50, 50, 50]); }
  else if (id === I.BULLET) { for (const x of [4, 7, 10]) for (let y = 4; y < 13; y++) { px(ctx, x, y, y < 7 ? [190, 110, 60] : [225, 185, 60]); px(ctx, x + 1, y, y < 7 ? [150, 80, 45] : [180, 140, 40]); } }
  else if (id === I.STICK) { handle(ctx, 4, 13, 11, 4, MAT.stick); }
  else if (id === I.FLINT) { for (const [x, y] of [[6, 5], [7, 5], [8, 6], [5, 6], [6, 6], [7, 7], [6, 8], [8, 8]]) px(ctx, x, y, [90, 90, 95]); }
  else if (id === I.FLINT_STEEL) {
    handle(ctx, 3, 12, 8, 6, MAT.iron);
    for (const [x, y] of [[8, 4], [9, 4], [10, 5], [9, 6], [8, 7], [10, 7]]) px(ctx, x, y, [70, 70, 80]);
  } else if (id === I.COAL) {
    for (let y = 5; y < 12; y++) for (let x = 5; x < 12; x++) if ((x + y) % 3) px(ctx, x, y, [30, 30, 30]);
  } else if (id === I.IRON_INGOT) {
    for (let y = 6; y < 11; y++) for (let x = 3; x < 13; x++) px(ctx, x, y, MAT.iron);
  } else if (id === I.DIAMOND) {
    for (const [x, y] of [[8, 3], [7, 4], [8, 4], [9, 4], [6, 5], [7, 5], [8, 5], [9, 5], [10, 5], [7, 6], [8, 6], [9, 6], [8, 7]]) px(ctx, x, y, MAT.diamond);
  } else if (id === I.GOLD_INGOT) {
    for (let y = 6; y < 11; y++) for (let x = 3; x < 13; x++) px(ctx, x, y, MAT.gold);
  } else if (id === I.NETHERITE_SCRAP) {
    for (const [x, y] of [[5, 6], [6, 5], [7, 6], [8, 7], [9, 6], [10, 8], [6, 8], [8, 9]]) px(ctx, x, y, [80, 55, 45]);
  } else if (id === I.NETHERITE_INGOT) {
    for (let y = 6; y < 11; y++) for (let x = 3; x < 13; x++) px(ctx, x, y, MAT.netherite);
  } else if (it.armor) {
    const m = MAT[it.tier] || MAT.iron;
    if (it.armorSlot === 0) {
      for (let x = 4; x <= 11; x++) px(ctx, x, 3, m);
      for (let y = 4; y <= 8; y++) { px(ctx, 4, y, m); px(ctx, 11, y, m); }
      for (let x = 4; x <= 11; x++) px(ctx, x, 8, m);
    } else if (it.armorSlot === 1) {
      for (let y = 3; y <= 12; y++) for (let x = 4; x <= 11; x++) {
        if (y < 6 && x > 5 && x < 10) continue;
        px(ctx, x, y, m);
      }
    } else if (it.armorSlot === 2) {
      for (let y = 3; y <= 13; y++) { px(ctx, 4, y, m); px(ctx, 5, y, m); px(ctx, 10, y, m); px(ctx, 11, y, m); }
      for (let x = 4; x <= 11; x++) px(ctx, x, 3, m);
    } else {
      for (let y = 9; y <= 13; y++) { px(ctx, 4, y, m); px(ctx, 5, y, m); px(ctx, 10, y, m); px(ctx, 11, y, m); }
    }
  } else if (id === 223) { // винтовка: зелёная с прицелом
    for (let x = 1; x <= 14; x++) { px(ctx, x, 8, '#2f7d32'); if (x < 10) px(ctx, x, 9, '#1b5e20'); }
    for (let x = 6; x <= 10; x++) px(ctx, x, 6, '#111111');
    for (let y = 9; y <= 12; y++) { px(ctx, 2, y, '#8d5a2b'); px(ctx, 3, y, '#8d5a2b'); }
  } else if (id === 224) { // AK-47: дерево и чёрный металл
    for (let x = 4; x <= 14; x++) px(ctx, x, 7, '#222222');
    for (let x = 1; x <= 4; x++) { px(ctx, x, 8, '#a0522d'); px(ctx, x, 9, '#a0522d'); }
    for (let x = 9; x <= 11; x++) px(ctx, x, 8, '#a0522d');
    px(ctx, 6, 8, '#222222'); px(ctx, 7, 9, '#222222'); px(ctx, 7, 10, '#222222'); px(ctx, 8, 11, '#222222'); px(ctx, 9, 12, '#222222');
  } else if (id === 225) { // базука
    for (let y = 5; y <= 8; y++) for (let x = 1; x <= 14; x++) px(ctx, x, y, x < 3 || x > 12 ? '#222222' : '#556b2f');
    for (let y = 9; y <= 12; y++) { px(ctx, 6, y, '#222222'); px(ctx, 10, y, '#222222'); }
  } else if (it.weapon === 'ranged') {
    for (let y = 7; y <= 9; y++) for (let x = 3; x <= 12; x++) px(ctx, x, y, MAT.iron);
    for (let y = 4; y <= 7; y++) for (let x = 8; x <= 10; x++) px(ctx, x, y, MAT.iron);
    for (let y = 9; y <= 13; y++) for (let x = 5; x <= 7; x++) px(ctx, x, y, MAT.dark);
    px(ctx, 12, 6, MAT.dark); px(ctx, 13, 6, MAT.dark);
  } else if (it.tool) {
    const m = MAT[it.tier] || MAT.wood;
    handle(ctx, 3, 14, 9, 6, MAT.stick);
    if (it.tool === 'pickaxe') headP(ctx, m);
    else if (it.tool === 'axe') headA(ctx, m);
    else if (it.tool === 'shovel') headS(ctx, m);
    else if (it.tool === 'sword') headW(ctx, m);
  }
  // тёмный контур и блик, чтобы значки читались
  const img = ctx.getImageData(0, 0, 16, 16), d = img.data, solid = d.slice();
  const on = (x, y) => x >= 0 && x < 16 && y >= 0 && y < 16 && solid[(y * 16 + x) * 4 + 3] > 0;
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const k = (y * 16 + x) * 4;
    if (on(x, y)) { if (!on(x, y - 1) || !on(x - 1, y)) for (let n = 0; n < 3; n++) d[k + n] = Math.min(255, d[k + n] + 35); }
    else if (on(x - 1, y) || on(x + 1, y) || on(x, y - 1) || on(x, y + 1)) d.set([28, 20, 16, 255], k);
  }
  ctx.putImageData(img, 0, 0);
  const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(src, 0, 0, 48, 48);
  return c;
}

export function itemIcon(atlas, id) {
  if (ITEMS[id]) return toolIcon(id);
  return null;
}
