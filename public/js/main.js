import * as THREE from 'three';
import { createGenerator, BLOCKS, B, CHUNK, HEIGHT, WORLD_CHUNKS, WORLD_SIZE, PLACEABLE, WINTER, BED_DIRS, isBed, bedPartner } from './worldgen.js';
import { makeAtlas, blockIcon, crackTextures, COLS, ROWS, toolIcon } from './textures.js';
import { I, ITEMS, itemName, RECIPES, canCraft, breakMultiplier, GIVEABLE, DIMS, isTool, isArmor, emptyInv, migrateInv, countsOf, countOf, clickSlot, peekCraft, armorPoints, armorSpeedBonus, registerModItems, NEW_FOOD, DRINKS, MAX_HEALTH, CREATIVE_TABS, maxDur, maxStack, stack } from './items.js';

const modsResponse = await fetch('/mods.json');
if (!modsResponse.ok) throw new Error(`Не удалось загрузить mods.json (${modsResponse.status})`);
registerModItems(await modsResponse.json());
const $ = (id) => document.getElementById(id);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

// ======================= Состояние =======================
let ws = null, myId = 0, me = null; // me = публичное состояние игрока с сервера
let gen = null, started = false;
const chunks = new Map();
const meshes = new Map();
const dirty = new Set();
let lastCx = 0, lastCz = 0, lastChunk = null;
const seams = new Set(); // стыки чанков: перестраиваем после загрузки
const requestedChunks = new Set();
const queuedChunks = new Set();
const pendingChunkEdits = new Map();
const remotes = new Map();
let bag = emptyInv();
let cursor = null;
let health = MAX_HEALTH;
let workOpen = false;
let currentDim = 'overworld'; let portalTimer = 0;
let sel = 0;
let inventory = {};
let creativeTab = 'blocks';
let creativeQuery = '';
function held() { return bag.hotbar[sel]; }
function heldId() { return held()?.id || 0; }
function applyBag(m, player) {
  const src = m?.bag || player?.bag || (player?.inventory && player.inventory.slots ? player.inventory : null);
  if (src) bag = migrateInv(src);
  if (m?.inventory && !m.inventory.slots) inventory = m.inventory;
  else if (player?.inventory && !player.inventory.slots) inventory = player.inventory;
  else inventory = countsOf(bag);
  if (m && 'cursor' in m) cursor = m.cursor;
  else if (player && 'cursor' in player) cursor = player.cursor;
  if (m?.health != null) health = m.health;
  else if (player?.health != null) health = player.health;
  if (m?.sel != null) sel = m.sel;
  if (m?.workOpen != null) workOpen = !!m.workOpen;
  else if (player?.workOpen != null) workOpen = !!player.workOpen;
  if (me) { me.inventory = inventory; me.bag = bag; me.health = health; }
}
const keys = {};
let uiOpen = null; // 'chat' | 'inv' | 'admin' | null
let adminPlayers = [];

// ======================= Three.js =======================
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
const MAX_RATIO = Math.min(devicePixelRatio, 2);
let ratio = Math.min(MAX_RATIO, 1.5), fpsFrames = 0, fpsFrom = 0;
renderer.setPixelRatio(ratio);
renderer.setSize(innerWidth, innerHeight);
$('game').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const SKY = new THREE.Color(0x87b5ff);
scene.background = SKY;
scene.fog = new THREE.Fog(SKY, 60, 140);
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 400);
camera.rotation.order = 'YXZ';
scene.add(camera);
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

const atlasCanvas = makeAtlas();
const atlas = new THREE.CanvasTexture(atlasCanvas);
atlas.magFilter = THREE.NearestFilter; atlas.minFilter = THREE.NearestMipmapLinearFilter; atlas.generateMipmaps = true; // вдали без ряби
atlas.colorSpace = THREE.SRGBColorSpace;
const matSolid = new THREE.MeshBasicMaterial({ map: atlas, vertexColors: true, alphaTest: 0.5 });
const matWater = new THREE.MeshBasicMaterial({ map: atlas, vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });

// облака
{
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const ctx = c.getContext('2d');
  for (let i = 0; i < 64 * 64; i++) { if (Math.random() < 0.0) continue; }
  const r = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(7);
  for (let i = 0; i < 40; i++) { ctx.fillStyle = '#fff'; ctx.fillRect(Math.floor(r() * 64), Math.floor(r() * 64), 2 + Math.floor(r() * 7), 2 + Math.floor(r() * 4)); }
  const tex = new THREE.CanvasTexture(c); tex.magFilter = THREE.NearestFilter; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(4, 4);
  const clouds = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.8, depthWrite: false, fog: false }));
  clouds.rotation.x = Math.PI / 2; clouds.position.set(WORLD_SIZE / 2, 95, WORLD_SIZE / 2);
  clouds.material.side = THREE.DoubleSide;
  scene.add(clouds);
  scene.userData.clouds = tex;
  scene.userData.cloudMesh = clouds;
}

// ======================= Вид от 3 лица =======================
let view = 0, camBack = 0, selfAv = null, selfLook = ''; // 0 — из глаз, 1 — сзади, 2 — спереди
const eyePos = new THREE.Vector3();
const viewBtn = document.createElement('button');
viewBtn.id = 'viewBtn'; viewBtn.textContent = '👁'; viewBtn.title = 'Сменить вид';
viewBtn.style.cssText = 'position:fixed;top:8px;left:calc(55% + 62px);z-index:50;font-size:22px;padding:8px 12px;display:none';
viewBtn.onclick = () => { view = (view + 1) % 3; viewBtn.blur(); };
document.body.appendChild(viewBtn);
function updateView(dt) {
  viewBtn.style.display = window.__game?.ready && !uiOpen ? '' : 'none';
  if ($('playersBtn')) $('playersBtn').style.display = viewBtn.style.display; // не закрывает инвентарь
  // руку от первого лица рисуем на отдельном слое, чтобы прятать её целиком
  for (const part of camera.children) part.traverse((o) => o.layers.set(1));
  if (view) camera.layers.disable(1); else camera.layers.enable(1);
  if (!view) { camBack = 0; if (selfAv) selfAv.group.visible = false; return; }
  const skinData = localStorage.getItem('bc_skin') || '';
  if (!selfAv) { selfAv = makeAvatar({ nick: me?.nick || '', armor: [0, 0, 0, 0] }); selfAv.label.visible = false; selfLook = ''; }
  const armor = bag.armor.map((st) => st?.id || 0);
  const look = skinData + armor.join();
  if (look !== selfLook) { selfLook = look; applyAvatarArmor(selfAv, armor); if (skinData) applySkin(null, selfAv, skinData); }
  const g = selfAv.group;
  g.visible = true; g.scale.setScalar(mySize);
  g.position.set(P.pos.x, P.pos.y, P.pos.z); g.rotation.y = P.yaw;
  selfAv.head.rotation.x = P.pitch;
  const speed = Math.hypot(P.vel.x, P.vel.z);
  selfAv.phase = speed > 0.5 ? selfAv.phase + dt * speed * 2 : 0;
  const step = Math.sin(selfAv.phase) * 0.7;
  selfAv.legL.rotation.x = step; selfAv.legR.rotation.x = -step; selfAv.armL.rotation.x = -step; selfAv.armR.rotation.x = step;
  if (meal) mealArm(selfAv, meal.t, meal.kind);
  // камера отъезжает, пока не упрётся в блок
  const dir = new THREE.Vector3(0, 0, view === 1 ? 1 : -1).applyEuler(camera.rotation);
  const at = eyePos.clone();
  camBack = 0;
  while (camBack < 4 * mySize + 0.5) {
    const next = at.clone().addScaledVector(dir, 0.15);
    if (solidAt(Math.floor(next.x), Math.floor(next.y), Math.floor(next.z))) break;
    at.copy(next); camBack += 0.15;
  }
  camera.position.copy(at);
  if (view === 2) camera.rotation.set(-P.pitch, P.yaw + Math.PI, 0);
}

// ======================= Снегопад =======================
const SNOW_BOX = 40, SNOW_TOP = 24;
let snowfall = null;
if (WINTER) {
  const count = matchMedia('(pointer: coarse)').matches ? 700 : 1600;
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < pos.length; i += 3) { pos[i] = Math.random() * SNOW_BOX; pos[i + 1] = Math.random() * SNOW_TOP; pos[i + 2] = Math.random() * SNOW_BOX; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  snowfall = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.12, transparent: true, opacity: 0.9, depthWrite: false }));
  snowfall.frustumCulled = false;
  scene.add(snowfall);
}
// снежинки живут в кубе вокруг игрока; под крышей и в других измерениях снега нет
function updateSnow(dt) {
  if (!snowfall) return;
  const px = Math.floor(P.pos.x), pz = Math.floor(P.pos.z);
  let roof = false;
  for (let y = Math.floor(P.pos.y) + 2; y < HEIGHT && !roof; y++) roof = BLOCKS[getBlock(px, y, pz)].solid && getBlock(px, y, pz) !== B.LEAVES;
  snowfall.visible = currentDim === 'overworld' && !roof;
  if (!snowfall.visible) return;
  const a = snowfall.geometry.attributes.position, p = a.array;
  const wrap = (v, from, size) => from + ((((v - from) % size) + size) % size);
  for (let i = 0; i < p.length; i += 3) {
    p[i] = wrap(p[i] + Math.sin(p[i + 1] + i) * dt * 0.4, P.pos.x - SNOW_BOX / 2, SNOW_BOX);
    p[i + 1] = wrap(p[i + 1] - dt * (1.5 + (i % 7) * 0.15), P.pos.y - 6, SNOW_TOP);
    p[i + 2] = wrap(p[i + 2], P.pos.z - SNOW_BOX / 2, SNOW_BOX);
  }
  a.needsUpdate = true;
}

// ======================= Табло лидеров =======================
let board = null, boardText = '';
function drawBoard(m) {
  if (!board) {
    const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 512;
    const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(9, 4.5), new THREE.MeshBasicMaterial({ map, side: THREE.FrontSide }));
    mesh.position.set(...m.pos); mesh.rotation.y = 1.27; // лицом к точке появления
    scene.add(mesh);
    board = { canvas, map, mesh };
  }
  board.mesh.visible = currentDim === 'overworld';
  const text = JSON.stringify(m.cols);
  if (text === boardText) return;
  boardText = text;
  const g = board.canvas.getContext('2d');
  g.fillStyle = '#14213d'; g.fillRect(0, 0, 1024, 512);
  g.strokeStyle = '#ffc93c'; g.lineWidth = 14; g.strokeRect(7, 7, 1010, 498);
  g.textAlign = 'center'; g.fillStyle = '#ffc93c'; g.font = 'bold 56px sans-serif';
  g.fillText('ЛУЧШИЕ ИГРОКИ', 512, 78);
  m.cols.forEach((col, i) => {
    const x = 182 + i * 330;
    g.fillStyle = '#7fd8ff'; g.font = 'bold 42px sans-serif'; g.fillText(col.title, x, 155);
    g.fillStyle = '#fff'; g.font = '34px sans-serif';
    col.rows.forEach(([nick, v], n) => g.fillText(`${n + 1}. ${nick} — ${v}`, x, 225 + n * 60, 310));
  });
  board.map.needsUpdate = true;
}

// ======================= Мир =======================
const ci = (cx, cz) => `${cx},${cz}`;
const outsideWorld = (x, z) => currentDim === 'overworld'
  ? Math.abs(x) > WORLD_COORD_LIMIT || Math.abs(z) > WORLD_COORD_LIMIT
  : x < 0 || z < 0 || x >= WORLD_SIZE || z >= WORLD_SIZE;
function getBlock(x, y, z) {
  if (y < 0) return B.BEDROCK;
  if (y >= HEIGHT || outsideWorld(x, z)) return B.AIR;
  const cx = x >> 4, cz = z >> 4;
  let c = lastChunk;
  if (cx !== lastCx || cz !== lastCz || !c) { c = chunks.get(ci(cx, cz)); lastCx = cx; lastCz = cz; lastChunk = c; }
  if (!c) return B.AIR;
  return c[(x & 15) + (z & 15) * 16 + y * 256];
}
function setBlockLocal(x, y, z, id) {
  if (y < 0 || y >= HEIGHT || outsideWorld(x, z)) return;
  const cx = x >> 4, cz = z >> 4;
  const c = chunks.get(ci(cx, cz));
  if (!c) return;
  const i = (x & 15) + (z & 15) * 16 + y * 256;
  if (c[i] === id) return;
  c[i] = id;
  dirty.add(ci(cx, cz));
  const lx = x & 15, lz = z & 15;
  for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]]) {
    const nx = cx + dx, nz = cz + dz;
    if (!chunks.has(ci(nx, nz))) continue;
    if ((dx === -1 && lx !== 0) || (dx === 1 && lx !== 15) || (dz === -1 && lz !== 0) || (dz === 1 && lz !== 15)) continue;
    dirty.add(ci(nx, nz));
  }
}
const isOpaque = (id) => { const d = BLOCKS[id]; return d.solid && !d.transparent; };
const occludes = (id) => BLOCKS[id].solid && id !== B.GLASS;

const FACES = [
  { dir: [-1, 0, 0], shade: 0.8, tex: 2, c: [[0, 1, 0, 0, 1], [0, 0, 0, 0, 0], [0, 1, 1, 1, 1], [0, 0, 1, 1, 0]] },
  { dir: [1, 0, 0], shade: 0.8, tex: 2, c: [[1, 1, 1, 0, 1], [1, 0, 1, 0, 0], [1, 1, 0, 1, 1], [1, 0, 0, 1, 0]] },
  { dir: [0, -1, 0], shade: 0.5, tex: 1, c: [[1, 0, 1, 1, 0], [0, 0, 1, 0, 0], [1, 0, 0, 1, 1], [0, 0, 0, 0, 1]] },
  { dir: [0, 1, 0], shade: 1.0, tex: 0, c: [[0, 1, 1, 1, 1], [1, 1, 1, 0, 1], [0, 1, 0, 1, 0], [1, 1, 0, 0, 0]] },
  { dir: [0, 0, -1], shade: 0.65, tex: 2, c: [[1, 0, 0, 0, 0], [0, 0, 0, 1, 0], [1, 1, 0, 0, 1], [0, 1, 0, 1, 1]] },
  { dir: [0, 0, 1], shade: 0.65, tex: 2, c: [[0, 0, 1, 0, 0], [1, 0, 1, 1, 0], [0, 1, 1, 0, 1], [1, 1, 1, 1, 1]] },
];
const AO = [0.45, 0.62, 0.8, 1];
const EPS = 0.002;
function tileUV(tile, u, v) {
  const col = tile % COLS, row = Math.floor(tile / COLS);
  return [(col + (u ? 1 - EPS : EPS)) / COLS, 1 - (row + (v ? EPS : 1 - EPS)) / ROWS];
}

// коробка внутри блока (координаты 0..1)
// телевизор и компьютер: тонкий экран на подставке, повёрнутый от стены
// компьютер работает, только если системный блок стоит вплотную: сбоку, сзади, спереди, снизу или сверху
const hasUnit = (x, y, z) => [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0], [0, 1, 0]].some(([a, b, c]) => getBlock(x + a, y + b, z + c) === B.SYSTEM_UNIT);
function addDevice(T, x, y, z, id) {
  const [, dark, screen] = [0, BLOCKS[id].tex[0], BLOCKS[id].tex[2]];
  const wall = (dx, dz) => isOpaque(getBlock(x + dx, y, z + dz));
  // куда смотрит экран: 0 — на +z, 1 — на -z, 2 — на +x, 3 — на -x
  const side = wall(0, -1) ? 0 : wall(0, 1) ? 1 : wall(-1, 0) ? 2 : wall(1, 0) ? 3 : 0;
  const box = ([ax, ay, az], [bx, by, bz], tile) => { // координаты заданы для экрана, смотрящего на +z
    const turn = (u, w) => [[u, w], [1 - u, 1 - w], [w, 1 - u], [1 - w, u]][side];
    const p = turn(ax, az), q = turn(bx, bz);
    addBox(T, x, y, z, [Math.min(p[0], q[0]), ay, Math.min(p[1], q[1])], [Math.max(p[0], q[0]), by, Math.max(p[1], q[1])], tile);
  };
  if (id === B.SYSTEM_UNIT) {
    box([0.24, 0.04, 0.12], [0.76, 0.96, 0.84], BLOCKS[id].tex[2]); // корпус
    box([0.26, 0.06, 0.84], [0.74, 0.94, 0.86], 64);                // передняя панель с окном
    box([0.24, 0.96, 0.12], [0.76, 0.98, 0.84], BLOCKS[id].tex[0]); // решётка сверху
    for (const u of [0.26, 0.64]) box([u, 0, 0.16], [u + 0.1, 0.04, 0.8], dark); // ножки
  } else if (id === 38 && ![[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].some(([a, b, c]) => getBlock(x + a, y + b, z + c) === 38)) {
    // одиночный телевизор: плоский чёрный с круглой подставкой; стена телевизоров (кинотеатр) остаётся прежней
    box([0.3, 0, 0.34], [0.7, 0.04, 0.66], dark);
    box([0.36, 0, 0.3], [0.64, 0.04, 0.7], dark);
    box([0.45, 0.04, 0.45], [0.55, 0.18, 0.52], dark);
    box([0, 0.16, 0.44], [1, 0.84, 0.52], dark);
    box([0.035, 0.23, 0.52], [0.965, 0.805, 0.53], 67);
    box([0.9, 0.18, 0.52], [0.93, 0.2, 0.53], 59);                  // красный огонёк
  } else if (BLOCKS[id].name === 'Телевизор') {
    box([0.28, 0, 0.3], [0.72, 0.06, 0.65], dark);
    box([0.44, 0.06, 0.42], [0.56, 0.22, 0.52], dark);
    box([0, 0.2, 0.4], [1, 0.9, 0.52], dark);
    box([0.04, 0.24, 0.52], [0.96, 0.86, 0.535], screen);
  } else { // пузатый ретро-компьютер: монитор на системном блоке, клавиатура и мышь
    const body = 63, grey = 38;
    box([0.28, 0, 0.14], [0.72, 0.06, 0.52], body);                // подставка
    box([0.36, 0.06, 0.2], [0.64, 0.25, 0.46], grey);              // шейка
    box([0.26, 0.3, 0.04], [0.74, 0.76, 0.2], body);               // горб кинескопа
    box([0.12, 0.25, 0.2], [0.88, 0.88, 0.48], body);              // корпус монитора
    box([0.12, 0.25, 0.48], [0.88, 0.34, 0.54], body);             // рамка: низ, верх, бока
    box([0.12, 0.8, 0.48], [0.88, 0.88, 0.54], body);
    box([0.12, 0.34, 0.48], [0.2, 0.8, 0.54], body);
    box([0.8, 0.34, 0.48], [0.88, 0.8, 0.54], body);
    box([0.2, 0.34, 0.48], [0.8, 0.8, 0.495], hasUnit(x, y, z) ? screen : dark); // без системного блока экран тёмный             // экран в глубине
    box([0.08, 0, 0.68], [0.74, 0.06, 0.96], body);                // клавиатура
    for (let i = 0; i < 7; i++) for (let j = 0; j < 3; j++) box([0.11 + i * 0.087, 0.06, 0.71 + j * 0.08], [0.17 + i * 0.087, 0.085, 0.76 + j * 0.08], grey);
    box([0.8, 0, 0.74], [0.92, 0.07, 0.92], body);                 // мышь
    box([0.855, 0.07, 0.75], [0.865, 0.075, 0.81], dark);
  }
}
function addBox(T, x, y, z, a, b, tile) {
  for (const f of FACES) {
    const base = T.pos.length / 3;
    for (const [px, py, pz, u, v] of f.c) {
      T.pos.push(x + (px ? b[0] : a[0]), y + (py ? b[1] : a[1]), z + (pz ? b[2] : a[2]));
      T.uv.push(...tileUV(tile, u, v));
      T.col.push(f.shade, f.shade, f.shade);
    }
    T.idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  }
}
// дверь — тонкая створка: закрытая стоит посреди проёма, открытая повёрнута к стене
function addDoor(T, x, y, z, id) {
  const isDoor = (yy) => { const q = getBlock(x, yy, z); return q === B.DOOR || q === B.DOOR_OPEN; };
  const tile = BLOCKS[id].tex[isDoor(y - 1) ? 0 : 2];
  const wall = (dx, dz) => isOpaque(getBlock(x + dx, y, z + dz));
  const alongX = wall(-1, 0) || wall(1, 0) || !(wall(0, -1) || wall(0, 1));
  const turned = id === B.DOOR_OPEN;
  if (alongX !== turned) addBox(T, x, y, z, [0, 0, turned ? 0 : 0.42], [1, 1, turned ? 0.16 : 0.58], tile);
  else addBox(T, x, y, z, [turned ? 0 : 0.42, 0, 0], [turned ? 0.16 : 0.58, 1, 1], tile);
}
// пыль, кнопки и рычаги — маленькие детали на полу
function addPart(T, x, y, z, id) {
  const def = BLOCKS[id], tile = def.tex[0], base = BLOCKS[def.drop] ? def.drop : id;
  if (base === B.DUST) {
    const links = (dx, dz) => [-1, 0, 1].some((dy) => { const q = getBlock(x + dx, y + dy, z + dz); return q >= B.DUST && q <= 77; }) || getBlock(x + dx, y, z + dz) === B.SIGNAL || getBlock(x + dx, y, z + dz) === B.SIGNAL_ON;
    const h = 0.04;
    addBox(T, x, y, z, [0.34, 0, 0.34], [0.66, h, 0.66], tile);
    const any = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dz]) => links(dx, dz));
    for (const [dx, dz] of any) addBox(T, x, y, z, [dx > 0 ? 0.66 : dx < 0 ? 0 : 0.4, 0, dz > 0 ? 0.66 : dz < 0 ? 0 : 0.4], [dx > 0 ? 1 : dx < 0 ? 0.34 : 0.6, h, dz > 0 ? 1 : dz < 0 ? 0.34 : 0.6], tile);
  } else if (base === B.BUTTON) {
    addBox(T, x, y, z, [0.25, 0, 0.25], [0.75, 0.06, 0.75], tile);
    addBox(T, x, y, z, [0.36, 0.06, 0.36], [0.64, id === B.BUTTON_ON ? 0.09 : 0.19, 0.64], id === B.BUTTON_ON ? 71 : 9);
  } else { // рычаг: основание и ручка ступеньками, наклон показывает положение
    addBox(T, x, y, z, [0.28, 0, 0.34], [0.72, 0.14, 0.66], tile);
    const on = id === B.LEVER_ON;
    for (let i = 0; i < 4; i++) { const u = 0.47 + (on ? 1 : -1) * i * 0.075; addBox(T, x, y, z, [u - 0.035, 0.12 + i * 0.12, 0.45], [u + 0.065, 0.26 + i * 0.12, 0.55], 6); }
    const k = 0.47 + (on ? 1 : -1) * 0.27;
    addBox(T, x, y, z, [k - 0.07, 0.56, 0.42], [k + 0.1, 0.7, 0.58], on ? 71 : 70);
  }
}
// наблюдатель: объектив спереди, выход искры сзади
function addObserver(T, x, y, z, id) {
  const { dir, on } = BLOCKS[id].observer, [fx, fz] = BED_DIRS[dir];
  for (const f of FACES) {
    const [dx, dy, dz] = f.dir, tile = dy ? 74 : dx === fx && dz === fz ? 76 : dx === -fx && dz === -fz ? (on ? 83 : 77) : 75;
    const base = T.pos.length / 3;
    for (const [px, py, pz, u, v] of f.c) { T.pos.push(x + px, y + py, z + pz); T.uv.push(...tileUV(tile, u, v)); T.col.push(f.shade, f.shade, f.shade); }
    T.idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  }
}
function addBed(T, x, y, z, id) {
  const bed = BLOCKS[id].bed || { part: 1, dir: 0 };
  const [dx, dz] = BED_DIRS[bed.dir];
  // u — вдоль кровати от ног к голове, s — поперёк
  const box = (u0, u1, s0, s1, y0, y1, tile) => {
    const pt = (u, s) => dz ? [s, dz > 0 ? u : 1 - u] : [dx > 0 ? u : 1 - u, s];
    const p = pt(u0, s0), q = pt(u1, s1);
    addBox(T, x, y, z, [Math.min(p[0], q[0]), y0, Math.min(p[1], q[1])], [Math.max(p[0], q[0]), y1, Math.max(p[1], q[1])], tile);
  };
  const head = bed.part === 1, end = head ? [0.88, 1] : [0, 0.12];
  for (const s of [0.02, 0.84]) box(end[0], end[1], s, s + 0.14, 0, 0.2, 6);        // ножки
  box(0, 1, 0.04, 0.96, 0.18, 0.32, 9);                                               // рама
  box(head ? 0 : 0.1, head ? 0.9 : 1, 0.07, 0.93, 0.32, 0.52, 57);                    // одеяло
  if (head) box(0.52, 0.86, 0.14, 0.86, 0.52, 0.62, 58);                              // подушка
  box(end[0], end[1], 0, 1, 0.2, head ? 0.92 : 0.62, 9);                              // спинка
}

function buildChunk(cx, cz) {
  seams.delete(ci(cx, cz));
  const S = { pos: [], uv: [], col: [], idx: [] }, W = { pos: [], uv: [], col: [], idx: [] };
  const c = chunks.get(ci(cx, cz));
  if (!c) return;
  const ox = cx * CHUNK, oz = cz * CHUNK;
  for (let y = 0; y < HEIGHT; y++) for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
    const id = c[lx + lz * 16 + y * 256];
    if (id === B.AIR) continue;
    const def = BLOCKS[id];
    const x = ox + lx, z = oz + lz;
    if (isBed(id)) { addBed(S, x, y, z, id); continue; }
    if (def.observer) { addObserver(S, x, y, z, id); continue; }
    if (def.flat != null) { addPart(S, x, y, z, id); continue; }
    if (id === B.DOOR || id === B.DOOR_OPEN) { addDoor(S, x, y, z, id); continue; }
    if (BLOCKS[id].name === 'Телевизор' || BLOCKS[id].name === 'Компьютер' || id === B.SYSTEM_UNIT) { addDevice(S, x, y, z, id); continue; }
    if (id === B.TABLE) { // столешница на четырёх ножках
      const tile = BLOCKS[id].tex[0];
      addBox(S, x, y, z, [0, 0.66, 0], [1, 0.8, 1], tile);
      for (const u of [0.07, 0.79]) for (const v of [0.07, 0.79]) addBox(S, x, y, z, [u, 0, v], [u + 0.14, 0.66, v + 0.14], tile);
      continue;
    }
    if (BLOCKS[id].toy && getBlock(x, y + 1, z) === B.AIR) // шипы видны, только если сверху пусто
      for (const u of [0.14, 0.58]) for (const v of [0.14, 0.58]) addBox(S, x, y, z, [u, 1, v], [u + 0.28, 1.14, v + 0.28], BLOCKS[id].tex[0]);
    const water = id === B.WATER || id === B.LAVA || id === B.PORTAL || id === B.END_PORTAL;
    const waterTop = (id === B.WATER && getBlock(x, y + 1, z) !== B.WATER) || (id === B.LAVA && getBlock(x, y + 1, z) !== B.LAVA);
    for (const f of FACES) {
      const [dx, dy, dz] = f.dir;
      const n = getBlock(x + dx, y + dy, z + dz);
      if (water) { if (n !== B.AIR && !(BLOCKS[n].transparent && n !== B.WATER)) { if (!(dy === 1 && waterTop && n === B.AIR)) continue; } }
      else if (isOpaque(n)) continue;
      else if (n === id && !def.cutout) continue;
      else if (n === id && id === B.GLASS) continue;
      const T = water ? W : S;
      const tile = def.tex[f.tex];
      const base = T.pos.length / 3;
      const aos = [];
      for (const [px, py, pz, u, v] of f.c) {
        let yy = py;
        if (waterTop && py === 1) yy = 0.875;
        T.pos.push(x + px, y + yy, z + pz);
        T.uv.push(...tileUV(tile, u, v));
        let ao = 3;
        if (!water) {
          // соседние блоки для AO
          const p = [px * 2 - 1, py * 2 - 1, pz * 2 - 1];
          const ax = [0, 1, 2].filter((a) => f.dir[a] === 0);
          const s1 = [dx, dy, dz], s2 = [dx, dy, dz];
          s1[ax[0]] = p[ax[0]]; s2[ax[1]] = p[ax[1]];
          const a = occludes(getBlock(x + s1[0], y + s1[1], z + s1[2])) ? 1 : 0;
          const b = occludes(getBlock(x + s2[0], y + s2[1], z + s2[2])) ? 1 : 0;
          const cc = occludes(getBlock(x + dx + (ax.includes(0) ? p[0] : 0), y + dy + (ax.includes(1) ? p[1] : 0), z + dz + (ax.includes(2) ? p[2] : 0))) ? 1 : 0;
          ao = a && b ? 0 : 3 - (a + b + cc);
        }
        aos.push(ao);
        const l = f.shade * AO[ao] * (def.emit ? 1.55 : 1);
        T.col.push(l, l, l);
      }
      if (aos[0] + aos[3] > aos[1] + aos[2]) T.idx.push(base, base + 1, base + 3, base, base + 3, base + 2);
      else T.idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
    }
  }
  const mk = (T, mat) => {
    if (!T.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(T.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(T.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(T.col, 3));
    g.setIndex(T.idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.matrixAutoUpdate = false;
    return m;
  };
  const k = ci(cx, cz);
  if (meshes.has(k)) for (const m of meshes.get(k)) if (m) { scene.remove(m); m.geometry.dispose(); }
  const ms = [mk(S, matSolid), mk(W, matWater)];
  if (ms[1]) ms[1].renderOrder = 1;
  for (const m of ms) if (m) scene.add(m);
  meshes.set(k, ms);
}

// Геометрия одного блока (для руки)
function blockGeometry(id) {
  const def = BLOCKS[id];
  const pos = [], uv = [], col = [], idx = [];
  for (const f of FACES) {
    const base = pos.length / 3;
    for (const [px, py, pz, u, v] of f.c) { pos.push(px - 0.5, py - 0.5, pz - 0.5); uv.push(...tileUV(def.tex[f.tex], u, v)); col.push(f.shade, f.shade, f.shade); }
    idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

// ======================= Игрок и физика =======================
const P = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), yaw: 0, pitch: 0, onGround: false, flying: false, sprint: false, sneak: false, inWater: false };
let PW = 0.3, PH = 1.8, mySize = 1;
const canFly = () => !!(me && me.flight) || (ride?.kind === 4 && !ride.passenger);
const creative = () => !!(me && me.creative);

function solidAt(x, y, z) {
  if (outsideWorld(x, z)) return y >= 0 && y < HEIGHT + 20; // невидимые стены мира
  return BLOCKS[getBlock(x, y, z)].solid;
}
function collides(px, py, pz) {
  const x0 = Math.floor(px - PW), x1 = Math.floor(px + PW), y0 = Math.floor(py), y1 = Math.floor(py + PH - 0.001), z0 = Math.floor(pz - PW), z1 = Math.floor(pz + PW);
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) if (solidAt(x, y, z)) {
    const h = outsideWorld(x, z) ? 0 : BLOCKS[getBlock(x, y, z)].height;
    if (!h || py < y + h - 0.0001) return true;
  }
  return false;
}
function setSizes(list) {
  for (const [id, size] of list) {
    if (id !== myId) { remotes.get(id)?.av.group.scale.setScalar(size); continue; }
    if (size === mySize) continue;
    mySize = size; PW = 0.3 * size; PH = 1.8 * size;
    for (let i = 0; i < 4 && collides(P.pos.x, P.pos.y, P.pos.z); i++) P.pos.y = Math.floor(P.pos.y) + 1; // чтобы не застрять
  }
}
function groundBelow(px, py, pz) { return collides(px, py - 0.05, pz); }

function moveAxis(axis, d) {
  const p = P.pos;
  p[axis] += d;
  if (!collides(p.x, p.y, p.z)) return false;
  if (axis === 'y') {
    if (d < 0) { const low = Math.floor(p.y) + 0.56; p.y = !collides(p.x, low, p.z) ? low : Math.floor(p.y) + 1; } else p.y = Math.floor(p.y + PH) - PH - 0.001;
  } else {
    if (d > 0) p[axis] = Math.floor(p[axis] + PW) - PW - 0.001; else p[axis] = Math.floor(p[axis] - PW) + 1 + PW + 0.001;
  }
  if (collides(p.x, p.y, p.z)) p[axis] -= d; // на всякий случай
  return true;
}

let lastSpace = 0, lastW = 0;
function physics(dt) {
  let fwd = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0) + joy.y;
  let strafe = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + joy.x;
  if (ride?.passenger) { // пассажира везёт машина
    P.pos.x += (ride.x - P.pos.x) * 0.25; P.pos.z += (ride.z - P.pos.z) * 0.25; P.pos.y = ride.y + 0.5; P.vel.x = P.vel.y = P.vel.z = 0; return;
  }
  if (ride) { // за рулём: вперёд/назад и поворот
    fwd = pedal.gas || fwd; P.yaw -= (pedal.turn || strafe) * dt * 2.2; strafe = 0;
  }
  if (seat) { // сидим, пока не пошли и не прыгнули
    if (Math.abs(fwd) < 0.3 && Math.abs(strafe) < 0.3 && !keys.Space && !touchState.up) { P.vel.x = P.vel.y = P.vel.z = 0; return; }
    P.pos.y = seat.y + 1.05; seat = null;
  }
  if (!P.flying && !canFly()) P.flying = false;
  if (P.flying && !canFly()) P.flying = false;
  P.sneak = !!(keys.ShiftLeft || keys.ShiftRight || touchState.down);
  if (fwd <= 0) P.sprint = false;
  if (keys.ControlLeft && fwd > 0) P.sprint = true;
  if (!creative() && (me?.food ?? 20) <= 6) P.sprint = false; // голодный не бегает
  const fluidSamples = [0.2, 0.9, 1.6].map((y) => getBlock(Math.floor(P.pos.x), Math.floor(P.pos.y + y), Math.floor(P.pos.z)));
  P.inWater = fluidSamples.includes(B.WATER) || fluidSamples.includes(B.LAVA);
  let speed = (P.flying ? (P.sprint ? 21 : 10.9) : P.sneak ? 1.3 : P.sprint ? 5.6 : 4.317) + armorSpeedBonus(bag);
  if (ride && !ride.passenger) speed *= ride.kind === 3 ? (P.inWater ? 2.6 : 0.5) : [2.8, 3.6, 3.2, 1, P.flying ? 1.1 : 0.4][ride.kind];
  else if (P.inWater && !P.flying) speed *= 0.55;
  if (Date.now() < fastUntil) speed *= 1.5; // зелье скорости
  const sin = Math.sin(P.yaw), cos = Math.cos(P.yaw);
  let mx = -sin * fwd + cos * strafe, mz = -cos * fwd - sin * strafe;
  const ml = Math.hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
  const tx = mx * speed, tz = mz * speed;
  const accel = P.flying ? 8 : P.onGround ? 18 : P.inWater ? 6 : 4;
  P.vel.x += (tx - P.vel.x) * Math.min(1, accel * dt);
  P.vel.z += (tz - P.vel.z) * Math.min(1, accel * dt);
  const jump = keys.Space || touchState.jump;
  if (ride?.kind === 4 && !ride.passenger && jump) P.flying = true;
  if (P.flying) {
    const ty = (jump ? 8 : 0) - (P.sneak ? 8 : 0);
    P.vel.y += (ty - P.vel.y) * Math.min(1, 10 * dt);
  } else if (P.inWater && ride?.kind === 3) { // лодка держится на воде
    const above = getBlock(Math.floor(P.pos.x), Math.floor(P.pos.y + 0.6), Math.floor(P.pos.z)) === B.WATER;
    P.vel.y = above ? 3 : 0;
  } else if (P.inWater) {
    P.vel.y *= 1 - Math.min(1, 2 * dt);
    if (P.sneak) P.vel.y -= 10 * dt;
    else if (jump) P.vel.y = Math.min(6, P.vel.y + 18 * dt);
    else P.vel.y = Math.min(1.8, P.vel.y + 10 * dt);
  } else {
    P.vel.y -= 32 * dt;
    if (P.vel.y < -60) P.vel.y = -60;
    if (jump && P.onGround) { P.vel.y = 8.9; P.onGround = false; }
  }
  const steps = Math.ceil(Math.max(Math.abs(P.vel.x), Math.abs(P.vel.y), Math.abs(P.vel.z)) * dt / 0.3) || 1;
  const sdt = dt / steps;
  for (let i = 0; i < steps; i++) {
    const wasGround = P.onGround;
    for (const ax of ['x', 'z']) {
      const before = P.pos[ax];
      if (moveAxis(ax, P.vel[ax] * sdt)) {
        P.vel[ax] = 0;
        // выбраться из воды на берег: упёрлись в стенку и жмём вверх или идём вперёд
        if (P.inWater && !P.flying && !P.sneak && (jump || fwd > 0)) P.vel.y = Math.max(P.vel.y, 9.5);
      }
      // присед не даёт упасть с края
      if (P.sneak && wasGround && !P.flying && !groundBelow(P.pos.x, P.pos.y, P.pos.z)) { P.pos[ax] = before; P.vel[ax] = 0; }
    }
    const vy = P.vel.y * sdt;
    P.onGround = false;
    if (moveAxis('y', vy)) {
      if (vy < 0) { P.onGround = true; if (P.flying) P.flying = false; }
      P.vel.y = 0;
    }
  }
  if (!P.onGround && P.vel.y === 0 && groundBelow(P.pos.x, P.pos.y, P.pos.z) && !P.flying) P.onGround = true;
  if (P.pos.y < -30) respawn();
}
function respawn() { if (spawn) { P.pos.set(spawn.x, spawn.y + 0.5, spawn.z); P.vel.set(0, 0, 0); } }
let spawn = null;

// ======================= Raycast =======================
function raycast(maxDist) {
  let o = camera.position;
  const d = new THREE.Vector3(0, 0, -1);
  if (view === 2) { o = eyePos; d.applyEuler(new THREE.Euler(P.pitch, P.yaw, 0, 'YXZ')); }
  else if (view === 1) maxDist += camBack;
  // на телефоне целимся туда, где палец
  if (view === 2) { /* спереди целимся взглядом персонажа */ }
  else if (finger) { camera.updateMatrixWorld(); d.set(finger.x / innerWidth * 2 - 1, 1 - finger.y / innerHeight * 2, 0.5).unproject(camera).sub(o).normalize(); }
  else d.applyQuaternion(camera.quaternion);
  let x = Math.floor(o.x), y = Math.floor(o.y), z = Math.floor(o.z);
  const sx = Math.sign(d.x), sy = Math.sign(d.y), sz = Math.sign(d.z);
  const tdx = Math.abs(1 / d.x), tdy = Math.abs(1 / d.y), tdz = Math.abs(1 / d.z);
  let tmx = sx > 0 ? (x + 1 - o.x) * tdx : (o.x - x) * tdx;
  let tmy = sy > 0 ? (y + 1 - o.y) * tdy : (o.y - y) * tdy;
  let tmz = sz > 0 ? (z + 1 - o.z) * tdz : (o.z - z) * tdz;
  let n = [0, 0, 0], t = 0;
  while (t <= maxDist) {
    const id = getBlock(x, y, z);
    if (id !== B.AIR && id !== B.WATER && id !== B.LAVA && y >= 0) return { x, y, z, n, id };
    if (tmx < tmy && tmx < tmz) { x += sx; t = tmx; tmx += tdx; n = [-sx, 0, 0]; }
    else if (tmy < tmz) { y += sy; t = tmy; tmy += tdy; n = [0, -sy, 0]; }
    else { z += sz; t = tmz; tmz += tdz; n = [0, 0, -sz]; }
  }
  return null;
}

const outline = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.004, 1.004, 1.004)), new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.6 }));
outline.visible = false; scene.add(outline);
const crackTex = crackTextures().map((c) => { const t = new THREE.CanvasTexture(c); t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; return t; });
const crackMesh = new THREE.Mesh(new THREE.BoxGeometry(1.006, 1.006, 1.006), new THREE.MeshBasicMaterial({ map: crackTex[0], transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }));
crackMesh.visible = false; scene.add(crackMesh);
const shotEffects = [];
function market(title, rows, sell) {
  if (uiOpen) closeUI();
  uiOpen = 'shop';
  if (document.pointerLockElement) document.exitPointerLock();
  const box = document.createElement('div');
  box.id = 'market';
  box.style.cssText = 'position:fixed;inset:6% 10%;z-index:100;overflow:auto;background:#222e;color:#fff;border:3px solid #888;padding:12px;font-size:16px';
  const add = (parent, tag, text, onclick) => {
    const e = document.createElement(tag); e.textContent = text || ''; if (onclick) e.onclick = onclick;
    if (tag === 'button') e.style.cssText = 'padding:8px 14px;margin:4px;font-size:16px';
    parent.appendChild(e); return e;
  };
  add(box, 'button', '✖ Закрыть', () => closeUI());
  add(box, 'h3', title);
  if (sell) {
    const price = add(box, 'input');
    price.type = 'number'; price.min = 1; price.placeholder = 'Цена'; price.style.cssText = 'width:100px;padding:8px';
    add(box, 'button', 'Выставить предмет из руки', () => send({ t: 'chat', text: `/ayk sell ${price.value}` }));
  }
  if (!rows.length) add(box, 'p', 'Пока пусто');
  for (const [label, action, cmd] of rows) {
    const row = add(box, 'div');
    row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;border-top:1px solid #555';
    add(row, 'span', label);
    add(row, 'button', action, () => send({ t: 'chat', text: cmd }));
  }
  document.body.appendChild(box);
}
function device(kind) {
  market(kind, []);
  const box = $('market');
  box.lastChild.remove();
  box.onkeydown = (e) => e.stopPropagation();
  const screen = document.createElement('div');
  const btn = (parent, text, fn) => {
    const b = document.createElement('button'); b.textContent = text; b.onclick = fn;
    b.style.cssText = 'padding:10px;margin:4px;font-size:16px'; parent.appendChild(b); return b;
  };
  const field = (tag, hint) => {
    const i = document.createElement(tag); i.placeholder = hint;
    i.style.cssText = 'display:block;width:95%;padding:8px;margin:6px 0'; screen.appendChild(i); return i;
  };
  const open = (url) => window.open(url, '_blank', 'noopener');
  const apps = {
    '▶️ Видео': () => {
      const link = field('input', 'Ссылка на YouTube, VK Видео или Rutube');
      const view = document.createElement('div');
      btn(screen, 'Смотреть', () => {
        const url = link.value.trim();
        if (/^https:\/\/\S+\.(mp4|webm|ogv)(\?\S*)?$/i.test(url)) { // прямой файл из интернета
          view.textContent = '';
          const v = document.createElement('video');
          v.src = url; v.controls = true; v.autoplay = true; v.playsInline = true; v.style.width = '100%';
          v.onerror = () => { view.textContent = 'Это видео не открывается'; };
          view.appendChild(v); return;
        }
        const id = videoCode(url);
        view.textContent = id ? '' : 'Не похоже на ссылку на видео';
        if (!id) return;
        const f = document.createElement('iframe');
        f.src = videoSrc(id);
        f.allow = 'autoplay; encrypted-media; fullscreen';
        f.referrerPolicy = 'strict-origin-when-cross-origin';
        f.style.cssText = 'width:100%;aspect-ratio:16/9;border:0';
        view.appendChild(f);
      });
      const q = field('input', 'Что найти в Google');
      btn(screen, '🔍 Искать видео в Google', () => { if (q.value.trim()) open('https://www.google.com/search?tbm=vid&q=' + encodeURIComponent(q.value.trim())); });
      btn(screen, 'YouTube', () => open('https://m.youtube.com'));
      btn(screen, 'VK Видео', () => open('https://vkvideo.ru'));
      btn(screen, 'Rutube', () => open('https://rutube.ru'));
      screen.appendChild(view);
    },
    '🧮 Калькулятор': () => {
      const i = field('input', 'Например 12*5+3'), out = document.createElement('h3');
      btn(screen, '=', () => {
        const v = i.value.replace(/,/g, '.');
        try { out.textContent = /^[\d+\-*/(). ]+$/.test(v) ? String(Function(`return (${v})`)()) : 'Только числа и + - * /'; } catch { out.textContent = 'Ошибка'; }
      });
      screen.appendChild(out);
    },
    '📝 Заметки': () => {
      const i = field('textarea', 'Ваши заметки'); i.rows = 6;
      i.value = localStorage.getItem('bc_notes') || '';
      i.oninput = () => localStorage.setItem('bc_notes', i.value);
    },
    '💬 Чаты': () => chats(screen, field, btn),
    '🛒 Магазин': () => send({ t: 'chat', text: '/buy' }),
    '⚖️ Аукцион': () => send({ t: 'chat', text: '/ayk' }),
    '🎵 TikTok': () => open('https://www.tiktok.com'),
    '👥 VK': () => open('https://vk.com'),
  };
  // корпус устройства, строка состояния, значки и кнопка «домой»
  const phone = kind.includes('Телефон') || kind.includes('Galaxy') || kind.includes('iPhone');
  const body = { 'Samsung Galaxy 11': '#484c50', 'iPhone 18': '#801830', 'Компьютер': '#999', 'Телевизор': '#111' }[kind] || '#222';
  box.firstChild.remove();
  box.style.cssText = `position:fixed;z-index:100;left:50%;top:2%;bottom:2%;transform:translateX(-50%);width:${phone ? 'min(92vw,380px)' : 'min(96vw,720px)'};display:flex;flex-direction:column;border:10px solid ${body};border-radius:${kind === 'Компьютер' || kind === 'Телевизор' ? 8 : 32}px;background:linear-gradient(160deg,#24305e,#5b2a6e);color:#fff;overflow:hidden`;
  const bar = document.createElement('div');
  bar.style.cssText = 'display:flex;justify-content:space-between;padding:6px 16px;font-size:14px;background:#0006';
  bar.append(new Date().toTimeString().slice(0, 5), kind, '📶 🔋');
  const grid = document.createElement('div');
  grid.style.cssText = `display:grid;grid-template-columns:repeat(${phone ? 4 : 6},1fr);gap:10px;padding:12px;overflow:auto`;
  screen.style.cssText = 'flex:1;overflow:auto;padding:10px;display:none';
  const show = (app) => { grid.style.display = app ? 'none' : 'grid'; screen.style.display = app ? '' : 'none'; screen.textContent = ''; };
  const pinKey = 'bc_pin_' + kind;
  apps['🔒 Пароль'] = () => {
    const i = field('input', 'Новый пароль: 4 цифры'); i.type = 'password'; i.inputMode = 'numeric'; i.maxLength = 4;
    btn(screen, 'Сохранить', () => {
      if (!/^\d{4}$/.test(i.value)) return toast('Нужно 4 цифры');
      localStorage.setItem(pinKey, i.value); i.value = ''; toast('Пароль установлен');
    });
    btn(screen, 'Убрать пароль', () => { localStorage.removeItem(pinKey); toast('Пароль убран'); });
  };
  for (const [name, run] of Object.entries(apps)) {
    const [icon, ...label] = name.split(' ');
    const b = btn(grid, '', () => { show(true); run(); });
    b.style.cssText = 'background:none;border:0;color:#fff;font-size:12px;padding:0';
    const i = document.createElement('div'); i.textContent = icon;
    i.style.cssText = 'font-size:28px;background:#fff3;border-radius:14px;padding:8px 0;margin-bottom:4px';
    b.append(i, label.join(' '));
  }
  const nav = document.createElement('div');
  nav.style.cssText = 'display:flex;justify-content:center;gap:40px;background:#0006;margin-top:auto';
  btn(nav, '⌂ Домой', () => show(false));
  btn(nav, '✖ Выключить', () => closeUI());
  box.append(bar, grid, screen, nav);
  // включение: логотип, потом экран блокировки, если задан пароль
  const boot = document.createElement('div');
  boot.style.cssText = 'position:absolute;inset:0;background:#000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;z-index:2';
  const logo = document.createElement('div'); logo.textContent = '⬛ БлокOS'; logo.style.cssText = 'font-size:32px';
  boot.appendChild(logo); box.appendChild(boot);
  logo.animate([{ opacity: 0, transform: 'scale(0.4)' }, { opacity: 1, transform: 'scale(1.15)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 1200, easing: 'ease-out' });
  setTimeout(() => {
    const pin = localStorage.getItem(pinKey);
    if (!pin) return boot.remove();
    logo.textContent = '🔒 Введите пароль';
    const i = document.createElement('input'); i.type = 'password'; i.inputMode = 'numeric'; i.maxLength = 4;
    i.style.cssText = 'width:140px;padding:10px;font-size:24px;text-align:center';
    i.oninput = () => {
      if (i.value.length < 4) return;
      if (i.value === pin) boot.remove(); else { i.value = ''; toast('Неверный пароль'); }
    };
    boot.appendChild(i);
    btn(boot, '✖ Выключить', () => closeUI());
  }, 1300);
}
const tvs = new Map();
function drawScreen(m) {
  let s = tvs.get(m.id);
  if (!s) {
    const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 200;
    const tex = new THREE.CanvasTexture(canvas);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(8, 5), new THREE.MeshBasicMaterial({ map: tex, fog: false }));
    mesh.position.set(...m.pos); mesh.rotation.y = m.rot; scene.add(mesh);
    tvs.set(m.id, s = { canvas, tex, mesh });
  }
  clearTimeout(s.timer); // экран исчезает, если сервер перестал о нём сообщать
  setVideo(s, m.video, m.vt);
  s.mesh.scale.set((m.w || 8) / 8, (m.h || 5) / 5, 1);
  s.timer = setTimeout(() => { setVideo(s, ''); scene.remove(s.mesh); s.tex.dispose(); tvs.delete(m.id); }, 3000);
  const g = s.canvas.getContext('2d');
  g.fillStyle = '#05101f'; g.fillRect(0, 0, 320, 200);
  g.fillStyle = '#fff'; g.font = '24px monospace'; g.textAlign = 'center';
  g.fillText(`${m.score[0]} : ${m.score[1]}`, 160, 28);
  if (m.game === 'race') {
    g.fillRect(159, 40, 3, 160);
    for (let i = 0; i < 2; i++) {
      g.fillStyle = i ? '#35c759' : '#ffcc00'; g.fillRect(i * 160 + m.p[i] * 160 - 14, 160, 28, 36);
      if (m.obs[i][1] >= 0) { g.fillStyle = '#ff3b30'; g.fillRect(i * 160 + m.obs[i][0] * 160 - 14, m.obs[i][1] * 190, 28, 24); }
    }
    g.fillStyle = '#fff';
  } else {
    g.fillRect(8, m.p[0] * 200 - 24, 8, 48); g.fillRect(304, m.p[1] * 200 - 24, 8, 48);
    g.fillRect(m.ball[0] * 320 - 5, m.ball[1] * 200 - 5, 10, 10);
  }
  if (!m.active) g.fillText('Нажмите, чтобы играть', 160, 170);
  s.tex.needsUpdate = true;
}
function gamepad(m) {
  $('gamepad')?.remove();
  const box = document.createElement('div');
  box.id = 'gamepad';
  box.style.cssText = 'position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:90;display:flex;gap:12px;touch-action:none';
  for (const ev of ['touchstart', 'touchmove', 'mousedown']) box.addEventListener(ev, (e) => e.stopPropagation());
  const pad = (v) => send({ t: 'chat', text: `/pad ${m.id} ${v}` });
  for (const [label, v] of [['🏓', 'pong'], ['🏎️', 'race'], ['▲◀', -1], ['▼▶', 1], ['✖', 'leave']]) {
    const b = document.createElement('button'); b.textContent = label;
    b.style.cssText = 'font-size:30px;padding:14px 22px;user-select:none';
    if (v === 'leave') b.onclick = () => { pad(v); box.remove(); };
    else if (typeof v === 'string') b.onclick = () => pad(v);
    else {
      b.onpointerdown = (e) => { e.stopPropagation(); pad(v); };
      b.onpointerup = b.onpointercancel = b.onpointerleave = () => pad(0);
    }
    box.appendChild(b);
  }
  document.body.appendChild(box);
  toast(m.side ? 'Вы играете справа' : 'Вы играете слева');
}
// код ролика: y: YouTube, r: Rutube, v: VK
function videoCode(link) {
  let m;
  if ((m = link.match(/rutube\.ru\/(?:video\/(?:private\/)?|shorts\/|play\/embed\/)([0-9a-f]{32})/))) return 'r:' + m[1];
  if ((m = link.match(/(?:vk\.com|vk\.ru|vkvideo\.ru).*?(?:video|clip)(-?\d+_\d+)/))) return 'v:' + m[1];
  if ((m = link.match(/(?:youtu\.be\/|youtube\.com\/.*?(?:v=|shorts\/|live\/))([\w-]{11})/))) return 'y:' + m[1];
  return '';
}
function videoSrc(code, t = 0) {
  const id = code.slice(2);
  if (code[0] === 'r') return `https://rutube.ru/play/embed/${id}/?t=${t}&autoplay=1`;
  if (code[0] === 'v') { const [oid, vid] = id.split('_'); return `https://vk.com/video_ext.php?oid=${oid}&id=${vid}&autoplay=1&t=${t}s`; }
  return `https://www.youtube.com/embed/${id}?autoplay=1&playsinline=1&start=${t}`;
}
function setVideo(s, id = '', t = 0) {
  if ((s.video || '') === id) return;
  s.video = id; s.frame?.remove(); s.frame = null;
  if (!id) return;
  const f = document.createElement('iframe');
  f.src = videoSrc(id, t);
  f.allow = 'autoplay; encrypted-media; fullscreen';
  f.referrerPolicy = 'strict-origin-when-cross-origin';
  f.style.cssText = 'position:fixed;left:0;top:0;width:640px;height:400px;border:0;z-index:1;display:none;transform-origin:0 0';
  document.body.appendChild(f); s.frame = f;
}
// ролик рисуется поверх того места, где экран виден в кадре
const corner = new THREE.Vector3();
function placeVideos() {
  for (const s of tvs.values()) {
    if (!s.frame) continue;
    // углы экрана по порядку: левый верх, правый верх, правый низ, левый низ
    const pts = [[-4, 2.5], [4, 2.5], [4, -2.5], [-4, -2.5]].map(([x, y]) => s.mesh.localToWorld(corner.set(x, y, 0)).project(camera).clone());
    const a = s.mesh.rotation.y, m = s.mesh.position;
    const front = (camera.position.x - m.x) * Math.sin(a) + (camera.position.z - m.z) * Math.cos(a) > 0;
    const show = front && camera.position.distanceTo(m) < 20 && pts.every((p) => p.z < 1);
    s.frame.style.display = show ? '' : 'none';
    if (show) s.frame.style.transform = stick(pts.map((p) => [(p.x + 1) / 2 * innerWidth, (1 - p.y) / 2 * innerHeight]), 640, 400);
  }
}
// перспективное преобразование: ролик лежит на плоскости экрана и не поворачивается к игроку
function stick([[x0, y0], [x1, y1], [x2, y2], [x3, y3]], w, h) {
  const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / den, k = (dx1 * sy - sx * dy1) / den;
  return `matrix3d(${(x1 - x0 + g * x1) / w},${(y1 - y0 + g * y1) / w},0,${g / w},${(x3 - x0 + k * x3) / h},${(y3 - y0 + k * y3) / h},0,${k / h},0,0,1,0,${x0},${y0},0,1)`;
}
function remote() {
  market('Пульт', []);
  const box = $('market');
  box.lastChild.textContent = 'Ссылка на YouTube, VK Видео или Rutube:';
  box.onkeydown = (e) => e.stopPropagation();
  const link = document.createElement('input');
  link.style.cssText = 'display:block;width:95%;padding:8px;margin:6px 0'; box.appendChild(link);
  const cmd = (text) => { send({ t: 'chat', text }); closeUI(); };
  for (const [label, fn] of [
    ['▶️ Включить на экране', () => cmd(`/pad yt ${videoCode(link.value) || 'x'}`)],
    ['⏹ Выключить', () => cmd('/pad yt stop')],
    ['🎮 Игры', () => cmd('/play game')],
  ]) {
    const b = document.createElement('button'); b.textContent = label; b.onclick = fn;
    b.style.cssText = 'padding:10px;margin:4px;font-size:16px'; box.appendChild(b);
  }
}
let driving = false;
function storage(m) {
  const own = m.kind === 'inv';
  market(own ? 'Инвентарь' : m.kind === 'pack' ? 'Рюкзак' : 'Сундук', []);
  const box = $('market');
  box.lastChild.remove();
  const cmd = (text) => send({ t: 'chat', text: `/box ${m.kind} ${text}` });
  const btn = (parent, text, fn) => {
    const b = document.createElement('button'); b.textContent = text; b.onclick = fn;
    b.style.cssText = 'padding:8px 12px;margin:3px;font-size:15px'; parent.appendChild(b);
  };
  if (!own) btn(box, '⬇️ Положить предмет из руки', () => cmd('put'));
  for (const r of m.rows) {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;border-top:1px solid #555';
    row.append(`${itemName(r.id)} ×${r.n}`);
    const side = document.createElement('span'); row.appendChild(side);
    if (!own) btn(side, 'Забрать', () => cmd(`take ${r.i}`));
    else {
      if (r.n > 1) btn(side, '✂️ Разделить', () => cmd(`split ${r.i}`));
      btn(side, '🗑 Выбросить', () => { if (confirm(`Выбросить ${itemName(r.id)} ×${r.n}?`)) cmd(`drop ${r.i}`); });
    }
    box.appendChild(row);
  }
}
// скачанная игра запускается в окне поверх мира
function runGame(url) {
  if (url.startsWith(location.origin)) return toast('Эту ссылку открыть нельзя');
  const box = $('market');
  if (!box) return;
  box.textContent = '';
  box.style.cssText = 'position:fixed;inset:0;z-index:100;background:#000';
  box.animate([{ transform: 'scale(0.2)' }, { transform: 'scale(1)' }], { duration: 350, easing: 'ease-out' });
  const close = document.createElement('button');
  close.textContent = '✖ Выйти из игры'; close.style.cssText = 'padding:8px 14px;font-size:16px';
  close.onclick = () => closeUI();
  const f = document.createElement('iframe');
  f.src = url;
  f.sandbox = 'allow-scripts allow-same-origin allow-pointer-lock allow-forms';
  f.allow = 'autoplay; fullscreen; gamepad';
  f.style.cssText = 'display:block;width:100%;height:calc(100% - 44px);border:0;background:#fff';
  box.append(close, f);
}
const skins = new Map();
function applySkin(id, ownAv, ownSkin) {
  const r = ownAv ? { av: ownAv } : remotes.get(id), v = ownAv ? ownSkin : skins.get(id);
  if (!r || !v) return;
  if (!ownAv && isBlocked(r.nick) && v !== 'c:3b7dd8,333a66') return;
  const av = r.av;
  const worn = av.armor || [];
  if (v.startsWith('c:')) {
    const [shirt, pants] = v.slice(2).split(',').map((h) => parseInt(h, 16));
    av.shirtColor = shirt; av.pantsColor = pants;
    uniform(av, []);
    for (const [m, c] of [[av.body, shirt], [av.legL, pants], [av.legR, pants]]) m.material.color?.setHex(c);
    applyAvatarArmor(av, worn);
    return;
  }
  const img = new Image();
  img.onload = () => {
    const now = av.armor || [];
    uniform(av, []);
    const part = (mesh, u, v0, w, h, d) => {
      const face = (x, y, fw, fh) => {
        const c = document.createElement('canvas'); c.width = fw; c.height = fh;
        c.getContext('2d').drawImage(img, x, y, fw, fh, 0, 0, fw, fh);
        const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace;
        return new THREE.MeshLambertMaterial({ map: t });
      };
      mesh.material = [face(u, v0 + d, d, h), face(u + d + w, v0 + d, d, h), face(u + d, v0, w, d), face(u + d + w, v0, w, d), face(u + 2 * d + w, v0 + d, w, h), face(u + d, v0 + d, w, h)];
    };
    part(av.head, 0, 0, 8, 8, 8); part(av.body, 16, 16, 8, 12, 4);
    for (const m of [av.armL, av.armR]) part(m, 40, 16, 4, 12, 4);
    for (const m of [av.legL, av.legR]) part(m, 0, 16, 4, 12, 4);
    uniform(av, now);
  };
  img.src = v;
}
function sendSkin() { send({ t: 'skin', skin: localStorage.getItem('bc_skin') || '' }); }
function skinSetup() {
  if (!$('skinBtn')) {
    const b = document.createElement('button');
    b.id = 'skinBtn'; b.textContent = '👕';
    b.style.cssText = 'position:fixed;top:8px;left:55%;z-index:50;font-size:22px;padding:8px 12px';
    b.onclick = skinMenu; document.body.appendChild(b);
    const p = document.createElement('button');
    p.id = 'playersBtn'; p.textContent = '🛡';
    p.style.cssText = 'position:fixed;top:8px;left:calc(55% + 124px);z-index:50;font-size:22px;padding:8px 12px';
    p.onclick = playersMenu; document.body.appendChild(p);
  }
  sendSkin();
  if (!localStorage.getItem('bc_skin')) skinMenu();
}
function skinMenu() {
  market('Выберите скин', []);
  const box = $('market');
  box.lastChild.textContent = 'Готовые или свой PNG 64×64 из приложения для скинов. Сменить можно кнопкой 👕.';
  const choose = (v) => { localStorage.setItem('bc_skin', v); sendSkin(); closeUI(); toast('Скин выбран, его видят другие игроки'); };
  for (const [name, v] of [['Стив-строитель', 'c:2aa198,2b3a8c'], ['Военный', 'c:4b5320,3b3a22'], ['Ниндзя', 'c:222222,111111'], ['Красный', 'c:c62828,333333'], ['Розовый', 'c:ec6fa9,7a3b8f'], ['Золотой', 'c:e0b020,8a6510']]) {
    const b = document.createElement('button'); b.textContent = name; b.onclick = () => choose(v);
    b.style.cssText = 'padding:10px 14px;margin:4px;font-size:16px'; box.appendChild(b);
  }
  const file = document.createElement('input');
  file.type = 'file'; file.accept = 'image/png'; file.style.cssText = 'display:block;margin:10px 0';
  file.onchange = () => {
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(img.src);
      if (img.width !== 64 || (img.height !== 64 && img.height !== 32)) return toast('Нужна картинка скина 64×64');
      const c = document.createElement('canvas'); c.width = c.height = 64;
      c.getContext('2d').drawImage(img, 0, 0);
      choose(c.toDataURL('image/png'));
    };
    img.src = URL.createObjectURL(file.files[0]);
  };
  box.appendChild(file);
}
const zombieMeshes = new Map();
// модели из коробок: [ширина, высота, длина, цвет, x, y, z]; лицом в сторону -z
const pair = (w, h, d, color, x, y, z) => [[w, h, d, color, -x, y, z], [w, h, d, color, x, y, z]];
const legs = (color, x, z, h = 0.35, w = 0.16) => [...pair(w, h, w, color, x, h / 2, -z), ...pair(w, h, w, color, x, h / 2, z)];
const MONSTER_PARTS = [
  // зомби
  [[0.5, 0.5, 0.5, 0x4f8a3c, 0, 1.75, 0], [0.5, 0.75, 0.25, 0x2e7d8c, 0, 1.12, 0], ...pair(0.22, 0.22, 0.7, 0x4f8a3c, 0.36, 1.35, -0.3), ...pair(0.24, 0.75, 0.25, 0x2b2f6b, 0.13, 0.37, 0), ...pair(0.09, 0.07, 0.02, 0x111111, 0.12, 1.8, -0.26)],
  // сугробник: три снежных кома с ледяными рожками
  [[0.9, 0.7, 0.8, 0xeef6ff, 0, 0.35, 0], [0.65, 0.55, 0.6, 0xdcecfb, 0, 0.97, 0], [0.5, 0.45, 0.5, 0xeef6ff, 0, 1.47, 0], ...pair(0.1, 0.32, 0.1, 0x7fd0ff, 0.18, 1.83, 0), ...pair(0.1, 0.08, 0.02, 0x14306a, 0.11, 1.52, -0.26), [0.26, 0.05, 0.02, 0x14306a, 0, 1.36, -0.26], ...pair(0.5, 0.12, 0.12, 0x8a6a4a, 0.55, 1.05, 0)],
  // многоног: плоское тело и восемь лапок
  [[0.8, 0.35, 0.9, 0x4a2a5e, 0, 0.45, 0.1], [0.45, 0.3, 0.35, 0x633a7c, 0, 0.45, -0.5], ...pair(0.1, 0.1, 0.02, 0xffe23a, 0.1, 0.52, -0.68), ...[-0.25, 0.03, 0.31, 0.59].flatMap((z) => [...pair(0.45, 0.07, 0.07, 0x2d183a, 0.6, 0.48, z), ...pair(0.07, 0.48, 0.07, 0x2d183a, 0.82, 0.24, z)])],
  // уголёк: парящий огонёк с искрами
  [[0.6, 0.6, 0.6, 0x3a2a26, 0, 1.15, 0], [0.4, 0.25, 0.4, 0xff7a1a, 0, 1.57, 0], [0.2, 0.25, 0.2, 0xffd23a, 0, 1.82, 0], ...pair(0.12, 0.12, 0.02, 0xffd23a, 0.14, 1.2, -0.31), [0.3, 0.06, 0.02, 0xff7a1a, 0, 0.98, -0.31], ...pair(0.14, 0.14, 0.14, 0xff9a2a, 0.52, 0.85, 0.1), [0.16, 0.16, 0.16, 0xff5a1a, 0, 0.6, 0.15]],
  // валун: каменный громила с мхом
  [[1.1, 0.9, 0.7, 0x7d7f86, 0, 1.15, 0], [0.55, 0.45, 0.5, 0x90929a, 0, 1.82, -0.1], ...pair(0.34, 1.1, 0.4, 0x6a6c74, 0.75, 0.9, 0), ...pair(0.4, 0.7, 0.45, 0x5c5e66, 0.28, 0.35, 0), ...pair(0.12, 0.08, 0.02, 0x66ffd0, 0.13, 1.86, -0.36), [0.6, 0.1, 0.6, 0x5a8a3a, -0.2, 1.65, 0.05]],
];
const ANIMAL_PARTS = [
  // свинья, корова, овца
  [[0.6, 0.5, 0.9, 0xf096a0, 0, 0.6, 0], [0.45, 0.45, 0.4, 0xf096a0, 0, 0.8, -0.6], [0.22, 0.16, 0.1, 0xd9707e, 0, 0.74, -0.84], ...legs(0xd9707e, 0.2, 0.3), ...pair(0.07, 0.07, 0.02, 0x111111, 0.13, 0.9, -0.81)],
  [[0.65, 0.6, 1, 0x6e4a30, 0, 0.75, 0], [0.45, 0.45, 0.4, 0x6e4a30, 0, 1.05, -0.65], [0.3, 0.2, 0.1, 0xe8c0a8, 0, 0.93, -0.89], ...pair(0.08, 0.18, 0.08, 0xe8e0d0, 0.2, 1.35, -0.65), [0.67, 0.3, 0.4, 0xf0ece4, 0, 0.85, 0.1], ...legs(0x4a3020, 0.22, 0.35, 0.45), ...pair(0.07, 0.07, 0.02, 0x111111, 0.13, 1.13, -0.86)],
  [[0.75, 0.65, 0.95, 0xe6e6e1, 0, 0.72, 0], [0.38, 0.4, 0.35, 0x8a7868, 0, 0.98, -0.6], [0.42, 0.14, 0.3, 0xe6e6e1, 0, 1.22, -0.55], ...legs(0x8a7868, 0.22, 0.3, 0.4), ...pair(0.07, 0.07, 0.02, 0x111111, 0.11, 1.03, -0.78)],
  // курица
  [[0.4, 0.38, 0.5, 0xf6f2e8, 0, 0.48, 0], [0.26, 0.32, 0.24, 0xf6f2e8, 0, 0.8, -0.25], [0.16, 0.08, 0.14, 0xf2a018, 0, 0.78, -0.43], [0.06, 0.12, 0.14, 0xd83028, 0, 1.01, -0.25], ...pair(0.06, 0.3, 0.06, 0xf2a018, 0.1, 0.15, 0), ...pair(0.06, 0.24, 0.36, 0xddd6c6, 0.23, 0.5, 0.02), ...pair(0.05, 0.05, 0.02, 0x111111, 0.08, 0.86, -0.38)],
  // пингвин
  [[0.5, 0.75, 0.4, 0x1c2230, 0, 0.5, 0], [0.34, 0.6, 0.03, 0xf4f4f0, 0, 0.45, -0.21], [0.38, 0.32, 0.36, 0x1c2230, 0, 1.03, 0], [0.16, 0.08, 0.16, 0xf29a18, 0, 0.98, -0.25], ...pair(0.08, 0.45, 0.22, 0x1c2230, 0.3, 0.55, 0), ...pair(0.18, 0.07, 0.3, 0xf29a18, 0.13, 0.05, -0.08), ...pair(0.08, 0.08, 0.02, 0xffffff, 0.09, 1.09, -0.19)],
  // олень
  [[0.55, 0.55, 1, 0xa0683a, 0, 0.98, 0], [0.24, 0.5, 0.26, 0xa0683a, 0, 1.4, -0.48], [0.32, 0.3, 0.45, 0xb57a48, 0, 1.72, -0.62], [0.12, 0.12, 0.08, 0x2a1c14, 0, 1.67, -0.88], ...pair(0.07, 0.45, 0.07, 0xe8d8b0, 0.14, 2.07, -0.55), ...pair(0.28, 0.07, 0.07, 0xe8d8b0, 0.27, 2.12, -0.55), ...legs(0x74492a, 0.2, 0.36, 0.72, 0.13), [0.16, 0.2, 0.12, 0xf0e8d8, 0, 1.1, 0.55], ...pair(0.06, 0.06, 0.02, 0x111111, 0.09, 1.78, -0.86)],
  // заяц
  [[0.34, 0.32, 0.46, 0xd8d2c8, 0, 0.3, 0], [0.28, 0.26, 0.26, 0xe4ded4, 0, 0.55, -0.26], ...pair(0.08, 0.34, 0.06, 0xe4ded4, 0.08, 0.84, -0.22), ...pair(0.04, 0.24, 0.02, 0xf0a8b0, 0.08, 0.84, -0.26), [0.16, 0.16, 0.12, 0xffffff, 0, 0.38, 0.28], ...legs(0xc4bcb0, 0.11, 0.15, 0.16, 0.1), ...pair(0.05, 0.05, 0.02, 0x222222, 0.08, 0.59, -0.4)],
  // лиса
  [[0.36, 0.34, 0.75, 0xe2722a, 0, 0.5, 0], [0.36, 0.3, 0.3, 0xe2722a, 0, 0.7, -0.48], [0.16, 0.12, 0.18, 0xf4f0e8, 0, 0.63, -0.7], ...pair(0.1, 0.16, 0.08, 0x3a2418, 0.12, 0.93, -0.45), [0.22, 0.22, 0.5, 0xe2722a, 0, 0.56, 0.6], [0.23, 0.23, 0.18, 0xffffff, 0, 0.56, 0.92], ...legs(0x3a2418, 0.12, 0.27, 0.34, 0.1), ...pair(0.06, 0.06, 0.02, 0x111111, 0.09, 0.75, -0.64)],
];
MONSTER_PARTS.push(
  // привидение: белая накидка с рваным краем
  [[0.6, 0.9, 0.5, 0xd8e4f4, 0, 1.15, 0], [0.48, 0.3, 0.42, 0xe8f0fc, 0, 1.73, 0], ...[-0.22, 0, 0.22].map((x) => [0.14, 0.28, 0.5, 0xd8e4f4, x, 0.56, 0]), ...pair(0.12, 0.18, 0.02, 0x202a50, 0.14, 1.65, -0.22), [0.16, 0.2, 0.02, 0x202a50, 0, 1.38, -0.26]],
  // колючка: живой кактус с цветком
  [[0.5, 1.3, 0.5, 0x3f9a4a, 0, 0.9, 0], ...pair(0.3, 0.18, 0.18, 0x3f9a4a, 0.38, 0.9, 0), ...pair(0.18, 0.45, 0.18, 0x3f9a4a, 0.5, 1.12, 0), ...pair(0.2, 0.25, 0.3, 0x2f7a3a, 0.14, 0.12, 0), [0.24, 0.14, 0.24, 0xf06aa8, 0, 1.62, 0], ...pair(0.09, 0.1, 0.02, 0x111111, 0.12, 1.3, -0.26), [0.22, 0.06, 0.02, 0x111111, 0, 1.08, -0.26], ...[0.5, 0.85, 1.45].flatMap((y) => pair(0.05, 0.05, 0.08, 0xf4f0d0, 0.18, y, -0.28))],
);
ANIMAL_PARTS.push(
  // медведь
  [[0.9, 0.75, 1.25, 0x6b4226, 0, 0.8, 0], [0.55, 0.5, 0.45, 0x6b4226, 0, 1.12, -0.8], [0.28, 0.2, 0.18, 0xc49a6c, 0, 1.02, -1.1], [0.12, 0.08, 0.04, 0x111111, 0, 1.1, -1.2], ...pair(0.16, 0.16, 0.1, 0x4a2c18, 0.2, 1.43, -0.75), ...legs(0x4a2c18, 0.3, 0.42, 0.45, 0.25), ...pair(0.07, 0.07, 0.02, 0x111111, 0.14, 1.22, -1.03)],
  // черепаха
  [[0.7, 0.28, 0.8, 0x3d7a34, 0, 0.35, 0], [0.5, 0.16, 0.58, 0x5aa048, 0, 0.56, 0], [0.24, 0.2, 0.28, 0x9ac46a, 0, 0.36, -0.52], ...legs(0x9ac46a, 0.34, 0.3, 0.22, 0.18), ...pair(0.05, 0.05, 0.02, 0x111111, 0.07, 0.42, -0.67)],
  // белка
  [[0.22, 0.24, 0.36, 0xc4622a, 0, 0.26, 0], [0.22, 0.2, 0.2, 0xd07034, 0, 0.46, -0.22], ...pair(0.05, 0.12, 0.05, 0x8a3c14, 0.07, 0.62, -0.2), [0.18, 0.5, 0.18, 0xe8863e, 0, 0.55, 0.28], [0.2, 0.18, 0.26, 0xe8863e, 0, 0.84, 0.2], ...legs(0x8a3c14, 0.08, 0.12, 0.14, 0.07), ...pair(0.04, 0.05, 0.02, 0x111111, 0.06, 0.49, -0.33)],
);
const partGeo = new THREE.BoxGeometry(1, 1, 1), partMats = new Map();
function boxModel(parts) {
  const g = new THREE.Group();
  for (const [w, h, d, color, x, y, z] of parts) {
    if (!partMats.has(color)) partMats.set(color, new THREE.MeshLambertMaterial({ color }));
    const part = new THREE.Mesh(partGeo, partMats.get(color)); part.scale.set(w, h, d); part.position.set(x, y, z); g.add(part);
  }
  return g;
}
function drawZombies(list) {
  const alive = new Set();
  for (const [id, x, y, z, ry, size = 1, kind = 0] of list) {
    alive.add(id);
    let g = zombieMeshes.get(id);
    if (!g) { g = boxModel(MONSTER_PARTS[kind]); scene.add(g); zombieMeshes.set(id, g); }
    g.position.set(x, y + (kind === 3 || kind === 5 ? Math.sin(Date.now() / 220 + id) * 0.12 : 0), z); g.rotation.y = ry; g.scale.setScalar(size); g.visible = currentDim === 'overworld';
  }
  for (const [id, g] of zombieMeshes) if (!alive.has(id) || currentDim !== 'overworld') { scene.remove(g); zombieMeshes.delete(id); }
}
// Звёздный дракон: бирюзовое тело, золотые крылья и гребень
let dragonMesh = null, dragonState = null;
// кристаллы: золотые звёзды-самоцветы на столбах и лучи лечения к дракону
const crystals = [];
function drawCrystals(d) {
  const mask = d ? d[6] : 0;
  if (d && !crystals.length) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2, c = WORLD_SIZE / 2;
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.OctahedronGeometry(0.75), new THREE.MeshBasicMaterial({ color: 0xffd34a })));
      g.add(new THREE.Mesh(new THREE.OctahedronGeometry(1), new THREE.MeshBasicMaterial({ color: 0x7ff3ff, wireframe: true })));
      g.position.set(Math.round(c + Math.cos(a) * 22) + 0.5, 48 + (i % 3) * 3 + 1.8, Math.round(c + Math.sin(a) * 22) + 0.5);
      const beam = new THREE.Line(new THREE.BufferGeometry().setFromPoints([g.position, g.position]), new THREE.LineBasicMaterial({ color: 0x7ff3ff, transparent: true, opacity: 0.6 }));
      beam.frustumCulled = false;
      scene.add(g, beam); crystals.push({ g, beam });
    }
  }
  crystals.forEach((k, i) => {
    k.g.visible = !!(mask & (1 << i));
    k.beam.visible = k.g.visible && d[4] < d[5]; // луч виден, пока дракон лечится
    if (k.beam.visible) k.beam.geometry.setFromPoints([k.g.position, new THREE.Vector3(d[0], d[1], d[2])]);
  });
}
// клик или тап по кристаллу
function hitCrystal() {
  const dir = new THREE.Vector3(0, 0, -1).applyEuler(camera.rotation);
  const eye = new THREE.Vector3(P.pos.x, P.pos.y + 1.6, P.pos.z);
  const i = crystals.findIndex((k) => {
    if (!k.g.visible) return false;
    const to = k.g.position.clone().sub(eye), u = to.dot(dir);
    return u > 0 && u < 7 && to.addScaledVector(dir, -u).length() < 1.2;
  });
  if (i < 0) return false;
  send({ t: 'crystal', i }); swing = 1;
  return true;
}
function drawDragon(d) {
  dragonState = d;
  drawCrystals(d);
  if (!d) { if (dragonMesh) scene.remove(dragonMesh); dragonMesh = null; const bar = $('dragonBar'); if (bar) bar.remove(); return; }
  if (!dragonMesh) {
    const body = 0x1f8f9a, deep = 0x146570, gold = 0xf2c14e;
    dragonMesh = boxModel([[1.6, 1.3, 3, body, 0, 0, 0], [1.2, 0.5, 2.6, gold, 0, -0.75, 0], [0.7, 0.7, 1.2, body, 0, 0.5, -1.9], [1.1, 0.9, 1.1, body, 0, 0.95, -2.8], [0.8, 0.45, 0.7, deep, 0, 0.75, -3.6],
      ...pair(0.18, 0.7, 0.18, gold, 0.35, 1.7, -2.5), ...pair(0.22, 0.22, 0.06, 0xffffff, 0.33, 1.15, -3.38), ...pair(0.1, 0.12, 0.04, 0x14306a, 0.33, 1.15, -3.43),
      [0.8, 0.7, 1.2, body, 0, 0, 2], [0.5, 0.45, 1.2, deep, 0, 0.05, 3.1], [0.25, 0.9, 0.5, gold, 0, 0.1, 3.9], ...[-1, 0, 1, 2].map((z) => [0.18, 0.4, 0.4, gold, 0, 0.85, z]), ...legs(deep, 0.65, 0.9, 0.6, 0.4).map(([w, h, dd, c, x, y, z]) => [w, h, dd, c, x, y - 1.2, z])]);
    dragonMesh.userData.wings = [-1, 1].map((side) => {
      const wing = new THREE.Group(); wing.position.set(side * 0.8, 0.4, -0.2);
      wing.add(boxModel([[2.6, 0.18, 0.3, deep, side * 1.3, 0, -0.9], [2.4, 0.08, 1.7, gold, side * 1.2, -0.02, 0.1], [1.8, 0.08, 1.2, 0xffdf8a, side * 3.3, -0.02, -0.25], [1.8, 0.14, 0.22, deep, side * 3.3, 0, -0.9]]));
      dragonMesh.add(wing); return [wing, side];
    });
    dragonMesh.position.set(d[0], d[1], d[2]); scene.add(dragonMesh);
  }
  let bar = $('dragonBar');
  if (!bar) { bar = document.createElement('div'); bar.id = 'dragonBar'; bar.style.cssText = 'position:fixed;top:64px;left:50%;transform:translateX(-50%);width:min(50vw,300px);text-align:center;color:#fff;font-size:13px;pointer-events:none;z-index:20;text-shadow:0 1px 3px #000'; document.body.appendChild(bar); }
  bar.innerHTML = `🐉 Звёздный дракон<div style="height:8px;background:#222;border:1px solid #000"><div style="height:100%;width:${d[4] / d[5] * 100}%;background:#f2c14e"></div></div>`;
}
function updateDragon(dt) {
  if (!dragonMesh) return;
  if (currentDim !== 'end') return drawDragon(null);
  const [x, y, z, ry] = dragonState, k = Math.min(1, dt * 6);
  dragonMesh.position.lerp(new THREE.Vector3(x, y, z), k);
  dragonMesh.rotation.y += Math.atan2(Math.sin(ry - dragonMesh.rotation.y), Math.cos(ry - dragonMesh.rotation.y)) * k;
  for (const k of crystals) k.g.rotation.y += dt * 1.5;
  for (const [wing, side] of dragonMesh.userData.wings) wing.rotation.z = side * Math.sin(performance.now() / 180) * 0.5;
}
let coordsEl = null;
function showCoords() {
  if (!coordsEl) {
    coordsEl = document.createElement('div');
    coordsEl.style.cssText = 'position:fixed;left:8px;top:76px;z-index:20;background:#0008;color:#fff;padding:4px 8px;font:14px monospace;pointer-events:none';
    document.body.appendChild(coordsEl);
  }
  const text = `X ${Math.floor(P.pos.x)}  Y ${Math.floor(P.pos.y)}  Z ${Math.floor(P.pos.z)}`;
  if (coordsEl.textContent !== text) coordsEl.textContent = text;
}
function orbitalMenu() {
  market('Орбитальный удар', []);
  const box = $('market');
  box.lastChild.textContent = 'Координаты цели (удар через 5 секунд):';
  box.onkeydown = (e) => e.stopPropagation();
  const [x, z] = ['X', 'Z'].map((n) => {
    const i = document.createElement('input'); i.type = 'number'; i.placeholder = n; i.style.cssText = 'width:90px;padding:8px;margin:4px'; box.appendChild(i); return i;
  });
  const b = document.createElement('button'); b.textContent = '☄️ Ударить'; b.style.cssText = 'padding:10px 16px;font-size:16px';
  b.onclick = () => { send({ t: 'chat', text: `/orbital ${x.value} ${z.value}` }); closeUI(); };
  box.appendChild(b);
}
// БлокМаркет: свои мини-игры, которые «скачиваются» на устройство
const MINI = { snake: '🐍 Змейка', tap: '🪙 Кликер', xo: '❌ Крестики-нолики', obby: '🏃 Паркур: 20 уровней', dig: '⛏️ Стройка 2D' };
function blokMarket(screen, key, btn) {
  const wrap = document.createElement('div'); screen.appendChild(wrap);
  const have = () => (localStorage.getItem(key) || '').split(',').filter((g) => MINI[g]);
  const list = () => {
    wrap.textContent = '';
    const h = document.createElement('h3'); h.textContent = 'БлокМаркет'; wrap.appendChild(h);
    for (const [id, name] of Object.entries(MINI)) {
      const row = document.createElement('div'); row.append(name + ' '); wrap.appendChild(row);
      if (have().includes(id)) {
        btn(row, '▶️ Играть', () => play(id));
        btn(row, '🗑 Удалить', () => { localStorage.setItem(key, have().filter((g) => g !== id).join()); list(); });
      } else btn(row, '⬇️ Скачать', () => {
        const bar = document.createElement('progress'); bar.max = 20; bar.value = 0; row.lastChild.replaceWith(bar);
        const t = setInterval(() => {
          if (++bar.value < 20) return;
          clearInterval(t); localStorage.setItem(key, [...have(), id].join()); if (wrap.isConnected) list();
        }, 80);
      });
    }
  };
  const play = (id) => {
    wrap.textContent = '';
    btn(wrap, '← В магазин', list);
    const info = document.createElement('h3'); wrap.appendChild(info);
    if (id === 'obby') obbyGame(wrap, info, btn);
    else if (id === 'dig') digGame(wrap, info, btn, key);
    else if (id === 'tap') {
      let n = 0;
      const b = btn(wrap, '🪙', () => { info.textContent = `Очки: ${++n}`; });
      b.style.cssText = 'font-size:80px;padding:20px 40px'; info.textContent = 'Нажимайте на монету';
    } else if (id === 'xo') {
      const cells = Array(9).fill(''), lines = ['012', '345', '678', '036', '147', '258', '048', '246'];
      const win = (p) => lines.some((l) => [...l].every((i) => cells[i] === p));
      let over = false;
      const grid = document.createElement('div'); grid.style.cssText = 'display:grid;grid-template-columns:repeat(3,70px);gap:4px'; wrap.appendChild(grid);
      const els = cells.map((_, i) => {
        const b = btn(grid, '·', () => {
          if (over || cells[i]) return;
          cells[i] = 'X';
          if (!win('X')) {
            const free = cells.map((c, j) => (c ? -1 : j)).filter((j) => j >= 0);
            if (free.length) cells[free[Math.floor(Math.random() * free.length)]] = 'O';
          }
          els.forEach((e, j) => (e.textContent = cells[j] || '·'));
          over = win('X') || win('O') || cells.every(Boolean);
          if (over) info.textContent = win('X') ? 'Вы победили!' : win('O') ? 'Победил компьютер' : 'Ничья';
        });
        b.style.cssText = 'height:70px;font-size:30px';
        return b;
      });
    } else {
      const c = document.createElement('canvas'); c.width = c.height = 240; c.style.cssText = 'display:block;background:#111;max-width:100%'; wrap.appendChild(c);
      const g = c.getContext('2d');
      let body = [[6, 6]], dir = [1, 0], next = dir, food = [2, 2];
      const pad = document.createElement('div'); wrap.appendChild(pad);
      for (const [t, d] of [['◀', [-1, 0]], ['▲', [0, -1]], ['▼', [0, 1]], ['▶', [1, 0]]]) btn(pad, t, () => { if (d[0] !== -dir[0] || d[1] !== -dir[1]) next = d; }).style.fontSize = '24px';
      const timer = setInterval(() => {
        if (!c.isConnected) return clearInterval(timer);
        dir = next;
        const head = [body[0][0] + dir[0], body[0][1] + dir[1]];
        if (head.some((v) => v < 0 || v > 11) || body.some((p) => p[0] === head[0] && p[1] === head[1])) { clearInterval(timer); info.textContent = `Игра окончена. Счёт: ${body.length - 1}`; return; }
        body.unshift(head);
        if (head[0] === food[0] && head[1] === food[1]) food = [Math.floor(Math.random() * 12), Math.floor(Math.random() * 12)]; else body.pop();
        g.clearRect(0, 0, 240, 240);
        g.fillStyle = '#e33'; g.fillRect(food[0] * 20, food[1] * 20, 18, 18);
        g.fillStyle = '#4c4'; for (const [x, y] of body) g.fillRect(x * 20, y * 20, 18, 18);
        info.textContent = `Счёт: ${body.length - 1}`;
      }, 260);
    }
  };
  list();
}
function gameCanvas(wrap, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.style.cssText = 'display:block;width:100%;max-width:480px;touch-action:none;background:#8cc8ff';
  wrap.appendChild(c); return c;
}
function obbyGame(wrap, info, btn) {
  const c = gameCanvas(wrap, 320, 180), g = c.getContext('2d'), keys = {};
  const bar = document.createElement('div'); wrap.appendChild(bar);
  for (const [t, k] of [['◀', 'l'], ['▶', 'r'], ['⤒ Прыжок', 'j']]) {
    const b = btn(bar, t, null); b.style.cssText += ';font-size:22px;touch-action:none;user-select:none';
    b.onpointerdown = () => { keys[k] = true; };
    b.onpointerup = b.onpointerleave = b.onpointercancel = () => { keys[k] = false; };
  }
  let level = 1, x, y, vy, ground, plats;
  const spawn = () => { x = 10; y = 100; vy = 0; ground = false; };
  const build = () => { // каждый уровень всегда одинаковый, дальше — уже и выше
    plats = [[0, 140, 40]];
    let px = 40, py = 140;
    for (let i = 0; i < 5 + level; i++) {
      px += 24 + ((level * 7 + i * 13) % 18); py = Math.max(80, Math.min(150, py + ((i * 29 + level * 11) % 41) - 20));
      const w = Math.max(18, 40 - level); plats.push([px, py, w]); px += w;
    }
    spawn();
  };
  build();
  const timer = setInterval(() => {
    if (!c.isConnected) return clearInterval(timer);
    x += ((keys.r ? 1 : 0) - (keys.l ? 1 : 0)) * 2.6;
    if (keys.j && ground) vy = -7;
    const feet = y + 14; vy += 0.45; y += vy; ground = false;
    for (const [px, py, w] of plats) if (vy >= 0 && x + 10 > px && x < px + w && feet <= py + 1 && y + 14 >= py) { y = py - 14; vy = 0; ground = true; }
    if (y > 200) spawn();
    const [fx, fy, fw] = plats[plats.length - 1];
    if (ground && x + 10 > fx && x < fx + fw && y + 14 === fy) { if (level === 20) { info.textContent = 'Все 20 уровней пройдены!'; clearInterval(timer); return; } level++; build(); return; }
    const cam = Math.max(0, x - 120);
    g.clearRect(0, 0, 320, 180);
    g.fillStyle = '#5a8f3c'; for (const [px, py, w] of plats) g.fillRect(px - cam, py, w, 8);
    g.fillStyle = '#ffd400'; g.fillRect(fx + fw / 2 - cam, fy - 22, 14, 10); g.fillRect(fx + fw / 2 - cam, fy - 22, 2, 22);
    g.fillStyle = '#c33'; g.fillRect(x - cam, y, 10, 14);
    info.textContent = `Уровень ${level} из 20`;
  }, 25);
}
function digGame(wrap, info, btn, key) {
  const W0 = 16, H0 = 12, store = key + '_world';
  const colors = ['#8cc8ff', '#5cab3a', '#8a5a32', '#888888', '#a87c46', '#3fd9d9'], names = ['', 'Трава', 'Земля', 'Камень', 'Дерево', 'Алмаз'];
  let st;
  try { st = JSON.parse(localStorage.getItem(store)); } catch {}
  const fresh = () => ({ map: Array.from({ length: W0 * H0 }, (_, i) => { const y = Math.floor(i / W0); return y < 5 ? 0 : y === 5 ? 1 : y < 8 ? 2 : Math.random() < 0.06 ? 5 : 3; }), bag: [0, 0, 0, 0, 10, 0] });
  if (st?.map?.length !== W0 * H0) st = fresh();
  let pick = 0;
  const c = gameCanvas(wrap, W0 * 20, H0 * 20), g = c.getContext('2d');
  const bar = document.createElement('div'); wrap.appendChild(bar);
  const draw = () => {
    st.map.forEach((v, i) => { g.fillStyle = colors[v]; g.fillRect((i % W0) * 20, Math.floor(i / W0) * 20, 20, 20); if (v) { g.strokeStyle = '#0003'; g.strokeRect((i % W0) * 20, Math.floor(i / W0) * 20, 20, 20); } });
    info.textContent = pick ? `Ставим: ${names[pick]}` : 'Копаем: нажимайте на блоки';
    bar.textContent = '';
    btn(bar, '⛏️ Копать', () => { pick = 0; draw(); });
    for (let v = 1; v < 6; v++) if (st.bag[v]) btn(bar, `${names[v]} ${st.bag[v]}`, () => { pick = v; draw(); });
    btn(bar, '🔄 Новый мир', () => { st = fresh(); pick = 0; localStorage.removeItem(store); draw(); });
  };
  c.onpointerdown = (e) => {
    const box = c.getBoundingClientRect();
    const i = Math.floor((e.clientY - box.top) / box.height * H0) * W0 + Math.floor((e.clientX - box.left) / box.width * W0);
    if (!pick && st.map[i]) { st.bag[st.map[i]]++; st.map[i] = 0; }
    else if (pick && !st.map[i] && st.bag[pick]) { st.map[i] = pick; st.bag[pick]--; if (!st.bag[pick]) pick = 0; }
    localStorage.setItem(store, JSON.stringify(st)); draw();
  };
  draw();
}
// чаты с друзьями
const readChats = () => { try { return JSON.parse(localStorage.getItem('bc_chats')) || {}; } catch { return {}; } };
let chatDraw = null;
function gotDm(m) {
  if (isBlocked(m.from)) return;
  const mine = m.from === localStorage.getItem('bc_nick'), friend = (mine ? m.to : m.from).toLowerCase(), all = readChats();
  all[friend] = [...(all[friend] || []), `${m.from}: ${m.text}`].slice(-30);
  localStorage.setItem('bc_chats', JSON.stringify(all));
  if (!mine) toast(`Сообщение от ${m.from}`);
  chatDraw?.();
}
function chats(screen, field, btn) {
  const nick = field('input', 'Ник друга'), list = document.createElement('div'), view = document.createElement('div');
  let open = '';
  btn(screen, '➕ Добавить', () => {
    const n = nick.value.trim().toLowerCase();
    if (!n || /\s/.test(n)) return;
    const all = readChats(); all[n] ||= []; localStorage.setItem('bc_chats', JSON.stringify(all)); open = n; nick.value = ''; chatDraw();
  });
  screen.append(list, view);
  const text = field('input', 'Сообщение');
  btn(screen, 'Отправить', () => { if (!open) return toast('Выберите друга'); if (text.value.trim()) send({ t: 'chat', text: `/dm ${open} ${text.value.trim()}` }); text.value = ''; });
  chatDraw = () => {
    if (!list.isConnected) return;
    list.textContent = ''; view.textContent = '';
    for (const n of Object.keys(readChats())) btn(list, n === open ? `💬 ${n}` : n, () => { open = n; chatDraw(); });
    for (const line of readChats()[open] || []) { const p = document.createElement('div'); p.textContent = line; view.appendChild(p); }
  };
  chatDraw();
}
// Искорка: свой маленький робот-кристалл
let botIds = [];
const botMeshes = new Map(), botPos = new THREE.Vector3();
function makeBot() {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.OctahedronGeometry(0.22), new THREE.MeshBasicMaterial({ color: 0x38d6ff })));
  for (const x of [-0.07, 0.07]) { const eye = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.05), new THREE.MeshBasicMaterial({ color: 0x10204a })); eye.position.set(x, 0.02, 0.17); g.add(eye); }
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff66c4 })); tip.position.y = 0.32; g.add(tip);
  scene.add(g); return g;
}
function moveBots() {
  for (const id of botIds) {
    if (id === myId) botPos.set(0.9, -0.3, -1.8).applyAxisAngle(THREE.Object3D.DEFAULT_UP, P.yaw).add(camera.position);
    else { const other = remotes.get(id); if (!other) continue; other.av.head.getWorldPosition(botPos); botPos.x += 0.8; }
    let g = botMeshes.get(id);
    if (!g) { g = makeBot(); g.position.copy(botPos); botMeshes.set(id, g); }
    botPos.y += Math.sin(performance.now() / 300) * 0.08;
    g.position.lerp(botPos, 0.08); g.lookAt(camera.position);
  }
  for (const [id, g] of botMeshes) if (!botIds.includes(id) || (id !== myId && !remotes.has(id))) { scene.remove(g); botMeshes.delete(id); }
}
function settingsMenu(m) {
  market('Настройки', []);
  const box = $('market');
  box.lastChild.textContent = m.has ? `Искорка сейчас ${m.on ? 'включена' : 'выключена'}` : m.shared ? 'Вам дали доступ к чужой Искорке. Включает и выключает её хозяин.' : 'Искорки у вас пока нет';
  const add = (text, fn) => { const b = document.createElement('button'); b.textContent = text; b.onclick = fn; b.style.cssText = 'display:block;padding:10px 16px;margin:6px 0;font-size:16px'; box.appendChild(b); };
  if (m.has) add(m.on ? '⏹ Выключить помощника' : '▶️ Включить помощника', () => send({ t: 'chat', text: `/настройки bot ${m.on ? 'off' : 'on'}` }));
  if (m.has) {
    const name = document.createElement('input'); name.value = m.name; name.maxLength = 16; name.style.cssText = 'padding:8px;width:180px';
    name.onkeydown = (e) => e.stopPropagation(); box.appendChild(name);
    add('✏️ Переименовать помощника', () => send({ t: 'chat', text: `/настройки name ${name.value.trim()}` }));
  }
  if (m.has) add(m.pro ? '⭐ Отключить Pro+' : '⭐ Подписка Pro+: атакует зомби, 1000 🪙 за игровой день', () => send({ t: 'chat', text: `/настройки pro ${m.pro ? 'off' : 'on'}` }));
  add('👕 Сменить скин', skinMenu);
}
let fastUntil = 0;
const carMeshes = new Map();
let ride = null;
const pedal = { gas: 0, turn: 0 };
function carControls(show, near) {
  let box = $('carPad');
  if (!box) {
    box = document.createElement('div'); box.id = 'carPad';
    const make = (parent, text, css, down, up) => {
      const b = document.createElement('button'); b.textContent = text;
      b.style.cssText = 'position:fixed;width:84px;height:84px;font-size:36px;border-radius:14px;background:#0007;color:#fff;border:2px solid #fff8;z-index:30;touch-action:none;user-select:none;' + css;
      b.onpointerdown = (e) => { e.preventDefault(); e.stopPropagation(); down(); };
      if (up) b.onpointerup = b.onpointercancel = b.onpointerleave = up;
      b.ontouchstart = (e) => e.stopPropagation();
      parent.appendChild(b); return b;
    };
    const drive = document.createElement('div'); drive.id = 'carDrive'; box.appendChild(drive);
    make(drive, '⏫', 'left:40px;bottom:120px', () => { pedal.gas = 1; }, () => { pedal.gas = 0; });
    make(drive, '⏬', 'left:40px;bottom:24px', () => { pedal.gas = -1; }, () => { pedal.gas = 0; });
    make(drive, '⬅️', 'right:130px;bottom:40px', () => { pedal.turn = -1; }, () => { pedal.turn = 0; });
    make(drive, '➡️', 'right:30px;bottom:40px', () => { pedal.turn = 1; }, () => { pedal.turn = 0; });
    const up = make(drive, '🔼', 'right:30px;bottom:230px', () => { touchState.jump = true; }, () => { touchState.jump = false; });
    const down = make(drive, '🔽', 'right:130px;bottom:230px', () => { touchState.down = true; }, () => { touchState.down = false; });
    up.className = down.className = 'heli';
    make(box, '🔑', 'right:80px;bottom:140px', () => send({ t: 'chat', text: '/car exit' })).id = 'carExit';
    make(box, '🚗', 'left:50%;top:80px', () => send({ t: 'chat', text: '/car sit' })).id = 'carSit';
    document.body.appendChild(box);
  }
  const driver = show && !show.passenger;
  $('carDrive').style.display = driver ? '' : 'none';
  for (const b of document.querySelectorAll('#carPad .heli')) b.style.display = driver && show.kind === 4 ? '' : 'none';
  if (!show && ride?.kind === 4) touchState.jump = touchState.down = false;
  $('carExit').style.display = show ? '' : 'none';
  $('carSit').style.display = !show && near ? '' : 'none';
  // пока в машине, прячем обычный джойстик и кнопки
  for (const id of ['joy', 'touchBtns']) $(id).style.visibility = show ? 'hidden' : '';
  if (!driver) pedal.gas = pedal.turn = 0;
}
// модели транспорта из коробок: [ширина, высота, длина, цвет, x, y, z]; перед — в сторону -z
const wheel = (x, z, s = 0.8) => [0.35, s, s, 0x151515, x, s / 2, z];
const VEHICLES = [
  [[2.3, 0.6, 4, 0xd62828, 0, 0.75, 0], [2.05, 0.7, 2.1, 0x9ad4f5, 0, 1.4, 0.35], [2.1, 0.12, 2.15, 0xa81e1e, 0, 1.8, 0.35], wheel(-1.15, -1.3), wheel(1.15, -1.3), wheel(-1.15, 1.3), wheel(1.15, 1.3), [0.4, 0.2, 0.05, 0xfff2a8, -0.7, 0.8, -2.02], [0.4, 0.2, 0.05, 0xfff2a8, 0.7, 0.8, -2.02]],
  [wheel(0, -0.9, 0.9), wheel(0, 0.9, 0.9), [0.45, 0.4, 1.5, 0x1f6fd0, 0, 0.75, 0], [0.4, 0.18, 0.8, 0x202020, 0, 1.03, 0.35], [0.14, 0.7, 0.14, 0x999999, 0, 1.05, -0.75], [0.9, 0.1, 0.1, 0x333333, 0, 1.42, -0.7], [0.25, 0.2, 0.1, 0xfff2a8, 0, 1.15, -0.9], [0.15, 0.15, 0.7, 0x888888, 0.3, 0.5, 0.8]],
  [[1.1, 0.5, 2.2, 0xf08a24, 0, 0.65, 0], [0.9, 0.35, 0.8, 0xc96a10, 0, 1.05, -0.55], [0.8, 0.45, 0.08, 0x9ad4f5, 0, 1.45, -0.6], [0.6, 0.18, 1, 0x202020, 0, 0.99, 0.5], [0.8, 0.35, 1.6, 0x151515, 0, 0.2, 0.5], [0.18, 0.12, 1.3, 0x777777, -0.6, 0.08, -0.9], [0.18, 0.12, 1.3, 0x777777, 0.6, 0.08, -0.9]],
  [[1.6, 0.25, 3, 0x8a5a2b, 0, 0.3, 0], [0.2, 0.55, 3, 0xa66f38, -0.9, 0.6, 0], [0.2, 0.55, 3, 0xa66f38, 0.9, 0.6, 0], [2, 0.55, 0.2, 0xa66f38, 0, 0.6, 1.55], [1.3, 0.55, 0.4, 0xa66f38, 0, 0.6, -1.65], [0.6, 0.55, 0.4, 0xa66f38, 0, 0.6, -2], [1.6, 0.12, 0.45, 0x6d451f, 0, 0.6, 0.5]],
  [[1.8, 1.4, 2.6, 0x2f9e5b, 0, 1.3, 0], [1.6, 0.8, 0.5, 0x9ad4f5, 0, 1.45, -1.45], [0.35, 0.35, 2.4, 0x247a46, 0, 1.55, 2.4], [0.1, 1, 0.3, 0x333333, 0.25, 1.75, 3.5], [0.25, 0.5, 0.25, 0x333333, 0, 2.2, 0], [0.12, 0.12, 2.6, 0x333333, -0.9, 0.1, 0], [0.12, 0.12, 2.6, 0x333333, 0.9, 0.1, 0], [0.12, 0.5, 0.12, 0x333333, -0.9, 0.4, -0.6], [0.12, 0.5, 0.12, 0x333333, 0.9, 0.4, -0.6], [0.12, 0.5, 0.12, 0x333333, -0.9, 0.4, 0.6], [0.12, 0.5, 0.12, 0x333333, 0.9, 0.4, 0.6]],
];
const SEATS = [[[0.5, -0.3], [-0.5, 0.8], [0.5, 0.8]], [[0, 0.7]], [[0, 0.7]], [[-0.4, 0.8], [0.4, 0.8]], [[0.5, -0.4], [-0.5, 0.7], [0.5, 0.7]]];
const PASSENGERS = [3, 1, 1, 2, 3];
function vehicleModel(kind) {
  const g = new THREE.Group();
  const box = (parent, [w, h, d, color, x, y, z]) => { const part = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color })); part.position.set(x, y, z); parent.add(part); };
  for (const part of VEHICLES[kind]) box(g, part);
  if (kind === 4) { // винт
    const rotor = new THREE.Group(); rotor.position.y = 2.5; g.add(rotor); g.userData.rotor = rotor;
    box(rotor, [5, 0.06, 0.3, 0x222222, 0, 0, 0]); box(rotor, [0.3, 0.06, 5, 0x222222, 0, 0, 0]);
  }
  return g;
}
function drawCars(list) {
  const alive = new Set();
  let mine = null, near = false;
  for (const [id, dim, x, y, z, ry, driver, riders, kind = 0] of list) {
    alive.add(id);
    let g = carMeshes.get(id);
    if (!g) { g = vehicleModel(kind); scene.add(g); carMeshes.set(id, g); }
    if (g.userData.rotor && driver) g.userData.rotor.rotation.y += 1.1;
    const seat = riders.indexOf(myId), inside = driver === myId || seat >= 0;
    g.visible = dim === currentDim && !inside; // свою изнутри не рисуем, чтобы не закрывала обзор
    g.position.set(x, y, z); g.rotation.y = ry;
    if (inside) {
      const [sx, sz] = SEATS[kind][seat] || [0, 0];
      mine = { kind, passenger: seat >= 0, x: x + sx * Math.cos(ry) + sz * Math.sin(ry), y, z: z - sx * Math.sin(ry) + sz * Math.cos(ry) };
    } else if (dim === currentDim && Math.hypot(x - P.pos.x, z - P.pos.z) < 5 && riders.length < PASSENGERS[kind]) near = true;
  }
  for (const [id, g] of carMeshes) if (!alive.has(id)) { scene.remove(g); carMeshes.delete(id); }
  if (!!mine !== !!ride) toast(mine ? (mine.passenger ? 'Вы пассажир' : 'Вы за рулём') : 'Вы вышли из машины');
  ride = mine; driving = !!mine && !mine.passenger;
  carControls(mine, near);
}
function claimMenu(m) {
  market(`Территория ${m.size}`, m.members.map((n) => [n, 'Удалить', `/excited del ${n}`]));
  const box = $('market');
  if (!m.members.length) box.lastChild.textContent = 'Друзей пока не добавлено';
  const add = (text, fn) => { const b = document.createElement('button'); b.textContent = text; b.onclick = fn; b.style.cssText = 'padding:9px 14px;margin:4px;font-size:15px'; box.appendChild(b); };
  add(m.nopvp ? '⚔️ Драки запрещены (разрешить)' : '🕊 Драки разрешены (запретить)', () => send({ t: 'chat', text: '/excited pvp' }));
  const nick = document.createElement('input'); nick.placeholder = 'Ник друга'; nick.style.cssText = 'padding:8px;margin:4px';
  nick.onkeydown = (e) => e.stopPropagation(); box.appendChild(nick);
  add('➕ Добавить', () => send({ t: 'chat', text: `/excited add ${nick.value.trim()}` }));
  add('🗑 Снять приват', () => { if (confirm('Снять приват?')) { send({ t: 'chat', text: '/excited remove' }); closeUI(); } });
}
// нажали мимо окна инвентаря с предметом в руке — он вылетает на землю
addEventListener('pointerdown', (e) => {
  const panel = $('invTitle')?.parentElement;
  if (!cursor || !panel || !panel.offsetParent && !panel.getClientRects().length) return;
  const b = panel.getBoundingClientRect();
  if (e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom) return;
  e.preventDefault(); e.stopPropagation();
  slotAction('drop', 0, {});
}, true);
const dropMeshes = new Map();
function drawDrops(list) {
  const alive = new Set();
  for (const [id, dim, x, y, z, item] of list) {
    alive.add(id);
    let m = dropMeshes.get(id);
    if (!m) {
      const icon = iconFor(item), canvas = document.createElement('canvas'); canvas.width = canvas.height = 64;
      const tex = new THREE.CanvasTexture(canvas); tex.magFilter = THREE.NearestFilter; tex.colorSpace = THREE.SRGBColorSpace;
      const paint = () => { canvas.getContext('2d').drawImage(icon, 0, 0, 64, 64); tex.needsUpdate = true; };
      if (icon.tagName === 'IMG' && !icon.complete) icon.onload = paint; else paint();
      m = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex })); m.scale.set(0.5, 0.5, 1); scene.add(m); dropMeshes.set(id, m);
    }
    m.visible = dim === currentDim; m.position.set(x, y + 0.35 + Math.sin(performance.now() / 300 + id) * 0.07, z);
  }
  for (const [id, m] of dropMeshes) if (!alive.has(id)) { scene.remove(m); m.material.map.dispose(); m.material.dispose(); dropMeshes.delete(id); }
}
// //ID: номера открытых блоков вокруг игрока
let idTimer = null;
const idGroup = new THREE.Group(), idMats = new Map();
function idMaterial(id) {
  if (!idMats.has(id)) {
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 32;
    const g = cv.getContext('2d'); g.fillStyle = '#000a'; g.fillRect(0, 0, 64, 32); g.fillStyle = '#fff'; g.font = 'bold 22px monospace'; g.textAlign = 'center'; g.fillText('#' + id, 32, 24);
    idMats.set(id, new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv) }));
  }
  return idMats.get(id);
}
function drawIds() {
  idGroup.clear();
  const bx = Math.floor(P.pos.x), by = Math.floor(P.pos.y), bz = Math.floor(P.pos.z);
  for (let x = bx - 6; x <= bx + 6; x++) for (let y = by - 2; y <= by + 3; y++) for (let z = bz - 6; z <= bz + 6; z++) {
    const id = getBlock(x, y, z);
    if (id === B.AIR || getBlock(x, y + 1, z) !== B.AIR) continue;
    const s = new THREE.Sprite(idMaterial(id)); s.position.set(x + 0.5, y + 1.2, z + 0.5); s.scale.set(0.4, 0.2, 1); idGroup.add(s);
  }
}
function toggleIds() {
  if (idTimer) { clearInterval(idTimer); idTimer = null; scene.remove(idGroup); return toast('Номера блоков выключены'); }
  scene.add(idGroup); drawIds(); idTimer = setInterval(drawIds, 700); toast('Номера блоков включены');
}
function homes(m) {
  market('Дома', []);
  const box = $('market');
  box.lastChild.textContent = 'На сколько дней (1–30):';
  const days = document.createElement('input');
  days.type = 'number'; days.min = 1; days.max = 30; days.value = 1; days.style.cssText = 'width:80px;padding:8px';
  days.onkeydown = (e) => e.stopPropagation();
  box.appendChild(days);
  const buttons = m.items.map((h) => {
    const b = document.createElement('button');
    b.style.cssText = 'display:block;width:100%;padding:10px;margin:6px 0;font-size:16px';
    b.onclick = () => { send({ t: 'chat', text: `/house ${h.k} ${days.value}` }); closeUI(); };
    box.appendChild(b);
    return [b, h];
  });
  days.oninput = () => { for (const [b, h] of buttons) b.textContent = `${h.name}: ${m.free ? 'бесплатно' : h.price * (+days.value || 0) + ' 🪙'}`; };
  days.oninput();
}
let dayShift = 0; // сдвиг после сна, присылает сервер
// сутки: 10 минут день, 10 минут ночь, одинаково у всех игроков
const DAY_SKY = SKY.clone(), NIGHT_SKY = new THREE.Color(0x070b1c), skyNow = SKY.clone();
function updateNight() {
  const t = (Date.now() / 1000 + dayShift) % 1200;
  const k = currentDim === 'overworld' ? Math.max(0, Math.min(1, (t - 600) / 20, (1200 - t) / 20)) : 0;
  matSolid.color.setScalar(1 - 0.7 * k); matWater.color.setScalar(1 - 0.7 * k);
  if (currentDim === 'heaven') { scene.background = skyNow.set(0xffe9b8); scene.fog.color.copy(skyNow); return; }
  if (currentDim !== 'overworld') return;
  skyNow.copy(DAY_SKY).lerp(NIGHT_SKY, k);
  scene.background = skyNow; scene.fog.color.copy(skyNow);
}
function slash() { swing = 1; } // взмах при ударе вблизи
function showShot(m) {
  if (m.melee) { if (m.by === myId) slash(); return; } // ближний бой: взмах, без пули
  const geometry = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(m.from.x, m.from.y, m.from.z),
    new THREE.Vector3(m.to.x, m.to.y, m.to.z),
  ]);
  const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0xffe58a, transparent: true, opacity: 0.9 }));
  line.renderOrder = 5;
  scene.add(line);
  shotEffects.push({ line, expires: performance.now() + 180 });
  // видимая пуля: вылетает чуть правее и ниже глаз и летит в точку попадания
  const ball = new THREE.Mesh(bulletGeo, bulletMat);
  const to = new THREE.Vector3(m.to.x, m.to.y, m.to.z);
  const mine = m.by === myId;
  const from = mine ? new THREE.Vector3(0.3, -0.25, -0.7).applyQuaternion(camera.quaternion).add(camera.position) : new THREE.Vector3(m.from.x, m.from.y, m.from.z);
  if (mine) { P.pitch = Math.min(1.55, P.pitch + 0.012); swing = 1; if (m.ammoText) toast(m.ammoText); }
  ball.position.copy(from);
  scene.add(ball);
  ball.scale.setScalar(m.boom ? 3 : 1.6);
  flash(from, 0.18, 80);
  if (m.boom) setTimeout(() => flash(to, 4.5, 350), 300);
  bullets.push({ ball, from, to, t: 0, time: Math.max(0.12, from.distanceTo(to) / 45) });
}
const bullets = [];
function flash(pos, size, ms) {
  const f = new THREE.Mesh(bulletGeo, new THREE.MeshBasicMaterial({ color: 0xff7a00, transparent: true, opacity: 0.8 }));
  f.position.copy(pos); f.scale.setScalar(size / 0.07); scene.add(f);
  setTimeout(() => { scene.remove(f); f.material.dispose(); }, ms);
}
const bulletGeo = new THREE.SphereGeometry(0.07, 8, 6);
const bulletMat = new THREE.MeshBasicMaterial({ color: 0xffc400 });

const mobs = new Map();
function showMobs(m) {
  if (m.dim !== currentDim) return;
  const seen = new Set();
  for (const [id, type, x, y, z, ry] of m.list) {
    seen.add(id);
    let o = mobs.get(id);
    if (!o) {
      const g = boxModel(ANIMAL_PARTS[type] || ANIMAL_PARTS[0]);
      g.position.set(x, y, z); scene.add(g);
      mobs.set(id, o = { g, to: new THREE.Vector3() });
    }
    o.to.set(x, y, z); o.g.rotation.y = ry;
  }
  for (const [id, o] of mobs) if (!seen.has(id)) { scene.remove(o.g); mobs.delete(id); }
}

// рука с блоком
const hand = new THREE.Mesh(blockGeometry(B.GRASS), new THREE.MeshBasicMaterial({ map: atlas, vertexColors: true, alphaTest: 0.5, depthTest: false }));
hand.renderOrder = 10; hand.scale.setScalar(0.4); hand.position.set(0.55, -0.5, -0.9); hand.rotation.set(0, Math.PI / 4, 0);
camera.add(hand);
// своя рука в перчатке — видна, когда надет военный жилет
const glove = new THREE.Group();
for (const [w, h, d, color, x, y, z] of [
  [0.13, 0.13, 0.34, 0x56682f, 0, 0, 0.2], [0.145, 0.145, 0.07, 0x2f3a1c, 0, 0, 0.0], [0.15, 0.14, 0.17, 0x1d1d1d, 0, 0, -0.11],
  [0.11, 0.03, 0.07, 0x9a8a5c, 0, 0.08, -0.14], [0.05, 0.05, 0.1, 0x1d1d1d, -0.095, 0.02, -0.11]]) {
  const part = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color, depthTest: false, transparent: true }));
  part.position.set(x, y, z); part.renderOrder = 11 + glove.children.length / 10; glove.add(part);
}
glove.position.set(0.42, -0.31, -0.72); glove.rotation.set(0.35, 0.3, 0); glove.visible = false;
camera.add(glove);
const handItem = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.45), new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, side: THREE.DoubleSide }));
handItem.position.set(0.42, -0.32, -0.7); handItem.rotation.set(0.25, -0.7, -0.5); handItem.renderOrder = 10; handItem.visible = false;
camera.add(handItem);
let swing = 0;
function updateHand() {
  const id = heldId();
  if (!id) { hand.visible = false; handItem.visible = false; return; }
  if (ITEMS[id] || !BLOCKS[id]?.tex) {
    hand.visible = false; handItem.visible = true;
    if (handItem.material.map) handItem.material.map.dispose();
    const t = new THREE.CanvasTexture(iconSrc(id)); t.magFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace;
    handItem.material.map = t; handItem.material.needsUpdate = true;
  } else {
    hand.visible = true; handItem.visible = false;
    hand.geometry.dispose(); hand.geometry = blockGeometry(id);
  }
}

// ----- анимация еды и питья -----
let meal = null; // { kind, id, t }
const MEAL_TIME = 1.3;
const crumbs = [];
function consume(kind, id) {
  if (meal) return;
  meal = { kind, id, t: 0 };
  send({ t: 'anim', kind });
}
function updateMeal(dt) {
  for (let i = crumbs.length - 1; i >= 0; i--) {
    const c = crumbs[i]; c.life -= dt; c.vel.y -= 2.5 * dt; c.mesh.position.addScaledVector(c.vel, dt);
    if (c.life <= 0) { camera.remove(c.mesh); c.mesh.geometry.dispose(); c.mesh.material.dispose(); crumbs.splice(i, 1); }
  }
  if (!meal) { handItem.position.set(0.42, -0.32, -0.7); handItem.rotation.set(0.25, -0.7, -0.5); return; }
  if (heldId() !== meal.id) { meal = null; return; } // убрали из руки
  meal.t += dt;
  const k = Math.min(1, meal.t / 0.25), shake = Math.sin(meal.t * 22);
  handItem.position.set(0.42 - 0.36 * k, -0.32 + 0.08 * k + (meal.kind === 'eat' ? shake * 0.025 : 0), -0.7 + 0.08 * k);
  handItem.rotation.set(0.25 + (meal.kind === 'drink' ? 0.5 * k : 0), -0.7 * (1 - k), -0.5 + (meal.kind === 'drink' ? 1.3 * k : 0.4 * k));
  if (meal.t > 0.3 && view === 0 && Math.random() < dt * 14) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.014, 0.014), new THREE.MeshBasicMaterial({ color: meal.kind === 'eat' ? 0xd99a4e : 0x8fd0ff, depthTest: false, transparent: true }));
    mesh.renderOrder = 12; mesh.position.set(0.05 + (Math.random() - 0.5) * 0.15, -0.28, -0.6); camera.add(mesh);
    crumbs.push({ mesh, life: 0.4, vel: new THREE.Vector3((Math.random() - 0.5) * 0.5, meal.kind === 'eat' ? Math.random() * 0.4 : 0, 0) });
  }
  if (meal.t >= MEAL_TIME) { send({ t: 'chat', text: meal.kind === 'eat' ? '/eat' : '/drink' }); meal = null; }
}
// рука ко рту у других игроков и у себя при виде сбоку
function mealArm(av, t, kind) { av.armR.rotation.x = (kind === 'drink' ? 2.1 : 1.7) + Math.sin(t * 22) * (kind === 'drink' ? 0.05 : 0.2); }

// ----- вещи на столах -----
const plateMeshes = new Map();
function drawPlates(dim, list) {
  if (dim !== currentDim) return;
  const alive = new Set();
  for (const [x, y, z, id] of list) {
    const key = `${dim},${x},${y},${z},${id}`; alive.add(key);
    if (plateMeshes.has(key)) continue;
    let mesh;
    if (!ITEMS[id] && BLOCKS[id]?.tex) {
      mesh = new THREE.Mesh(blockGeometry(id), new THREE.MeshBasicMaterial({ map: atlas, vertexColors: true, alphaTest: 0.5 }));
      mesh.scale.setScalar(0.38); mesh.position.set(x + 0.5, y + 1, z + 0.5);
    } else {
      const tex = new THREE.CanvasTexture(iconSrc(id)); tex.magFilter = THREE.NearestFilter; tex.colorSpace = THREE.SRGBColorSpace;
      mesh = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, alphaTest: 0.5 }));
      mesh.scale.setScalar(0.5); mesh.position.set(x + 0.5, y + 1.03, z + 0.5);
    }
    scene.add(mesh); plateMeshes.set(key, mesh);
  }
  for (const [key, mesh] of plateMeshes) if (!alive.has(key)) { scene.remove(mesh); plateMeshes.delete(key); }
}

// ======================= Ломание/установка =======================
let target = null, breakProg = 0, breakTarget = '', mouseL = false, mouseR = false, actCooldown = 0, attackCooldown = 0, placeCooldown = 0;
function breakTime(id) { if (creative()) return 0; const h = BLOCKS[id].hardness; if (!isFinite(h)) return Infinity; return Math.max(0.05, (h * 1.5) / breakMultiplier(heldId(), id) / (held()?.ench?.includes(243) ? 2 : 1)); }

function doBreak(t) {
  if (BLOCKS[t.id].unbreakable && !creative()) return;
  setBlockLocal(t.x, t.y, t.z, B.AIR);
  const other = bedPartner(t.id, t.x, t.y, t.z);
  if (other && getBlock(other.x, other.y, other.z) === other.id) setBlockLocal(other.x, other.y, other.z, B.AIR);
  send({ t: 'break', x: t.x, y: t.y, z: t.z, tool: heldId() });
  swing = 1;
}
let seat = null;
function doPlace(t) {
  const tool = heldId();
  if (tool === 288) { send({ t: 'chat', text: `//pos ${t.x} ${t.y} ${t.z}` }); placeCooldown = 0.6; return; }
  if (tool === 285) { send({ t: 'chat', text: `/bucket ${t.x} ${t.y} ${t.z}` }); placeCooldown = 0.6; return; }
  if (tool === 286 || tool === 287) { send({ t: 'chat', text: `/bucket ${t.x} ${t.y + 1} ${t.z}` }); placeCooldown = 0.6; return; }
  if (!touchState.down) { // присев, можно ставить блоки на мебель
    if (t.id === B.CHAIR || t.id === B.POUF || isBed(t.id)) {
      seat = t; P.pos.x = t.x + 0.5; P.pos.z = t.z + 0.5; P.pos.y = t.y + (isBed(t.id) ? 0.56 : 0.45);
      if (isBed(t.id)) {
        const o = bedPartner(t.id, t.x, t.y, t.z), part = BLOCKS[t.id].bed?.part;
        if (o) { const h = part ? t : o; P.pos.x = h.x + 0.5; P.pos.z = h.z + 0.5; P.yaw = [Math.PI, Math.PI / 2, 0, -Math.PI / 2][BLOCKS[t.id].bed.dir]; P.pitch = 0.4; }
        seat.lie = true; send({ t: 'sleep', x: t.x, y: t.y, z: t.z });
        toast('Вы легли. Двиньте джойстик, чтобы встать');
      } else toast('Вы сидите. Двиньте джойстик, чтобы встать');
      placeCooldown = 0.6; return;
    }
    if (t.id === B.WARDROBE) { send({ t: 'chat', text: `/box ${t.x},${t.y},${t.z}` }); placeCooldown = 0.6; return; }
    if (t.id === B.DESK) { device('Компьютер'); placeCooldown = 0.6; return; }
  }
  const held = heldId();
  const gadget = { 234: 'Телефон', 235: 'Samsung Galaxy 11', 236: 'iPhone 18', 237: 'Планшет' }[held];
  if (gadget) { device(gadget); placeCooldown = 0.6; return; }
  if (t.id === B.TABLE && !touchState.down) { send({ t: 'table', x: t.x, y: t.y, z: t.z }); swing = 1; placeCooldown = 0.5; return; }
  if ((held >= 270 && held <= 282) || DRINKS[held]) { consume('drink', held); placeCooldown = 0.9; return; }
  if (held === 249) { orbitalMenu(); placeCooldown = 0.6; return; }
  if (held === 231 || held === 232 || (held >= 250 && held <= 257) || NEW_FOOD[held]) { consume('eat', held); placeCooldown = 0.8; return; }
  if ([233, 238, 239, 258, 259, 283].includes(held)) { send({ t: 'chat', text: held === 283 ? '/car use' : '/car place' }); placeCooldown = 0.8; return; }
  if (t.id === B.DOOR || t.id === B.DOOR_OPEN) { send({ t: 'chat', text: `/door use ${t.x} ${t.y} ${t.z}` }); placeCooldown = 0.6; return; }
  if (held === B.DOOR) { send({ t: 'chat', text: `/door place ${t.x} ${t.y + 1} ${t.z}` }); placeCooldown = 0.6; return; }
  if (t.id === B.ENCHANT) { send({ t: 'chat', text: '/ench' }); placeCooldown = 0.6; return; }
  if (t.id === B.CHEST) { send({ t: 'chat', text: `/box ${t.x},${t.y},${t.z}` }); placeCooldown = 0.6; return; }
  if (heldId() === 230) { remote(); placeCooldown = 0.6; return; }
  if (t.id >= B.BUTTON && t.id <= B.LEVER_ON) { send({ t: 'chat', text: `/mech ${t.x} ${t.y} ${t.z}` }); swing = 1; placeCooldown = 0.5; return; }
  if (t.id === 38) { send({ t: 'chat', text: `/pad open ${t.x} ${t.y} ${t.z}` }); placeCooldown = 0.6; return; }
  if (t.id === 39) { if (hasUnit(t.x, t.y, t.z)) device('Компьютер'); else toast('Компьютер не включается: поставьте вплотную системный блок', true); placeCooldown = 0.6; return; }
  if (t.id === B.FURNACE) { send({ t: 'chat', text: '/furnace' }); placeCooldown = 0.6; return; }
  const id = heldId();
  if (t.id === B.CRAFTING_TABLE || t.id === B.PORTAL || t.id === B.END_PORTAL || ITEMS[id] || !PLACEABLE.includes(id)) {
    send({ t: 'use', x: t.x, y: t.y, z: t.z, item: id });
    swing = 1;
    return;
  }
  const x = t.x + t.n[0], y = t.y + t.n[1], z = t.z + t.n[2];
  if (y < 0 || y >= HEIGHT || outsideWorld(x, z)) return;
  const cur = getBlock(x, y, z);
  if (cur !== B.AIR && cur !== B.WATER && cur !== B.LAVA && cur !== B.PORTAL) return;
  if (!creative() && countOf(bag, id) < 1) { toast('Нет блоков «' + itemName(id) + '» — добудьте их!', true); return; }
  // не ставим блок в себя
  const p = P.pos;
  if (x + 1 > p.x - PW && x < p.x + PW && z + 1 > p.z - PW && z < p.z + PW && y + 1 > p.y && y < p.y + PH) return;
  for (const r of remotes.values()) { const q = r.target; if (x + 1 > q.x - PW && x < q.x + PW && z + 1 > q.z - PW && z < q.z + PW && y + 1 > q.y && y < q.y + PH) return; }
  let dir;
  if ([B.DUST, B.BUTTON, B.LEVER].includes(id) && !BLOCKS[getBlock(x, y - 1, z)].solid) { toast('Это ставится только на пол', true); return; }
  if (id === B.OBSERVER) { // объектив смотрит туда, куда смотрите вы
    dir = ((Math.round(-P.yaw / (Math.PI / 2)) % 4) + 4) % 4;
    setBlockLocal(x, y, z, B.OBSERVER + dir);
  } else if (id === B.BED) { // изголовье встаёт дальше от игрока
    dir = ((Math.round(-P.yaw / (Math.PI / 2)) % 4) + 4) % 4;
    const [dx, dz] = BED_DIRS[dir], head = getBlock(x + dx, y, z + dz);
    if (head !== B.AIR && head !== B.WATER) { toast('Для кровати нужно два свободных блока', true); return; }
    setBlockLocal(x, y, z, B.BED_FOOT + dir); setBlockLocal(x + dx, y, z + dz, B.BED_HEAD + dir);
  } else setBlockLocal(x, y, z, id);
  if (!creative()) { const st = bag.hotbar[sel]; if (st && st.id === id) { st.n--; if (st.n <= 0) bag.hotbar[sel] = null; } else { /* сервер спишет */ } inventory = countsOf(bag); me.inventory = inventory; renderHotbar(); renderVitals(); }
  send({ t: 'place', x, y, z, id, dir });
  swing = 1;
}

function interact(dt) {
  target = raycast(creative() ? 6 : 5);
  if (target) { outline.visible = true; outline.position.set(target.x + 0.5, target.y + 0.5, target.z + 0.5); }
  else outline.visible = false;
  actCooldown -= dt; placeCooldown -= dt;
  const L = mouseL || touchState.break, R = mouseR || touchState.place;
  if (L && me?.cheat && !ITEMS[heldId()]?.damage && (attackCooldown -= dt) <= 0) { send({ t: 'attack' }); attackCooldown = 0.45; }
  const onCrystal = L && !ITEMS[heldId()]?.damage && hitCrystal();
  if (onCrystal) { breakProg = 0; breakTarget = ''; crackMesh.visible = false; }
  if (L && ITEMS[heldId()]?.damage) {
    breakProg = 0; breakTarget = ''; crackMesh.visible = false;
    attackCooldown -= dt;
    if (attackCooldown <= 0) {
      send({ t: 'attack' });
      attackCooldown = heldId() === 224 ? 0.12 : heldId() === 225 ? 1.5 : 0.45;
      swing = 1;
    }
  } else if (L && target) {
    const key = target.x + ',' + target.y + ',' + target.z;
    if (key !== breakTarget) { breakTarget = key; breakProg = 0; }
    if (creative()) {
      if (actCooldown <= 0) { doBreak(target); actCooldown = 0.25; }
      crackMesh.visible = false;
    } else {
      const bt = breakTime(target.id);
      if (!isFinite(bt)) { crackMesh.visible = false; }
      else {
        breakProg += dt / bt; swing = Math.max(swing, 0.6);
        crackMesh.visible = true; crackMesh.position.copy(outline.position);
        crackMesh.material.map = crackTex[Math.min(9, Math.floor(breakProg * 10))];
        if (breakProg >= 1) { doBreak(target); breakProg = 0; breakTarget = ''; crackMesh.visible = false; }
      }
    }
  } else { breakProg = 0; breakTarget = ''; crackMesh.visible = false; if (!L) { actCooldown = 0; attackCooldown = 0; } }
  if (R && target && placeCooldown <= 0) { doPlace(target); placeCooldown = 0.25; }
  if (!R) placeCooldown = 0;
}

// ======================= Аватары других игроков =======================
function hashColor(s) { let h = 0; for (const ch of s) h = (h * 31 + ch.codePointAt(0)) | 0; return new THREE.Color().setHSL(((h >>> 0) % 360) / 360, 0.6, 0.5); }
function nameSprite(text, admin) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.font = 'bold 30px sans-serif';
  const label = (admin ? '★ ' : '') + text;
  const w = Math.min(250, ctx.measureText(label).width + 20);
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(128 - w / 2, 8, w, 46);
  ctx.fillStyle = admin ? '#ffd84a' : '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, 128, 32);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false }));
  s.scale.set(1.6, 0.4, 1); s.position.y = 2.15;
  return s;
}
function faceTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 8;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#c8956b'; ctx.fillRect(0, 0, 8, 8);
  ctx.fillStyle = '#4a2f1b'; ctx.fillRect(0, 0, 8, 2);
  ctx.fillStyle = '#fff'; ctx.fillRect(1, 3, 2, 1); ctx.fillRect(5, 3, 2, 1);
  ctx.fillStyle = '#3344aa'; ctx.fillRect(2, 3, 1, 1); ctx.fillRect(5, 3, 1, 1);
  ctx.fillStyle = '#8a5a3c'; ctx.fillRect(3, 5, 2, 1);
  const t = new THREE.CanvasTexture(c); t.magFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace; return t;
}
const FACE_TEX = faceTexture();
function makeAvatar(info) {
  const g = new THREE.Group();
  const skin = new THREE.MeshLambertMaterial({ color: 0xc8956b });
  const shirtColor = hashColor(info.nick), pantsColor = 0x2b3a8c;
  const shirt = new THREE.MeshLambertMaterial({ color: shirtColor });
  const pants = new THREE.MeshLambertMaterial({ color: pantsColor });
  const hair = new THREE.MeshLambertMaterial({ color: 0x4a2f1b });
  const box = (w, h, d, mat, x, y, z, pivotTop) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    if (pivotTop) geo.translate(0, -h / 2, 0);
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m;
  };
  const legL = box(0.25, 0.75, 0.25, pants, -0.125, 0.75, 0, true);
  const legR = box(0.25, 0.75, 0.25, pants, 0.125, 0.75, 0, true);
  const body = box(0.5, 0.75, 0.25, shirt, 0, 1.125, 0);
  const armL = box(0.25, 0.75, 0.25, skin, -0.375, 1.5, 0, true);
  const armR = box(0.25, 0.75, 0.25, skin, 0.375, 1.5, 0, true);
  // порядок граней BoxGeometry: +x, -x, +y, -y, +z, -z; лицо смотрит в -z (вперёд)
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), [hair, hair, hair, skin, hair, new THREE.MeshLambertMaterial({ map: FACE_TEX })]);
  head.position.y = 1.75; g.add(head);
  const helmMat = new THREE.MeshLambertMaterial({ color: 0xc0c0c0 });
  const helm = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.28, 0.56), helmMat);
  helm.position.y = 1.95; helm.visible = false; g.add(helm);
  const bootL = box(0.28, 0.16, 0.28, new THREE.MeshLambertMaterial({ color: 0x444 }), -0.125, 0.08, 0);
  const bootR = box(0.28, 0.16, 0.28, new THREE.MeshLambertMaterial({ color: 0x444 }), 0.125, 0.08, 0);
  bootL.visible = bootR.visible = false;
  const label = nameSprite(info.nick, info.admin);
  g.add(label);
  scene.add(g);
  const av = { group: g, legL, legR, armL, armR, head, body, shirt, pants, shirtColor, pantsColor, helm, helmMat, bootL, bootR, label, phase: 0 };
  applyAvatarArmor(av, info.armor);
  return av;
}
// свой пиксельный камуфляж для военной формы
function camoCanvas(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = '#56682f'; g.fillRect(0, 0, w, h);
  let n = 12345; const rnd = (m) => (n = (n * 75 + 74) % 65537) % m;
  for (const color of ['#2f3a1c', '#8a7a4f', '#6f8040', '#3d2f1f'])
    for (let i = 0; i < (w * h) / 40; i++) { g.fillStyle = color; const x = rnd(w), y = rnd(h); g.fillRect(x, y, 2 + rnd(3), 2); g.fillRect(x + 1, y + 2, 2, 1 + rnd(2)); }
  return c;
}
let camoMat = null;
function camo() {
  if (!camoMat) {
    const map = new THREE.CanvasTexture(camoCanvas(16, 16)); map.magFilter = map.minFilter = THREE.NearestFilter; map.colorSpace = THREE.SRGBColorSpace;
    camoMat = new THREE.MeshLambertMaterial({ map });
  }
  return camoMat;
}
// форма заменяет обычную одежду; без брони возвращается скин игрока
function dress(mesh, on) {
  if (on && mesh.material !== camoMat) { mesh.userData.civil = mesh.material; mesh.material = camo(); }
  else if (!on && mesh.material === camoMat) mesh.material = mesh.userData.civil;
}
function uniform(av, armor) {
  if (!av) return;
  av.armor = armor;
  const jacket = armor[1] === 263, trousers = armor[2] === 264;
  for (const m of [av.body, av.armL, av.armR]) dress(m, jacket);
  for (const m of [av.legL, av.legR]) dress(m, trousers);
}
// военная экипировка (262–265): каждая часть комплекта видна отдельно
function militaryGear(av, armor) {
  if (!av) return;
  if (av.gear) for (const part of av.gear) { part.parent.remove(part); part.geometry.dispose(); part.material.dispose(); }
  av.gear = [];
  const add = (parent, w, h, d, color, x, y, z) => {
    const part = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
    part.position.set(x, y, z); parent.add(part); av.gear.push(part);
  };
  const G = av.group, green = 0x56682f, dark = 0x2f3a1c, tan = 0x9a8a5c, black = 0x1d1d1d;
  if (armor[0] === 262) { // шлем с ободом, креплением и ремешками
    add(av.head, 0.57, 0.2, 0.57, green, 0, 0.21, 0); add(av.head, 0.44, 0.08, 0.44, green, 0, 0.34, 0);
    add(av.head, 0.62, 0.05, 0.64, dark, 0, 0.12, 0); add(av.head, 0.16, 0.09, 0.06, black, 0, 0.22, -0.3);
    for (const s of [-1, 1]) add(av.head, 0.04, 0.3, 0.05, black, s * 0.27, -0.04, -0.06);
  }
  if (armor[1] === 263) { // жилет с пластиной, подсумками, рюкзаком и наплечниками
    add(G, 0.56, 0.6, 0.33, green, 0, 1.18, 0); add(G, 0.34, 0.26, 0.05, dark, 0, 1.3, -0.18);
    for (const x of [-0.17, 0, 0.17]) add(G, 0.13, 0.17, 0.08, tan, x, 1.02, -0.19);
    add(G, 0.4, 0.46, 0.18, dark, 0, 1.2, 0.25); add(G, 0.46, 0.12, 0.14, tan, 0, 1.49, 0.25);
    for (const arm of [av.armL, av.armR]) { add(arm, 0.31, 0.2, 0.31, dark, 0, -0.08, 0); // перчатки: манжета, кисть, накладка на костяшках и большой палец
      const side = arm === av.armL ? 1 : -1;
      add(arm, 0.29, 0.07, 0.29, dark, 0, -0.56, 0); add(arm, 0.28, 0.18, 0.28, black, 0, -0.67, 0);
      add(arm, 0.22, 0.07, 0.04, tan, 0, -0.69, -0.155); add(arm, 0.07, 0.1, 0.09, black, side * 0.16, -0.66, -0.1); }
  }
  if (armor[2] === 264) { // ремень, карманы и наколенники
    add(G, 0.59, 0.09, 0.35, black, 0, 0.83, 0);
    [av.legL, av.legR].forEach((leg, i) => { add(leg, 0.05, 0.2, 0.19, dark, i ? 0.145 : -0.145, -0.22, 0); add(leg, 0.22, 0.14, 0.07, dark, 0, -0.39, -0.14); });
  }
  if (armor[3] === 265) for (const leg of [av.legL, av.legR]) { add(leg, 0.28, 0.22, 0.29, black, 0, -0.64, 0); add(leg, 0.28, 0.09, 0.1, black, 0, -0.705, -0.18); }
}
function applyAvatarArmor(av, armor) {
  militaryGear(av, armor || []);
  if (!av) return;
  uniform(av, []); // сначала снимаем форму, чтобы красить обычную одежду
  const [h, c, l, b] = armor || [0, 0, 0, 0];
  if (c && ITEMS[c]?.color != null) av.body.material.color?.set(ITEMS[c].color);
  else av.body.material.color?.setHex(av.shirtColor);
  if (l && ITEMS[l]?.color != null) { av.legL.material.color?.set(ITEMS[l].color); av.legR.material.color?.set(ITEMS[l].color); }
  else { av.legL.material.color?.setHex(av.pantsColor); av.legR.material.color?.setHex(av.pantsColor); }
  if (h && ITEMS[h]?.color != null) { av.helm.visible = true; av.helmMat.color.set(ITEMS[h].color); }
  else av.helm.visible = false;
  if (b && ITEMS[b]?.color != null) {
    av.bootL.visible = av.bootR.visible = true;
    av.bootL.material.color?.set(ITEMS[b].color); av.bootR.material.color?.set(ITEMS[b].color);
  } else av.bootL.visible = av.bootR.visible = false;
  uniform(av, armor || []);
}
if (!scene.userData.lights) {
  scene.add(new THREE.AmbientLight(0xffffff, 1.6));
  const dl = new THREE.DirectionalLight(0xffffff, 1.6); dl.position.set(0.5, 1, 0.3); scene.add(dl);
  scene.userData.lights = true;
}
function addRemote(info) {
  if (remotes.has(info.id)) removeRemote(info.id);
  const av = makeAvatar(info);
  const r = { ...info, av, target: { x: info.pos.x, y: info.pos.y, z: info.pos.z, ry: info.pos.ry || 0, rx: info.pos.rx || 0 }, moving: false };
  av.group.position.set(r.target.x, r.target.y, r.target.z);
  remotes.set(info.id, r);
  applySkin(info.id);
}
function removeRemote(id) {
  const r = remotes.get(id); if (!r) return;
  scene.remove(r.av.group);
  r.av.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  remotes.delete(id);
}
function updateRemotes(dt) {
  for (const r of remotes.values()) {
    const g = r.av.group, t = r.target;
    const k = Math.min(1, dt * 12);
    g.position.x += (t.x - g.position.x) * k; g.position.y += (t.y - g.position.y) * k; g.position.z += (t.z - g.position.z) * k;
    let dr = t.ry - g.rotation.y; dr = Math.atan2(Math.sin(dr), Math.cos(dr));
    g.rotation.y += dr * k;
    r.av.head.rotation.x = -t.rx * 0.8;
    if (r.moving && !r.fly) r.av.phase += dt * 9; else r.av.phase *= 0.85;
    const s = Math.sin(r.av.phase) * 0.7;
    r.av.legL.rotation.x = s; r.av.legR.rotation.x = -s; r.av.armL.rotation.x = -s; r.av.armR.rotation.x = s;
    if (r.meal) { r.meal.t += dt; if (r.meal.t < MEAL_TIME) mealArm(r.av, r.meal.t, r.meal.kind); else r.meal = null; }
  }
}

// ======================= HUD =======================
const icons = {};
for (const id of PLACEABLE) icons[id] = blockIcon(atlasCanvas, BLOCKS[id]);
for (const id of Object.keys(ITEMS).map(Number)) icons[id] = toolIcon(id);
function iconSrc(id) { return icons[id] || (BLOCKS[id]?.tex ? (icons[id] = blockIcon(atlasCanvas, BLOCKS[id])) : (icons[id] = toolIcon(id))); }
function iconFor(id) { const c = document.createElement('canvas'); c.width = c.height = 48; const src = iconSrc(id); if (src) c.getContext('2d').drawImage(src, 0, 0); return c; }
function durBar(st) {
  const md = maxDur(st.id);
  if (!md || st.dur == null || st.dur >= md) return '';
  const p = Math.max(0, st.dur / md);
  const col = p > 0.5 ? '#6c3' : p > 0.2 ? '#fc3' : '#e33';
  return `<span class="dur"><i style="width:${(p * 100).toFixed(0)}%;background:${col}"></i></span>`;
}
function fillSlot(el, st, opts = {}) {
  if (st) el.dataset.item = itemName(st.id) + (st.lock ? ` · ID ${st.lock}` : ''); else delete el.dataset.item;
  el.innerHTML = '';
  el.className = 'slot' + (opts.sel ? ' sel' : '') + (!st ? ' empty' : '');
  if (opts.num) el.insertAdjacentHTML('beforeend', `<span class="num">${opts.num}</span>`);
  if (opts.ph && !st) el.title = opts.ph;
  if (!st) return;
  el.appendChild(iconFor(st.id));
  if (st.n > 1) el.insertAdjacentHTML('beforeend', `<span class="cnt">${st.n}</span>`);
  el.insertAdjacentHTML('beforeend', durBar(st));
  el.title = itemName(st.id) + (st.dur != null && maxDur(st.id) ? ` (${st.dur}/${maxDur(st.id)})` : '');
}
// зажали предмет — над пальцем появляется его название (поверх любых окон)
let nameTip = null, tipTimer = 0;
const hideName = () => { clearTimeout(tipTimer); nameTip?.remove(); nameTip = null; };
addEventListener('pointerdown', (e) => {
  hideName();
  const name = e.target.closest?.('[data-item]')?.dataset.item;
  if (!name) return;
  const x = e.clientX, y = e.clientY;
  tipTimer = setTimeout(() => {
    nameTip = document.createElement('div'); nameTip.textContent = name;
    nameTip.style.cssText = `position:fixed;left:${Math.max(90, Math.min(innerWidth - 90, x))}px;top:${Math.max(8, y - 64)}px;transform:translateX(-50%);z-index:9999;background:#140a1e;color:#fff;border:2px solid #5a2ca0;border-radius:6px;padding:6px 12px;font-size:17px;white-space:nowrap;pointer-events:none`;
    document.body.appendChild(nameTip);
  }, 350);
}, true);
for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, hideName, true);
function makeSlot(st, opts, onDown) {
  const d = document.createElement('div');
  fillSlot(d, st, opts);
  const go = (e) => { e.preventDefault(); e.stopPropagation(); onDown(e); };
  d.addEventListener('pointerdown', go);
  d.addEventListener('contextmenu', (e) => e.preventDefault());
  return d;
}
function renderHotbar() {
  const hb = $('hotbar'); hb.innerHTML = '';
  for (let i = 0; i < 9; i++) {
    const st = bag.hotbar[i];
    hb.appendChild(makeSlot(st, { sel: i === sel, num: i + 1 }, () => select(i)));
  }
}
let nameTimer = 0;
function select(i) {
  sel = (i + 9) % 9; renderHotbar(); updateHand();
  if (started) send({ t: 'sel', sel });
  const bn = $('blockName');
  const id = heldId();
  bn.textContent = id ? itemName(id) : ''; bn.style.opacity = id ? 1 : 0;
  clearTimeout(nameTimer); nameTimer = setTimeout(() => (bn.style.opacity = 0), 1500);
}
function slotAction(where, index, e) {
  const button = e.button || 0;
  const shift = !!e.shiftKey;
  send({ t: 'invClick', where, index, button, shift });
  const r = clickSlot(bag, cursor, where, index, button, shift);
  cursor = r.cursor || null;
  inventory = countsOf(bag);
  if (me) { me.inventory = inventory; me.bag = bag; }
  renderInventory(); renderHotbar(); renderCursor(); renderVitals(); updateHand();
}
function renderPreview() {
  const box = $('playerPreview'); if (!box) return;
  box.innerHTML = '';
  const c = document.createElement('canvas'); c.width = 64; c.height = 128; const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const skin = '#c8956b', shirt = '#3a6', pants = '#2b3a8c';
  const arm = bag.armor;
  const col = (st, fb) => st && ITEMS[st.id]?.color != null ? '#' + ITEMS[st.id].color.toString(16).padStart(6, '0') : fb;
  ctx.fillStyle = skin; ctx.fillRect(22, 8, 20, 20);
  ctx.fillStyle = col(arm[0], '#4a2f1b'); ctx.fillRect(20, 4, 24, 10); // шлем/волосы
  ctx.fillStyle = '#fff'; ctx.fillRect(24, 16, 4, 3); ctx.fillRect(36, 16, 4, 3);
  ctx.fillStyle = col(arm[1], shirt); ctx.fillRect(18, 28, 28, 36);
  ctx.fillStyle = skin; ctx.fillRect(8, 30, 10, 32); ctx.fillRect(46, 30, 10, 32);
  ctx.fillStyle = col(arm[2], pants); ctx.fillRect(20, 64, 11, 40); ctx.fillRect(33, 64, 11, 40);
  ctx.fillStyle = col(arm[3], '#333'); ctx.fillRect(18, 100, 13, 10); ctx.fillRect(33, 100, 13, 10);
  // военная форма на человечке
  const on = (i, id) => arm[i]?.id === id;
  const cloth = ctx.createPattern(camoCanvas(32, 32), 'repeat');
  const rect = (color, x, y, w, h) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
  if (on(1, 263)) {
    rect(cloth, 18, 28, 28, 36); rect(cloth, 8, 30, 10, 32); rect(cloth, 46, 30, 10, 32);
    rect('#2f3a1c', 23, 30, 18, 14); // пластина жилета
    for (const x of [20, 28, 36]) rect('#9a8a5c', x, 48, 8, 9);
    for (const x of [8, 46]) rect('#1d1d1d', x, 54, 10, 10); // перчатки
  }
  if (on(2, 264)) { rect(cloth, 20, 64, 11, 40); rect(cloth, 33, 64, 11, 40); rect('#1d1d1d', 19, 62, 26, 4); rect('#2f3a1c', 20, 82, 11, 6); rect('#2f3a1c', 33, 82, 11, 6); }
  if (on(3, 265)) { rect('#1d1d1d', 19, 96, 12, 14); rect('#1d1d1d', 33, 96, 12, 14); }
  if (on(0, 262)) { rect(cloth, 20, 2, 24, 12); rect('#2f3a1c', 18, 13, 28, 3); rect('#fff', 24, 17, 4, 3); rect('#fff', 36, 17, 4, 3); }
  box.appendChild(c);
}
function bindGrid(el, bagArr, where, cols) {
  el.innerHTML = '';
  for (let i = 0; i < bagArr.length; i++) {
    el.appendChild(makeSlot(bagArr[i], {}, (e) => slotAction(where, i, e)));
  }
}
function renderResult(el, workbench) {
  el.innerHTML = '';
  const st = peekCraft(bag, workbench);
  const d = makeSlot(st, {}, (e) => slotAction(workbench ? 'wresult' : 'result', 0, e));
  el.appendChild(d);
}
function renderCreative() {
  const box = $('creativeBox');
  box.classList.toggle('hidden', !creative());
  if (!creative()) return;
  const tabs = $('creativeTabs'); tabs.innerHTML = '';
  for (const t of CREATIVE_TABS) {
    const b = document.createElement('button'); b.className = 'mc-btn' + (creativeTab === t.id ? ' on' : '');
    b.textContent = t.name; b.onclick = () => { creativeTab = t.id; renderInventory(); };
    tabs.appendChild(b);
  }
  const qel = $('creativeSearch');
  if (qel && qel.value !== creativeQuery && document.activeElement !== qel) qel.value = creativeQuery;
  const q = (qel ? qel.value : creativeQuery).trim().toLowerCase();
  creativeQuery = q;
  const tab = CREATIVE_TABS.find((t) => t.id === creativeTab) || CREATIVE_TABS[0];
  let ids = tab.ids || [];
  if (q) ids = [...PLACEABLE, ...Object.keys(ITEMS).map(Number)].filter((id) => itemName(id).toLowerCase().includes(q));
  const list = $('creativeList'); list.innerHTML = '';
  // самое нужное — в начале вкладки, без поиска и прокрутки
  if (!q && tab.id === 'blocks') ids = [...new Set([B.CRAFTING_TABLE, B.FURNACE, B.ENCHANT, B.CHEST, B.DOOR, ...ids])];
  if (!q && tab.id === 'tools') ids = [...new Set([...Object.keys(ITEMS).map(Number).filter((i) => ITEMS[i].weapon), 249, ...ids])];
  // похожие предметы сложены в одну ячейку с «+»; нажатие раскрывает всю группу
  const groups = new Map();
  for (const id of ids) {
    const key = (!q && groupKey(id)) || id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(id);
  }
  const give = (id) => {
    const d = makeSlot(stack(id, 1), {}, () => {});
    d.onclick = () => { // берём по отпусканию, чтобы пальцем можно было листать
      send({ t: 'invCreative', id, button: 0 });
      cursor = stack(id, maxStack(id));
      renderCursor();
    };
    return d;
  };
  for (const [key, members] of groups) {
    if (members.length < 2) { list.appendChild(give(members[0])); continue; }
    const open = openGroups.has(key);
    const head = makeSlot(stack(members[0], 1), {}, () => {});
    head.dataset.group = key;
    head.style.background = open ? '#5a9e4b' : '#a8a8a8';
    const mark = document.createElement('b');
    mark.textContent = open ? '−' : '+';
    mark.style.cssText = 'position:absolute;right:1px;bottom:-3px;font-size:20px;line-height:20px;color:#fff;text-shadow:1px 1px 0 #000,-1px -1px 0 #000;pointer-events:none';
    head.appendChild(mark);
    head.onclick = () => { if (open) openGroups.delete(key); else openGroups.add(key); renderCreative(); };
    list.appendChild(head);
    if (open) for (const id of members) { const d = give(id); d.style.background = '#b9d4a8'; list.appendChild(d); }
  }
}
// к какой группе относится предмет (по названию или слоту брони)
const GROUP_WORDS = ['меч', 'кирка', 'топор', 'лопата', 'мотыга', 'лук', 'дверь', 'стекло', 'шерсть', 'доски', 'зелье', 'яйцо', 'чары', 'конструктора', 'газировка', 'чипсы'];
const openGroups = new Set();
function groupKey(id) {
  if (ITEMS[id]?.armorSlot != null) return 'armor' + ITEMS[id].armorSlot;
  const words = itemName(id).toLowerCase().split(/[^а-яёa-z]+/);
  return GROUP_WORDS.find((w) => words.includes(w)) || null;
}
function renderInventory() {
  $('invTitle').textContent = workOpen ? 'Верстак' : (creative() ? 'Инвентарь — креатив' : 'Инвентарь');
  const armorPh = ['Шлем', 'Нагрудник', 'Поножи', 'Ботинки'];
  const ac = $('armorCol'); ac.innerHTML = '';
  for (let i = 0; i < 4; i++) ac.appendChild(makeSlot(bag.armor[i], { ph: armorPh[i] }, (e) => slotAction('armor', i, e)));
  ac.appendChild(makeSlot(bag.off, { ph: '🤚 Левая' }, (e) => slotAction('off', 0, e)));
  renderPreview();
  if ($('skinBtn')) $('skinBtn').style.display = 'none'; // не закрывает вкладки
  $('toolSlots')?.remove();
  const tools = document.createElement('div'); tools.id = 'toolSlots';
  const pv = $('playerPreview');
  $('invEquip').style.position = 'relative';
  tools.style.cssText = `position:absolute;left:${pv.offsetLeft}px;top:${pv.offsetTop + pv.offsetHeight + 6}px;display:grid;grid-template-columns:auto auto auto;gap:4px;align-items:center`;
  const arrow = document.createElement('span'); arrow.textContent = '→'; arrow.style.cssText = 'font-size:22px;color:#333;text-align:center';
  const label = (t) => { const e = document.createElement('span'); e.textContent = t; e.style.cssText = 'font-size:12px;color:#333'; return e; };
  tools.append(
    makeSlot(bag.s1, { ph: 'Разделитель' }, (e) => slotAction('split', 0, e)), arrow,
    makeSlot(bag.s2, {}, (e) => slotAction('split2', 0, e)),
    makeSlot(null, { ph: 'Удалить' }, (e) => slotAction('trash', 0, e)), label(' ✖ удалить'), label(''));
  $('invEquip').appendChild(tools);
  requestAnimationFrame(() => { tools.style.left = pv.offsetLeft + 'px'; tools.style.top = pv.offsetTop + pv.offsetHeight + 6 + 'px'; }); // после отрисовки окна
  $('craft2x2').classList.toggle('hidden', workOpen);
  $('workBox').classList.toggle('hidden', !workOpen);
  if (!workOpen) { bindGrid($('craftGrid'), bag.craft, 'craft'); renderResult($('craftResult'), false); }
  else { bindGrid($('workGrid'), bag.work, 'work'); renderResult($('workResult'), true); }
  bindGrid($('invMain'), bag.slots, 'slots');
  const hb = $('invHotbar'); hb.innerHTML = '';
  for (let i = 0; i < 9; i++) hb.appendChild(makeSlot(bag.hotbar[i], { sel: i === sel, num: i + 1 }, (e) => slotAction('hotbar', i, e)));
  renderCreative();
  renderCursor();
}
function renderCursor() {
  const el = $('invCursor'); if (!el) return;
  if (!cursor || $('inventory').classList.contains('hidden')) { el.classList.add('hidden'); el.innerHTML = ''; return; }
  el.classList.remove('hidden');
  el.innerHTML = '';
  el.appendChild(iconFor(cursor.id));
  if (cursor.n > 1) el.insertAdjacentHTML('beforeend', `<span class="cnt">${cursor.n}</span>`);
}
function renderVitals() {
  const hbox = $('hearts'), abox = $('armorBar');
  if (!hbox) return;
  let fbox = $('foodBar');
  if (!fbox) { // полоска голода: яблочки под сердцами
    fbox = document.createElement('div'); fbox.id = 'foodBar'; fbox.style.cssText = 'display:flex;gap:1px;height:18px';
    hbox.after(fbox);
  }
  if (creative()) { hbox.innerHTML = ''; abox.innerHTML = ''; fbox.innerHTML = ''; return; }
  fbox.innerHTML = '';
  for (let i = 0; i < 10; i++) {
    const s = document.createElement('span'), v = (me?.food ?? 20) - i * 2;
    const fill = v >= 2 ? '#7ccf3a' : v >= 1 ? 'linear-gradient(90deg,#7ccf3a 50%,#333 50%)' : '#222';
    s.style.cssText = `width:18px;height:16px;background:${fill};clip-path:polygon(45% 0,60% 0,58% 20%,80% 15%,100% 40%,92% 75%,72% 100%,50% 90%,28% 100%,8% 75%,0 40%,20% 15%,45% 22%)`;
    fbox.appendChild(s);
  }
  const hp = Math.max(0, Math.min(MAX_HEALTH, health));
  hbox.innerHTML = '';
  for (let i = 0; i < 10; i++) {
    const s = document.createElement('span');
    const v = hp - i * 2;
    s.className = 'h ' + (v >= 2 ? 'full' : v >= 1 ? 'half' : 'empty');
    hbox.appendChild(s);
  }
  const pts = armorPoints(bag);
  abox.innerHTML = '';
  if (!pts) return;
  for (let i = 0; i < 10; i++) {
    const s = document.createElement('span');
    const v = pts - i * 2;
    s.className = 'a ' + (v >= 2 ? 'full' : v >= 1 ? 'half' : 'empty');
    abox.appendChild(s);
  }
}
function renderStatus() {
  if (!me) return;
  $('coinVal').textContent = me.coins.toLocaleString('ru-RU');
  $('modeChip').textContent = me.creative ? 'Режим: Креатив' : 'Режим: Выживание';
  $('flyChip').textContent = 'Полёт: ' + (me.flight ? (P.flying ? 'летите' : 'разрешён') : 'выкл');
  if ($('dimChip')) $('dimChip').textContent = 'Мир: ' + (DIMS[currentDim]?.name || currentDim);
  $('adminChip').classList.toggle('hidden', !me.admin);
  $('adminChip').textContent = me.owner ? '👑 Владелец' : '👑 Админ';
  $('adminBtn').classList.toggle('hidden', !me.admin);
  document.querySelectorAll('.adminonly').forEach((e) => e.classList.toggle('hidden', !me.admin));
  document.querySelectorAll('.flybtn').forEach((e) => e.classList.toggle('hidden', !me.flight));
  document.querySelectorAll('.flyonly').forEach((e) => e.classList.toggle('hidden', !me.flight && !P.inWater));
  renderVitals();
}
function toast(text, bad) {
  const d = document.createElement('div'); d.className = 'toast' + (bad ? ' bad' : ''); d.textContent = text;
  $('toasts').appendChild(d);
  setTimeout(() => d.remove(), 3500);
  while ($('toasts').children.length > 4) $('toasts').firstChild.remove();
}
// ----- блокировка, жалобы, меню игрока -----
const readBlocked = () => { try { return JSON.parse(localStorage.getItem('bc_blocked')) || []; } catch { return []; } };
const isBlocked = (nick) => readBlocked().includes(String(nick || '').toLowerCase());
const recentChat = new Map(); // ник -> последнее сообщение
function setBlocked(nick, on) {
  const k = nick.toLowerCase(), list = readBlocked().filter((n) => n !== k);
  if (on) list.push(k);
  localStorage.setItem('bc_blocked', JSON.stringify(list));
  for (const [id, r] of remotes) if (on && r.nick.toLowerCase() === k && skins.has(id)) { skins.set(id, 'c:3b7dd8,333a66'); applySkin(id); }
  if (on) for (const d of $('chatLog').querySelectorAll('.msg')) if (d.dataset.from === k) d.remove();
}
function dialog(title) {
  market(title, []);
  const box = $('market');
  for (const e of [...box.children]) if (e.textContent === 'Пока пусто') e.remove();
  return (tag, text, onclick) => {
    const e = document.createElement(tag); e.textContent = text || ''; if (onclick) e.onclick = onclick;
    if (tag === 'button' || tag === 'a') e.style.cssText = 'display:inline-block;padding:8px 14px;margin:4px;font-size:16px';
    if (tag === 'a') e.style.color = '#9fd0ff';
    box.appendChild(e); return e;
  };
}
function playersMenu() {
  const add = dialog('Игроки и настройки');
  const me = (localStorage.getItem('bc_nick') || '').toLowerCase(), names = new Map();
  for (const r of remotes.values()) names.set(r.nick.toLowerCase(), r.nick);
  for (const [k, v] of recentChat) if (!names.has(k)) names.set(k, v.nick);
  for (const k of readBlocked()) if (!names.has(k)) names.set(k, k);
  names.delete(me);
  if (!names.size) add('p', 'Других игроков пока нет');
  for (const [k, nick] of names) add('button', `${isBlocked(k) ? '🚫 ' : ''}${nick}`, () => playerMenu(nick));
  add('h3', 'Информация');
  add('a', 'Правила игры').href = 'rules.html';
  add('a', 'Политика конфиденциальности').href = 'privacy.html';
  add('p', '');
  add('button', '🗑 Удалить аккаунт', deleteMenu);
}
function playerMenu(nick) {
  const last = recentChat.get(nick.toLowerCase())?.text || '';
  const add = dialog(nick);
  if (last) add('p', `Последнее сообщение: «${last}»`);
  add('button', isBlocked(nick) ? 'Разблокировать' : '🚫 Заблокировать', () => { setBlocked(nick, !isBlocked(nick)); playerMenu(nick); });
  add('p', 'Заблокированный игрок: вы не видите его сообщения и скин.');
  add('h3', 'Пожаловаться');
  for (const reason of ['Оскорбления', 'Непристойный скин или ник', 'Спам или обман', 'Нарушение авторских прав', 'Другое'])
    add('button', reason, () => { send({ t: 'report', nick, reason, text: last }); closeUI(); });
}
function deleteMenu() {
  const add = dialog('Удалить аккаунт?');
  add('p', 'Монеты, вещи, территории и прогресс пропадут навсегда. Постройки в мире останутся.');
  add('button', 'Нет, оставить', () => closeUI());
  add('button', 'Да, удалить навсегда', () => send({ t: 'deleteAccount' }));
}
function accountDeleted() {
  const nick = (localStorage.getItem('bc_nick') || '').toLowerCase();
  try { const all = JSON.parse(localStorage.getItem('bc_tokens') || '{}'); delete all[nick]; localStorage.setItem('bc_tokens', JSON.stringify(all)); } catch {}
  for (const k of ['bc_nick', 'bc_skin', 'bc_notes', 'bc_chats', 'bc_blocked', 'bc_adminpw', 'bc_serverpw', 'bc_agree']) localStorage.removeItem(k);
  ws.onclose = null;
  alert('Аккаунт удалён');
  location.reload();
}

function chatLine(m) {
  if (!m.sys) {
    if (isBlocked(m.from)) return;
    recentChat.set(String(m.from).toLowerCase(), { nick: m.from, text: m.text });
  }
  const d = document.createElement('div');
  d.className = 'msg' + (m.sys ? ' sys ' + (m.kind || '') : '');
  if (!m.sys) d.dataset.from = String(m.from).toLowerCase();
  if (m.sys) d.textContent = m.text;
  else { const n = document.createElement('span'); n.className = 'nick' + (m.admin ? ' adm' : ''); n.textContent = `<${m.admin ? '★' : ''}${m.from}> `; d.appendChild(n); d.appendChild(document.createTextNode(m.text)); }
  const log = $('chatLog'); log.appendChild(d);
  while (log.children.length > 80) log.firstChild.remove();
  log.scrollTop = log.scrollHeight;
  setTimeout(() => d.classList.add('faded'), 10000);
}

// ======================= Админ-панель =======================
const adminAmounts = {};
function renderAdmin() {
  const list = $('adminList'); list.innerHTML = '';
  if (!$('promoForm')) {
    const f = document.createElement('div');
    f.id = 'promoForm';
    f.onkeydown = (e) => e.stopPropagation(); // чтобы буквы не закрывали панель
    f.innerHTML = '<b>Новый промокод</b><br><input placeholder="Название, например ПОДАРОК" maxlength="20"><br><input placeholder="Награда: админ 30 минут / 100 монет / алмаз 5"><br><button>Создать</button>';
    const [code, reward] = f.querySelectorAll('input');
    for (const i of [code, reward]) i.style.cssText = 'width:95%;padding:8px;margin:4px 0';
    const b = f.querySelector('button'); b.style.cssText = 'padding:8px 16px';
    b.onclick = () => send({ t: 'chat', text: `/promo create ${code.value.trim().replace(/\s+/g, '')} ${reward.value.trim()}` });
    list.before(f);
  }
  $('promoForm').style.display = me?.owner ? '' : 'none';
  if (!$('abuseForm')) {
    const f = document.createElement('div');
    f.id = 'abuseForm';
    f.innerHTML = '<b>Админ абьюз</b><br><input type="number" min="1" max="999" placeholder="На сколько часов"> <button>Запустить</button> <button>Стоп</button>';
    f.onkeydown = (e) => e.stopPropagation();
    const time = f.querySelector('input'), [start, stop] = f.querySelectorAll('button');
    time.style.cssText = 'width:45%;padding:8px';
    for (const b of [start, stop]) b.style.cssText = 'padding:8px 12px';
    start.onclick = () => send({ t: 'chat', text: `/abuse ${time.value}` });
    stop.onclick = () => send({ t: 'chat', text: '/abuse stop' });
    list.before(f);
  }
  $('abuseForm').style.display = me?.owner ? '' : 'none';
  if (!adminPlayers.length) { list.textContent = 'Нет данных.'; return; }
  for (const p of adminPlayers) {
    const row = document.createElement('div'); row.className = 'arow';
    const badges = [p.owner ? 'Владелец' : '', p.admin ? 'Админ' : '', DIMS[p.dim]?.short || '', p.key === me.nick.toLowerCase() ? 'Это вы' : ''].filter(Boolean).join(' · ');
    row.innerHTML = `<div class="who"><b></b><div class="badges">${badges}</div></div>
      <div>🪙 <span class="cval">${p.coins.toLocaleString('ru-RU')}</span></div>
      <div class="coinsbox"><input type="number" min="1" value="${adminAmounts[p.key] || 100}" class="amt"><button class="mc-btn give">+ Выдать</button><button class="mc-btn take">− Забрать</button></div>
      <div class="toggles">
        <button class="mc-btn ${p.creative ? 'on' : 'off'} tcr">Креатив: ${p.creative ? 'ВКЛ' : 'ВЫКЛ'}</button>
        <button class="mc-btn ${p.flight ? 'on' : 'off'} tfl">Полёт: ${p.flight ? 'ВКЛ' : 'ВЫКЛ'}</button>
        <button class="mc-btn ${p.admin ? 'on' : 'off'} tad" ${p.owner && p.admin ? 'disabled title="Владельца нельзя лишить прав"' : ''}>Админ: ${p.admin ? 'ВКЛ' : 'ВЫКЛ'}</button>
        <div class="dimbox">
          <button class="mc-btn dimow ${p.dim==='overworld'?'on':''}">Мир</button>
          <button class="mc-btn dimne ${p.dim==='nether'?'on':''}">Ад</button>
          <button class="mc-btn dimen ${p.dim==='end'?'on':''}">Энд</button>
        </div>
        <div class="givebox"><select class="gitem"></select><input type="number" min="1" value="1" class="gcount" style="width:70px"><button class="mc-btn gbtn">Выдать</button><button class="mc-btn gstack">Стак</button></div>
      </div>`;
    row.querySelector('b').textContent = p.nick;
    const amt = () => Math.abs(parseInt(row.querySelector('.amt').value, 10) || 0);
    const act = (action, value) => send({ t: 'admin', action, target: p.nick, value });
    row.querySelector('.give').onclick = () => { if (amt()) act('coins', amt()); else toast('Введите сумму', true); };
    row.querySelector('.take').onclick = () => { if (amt()) act('coins', -amt()); else toast('Введите сумму', true); };
    row.querySelector('.tcr').onclick = () => act('creative', !p.creative);
    row.querySelector('.tfl').onclick = () => act('flight', !p.flight);
    row.querySelector('.tad').onclick = () => act('admin', !p.admin);
    row.querySelector('.dimow').onclick = () => act('dim', 'overworld');
    row.querySelector('.dimne').onclick = () => act('dim', 'nether');
    row.querySelector('.dimen').onclick = () => act('dim', 'end');
    const sel = row.querySelector('.gitem');
    for (const id of GIVEABLE) { const o = document.createElement('option'); o.value = id; o.textContent = itemName(id); sel.appendChild(o); }
    const count = row.querySelector('.gcount');
    count.addEventListener('keydown', (e) => e.stopPropagation());
    row.querySelector('.gbtn').onclick = () => act('give', { id: Number(sel.value), n: Number(count.value) || 1 });
    row.querySelector('.gstack').onclick = () => act('give', { id: Number(sel.value), stacks: 1 });
    row.querySelector('.amt').addEventListener('keydown', (e) => e.stopPropagation());
    row.querySelector('.amt').addEventListener('input', (e) => (adminAmounts[p.key] = e.target.value));
    list.appendChild(row);
  }
}

// ======================= UI-переключатели =======================
function lock() { if (!isTouch && document.pointerLockElement !== renderer.domElement) { try { const r = renderer.domElement.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch {} } }
function openUI(name) {
  uiOpen = name;
  $('pause').classList.add('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
  mouseL = mouseR = false;
  for (const k in keys) keys[k] = false;
  if (name === 'chat') { $('chat').classList.add('open'); const ci = $('chatInput'); ci.classList.remove('hidden'); ci.focus(); }
  if (name === 'inv') { renderInventory(); $('inventory').classList.remove('hidden'); }
  if (name === 'admin') { send({ t: 'adminList' }); renderAdmin(); $('adminPanel').classList.remove('hidden'); }
}
function closeUI(relock = true) {
  const was = uiOpen; uiOpen = null;
  $('market')?.remove();
  if ($('skinBtn')) $('skinBtn').style.display = '';
  if (was === 'inv') send({ t: 'invClose' });
  workOpen = false;
  $('chat').classList.remove('open'); $('chatInput').classList.add('hidden'); $('chatInput').value = ''; $('chatInput').blur();
  $('inventory').classList.add('hidden'); $('adminPanel').classList.add('hidden');
  renderCursor();
  if (was && relock) lock();
}
$('invClose').onclick = () => closeUI(); $('adminClose').onclick = () => closeUI();
if ($('creativeSearch')) {
  $('creativeSearch').addEventListener('keydown', (e) => e.stopPropagation());
  $('creativeSearch').addEventListener('input', () => { creativeQuery = $('creativeSearch').value; renderCreative(); });
}
addEventListener('pointermove', (e) => {
  const el = $('invCursor'); if (!el || el.classList.contains('hidden')) return;
  el.style.left = e.clientX + 'px'; el.style.top = e.clientY + 'px';
});

$('adminBtn').onclick = () => openUI('admin');
$('resumeBtn').onclick = () => { $('pause').classList.add('hidden'); lock(); };
document.addEventListener('pointerlockchange', () => {
  if (!started || isTouch) return;
  if (!document.pointerLockElement && !uiOpen) $('pause').classList.remove('hidden');
  else $('pause').classList.add('hidden');
});
renderer.domElement.addEventListener('click', () => { if (started && !uiOpen) lock(); });

$('chatInput').addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Enter') { const v = e.target.value.trim(); if (v) send({ t: 'chat', text: v }); closeUI(); }
  else if (e.key === 'Escape') closeUI();
});

addEventListener('keydown', (e) => {
  if (!started) return;
  if (e.target.tagName === 'INPUT') return;
  if (uiOpen) {
    if (e.code === 'Escape' || (uiOpen === 'inv' && e.code === 'KeyE') || (uiOpen === 'admin' && e.code === 'KeyP')) { e.preventDefault(); closeUI(); }
    return;
  }
  if (e.code === 'KeyT' || e.code === 'Enter') { e.preventDefault(); openUI('chat'); return; }
  if (e.code === 'Slash') { e.preventDefault(); openUI('chat'); $('chatInput').value = '/'; return; }
  if (e.code === 'KeyE') { openUI('inv'); return; }
  if (e.code === 'KeyP') { if (me.admin) openUI('admin'); else toast('Админ-панель доступна только администраторам', true); return; }
  if (e.code === 'F3') { e.preventDefault(); $('debug').classList.toggle('hidden'); return; }
  if (e.code.startsWith('Digit') && e.code !== 'Digit0') { select(+e.code.slice(5) - 1); return; }
  if (e.code === 'KeyF') { toggleFly(); return; }
  if (e.code === 'Space') {
    e.preventDefault();
    if (!e.repeat) { const now = performance.now(); if (now - lastSpace < 300) { toggleFly(true); lastSpace = 0; } else lastSpace = now; }
  }
  if (e.code === 'KeyW' && !e.repeat) { const now = performance.now(); if (now - lastW < 300) P.sprint = true; lastW = now; }
  if (['Space', 'ShiftLeft', 'ControlLeft', 'Tab'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
function toggleFly(quiet) {
  if (!canFly()) { if (!quiet) toast('Полёт выключен. Попросите администратора включить его.', true); return; }
  P.flying = !P.flying; if (P.flying) P.vel.y = 0;
  renderStatus();
}
addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== renderer.domElement) return;
  P.yaw -= e.movementX * 0.0025; P.pitch -= e.movementY * 0.0025;
  P.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, P.pitch));
});
renderer.domElement.addEventListener('mousedown', (e) => {
  if (document.pointerLockElement !== renderer.domElement) return;
  if (e.button === 0) mouseL = true;
  if (e.button === 2) mouseR = true;
  if (e.button === 1 && target && PLACEABLE.includes(target.id)) { e.preventDefault(); if (creative()) send({ t: 'setHotbar', index: sel, id: target.id }); }
});
addEventListener('mouseup', (e) => { if (e.button === 0) mouseL = false; if (e.button === 2) mouseR = false; });
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('wheel', (e) => { if (started && !uiOpen) select(sel + Math.sign(e.deltaY)); }, { passive: true });

// ======================= Сенсорное управление =======================
const joy = { x: 0, y: 0, id: null };
let finger = null; // { id, x, y } — палец, которым ломают или ставят
const touchState = { jump: false, down: false, break: false, place: false };
if (isTouch) {
  const J = $('joy'), K = $('joyKnob');
  const setJoy = (t) => {
    const r = J.getBoundingClientRect();
    let dx = (t.clientX - r.left - r.width / 2) / (r.width / 2), dy = (t.clientY - r.top - r.height / 2) / (r.height / 2);
    const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
    joy.x = dx; joy.y = -dy; P.sprint = l > 0.95;
    K.style.left = 40 + dx * 40 + 'px'; K.style.top = 40 + dy * 40 + 'px';
  };
  J.addEventListener('touchstart', (e) => { e.preventDefault(); const t = e.changedTouches[0]; joy.id = t.identifier; setJoy(t); });
  J.addEventListener('touchmove', (e) => { e.preventDefault(); for (const t of e.changedTouches) if (t.identifier === joy.id) setJoy(t); });
  const endJoy = (e) => { for (const t of e.changedTouches) if (t.identifier === joy.id) { joy.id = null; joy.x = joy.y = 0; K.style.left = K.style.top = '40px'; } };
  J.addEventListener('touchend', endJoy); J.addEventListener('touchcancel', endJoy);
  // обзор пальцем по экрану
  // палец по экрану: вести — обзор, держать — ломать, короткий тап — поставить/использовать
  const looks = new Map();
  const HOLD = 280, SLOP = 14;
  renderer.domElement.addEventListener('touchstart', (e) => {
    for (const t of e.changedTouches) {
      const l = { id: t.identifier, x: t.clientX, y: t.clientY, sx: t.clientX, sy: t.clientY, at: e.timeStamp, moved: false, holding: false };
      l.timer = setTimeout(() => {
        if (l.moved || finger || uiOpen || ride) return;
        l.holding = true; finger = { id: l.id, x: l.x, y: l.y }; touchState.break = true;
      }, HOLD);
      looks.set(l.id, l);
    }
  });
  renderer.domElement.addEventListener('touchmove', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) { const l = looks.get(t.identifier); if (!l) continue;
      if (Math.hypot(t.clientX - l.sx, t.clientY - l.sy) > SLOP) l.moved = true;
      if (l.holding) { if (finger) { finger.x = t.clientX; finger.y = t.clientY; } }
      else if (l.moved) { P.yaw -= (t.clientX - l.x) * 0.006; P.pitch -= (t.clientY - l.y) * 0.006; P.pitch = Math.max(-1.55, Math.min(1.55, P.pitch)); }
      l.x = t.clientX; l.y = t.clientY; }
  }, { passive: false });
  const tap = (l) => {
    if (uiOpen || ride) return;
    if (!ITEMS[heldId()]?.damage && hitCrystal()) return;
    if (ITEMS[heldId()]?.damage) { send({ t: 'attack' }); swing = 1; return; }
    finger = { id: l.id, x: l.x, y: l.y };
    const t = raycast(creative() ? 6 : 5);
    finger = null;
    if (me?.cheat) { send({ t: 'attack' }); swing = 1; }
    if (t) doPlace(t);
    else if (heldId()) doPlace({ x: Math.floor(P.pos.x), y: Math.floor(P.pos.y), z: Math.floor(P.pos.z), n: [0, 0, 0], id: B.AIR }); // еда, телефон и т.п.
  };
  const endLook = (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      const l = looks.get(t.identifier); if (!l) continue;
      clearTimeout(l.timer); looks.delete(t.identifier);
      if (l.holding) { touchState.break = false; finger = null; }
      if (e.type === 'touchend' && !l.moved && e.timeStamp - l.at < HOLD) tap(l);
    }
  };
  renderer.domElement.addEventListener('touchend', endLook); renderer.domElement.addEventListener('touchcancel', endLook);
  document.querySelectorAll('#touch button').forEach((b) => {
    const k = b.dataset.k;
    const press = (e) => {
      e.preventDefault(); b.classList.add('active');
      if (k in touchState) touchState[k] = true;
      if (k === 'fly') toggleFly();
      if (k === 'chat') openUI('chat');
      if (k === 'inv') uiOpen === 'inv' ? closeUI() : openUI('inv');
      if (k === 'admin') uiOpen === 'admin' ? closeUI() : openUI('admin');
    };
    b.addEventListener('touchstart', press);
    b.addEventListener('click', (e) => { if (b._fromTouch) return; press(e); });
    const up = (e) => { e.preventDefault(); b.classList.remove('active'); if (k in touchState) touchState[k] = false; };
    b.addEventListener('touchstart', () => { b._fromTouch = true; }, true);
    b.addEventListener('touchend', up); b.addEventListener('touchcancel', up);
  });
}

// ======================= Сеть =======================
function buzz(ms) { try { navigator.vibrate?.(ms); } catch {} }
function send(m) { if (m.t === 'break') buzz(20); if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
function token(nick) {
  let all = {}; try { all = JSON.parse(localStorage.getItem('bc_tokens') || '{}'); } catch {}
  const k = nick.toLowerCase();
  if (!all[k]) { const a = new Uint8Array(16); crypto.getRandomValues(a); all[k] = [...a].map((b) => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem('bc_tokens', JSON.stringify(all)); }
  return all[k];
}
$('nick').value = localStorage.getItem('bc_nick') || '';
$('nick').addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
$('password').addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
$('serverPw').addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
$('serverPw').value = localStorage.getItem('bc_serverpw') || '';
$('password').value = localStorage.getItem('bc_adminpw') || ''; // пароль владельца запоминается на этом устройстве
fetch('/config').then((r) => r.json()).then((c) => { if (c.passwordRequired) $('serverPwBox').classList.remove('hidden'); }).catch(() => {});
$('playBtn').onclick = join;
$('agree').checked = localStorage.getItem('bc_agree') === '1';
navigator.serviceWorker?.register('sw.js').catch(() => {});
setTimeout(() => $('nick').focus(), 50);

function join() {
  const nick = $('nick').value.trim();
  if (!nick) { $('joinError').textContent = 'Введите ник'; return; }
  if (!$('agree').checked) { $('joinError').textContent = 'Отметьте, что принимаете правила'; return; }
  localStorage.setItem('bc_agree', '1');
  $('joinError').textContent = 'Подключение…';
  $('playBtn').disabled = true;
  if (ws) try { ws.close(); } catch {}
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
  if (!$('password').value) localStorage.removeItem('bc_adminpw');
  ws.onopen = () => send({ t: 'join', nick, token: token(nick), password: $('password').value || undefined, serverPassword: $('serverPw').value || undefined });
  ws.onerror = () => { $('joinError').textContent = 'Не удалось подключиться к серверу'; $('playBtn').disabled = false; };
  ws.onclose = () => { if (started) { $('disconnected').classList.remove('hidden'); if (document.pointerLockElement) document.exitPointerLock(); } else $('playBtn').disabled = false; };
  ws.onmessage = (ev) => handle(JSON.parse(ev.data), nick);
}

function handle(m, nick) {
  switch (m.t) {
    case 'joinError': $('joinError').textContent = m.error; $('playBtn').disabled = false; ws.onclose = null; ws.close(); break;
    case 'welcome': setTimeout(skinSetup, 500); localStorage.setItem('bc_nick', nick); if ($('password').value) localStorage.setItem('bc_adminpw', $('password').value); if ($('serverPw').value) localStorage.setItem('bc_serverpw', $('serverPw').value); startGame(m); break;
    case 'block': if (m.dim && m.dim !== currentDim) break; setBlockLocal(m.x, m.y, m.z, m.id); break;
    case 'blocks': if (m.dim && m.dim !== currentDim) break; for (const b of m.list) setBlockLocal(b.x, b.y, b.z, b.id); break;
    case 'chunk': {
      if (m.dim && m.dim !== currentDim) break;
      if (!Number.isInteger(m.cx) || !Number.isInteger(m.cz)) break;
      const key = ci(m.cx, m.cz), chunk = chunks.get(key);
      if (!requestedChunks.has(key)) break;
      if (!Array.isArray(m.edits)) break;
      if (!chunk) pendingChunkEdits.set(key, m.edits);
      else {
        applyChunkEdits(chunk, m.edits);
        dirty.add(key);
      }
      break;
    }
    case 'dimension': applyDimension(m); break;
    case 'inv': applyBag(m, me); renderHotbar(); renderVitals(); updateHand(); if (uiOpen === 'inv') renderInventory(); break;
    case 'accountDeleted': accountDeleted(); break;
    case 'health': if (m.health < health) buzz(120); health = m.health; if (me) me.health = health; renderVitals(); break;
    case 'shot': showShot(m); break;
    case 'plates': drawPlates(m.dim, m.list); break;
    case 'anim': { const r = remotes.get(m.id); if (r) r.meal = { kind: m.kind, t: 0 }; break; }
    case 'furnace': market(`Печка · уголь: ${m.coal}`, m.rows.map((r) => [`${itemName(r.from)} (${r.have}) + уголь → ${itemName(r.to)}`, 'Переплавить', `/furnace ${r.i}`])); break;
    case 'homes': homes(m); break;
    case 'dm': gotDm(m); break;
    case 'board': drawBoard(m); break;
    case 'sizes': setSizes(m.list); break;
    case 'time': dayShift = m.shift; break;
    case 'info': {
      market(m.title, m.rows.filter((r) => r[1]));
      const box = $('market');
      if (!m.rows.some((r) => r[1])) box.lastChild.remove();
      const text = document.createElement('div'); text.textContent = m.rows.filter((r) => !r[1]).map((r) => r[0]).join('\n');
      text.style.cssText = 'white-space:pre-wrap;line-height:1.7'; box.appendChild(text);
      break;
    }
    case 'ids': toggleIds(); break;
    case 'drops': drawDrops(m.list); break;
    case 'claim': claimMenu(m); break;
    case 'zap': zap(m); break;
    case 'cars': drawCars(m.list); break;
    case 'speed': fastUntil = Date.now() + m.sec * 1000; break;
    case 'hidden': for (const [id, q] of remotes) q.av.head.parent.visible = !m.ids.includes(id); break;
    case 'help': market('Все команды', []); $('market').lastChild.textContent = m.list.join('\n'); $('market').lastChild.style.cssText = 'white-space:pre-wrap;line-height:1.6'; break;
    case 'settings': settingsMenu(m); break;
    case 'bots': botIds = m.ids; break;
    case 'boom': flash(new THREE.Vector3(m.x, m.y, m.z), 12, 900); flash(new THREE.Vector3(m.x, m.y + 20, m.z), 3, 500); break;
    case 'ench': market('Стол чар', m.rows.map((r) => [`${itemName(r.id)} + ${itemName(r.book).replace('Книга: ', '')}`, 'Зачаровать', `/ench ${r.i} ${r.book}`]));
      if (!m.rows.length) $('market').lastChild.textContent = 'Нужны книга чар и подходящий предмет в инвентаре'; break;
    case 'skin': skins.set(m.id, m.skin); applySkin(m.id); break;
    case 'zombies': drawZombies(m.list); break;
    case 'dragon': drawDragon(m.d); break;
    case 'box': storage(m); break;
    case 'screen': drawScreen(m); break;
    case 'pad': gamepad(m); break;
    case 'device': device(m.kind); break;
    case 'shop': market('Магазин', [['🏠 Дома', 'Открыть', '/house'], ['✨ Помощник Искорка — 100000000 🪙', 'Купить', '/бот купить'], ['🎮 Приставка с экраном 8×5 — 500 🪙', 'Поставить', '/bigtv'], ...m.items.map((i) => [`${itemName(i.id)} ×${i.n} — ${i.price} 🪙`, 'Купить', `/buy ${i.k}`])]); break;
    case 'ayk': market(`Аукцион · у вас ${m.coins} 🪙`, m.lots.map((l) => [`${itemName(l.id)} ×${l.n} — ${l.price} 🪙 (${l.seller})`, l.mine ? 'Снять' : 'Купить', `/ayk ${l.mine ? 'cancel' : 'buy'} ${l.uid}`]), true); break;
    case 'mobs': showMobs(m); break;
    case 'workbench': workOpen = !!m.open; if (workOpen) openUI('inv'); else if (uiOpen === 'inv') renderInventory(); break;
    case 'armor': { const r = remotes.get(m.id); if (r) { r.armor = m.armor; applyAvatarArmor(r.av, m.armor); } break; }
    case 'pos': for (const [id, x, y, z, ry, rx, mv, fl] of m.list) { if (id === myId) continue; const r = remotes.get(id); if (r) { Object.assign(r.target, { x, y, z, ry, rx }); r.moving = !!mv; r.fly = !!fl; } } break;
    case 'pjoin': addRemote(m); break;
    case 'pleave': removeRemote(m.id); break;
    case 'pinfo': {
      const r = remotes.get(m.id);
      if (r && (r.admin !== m.admin)) { r.admin = m.admin; r.av.group.remove(r.av.label); r.av.label = nameSprite(r.nick, m.admin); r.av.group.add(r.av.label); }
      break;
    }
    case 'state': {
      const old = me; me = m.player; applyBag(m.player, m.player);
      if (old) {
        if (old.creative !== me.creative) toast(me.creative ? 'Вам включили креатив: бесконечные блоки и мгновенное ломание' : 'Креатив выключен — режим выживания');
        if (old.flight !== me.flight) toast(me.flight ? 'Вам разрешили полёт! Двойной пробел или F' : 'Полёт выключен');
        if (old.admin !== me.admin) toast(me.admin ? 'Вам выданы права администратора! Нажмите P' : 'Права администратора сняты', !me.admin);
        if (old.coins !== me.coins) toast((me.coins > old.coins ? '+' : '−') + Math.abs(me.coins - old.coins).toLocaleString('ru-RU') + ' монет 🪙', me.coins < old.coins);
      }
      if (!me.flight) P.flying = false;
      if (!me.admin && uiOpen === 'admin') closeUI();
      renderStatus(); renderHotbar(); renderVitals(); updateHand();
      if (uiOpen === 'inv') renderInventory();
      break;
    }
    case 'adminList': adminPlayers = m.players; if (uiOpen === 'admin') renderAdmin(); break;
    case 'adminResult': if (!m.ok) toast(m.error, true); break;
    case 'chat': chatLine(m); break;
    case 'teleport': P.pos.set(m.pos.x, m.pos.y, m.pos.z); P.vel.set(0, 0, 0); if (m.health != null) { health = m.health; if (me) me.health = health; renderVitals(); } break;
  }
}

function setAtmosphere(dim) {
  currentDim = dim || 'overworld';
  const clouds = scene.children.find((o) => o.material && o.material.map === scene.userData.clouds) || scene.userData.cloudMesh;
  if (dim === 'nether') {
    const c = new THREE.Color(0x4a1010);
    scene.background = c; scene.fog.color.copy(c); scene.fog.near = 12; scene.fog.far = 64;
    if (scene.userData.cloudMesh) scene.userData.cloudMesh.visible = false;
  } else if (dim === 'end') {
    const c = new THREE.Color(0x0a0818);
    scene.background = c; scene.fog.color.copy(c); scene.fog.near = 25; scene.fog.far = 110;
    if (scene.userData.cloudMesh) scene.userData.cloudMesh.visible = false;
  } else {
    scene.background = SKY; scene.fog.color.copy(SKY); scene.fog.far = LOAD_RADIUS * CHUNK + 8; scene.fog.near = scene.fog.far * 0.6;
    if (scene.userData.cloudMesh) scene.userData.cloudMesh.visible = true;
  }
  renderStatus();
}

const LOAD_RADIUS = matchMedia('(pointer: coarse)').matches ? 2 : 3, UNLOAD_RADIUS = LOAD_RADIUS + 2, WORLD_COORD_LIMIT = 1_000_000;
let streamCenterKey = null;
function chunkInsideWorld(cx, cz) {
  if (currentDim !== 'overworld' && (cx < 0 || cz < 0 || cx >= WORLD_CHUNKS || cz >= WORLD_CHUNKS)) return false;
  return Math.abs(cx * CHUNK) <= WORLD_COORD_LIMIT && Math.abs(cx * CHUNK + CHUNK - 1) <= WORLD_COORD_LIMIT &&
    Math.abs(cz * CHUNK) <= WORLD_COORD_LIMIT && Math.abs(cz * CHUNK + CHUNK - 1) <= WORLD_COORD_LIMIT;
}
function applyChunkEdits(chunk, edits) {
  for (const [index, id] of edits) if (Number.isInteger(index) && index >= 0 && index < chunk.length && Number.isInteger(id)) chunk[index] = id;
}
function dirtyAdjacentChunks(cx, cz) {
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const key = ci(cx + dx, cz + dz);
    if (meshes.has(key)) seams.add(key);
  }
}
function streamChunks() {
  if (!gen) return;
  const centerX = Math.floor(P.pos.x / CHUNK), centerZ = Math.floor(P.pos.z / CHUNK);
  streamCenterKey = ci(centerX, centerZ);
  const missing = [];
  for (let dz = -LOAD_RADIUS; dz <= LOAD_RADIUS; dz++) for (let dx = -LOAD_RADIUS; dx <= LOAD_RADIUS; dx++) {
    const cx = centerX + dx, cz = centerZ + dz, key = ci(cx, cz);
    if (!chunkInsideWorld(cx, cz)) continue;
    if (!chunks.has(key) && !queuedChunks.has(key)) {
      buildQueue.push([cx, cz]);
      queuedChunks.add(key);
    }
    if (!requestedChunks.has(key)) {
      requestedChunks.add(key);
      missing.push([cx, cz]);
    }
  }
  for (const key of chunks.keys()) {
    const [cx, cz] = key.split(',').map(Number);
    if (Math.max(Math.abs(cx - centerX), Math.abs(cz - centerZ)) <= UNLOAD_RADIUS) continue;
    const ms = meshes.get(key) || [];
    for (const mesh of ms) if (mesh) { scene.remove(mesh); mesh.geometry.dispose(); }
    meshes.delete(key);
    chunks.delete(key);
    seams.delete(key);
    lastChunk = null;
    requestedChunks.delete(key);
    dirty.delete(key);
    pendingChunkEdits.delete(key);
    dirtyAdjacentChunks(cx, cz);
  }
  buildQueue = buildQueue.filter(([cx, cz]) => {
    const key = ci(cx, cz);
    if (Math.max(Math.abs(cx - centerX), Math.abs(cz - centerZ)) <= UNLOAD_RADIUS) return true;
    queuedChunks.delete(key);
    requestedChunks.delete(key);
    pendingChunkEdits.delete(key);
    return false;
  });
  for (const key of requestedChunks) {
    const [cx, cz] = key.split(',').map(Number);
    if (Math.max(Math.abs(cx - centerX), Math.abs(cz - centerZ)) > UNLOAD_RADIUS) requestedChunks.delete(key);
  }
  buildQueue.sort((a, b) => Math.hypot(a[0] * CHUNK + 8 - P.pos.x, a[1] * CHUNK + 8 - P.pos.z) -
    Math.hypot(b[0] * CHUNK + 8 - P.pos.x, b[1] * CHUNK + 8 - P.pos.z));
  for (let i = 0; i < missing.length; i += 64) send({ t: 'chunks', list: missing.slice(i, i + 64) });
}

function rebuildWorld(seed, edits, dim, pos) {
  gen = createGenerator(seed, dim);
  setAtmosphere(dim);
  for (const ms of meshes.values()) for (const m of ms) if (m) { scene.remove(m); m.geometry.dispose(); }
  chunks.clear();
  lastChunk = null;
  meshes.clear();
  requestedChunks.clear();
  queuedChunks.clear();
  pendingChunkEdits.clear();
  dirty.clear();
  seams.clear();
  streamCenterKey = null;
  if (pos) P.pos.set(pos.x, pos.y, pos.z);
  P.vel.set(0, 0, 0);
  buildQueue = [];
  streamChunks();
}

function applyDimension(m) {
  toast('Измерение: ' + (DIMS[m.dim]?.name || m.dim));
  for (const id of [...remotes.keys()]) removeRemote(id);
  rebuildWorld(m.seed, m.edits, m.dim, m.pos);
  spawn = m.spawn;
  portalTimer = -2;
  for (const r of m.players || []) addRemote(r);
}

function startGame(m) {
  myId = m.id; me = m.player; applyBag(m.player, m.player); spawn = m.spawn;
  currentDim = m.dim || 'overworld';
  rebuildWorld(m.seed, m.edits, currentDim, m.pos);
  for (const r of m.players) addRemote(r);
  $('join').classList.add('hidden');
  $('hud').classList.remove('hidden');
  if (isTouch) { $('touch').classList.remove('hidden'); $('fsBtn').classList.remove('hidden'); setupOrientation(); }
  started = true;
  renderStatus(); renderHotbar(); renderVitals(); updateHand();
  if (!isTouch) $('pause').classList.remove('hidden');
  chatLine({ sys: true, kind: 'info', text: 'Добро пожаловать! T — чат, E — инвентарь и крафт, /help — команды' + (me.admin ? ', P — админ-панель' : '') + '. Портал в Ад: рамка из обсидиана 4×5. Верстак — для инструментов и брони.' });
  window.__game = { get me() { return me; }, get bag() { return bag; }, get health() { return health; }, get fps() { return fps; }, get dbg() { return { mouseL, target, breakProg, locked: document.pointerLockElement === renderer.domElement }; }, P, getBlock, remotes, get dim() { return currentDim; }, get ready() { return meshes.has(ci(Math.floor(P.pos.x / CHUNK), Math.floor(P.pos.z / CHUNK))); } };
}
let buildQueue = [];

// ======================= Главный цикл =======================
let last = performance.now(), sendT = 0, fpsT = 0, frames = 0, fps = 0, lastSent = '';
function frame(now) {
  requestAnimationFrame(frame);
  const rdt = Math.min(0.25, (now - last) / 1000), dt = Math.min(0.05, rdt); last = now;
  if (!started) return;
  // чёткость картинки: раз в 3 секунды смотрим на скорость и подстраиваемся
  if (!fpsFrom || rdt >= 0.25) { fpsFrom = now; fpsFrames = 0; }
  fpsFrames++;
  if (now - fpsFrom > 3000) {
    const fps = (fpsFrames * 1000) / (now - fpsFrom);
    const next = fps < 28 ? Math.max(Math.min(0.75, MAX_RATIO), ratio - 0.25) : fps > 50 ? Math.min(MAX_RATIO, ratio + 0.25) : ratio;
    if (next !== ratio) { ratio = next; renderer.setPixelRatio(ratio); }
    fpsFrom = now; fpsFrames = 0;
  }
  // построение мешей (несколько за кадр)
  const t0 = performance.now();
  while (buildQueue.length && performance.now() - t0 < 6) {
    const [cx, cz] = buildQueue.shift(), key = ci(cx, cz);
    queuedChunks.delete(key);
    let chunk = chunks.get(key);
    if (!chunk) { chunk = gen.generateChunk(cx, cz); chunks.set(key, chunk); }
    const edits = pendingChunkEdits.get(key);
    if (edits) { applyChunkEdits(chunk, edits); pendingChunkEdits.delete(key); }
    dirtyAdjacentChunks(cx, cz);
    buildChunk(cx, cz);
  }
  if (!buildQueue.length && !dirty.size && seams.size) dirty.add(seams.values().next().value);
  let n = 0;
  for (const k of dirty) {
    if (n++ >= 1) break;
    dirty.delete(k);
    const [cx, cz] = k.split(',').map(Number);
    if (chunks.has(k) && (meshes.has(k) || !buildQueue.length)) buildChunk(cx, cz);
  }

  const active = isTouch ? !uiOpen : document.pointerLockElement === renderer.domElement;
  if (!active) { for (const k in keys) keys[k] = false; mouseL = mouseR = false; }
  const playerChunk = ci(Math.floor(P.pos.x / CHUNK), Math.floor(P.pos.z / CHUNK));
  if (playerChunk !== streamCenterKey) streamChunks();
  const nearReady = meshes.has(playerChunk);
  if (nearReady) physics(dt);
  if (nearReady) {
    const bid = getBlock(Math.floor(P.pos.x), Math.floor(P.pos.y + 0.9), Math.floor(P.pos.z));
    if (bid === B.PORTAL || bid === B.END_PORTAL) {
      portalTimer += dt;
      if (portalTimer > 1.5) { send({ t: 'enterPortal' }); portalTimer = -8; }
    } else if (portalTimer > 0) portalTimer = 0;
    else portalTimer = Math.min(0, portalTimer + dt);
  }
  const eye = seat?.lie ? 0.35 : (P.sneak && !P.flying ? 1.32 : 1.62) * mySize;
  camera.position.set(P.pos.x, P.pos.y + eye, P.pos.z);
  eyePos.copy(camera.position);
  if (scene.userData.cloudMesh) scene.userData.cloudMesh.position.set(P.pos.x, 95, P.pos.z);
  camera.rotation.set(P.pitch, P.yaw, 0);
  updateView(dt);
  const tf = P.sprint && (P.vel.x ** 2 + P.vel.z ** 2) > 20 ? 80 : 70;
  if (Math.abs(camera.fov - tf) > 0.1) { camera.fov += (tf - camera.fov) * Math.min(1, dt * 8); camera.updateProjectionMatrix(); }
  if (active) interact(rdt); else { outline.visible = false; crackMesh.visible = false; target = active ? target : raycast(5); if (target) { outline.visible = true; outline.position.set(target.x + 0.5, target.y + 0.5, target.z + 0.5); } }
  // покачивание руки
  swing = Math.max(0, swing - dt * 4);
  const walk = P.onGround ? Math.hypot(P.vel.x, P.vel.z) : 0;
  const bob = Math.sin(now / 1000 * 10) * 0.02 * Math.min(1, walk / 4);
  hand.position.set(0.55 + bob, -0.5 - Math.abs(bob) - Math.sin(swing * Math.PI) * 0.15, -0.9 - Math.sin(swing * Math.PI) * 0.1);
  hand.rotation.x = -Math.sin(swing * Math.PI) * 0.6;
  glove.visible = bag?.armor?.[1]?.id === 263;
  glove.position.set(0.42 + bob, -0.31 - Math.abs(bob) - Math.sin(swing * Math.PI) * 0.12, -0.72 - Math.sin(swing * Math.PI) * 0.1);
  updateMeal(dt);
  updateDragon(dt);
  updateRemotes(dt);
  for (let i = shotEffects.length - 1; i >= 0; i--) {
    const effect = shotEffects[i];
    if (now >= effect.expires) {
      scene.remove(effect.line);
      effect.line.geometry.dispose();
      effect.line.material.dispose();
      shotEffects.splice(i, 1);
    }
  }
  scene.userData.clouds.offset.x += dt * 0.002;
  updateNight();
  updateSnow(dt);
  if (board) board.mesh.visible = currentDim === 'overworld';
  moveBots();
  showCoords();
  placeVideos();
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    b.t += rdt;
    b.ball.position.lerpVectors(b.from, b.to, Math.min(1, b.t / b.time));
    if (b.t >= b.time) { scene.remove(b.ball); bullets.splice(i, 1); }
  }
  // отправка позиции
  sendT += dt;
  if (sendT > 0.066) {
    sendT = 0;
    const moving = Math.hypot(P.vel.x, P.vel.z) > 0.5;
    const msg = { t: 'pos', x: +P.pos.x.toFixed(2), y: +P.pos.y.toFixed(2), z: +P.pos.z.toFixed(2), ry: +P.yaw.toFixed(2), rx: +P.pitch.toFixed(2), mv: moving ? 1 : 0, fl: P.flying ? 1 : 0 };
    const s = JSON.stringify(msg); if (s !== lastSent) { lastSent = s; ws.send(s); }
  }
  frames++; fpsT += dt;
  if (fpsT >= 0.5) { fps = Math.round(frames / fpsT); frames = 0; fpsT = 0; renderStatus();
    if (!$('debug').classList.contains('hidden')) $('debug').textContent = `FPS: ${fps}\nXYZ: ${P.pos.x.toFixed(1)} / ${P.pos.y.toFixed(1)} / ${P.pos.z.toFixed(1)}\nИгроков онлайн: ${remotes.size + 1}\nБлок: ${target ? BLOCKS[target.id].name + ' ' + target.x + ',' + target.y + ',' + target.z : '—'}`; }
  for (const o of mobs.values()) o.g.position.lerp(o.to, Math.min(1, dt * 8));
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);


function goFullscreen() {
  const el = document.documentElement;
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (req) req.call(el).catch(() => {});
  const o = screen.orientation || screen.mozOrientation;
  if (o && o.lock) o.lock('landscape').catch(() => {});
}
function setupOrientation() {
  const hint = $('rotateHint');
  const sync = () => {
    const portrait = matchMedia('(orientation: portrait)').matches;
    hint.classList.toggle('hidden', !portrait);
    hint.classList.toggle('show', portrait);
  };
  sync();
  matchMedia('(orientation: portrait)').addEventListener('change', sync);
  addEventListener('orientationchange', sync);
  $('fsBtn').onclick = goFullscreen;
  $('fsBtnHint').onclick = goFullscreen;
  // попытаться сразу
  goFullscreen();
}
if (isTouch) {
  document.querySelectorAll('#touch button[data-k=fs]').forEach((b) => b.addEventListener('touchstart', (e) => { e.preventDefault(); goFullscreen(); }));
}
