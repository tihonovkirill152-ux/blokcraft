// Предметы, инвентарь, рецепты, броня и правила добычи
import { B, BLOCKS, PLACEABLE, MECH_ITEMS } from './worldgen.js';

export const I = {
  STICK: 100, FLINT: 101, FLINT_STEEL: 102, COAL: 130, IRON_INGOT: 131, DIAMOND: 132,
  GOLD_INGOT: 133, NETHERITE_SCRAP: 134, NETHERITE_INGOT: 135,
  WOOD_PICK: 110, WOOD_AXE: 111, WOOD_SHOVEL: 112, WOOD_SWORD: 113,
  STONE_PICK: 114, STONE_AXE: 115, STONE_SHOVEL: 116, STONE_SWORD: 117,
  IRON_PICK: 118, IRON_AXE: 119, IRON_SHOVEL: 120, IRON_SWORD: 121,
  DIA_PICK: 122, DIA_AXE: 123, DIA_SHOVEL: 124, DIA_SWORD: 125,
  GOLD_PICK: 126, GOLD_AXE: 127, GOLD_SHOVEL: 128, GOLD_SWORD: 129,
  NETH_PICK: 140, NETH_AXE: 141, NETH_SHOVEL: 142, NETH_SWORD: 143,
  IRON_HELM: 200, IRON_CHEST: 201, IRON_LEGS: 202, IRON_BOOTS: 203,
  GOLD_HELM: 204, GOLD_CHEST: 205, GOLD_LEGS: 206, GOLD_BOOTS: 207,
  DIA_HELM: 208, DIA_CHEST: 209, DIA_LEGS: 210, DIA_BOOTS: 211,
  NETH_HELM: 212, NETH_CHEST: 213, NETH_LEGS: 214, NETH_BOOTS: 215,
  STEEL_SWORD: 216, PISTOL: 217, MOD_IRON_CHEST: 218, BULLET: 219, EGG_PIG: 220, EGG_COW: 221, EGG_SHEEP: 222,
};

export const DIMS = {
  overworld: { id: 'overworld', name: 'Обычный мир', short: 'Мир' },
  nether: { id: 'nether', name: 'Ад', short: 'Ад' },
  end: { id: 'end', name: 'Энд', short: 'Энд' },
  heaven: { id: 'heaven', name: 'Рай', short: 'Рай' },
};
export const DIM_IDS = Object.keys(DIMS);
export const isDim = (d) => !!DIMS[d];

// speed — множитель ломания; level — уровень добычи; dur — прочность
export const TIER = {
  wood: { speed: 2, level: 0, dur: 59 },
  stone: { speed: 4, level: 1, dur: 131 },
  iron: { speed: 6, level: 2, dur: 250 },
  gold: { speed: 12, level: 0, dur: 32 },
  diamond: { speed: 8, level: 3, dur: 1561 },
  netherite: { speed: 9, level: 3, dur: 2031 },
};
const TIER_RANK = { wood: 0, gold: 0, stone: 1, iron: 2, diamond: 3, netherite: 3 };

const ARMOR = {
  iron: { points: [2, 6, 5, 2], dur: [165, 240, 225, 195], color: 0xc0c0c0 },
  gold: { points: [2, 5, 3, 1], dur: [77, 112, 105, 91], color: 0xfcd55a },
  diamond: { points: [3, 8, 6, 3], dur: [363, 528, 495, 429], color: 0x37ead8 },
  netherite: { points: [3, 8, 6, 3], dur: [407, 592, 555, 481], color: 0x3a3035 },
};
const SLOT_NAMES = ['helmet', 'chestplate', 'leggings', 'boots'];
const ARMOR_RU = ['Шлем', 'Нагрудник', 'Поножи', 'Ботинки'];
const MAT_RU = { iron: 'Железн', gold: 'Золот', diamond: 'Алмазн', netherite: 'Незеритов' };
function adj(mat, slot) {
  const g = slot === 3 ? 'ые' : (slot === 1 ? 'ый' : (mat === 'netherite' || mat === 'diamond' ? (slot === 0 ? 'ый' : 'ые') : (slot === 0 ? 'ый' : 'ые')));
  // проще явно:
  const map = {
    iron: ['Железный шлем', 'Железный нагрудник', 'Железные поножи', 'Железные ботинки'],
    gold: ['Золотой шлем', 'Золотой нагрудник', 'Золотые поножи', 'Золотые ботинки'],
    diamond: ['Алмазный шлем', 'Алмазный нагрудник', 'Алмазные поножи', 'Алмазные ботинки'],
    netherite: ['Незеритовый шлем', 'Незеритовый нагрудник', 'Незеритовые поножи', 'Незеритовые ботинки'],
  };
  return map[mat][slot];
}

export function armorSpeedBonus(inv) {
  if (!isBagInv(inv)) return 0;
  return inv.armor.reduce((sum, st) => sum + (st ? (ITEMS[st.id]?.speedBonus || 0) : 0), 0);
}

export const ITEMS = {
  [I.STICK]: { name: 'Палка' },
  [I.FLINT]: { name: 'Кремень' },
  [I.FLINT_STEEL]: { name: 'Огниво', unstack: true, dur: 64 },
  [I.COAL]: { name: 'Уголь' },
  [I.IRON_INGOT]: { name: 'Железный слиток' },
  [I.DIAMOND]: { name: 'Алмаз' },
  [I.GOLD_INGOT]: { name: 'Золотой слиток' },
  [I.NETHERITE_SCRAP]: { name: 'Незеритовый лом' },
  [I.NETHERITE_INGOT]: { name: 'Незеритовый слиток' },
};

function addTool(id, name, tool, tier) {
  ITEMS[id] = { name, tool, tier, dur: TIER[tier].dur, unstack: true };
}
addTool(I.WOOD_PICK, 'Деревянная кирка', 'pickaxe', 'wood');
addTool(I.WOOD_AXE, 'Деревянный топор', 'axe', 'wood');
addTool(I.WOOD_SHOVEL, 'Деревянная лопата', 'shovel', 'wood');
addTool(I.WOOD_SWORD, 'Деревянный меч', 'sword', 'wood');
addTool(I.STONE_PICK, 'Каменная кирка', 'pickaxe', 'stone');
addTool(I.STONE_AXE, 'Каменный топор', 'axe', 'stone');
addTool(I.STONE_SHOVEL, 'Каменная лопата', 'shovel', 'stone');
addTool(I.STONE_SWORD, 'Каменный меч', 'sword', 'stone');
addTool(I.IRON_PICK, 'Железная кирка', 'pickaxe', 'iron');
addTool(I.IRON_AXE, 'Железный топор', 'axe', 'iron');
addTool(I.IRON_SHOVEL, 'Железная лопата', 'shovel', 'iron');
addTool(I.IRON_SWORD, 'Железный меч', 'sword', 'iron');
addTool(I.GOLD_PICK, 'Золотая кирка', 'pickaxe', 'gold');
addTool(I.GOLD_AXE, 'Золотой топор', 'axe', 'gold');
addTool(I.GOLD_SHOVEL, 'Золотая лопата', 'shovel', 'gold');
addTool(I.GOLD_SWORD, 'Золотой меч', 'sword', 'gold');
addTool(I.DIA_PICK, 'Алмазная кирка', 'pickaxe', 'diamond');
addTool(I.DIA_AXE, 'Алмазный топор', 'axe', 'diamond');
addTool(I.DIA_SHOVEL, 'Алмазная лопата', 'shovel', 'diamond');
addTool(I.DIA_SWORD, 'Алмазный меч', 'sword', 'diamond');
addTool(I.NETH_PICK, 'Незеритовая кирка', 'pickaxe', 'netherite');
addTool(I.NETH_AXE, 'Незеритовый топор', 'axe', 'netherite');
addTool(I.NETH_SHOVEL, 'Незеритовая лопата', 'shovel', 'netherite');
addTool(I.NETH_SWORD, 'Незеритовый меч', 'sword', 'netherite');

const ARMOR_IDS = [
  [I.IRON_HELM, I.IRON_CHEST, I.IRON_LEGS, I.IRON_BOOTS, 'iron'],
  [I.GOLD_HELM, I.GOLD_CHEST, I.GOLD_LEGS, I.GOLD_BOOTS, 'gold'],
  [I.DIA_HELM, I.DIA_CHEST, I.DIA_LEGS, I.DIA_BOOTS, 'diamond'],
  [I.NETH_HELM, I.NETH_CHEST, I.NETH_LEGS, I.NETH_BOOTS, 'netherite'],
];
for (const row of ARMOR_IDS) {
  const mat = row[4];
  for (let s = 0; s < 4; s++) {
    ITEMS[row[s]] = { name: adj(mat, s), armor: SLOT_NAMES[s], armorSlot: s, tier: mat, points: ARMOR[mat].points[s], dur: ARMOR[mat].dur[s], color: ARMOR[mat].color, unstack: true };
  }
}

export const TOOLS = Object.keys(ITEMS).map(Number).filter((id) => ITEMS[id].tool);
Object.assign(ITEMS, { 285: { name: 'Ведро' }, 286: { name: 'Ведро воды', unstack: true }, 287: { name: 'Ведро лавы', unstack: true }, 288: { name: 'Топорик выделения', unstack: true } });
Object.assign(ITEMS, { 238: { name: 'Мотоцикл' }, 239: { name: 'Снегоход' }, 258: { name: 'Лодка' }, 259: { name: 'Вертолёт' } });
// новые блюда (лечат) и напитки
export const NEW_FOOD = { 304: 4, 305: 4, 306: 4, 307: 4, 308: 4, 289: 8, 290: 6, 291: 9, 292: 3, 293: 4, 294: 9 };
export const DRINKS = { 295: 2, 296: 4, 297: 3, 298: 3, 299: 3, 300: 3, 301: 3, 302: 3, 303: 3 };
Object.assign(ITEMS, Object.fromEntries(['Пельмени', 'Блины', 'Оливье', 'Мандарин', 'Пряник', 'Борщ', 'Чай', 'Какао', 'Компот', 'Лимонад', 'Молоко', 'Апельсиновый сок'].map((name, i) => [289 + i, { name }])));
Object.assign(ITEMS, { 301: { name: 'Газировка «Кирилл-Кола»' }, 302: { name: 'Газировка «Апельсинка»' }, 303: { name: 'Газировка «Снежинка»' } });
Object.assign(ITEMS, { 304: { name: 'Чипсы солёные' }, 305: { name: 'Чипсы сметана и лук' }, 306: { name: 'Чипсы с паприкой' }, 307: { name: 'Чипсы сырные' }, 308: { name: 'Чипсы с крабом' } });
// яйца новых зверей, по порядку их видов (3–10)
export const ANIMAL_EGGS = [309, 310, 311, 312, 313, 314, 315, 316];
Object.assign(ITEMS, { 309: { name: 'Яйцо курицы' }, 310: { name: 'Яйцо пингвина' }, 311: { name: 'Яйцо оленя' }, 312: { name: 'Яйцо зайца' }, 313: { name: 'Яйцо лисы' }, 314: { name: 'Яйцо медведя' }, 315: { name: 'Яйцо черепахи' }, 316: { name: 'Яйцо белки' } });
Object.assign(ITEMS, { 283: { name: 'Ключ от транспорта', unstack: true }, 284: { name: 'Ключ от двери', unstack: true }, 317: { name: 'Замок' } });
Object.assign(ITEMS, { 262: { name: 'Военный шлем', armor: ['Шлем', 'Нагрудник', 'Поножи', 'Ботинки'][0], armorSlot: 0, points: 3, dur: 500, color: '#4b5320', unstack: true }, 263: { name: 'Военный жилет', armor: ['Шлем', 'Нагрудник', 'Поножи', 'Ботинки'][1], armorSlot: 1, points: 8, dur: 500, color: '#4b5320', unstack: true }, 264: { name: 'Военные штаны', armor: ['Шлем', 'Нагрудник', 'Поножи', 'Ботинки'][2], armorSlot: 2, points: 6, dur: 500, color: '#4b5320', unstack: true }, 265: { name: 'Военные берцы', armor: ['Шлем', 'Нагрудник', 'Поножи', 'Ботинки'][3], armorSlot: 3, points: 3, dur: 500, color: '#4b5320', unstack: true }, 266: { name: 'Нож', weapon: 'melee', damage: 12, range: 3.5, unstack: true }, 267: { name: 'Нож-бабочка', weapon: 'melee', damage: 16, range: 3.5, unstack: true }, 268: { name: 'Керамбит', weapon: 'melee', damage: 20, range: 3.5, unstack: true }, 270: { name: 'Зелье силы 1' }, 271: { name: 'Зелье силы 2' }, 272: { name: 'Зелье силы 3' }, 273: { name: 'Зелье силы 4' }, 274: { name: 'Зелье силы 5' }, 275: { name: 'Зелье невидимости 1:00' }, 276: { name: 'Зелье невидимости 5:00' }, 277: { name: 'Зелье невидимости 10:00' }, 278: { name: 'Зелье скорости 2:00' }, 279: { name: 'Зелье скорости 5:00' }, 280: { name: 'Зелье скорости 20:00' }, 281: { name: 'Зелье регенерации 2:00' }, 282: { name: 'Зелье защиты 5:00' }, });
export const ARMORS = Object.keys(ITEMS).map(Number).filter((id) => ITEMS[id].armor);
export const isTool = (id) => !!(ITEMS[id] && ITEMS[id].tool);
export const isArmor = (id) => !!(ITEMS[id] && ITEMS[id].armor != null);
export const isItem = (id) => !!ITEMS[id];
export function itemName(id) { return ITEMS[id]?.name || BLOCKS[id]?.name || ('Предмет ' + id); }
export function maxStack(id) { return (ITEMS[id]?.unstack || isTool(id) || isArmor(id)) ? 1 : 64; }
export function maxDur(id) { return ITEMS[id]?.dur || 0; }
export function stack(id, n = 1, dur) {
  const st = { id: +id, n: Math.max(0, n) };
  if (maxDur(id)) st.dur = dur != null ? dur : maxDur(id);
  return st;
}

Object.assign(ITEMS, { [I.BULLET]: { name: 'Патроны пистолета' }, 226: { name: 'Патроны винтовки' }, 227: { name: 'Патроны AK-47' }, 228: { name: 'Ракета базуки' }, 229: { name: 'Военная броня' }, 230: { name: 'Пульт' }, 231: { name: 'Хлеб' }, 232: { name: 'Жареное мясо' }, 233: { name: 'Машина' }, 234: { name: 'Телефон' }, 235: { name: 'Samsung Galaxy 11' }, 236: { name: 'iPhone 18' }, 237: { name: 'Планшет' }, [I.EGG_PIG]: { name: 'Яйцо свиньи' }, [I.EGG_COW]: { name: 'Яйцо коровы' }, [I.EGG_SHEEP]: { name: 'Яйцо овцы' }, 250: { name: 'Яблоко' }, 251: { name: 'Бургер' }, 252: { name: 'Пицца' }, 253: { name: 'Торт' }, 254: { name: 'Морковь' }, 255: { name: 'Суп' }, 256: { name: 'Арбуз' }, 257: { name: 'Мороженое' }, 246: { name: 'Щит' }, 247: { name: 'Тотем бессмертия' }, 248: { name: 'Катана', weapon: 'melee', damage: 30, range: 4 }, 249: { name: 'Орбитальный удар' }, 240: { name: 'Книга: Острота' }, 241: { name: 'Книга: Сила' }, 242: { name: 'Книга: Защита' }, 243: { name: 'Книга: Эффективность' }, 244: { name: 'Книга: Воспламенение' }, 245: { name: 'Книга: Регенерация' } });

export const GIVEABLE = [
  285, 286, 287,
  284,
  262, 263, 264, 265, 266, 267, 268, 270, 271, 272, 273, 274, 275, 276, 277, 278, 279, 280, 281, 282,
  246, 247, 248, 249, 250, 251, 252, 253, 254, 255, 256, 257,
  240, 241, 242, 243, 244, 245,
  I.BULLET, 226, 227, 228, 229, 230, 231, 232, 233, 238, 239, 258, 259, 234, 235, 236, 237, 289, 290, 291, 292, 293, 294, 295, 296, 297, 298, 299, 300, 301, 302, 303, 304, 305, 306, 307, 308, I.EGG_PIG, I.EGG_COW, I.EGG_SHEEP, 309, 310, 311, 312, 313, 314, 315, 316,
  I.WOOD_PICK, I.WOOD_AXE, I.WOOD_SHOVEL, I.WOOD_SWORD,
  I.STONE_PICK, I.STONE_AXE, I.STONE_SHOVEL, I.STONE_SWORD,
  I.IRON_PICK, I.IRON_AXE, I.IRON_SHOVEL, I.IRON_SWORD,
  I.GOLD_PICK, I.GOLD_AXE, I.GOLD_SHOVEL, I.GOLD_SWORD,
  I.DIA_PICK, I.DIA_AXE, I.DIA_SHOVEL, I.DIA_SWORD,
  I.NETH_PICK, I.NETH_AXE, I.NETH_SHOVEL, I.NETH_SWORD,
  I.IRON_HELM, I.IRON_CHEST, I.IRON_LEGS, I.IRON_BOOTS,
  I.GOLD_HELM, I.GOLD_CHEST, I.GOLD_LEGS, I.GOLD_BOOTS,
  I.DIA_HELM, I.DIA_CHEST, I.DIA_LEGS, I.DIA_BOOTS,
  I.NETH_HELM, I.NETH_CHEST, I.NETH_LEGS, I.NETH_BOOTS,
  I.FLINT_STEEL, I.STICK, I.COAL, I.IRON_INGOT, I.GOLD_INGOT, I.DIAMOND, I.FLINT,
  I.NETHERITE_SCRAP, I.NETHERITE_INGOT,
];

export const ITEM_ALIASES = {
  bullet: I.BULLET, ammo_rifle: 226, ammo_ak: 227, rocket: 228, egg_pig: I.EGG_PIG, egg_cow: I.EGG_COW, egg_sheep: I.EGG_SHEEP, egg_chicken: 309, egg_penguin: 310, egg_deer: 311, egg_hare: 312, egg_fox: 313, egg_bear: 314, egg_turtle: 315, egg_squirrel: 316, gun_rifle: 223, gun_ak47: 224, ak47: 224, gun_bazooka: 225, bazooka: 225,
  sword_steel: I.STEEL_SWORD, gun_pistol: I.PISTOL, chest_iron: I.MOD_IRON_CHEST,
  wood_pick: I.WOOD_PICK, wooden_pickaxe: I.WOOD_PICK, деревянная_кирка: I.WOOD_PICK, кирка: I.WOOD_PICK,
  wood_axe: I.WOOD_AXE, топор: I.WOOD_AXE, wood_shovel: I.WOOD_SHOVEL, лопата: I.WOOD_SHOVEL, wood_sword: I.WOOD_SWORD, меч: I.WOOD_SWORD,
  stone_pick: I.STONE_PICK, каменная_кирка: I.STONE_PICK, stone_axe: I.STONE_AXE, stone_shovel: I.STONE_SHOVEL, stone_sword: I.STONE_SWORD,
  iron_pick: I.IRON_PICK, железная_кирка: I.IRON_PICK, iron_axe: I.IRON_AXE, iron_shovel: I.IRON_SHOVEL, iron_sword: I.IRON_SWORD,
  gold_pick: I.GOLD_PICK, золотая_кирка: I.GOLD_PICK, gold_axe: I.GOLD_AXE, gold_shovel: I.GOLD_SHOVEL, gold_sword: I.GOLD_SWORD,
  diamond_pick: I.DIA_PICK, dia_pick: I.DIA_PICK, алмазная_кирка: I.DIA_PICK,
  diamond_axe: I.DIA_AXE, diamond_shovel: I.DIA_SHOVEL, diamond_sword: I.DIA_SWORD,
  netherite_pick: I.NETH_PICK, незеритовая_кирка: I.NETH_PICK, neth_pick: I.NETH_PICK,
  netherite_axe: I.NETH_AXE, netherite_shovel: I.NETH_SHOVEL, netherite_sword: I.NETH_SWORD,
  flint: I.FLINT_STEEL, огниво: I.FLINT_STEEL, flint_steel: I.FLINT_STEEL,
  stick: I.STICK, палка: I.STICK, coal: I.COAL, уголь: I.COAL,
  iron: I.IRON_INGOT, слиток: I.IRON_INGOT, diamond: I.DIAMOND, алмаз: I.DIAMOND,
  gold: I.GOLD_INGOT, золото: I.GOLD_INGOT, gold_ingot: I.GOLD_INGOT,
  netherite: I.NETHERITE_INGOT, незерит: I.NETHERITE_INGOT, netherite_ingot: I.NETHERITE_INGOT,
  netherite_scrap: I.NETHERITE_SCRAP, лом: I.NETHERITE_SCRAP,
  iron_helmet: I.IRON_HELM, iron_chest: I.IRON_CHEST, iron_legs: I.IRON_LEGS, iron_boots: I.IRON_BOOTS,
  золотой_шлем: I.GOLD_HELM, gold_helmet: I.GOLD_HELM, gold_chest: I.GOLD_CHEST, gold_legs: I.GOLD_LEGS, gold_boots: I.GOLD_BOOTS,
  diamond_helmet: I.DIA_HELM, алмазный_шлем: I.DIA_HELM, diamond_chest: I.DIA_CHEST, diamond_legs: I.DIA_LEGS, diamond_boots: I.DIA_BOOTS,
  netherite_helmet: I.NETH_HELM, незеритовый_шлем: I.NETH_HELM, netherite_chest: I.NETH_CHEST, netherite_legs: I.NETH_LEGS, netherite_boots: I.NETH_BOOTS,
};

export function toolClass(blockId) { return BLOCKS[blockId]?.tool || 'hand'; }

export function breakMultiplier(toolId, blockId) {
  const need = toolClass(blockId);
  const it = ITEMS[toolId];
  const speed = it?.tier ? TIER[it.tier].speed : 1;
  if (!it) return 1;
  if (it.tool === need) return speed;
  if (it.tool === 'sword' && need === 'axe') return Math.max(1.2, speed * 0.2);
  return 1;
}

export function canHarvest(toolId, blockId, creative) {
  if (creative) return true;
  const d = BLOCKS[blockId];
  if (!d) return false;
  if (d.unbreakable) return false;
  if (d.minTier) {
    const it = ITEMS[toolId];
    if (!it || it.tool !== (d.tool || 'pickaxe')) return false;
    return TIER[it.tier].level >= TIER[d.minTier].level;
  }
  if (d.needTool) {
    const it = ITEMS[toolId];
    return !!(it && it.tool === d.needTool);
  }
  return true;
}

export function dropFor(blockId, toolId, creative) {
  const d = BLOCKS[blockId];
  if (!d || d.liquid) return null;
  if (creative) return null;
  if (!canHarvest(toolId, blockId, false)) return null;
  if (d.drop === 0) return null;
  return d.drop ?? blockId;
}

export const STARTER = { [I.WOOD_PICK]: 1, [I.WOOD_AXE]: 1, [I.WOOD_SHOVEL]: 1, [I.WOOD_SWORD]: 1, [I.FLINT_STEEL]: 1, [I.STICK]: 8, [B.PLANKS]: 16 };

// ---------- инвентарь из слотов ----------
export function emptyInv() {
  return { slots: Array(27).fill(null), hotbar: Array(9).fill(null), armor: [null, null, null, null], craft: Array(4).fill(null), work: Array(9).fill(null) };
}
export function isBagInv(v) { return v && Array.isArray(v.slots) && Array.isArray(v.hotbar); }
export function bagOf(inv, where) {
  if (where === 'slots') return inv.slots;
  if (where === 'hotbar') return inv.hotbar;
  if (where === 'armor') return inv.armor;
  if (where === 'craft') return inv.craft;
  if (where === 'work') return inv.work;
  return null;
}
export function* iterStacks(inv, includeCraft = false) {
  yield* inv.hotbar; yield* inv.slots; yield* inv.armor;
  if (includeCraft) { yield* inv.craft; yield* inv.work; }
}
export function countsOf(inv) {
  const c = {};
  if (!isBagInv(inv)) {
    if (inv && typeof inv === 'object') for (const [k, n] of Object.entries(inv)) if (+k && n) c[k] = n;
    return c;
  }
  for (const st of iterStacks(inv, true)) if (st) c[st.id] = (c[st.id] || 0) + st.n;
  return c;
}
export function countOf(inv, id) { return countsOf(inv)[id] || 0; }

export function addToInv(inv, id, n = 1, dur) {
  if (!n) return 0;
  if (n < 0) return -takeFromInv(inv, id, -n);
  let left = n;
  const max = maxStack(id);
  const bags = [inv.hotbar, inv.slots];
  if (max > 1) {
    for (const bag of bags) for (let i = 0; i < bag.length && left; i++) {
      const s = bag[i];
      if (s && s.id === id && s.n < max) { const t = Math.min(max - s.n, left); s.n += t; left -= t; }
    }
  }
  for (const bag of bags) for (let i = 0; i < bag.length && left; i++) {
    if (!bag[i]) { const t = Math.min(max, left); bag[i] = stack(id, t, dur); left -= t; }
  }
  return n - left;
}
export function takeFromInv(inv, id, n = 1) {
  let need = n;
  for (const bag of [inv.hotbar, inv.slots, inv.craft, inv.work]) {
    for (let i = bag.length - 1; i >= 0 && need; i--) {
      const s = bag[i];
      if (!s || s.id !== id) continue;
      const t = Math.min(s.n, need);
      s.n -= t; need -= t;
      if (s.n <= 0) bag[i] = null;
    }
  }
  return n - need;
}

export function migrateInv(raw) {
  if (isBagInv(raw)) {
    const inv = emptyInv();
    inv.slots = raw.slots.slice(0, 27).concat(Array(27).fill(null)).slice(0, 27);
    inv.hotbar = raw.hotbar.slice(0, 9).concat(Array(9).fill(null)).slice(0, 9);
    inv.armor = (raw.armor || [null, null, null, null]).slice(0, 4).concat([null, null, null, null]).slice(0, 4);
    inv.craft = (raw.craft || Array(4).fill(null)).slice(0, 4).concat(Array(4).fill(null)).slice(0, 4);
    inv.work = (raw.work || Array(9).fill(null)).slice(0, 9).concat(Array(9).fill(null)).slice(0, 9);
    inv.off = raw.off || null; // левая рука
    inv.s1 = raw.s1 || null; inv.s2 = raw.s2 || null;
    return inv;
  }
  const inv = emptyInv();
  if (raw && typeof raw === 'object') {
    for (const [id, n] of Object.entries(raw)) if (Number(n) > 0) addToInv(inv, +id, Number(n));
  }
  return inv;
}

export function armorPoints(inv) {
  if (!isBagInv(inv)) return 0;
  let p = 0;
  for (const s of inv.armor) if (s && ITEMS[s.id]?.points) p += ITEMS[s.id].points;
  return p;
}
export function reduceDamage(raw, points) {
  const dmg = raw * (1 - Math.min(20, Math.max(0, points)) / 25);
  return Math.max(0.5, Math.round(dmg * 2) / 2); // минимум 0.5, шаг половины сердца, если урон был >0
}
export function damageAfterArmor(raw, inv) {
  if (raw <= 0) return 0;
  return reduceDamage(raw, armorPoints(inv));
}

export function wearStack(st, amount = 1) {
  if (!st || !maxDur(st.id)) return st;
  st.dur = (st.dur != null ? st.dur : maxDur(st.id)) - amount;
  if (st.dur <= 0) return null;
  return st;
}

export function wearHeld(inv, sel, amount = 1) {
  const s = inv.hotbar[sel];
  if (!s) return false;
  inv.hotbar[sel] = wearStack(s, amount);
  return !inv.hotbar[sel];
}

// ---------- клики по слотам ----------
function mergeOrSwap(bag, i, cursor, one) {
  const s = bag[i];
  if (!cursor) {
    if (!s) return { cursor: null };
    if (one && s.n > 1) { const n = Math.ceil(s.n / 2); cursor = stack(s.id, n, s.dur); s.n -= n; if (s.n <= 0) bag[i] = null; return { cursor }; }
    bag[i] = null; return { cursor: s };
  }
  if (!s) {
    if (one) { bag[i] = stack(cursor.id, 1, cursor.dur); cursor.n--; if (cursor.n <= 0) cursor = null; return { cursor }; }
    bag[i] = cursor; return { cursor: null };
  }
  if (s.id === cursor.id && maxStack(s.id) > 1) {
    const t = Math.min(maxStack(s.id) - s.n, one ? 1 : cursor.n);
    if (t > 0) { s.n += t; cursor.n -= t; if (cursor.n <= 0) cursor = null; return { cursor }; }
  }
  bag[i] = cursor; return { cursor: s };
}

function canGoArmor(st, idx) { return st && ITEMS[st.id]?.armorSlot === idx; }

function firstFit(bags, st, skipBag, skipIndex) {
  const max = maxStack(st.id);
  if (max > 1) {
    for (const bag of bags) for (let i = 0; i < bag.length; i++) {
      if (bag === skipBag && i === skipIndex) continue;
      if (bag[i] && bag[i].id === st.id && bag[i].n < max) return [bag, i];
    }
  }
  for (const bag of bags) for (let i = 0; i < bag.length; i++) {
    if (bag === skipBag && i === skipIndex) continue;
    if (!bag[i]) return [bag, i];
  }
  return null;
}

export function shiftMove(inv, where, index) {
  const bag = bagOf(inv, where);
  if (!bag) return false;
  let st = bag[index];
  if (!st) return false;
  if (where === 'armor') {
    const fit = firstFit([inv.hotbar, inv.slots], st, bag, index);
    if (!fit) return false;
    bag[index] = null;
    const [b, i] = fit;
    if (b[i] && b[i].id === st.id) { const t = Math.min(maxStack(st.id) - b[i].n, st.n); b[i].n += t; st.n -= t; if (st.n) inv.armor[index] = st; }
    else b[i] = st;
    return true;
  }
  if (isArmor(st.id) && !inv.armor[ITEMS[st.id].armorSlot]) {
    bag[index] = null;
    inv.armor[ITEMS[st.id].armorSlot] = st;
    return true;
  }
  const dest = where === 'hotbar' ? [inv.slots] : [inv.hotbar, inv.slots];
  const fit = firstFit(dest, st, bag, index);
  if (!fit) return false;
  bag[index] = null;
  const [b, i] = fit;
  if (b[i] && b[i].id === st.id) {
    const t = Math.min(maxStack(st.id) - b[i].n, st.n);
    b[i].n += t; st.n -= t;
    if (st.n) bag[index] = st;
  } else b[i] = st;
  return true;
}

export function clickSlot(inv, cursor, where, index, button = 0, shift = false) {
  if (where === 'trash') return { cursor: null }; // выбросить то, что взято
  if (where === 'split') { // ячейка-разделитель: стопка делится на две ячейки
    if (cursor && cursor.n > 1) {
      // прошлые половинки сначала возвращаются в инвентарь
      for (const k of ['s1', 's2']) {
        if (!inv[k]) continue;
        const list = [inv.slots, inv.hotbar].find((l) => l.some((v) => !v));
        if (!list) return { cursor };
        list[list.findIndex((v) => !v)] = inv[k]; inv[k] = null;
      }
      inv.s1 = { ...cursor, n: Math.ceil(cursor.n / 2) }; inv.s2 = { ...cursor, n: Math.floor(cursor.n / 2) };
      return { cursor: null };
    }
    if (cursor) return { cursor };
    const got = inv.s1 || null; inv.s1 = null; return { cursor: got };
  }
  if (where === 'split2') {
    if (cursor) return { cursor };
    const got = inv.s2 || null; inv.s2 = null; return { cursor: got };
  }
  if (where === 'drop') return { cursor: null, dropped: cursor }; // выкинуть на землю
  if (where === 'off') { // в левую руку кладут только щит или тотем
    if (cursor && cursor.id !== 246 && cursor.id !== 247) return { cursor };
    const old = inv.off || null;
    inv.off = cursor || null;
    return { cursor: old };
  }
  if (where === 'result' || where === 'wresult') {
    return takeResult(inv, cursor, where === 'wresult', shift);
  }
  const bag = bagOf(inv, where);
  if (!bag || index < 0 || index >= bag.length) return { cursor };
  if (shift) { shiftMove(inv, where, index); return { cursor }; }
  if (where === 'armor') {
    if (cursor && !canGoArmor(cursor, index) && bag[index]) {
      // swap only if cursor fits
    }
    if (cursor && !canGoArmor(cursor, index)) return { cursor };
  }
  const r = mergeOrSwap(bag, index, cursor, button === 2);
  return { cursor: r.cursor };
}

function gridItems(bag) { return bag.map((s) => (s ? s.id : 0)); }

function takeResult(inv, cursor, workbench, shift) {
  const bag = workbench ? inv.work : inv.craft;
  const size = workbench ? 3 : 2;
  const rec = matchRecipe(bag, size);
  if (!rec) return { cursor };
  const out = stack(rec.out.id, rec.out.n);
  if (cursor && (cursor.id !== out.id || cursor.n + out.n > maxStack(out.id))) return { cursor };
  const applyOnce = () => {
    const r = matchRecipe(bag, size);
    if (!r || r.id !== rec.id) return false;
    consumePattern(bag, size, r);
    return true;
  };
  if (!applyOnce()) return { cursor };
  if (shift) {
    let n = out.n;
    while (true) {
      const tmp = stack(out.id, n);
      if (!addToInv(inv, tmp.id, tmp.n, tmp.dur)) { /* leftover */ break; }
      if (!applyOnce()) break;
      n += out.n;
    }
    return { cursor };
  }
  if (!cursor) cursor = out;
  else cursor.n += out.n;
  return { cursor };
}

function consumePattern(bag, size, rec) {
  if (rec.in) {
    const need = {};
    for (const [id, n] of Object.entries(rec.in)) need[+id] = n;
    for (let i = 0; i < bag.length; i++) {
      if (!bag[i] || !need[bag[i].id]) continue;
      const t = Math.min(need[bag[i].id], bag[i].n);
      bag[i].n -= t; need[bag[i].id] -= t;
      if (bag[i].n <= 0) bag[i] = null;
    }
    return;
  }
  for (const i of rec.used) {
    if (!bag[i]) continue;
    bag[i].n--;
    if (bag[i].n <= 0) bag[i] = null;
  }
}

// ---------- рецепты ----------
function toolPat(mat, kind) {
  const s = I.STICK;
  if (kind === 'pick') return [[mat, mat, mat], [0, s, 0], [0, s, 0]];
  if (kind === 'axe') return [[mat, mat, 0], [mat, s, 0], [0, s, 0]];
  if (kind === 'shovel') return [[0, mat, 0], [0, s, 0], [0, s, 0]];
  if (kind === 'sword') return [[0, mat, 0], [0, mat, 0], [0, s, 0]];
}
function armorPat(mat, slot) {
  if (slot === 0) return [[mat, mat, mat], [mat, 0, mat], [0, 0, 0]];
  if (slot === 1) return [[mat, 0, mat], [mat, mat, mat], [mat, mat, mat]];
  if (slot === 2) return [[mat, mat, mat], [mat, 0, mat], [mat, 0, mat]];
  if (slot === 3) return [[0, 0, 0], [mat, 0, mat], [mat, 0, mat]];
}

const SHAPED = [];
function addShaped(id, name, pattern, out, table) { SHAPED.push({ id, name, pattern, out, table: !!table }); }

addShaped('planks', 'Доски ×4', [[B.LOG]], { id: B.PLANKS, n: 4 }, false);
addShaped('sticks', 'Палки ×4', [[B.PLANKS], [B.PLANKS]], { id: I.STICK, n: 4 }, false);
addShaped('table', 'Верстак', [[B.PLANKS, B.PLANKS], [B.PLANKS, B.PLANKS]], { id: B.CRAFTING_TABLE, n: 1 }, false);
addShaped('door', 'Дверь', [[B.PLANKS, B.PLANKS], [B.PLANKS, B.PLANKS], [B.PLANKS, B.PLANKS]], { id: B.DOOR, n: 1 }, true);
addShaped('dust', 'Искровая пыль ×8', [[I.IRON_INGOT, I.COAL]], { id: 63, n: 8 }, false);
addShaped('spark', 'Искровой блок', [[63, 63], [63, 63]], { id: 65, n: 1 }, false);
addShaped('button', 'Кнопка', [[B.STONE]], { id: 66, n: 1 }, false);
addShaped('lever', 'Рычаг', [[I.STICK], [B.COBBLE]], { id: 68, n: 1 }, false);
addShaped('observer', 'Наблюдатель', [[B.COBBLE, B.COBBLE, B.COBBLE], [63, 63, I.IRON_INGOT], [B.COBBLE, B.COBBLE, B.COBBLE]], { id: 70, n: 1 }, true);
addShaped('signal', 'Сигнальная лампа', [[null, 63, null], [63, B.GLASS, 63], [null, 63, null]], { id: 78, n: 1 }, true);
addShaped('lock', 'Замок', [[I.IRON_INGOT, I.IRON_INGOT], [I.IRON_INGOT, I.IRON_INGOT]], { id: 317, n: 1 }, false);
addShaped('bucket', 'Ведро', [[I.IRON_INGOT, null, I.IRON_INGOT], [null, I.IRON_INGOT, null]], { id: 285, n: 1 }, true);
addShaped('doorkey', 'Ключ от двери', [[I.IRON_INGOT, I.STICK]], { id: 284, n: 1 }, false);
addShaped('mil0', 'Военный шлем', [[I.IRON_INGOT, I.IRON_INGOT, I.IRON_INGOT], [I.IRON_INGOT, null, B.LEAVES]], { id: 262, n: 1 }, true);
addShaped('mil1', 'Военный жилет', [[I.IRON_INGOT, null, I.IRON_INGOT], [I.IRON_INGOT, B.LEAVES, I.IRON_INGOT], [I.IRON_INGOT, I.IRON_INGOT, I.IRON_INGOT]], { id: 263, n: 1 }, true);
addShaped('mil2', 'Военные штаны', [[I.IRON_INGOT, B.LEAVES, I.IRON_INGOT], [I.IRON_INGOT, null, I.IRON_INGOT], [I.IRON_INGOT, null, I.IRON_INGOT]], { id: 264, n: 1 }, true);
addShaped('mil3', 'Военные берцы', [[I.IRON_INGOT, null, I.IRON_INGOT], [B.LEAVES, null, B.LEAVES]], { id: 265, n: 1 }, true);
addShaped('knife', 'Нож', [[I.IRON_INGOT], [I.STICK]], { id: 266, n: 1 }, true);
addShaped('butterfly', 'Нож-бабочка', [[I.IRON_INGOT], [I.IRON_INGOT], [I.STICK]], { id: 267, n: 1 }, true);
addShaped('karambit', 'Керамбит', [[I.IRON_INGOT, I.IRON_INGOT], [null, I.STICK]], { id: 268, n: 1 }, true);
addShaped('str', 'Зелье силы 1', [[I.COAL], [B.GLASS]], { id: 270, n: 1 }, true);
addShaped('invis', 'Зелье невидимости 1:00', [[I.DIAMOND], [B.GLASS]], { id: 275, n: 1 }, true);
addShaped('speed', 'Зелье скорости 2:00', [[B.SAND], [B.GLASS]], { id: 278, n: 1 }, true);
addShaped('bed', 'Кровать', [[B.WOOL, B.WOOL, B.WOOL], [B.PLANKS, B.PLANKS, B.PLANKS]], { id: B.BED, n: 1 }, true);
addShaped('chest', 'Сундук', [[B.PLANKS, B.PLANKS, B.PLANKS], [B.PLANKS, null, B.PLANKS], [B.PLANKS, B.PLANKS, B.PLANKS]], { id: B.CHEST, n: 1 }, true);
addShaped('furnace', 'Печка', [[B.COBBLE, B.COBBLE, B.COBBLE], [B.COBBLE, null, B.COBBLE], [B.COBBLE, B.COBBLE, B.COBBLE]], { id: B.FURNACE, n: 1 }, true);
addShaped('bookshelf', 'Книжная полка', [[B.PLANKS, B.PLANKS, B.PLANKS], [I.STICK, I.STICK, I.STICK], [B.PLANKS, B.PLANKS, B.PLANKS]], { id: B.BOOKSHELF, n: 1 }, true);
addShaped('desk', 'Стол', [[B.PLANKS, B.PLANKS, B.PLANKS], [I.STICK, null, I.STICK]], { id: B.DESK, n: 1 }, true);
addShaped('lamp', 'Лампа', [[B.GLASS], [I.COAL], [I.STICK]], { id: B.LAMP, n: 1 }, false);

const toolSets = [
  ['wood', B.PLANKS, { pick: I.WOOD_PICK, axe: I.WOOD_AXE, shovel: I.WOOD_SHOVEL, sword: I.WOOD_SWORD }],
  ['stone', B.COBBLE, { pick: I.STONE_PICK, axe: I.STONE_AXE, shovel: I.STONE_SHOVEL, sword: I.STONE_SWORD }],
  ['iron', I.IRON_INGOT, { pick: I.IRON_PICK, axe: I.IRON_AXE, shovel: I.IRON_SHOVEL, sword: I.IRON_SWORD }],
  ['gold', I.GOLD_INGOT, { pick: I.GOLD_PICK, axe: I.GOLD_AXE, shovel: I.GOLD_SHOVEL, sword: I.GOLD_SWORD }],
  ['dia', I.DIAMOND, { pick: I.DIA_PICK, axe: I.DIA_AXE, shovel: I.DIA_SHOVEL, sword: I.DIA_SWORD }],
];
for (const [, mat, ids] of toolSets) {
  for (const k of ['pick', 'axe', 'shovel', 'sword']) addShaped(ITEMS[ids[k]] ? ITEMS[ids[k]].name : k, itemName(ids[k]), toolPat(mat, k), { id: ids[k], n: 1 }, true);
}
const armorSets = [
  [I.IRON_INGOT, [I.IRON_HELM, I.IRON_CHEST, I.IRON_LEGS, I.IRON_BOOTS]],
  [I.GOLD_INGOT, [I.GOLD_HELM, I.GOLD_CHEST, I.GOLD_LEGS, I.GOLD_BOOTS]],
  [I.DIAMOND, [I.DIA_HELM, I.DIA_CHEST, I.DIA_LEGS, I.DIA_BOOTS]],
];
for (const [mat, ids] of armorSets) for (let s = 0; s < 4; s++) addShaped(itemName(ids[s]), itemName(ids[s]), armorPat(mat, s), { id: ids[s], n: 1 }, true);

addShaped('gold_block', 'Золотой блок', [[I.GOLD_INGOT, I.GOLD_INGOT, I.GOLD_INGOT], [I.GOLD_INGOT, I.GOLD_INGOT, I.GOLD_INGOT], [I.GOLD_INGOT, I.GOLD_INGOT, I.GOLD_INGOT]], { id: B.GOLD, n: 1 }, true);

const SHAPELESS = [
  { id: 'flint_steel', name: 'Огниво', in: { [I.IRON_INGOT]: 1, [I.FLINT]: 1 }, out: { id: I.FLINT_STEEL, n: 1 }, table: false },
  { id: 'netherite_scrap', name: 'Незеритовый лом', in: { [B.ANCIENT_DEBRIS]: 1 }, out: { id: I.NETHERITE_SCRAP, n: 1 }, table: false },
  { id: 'netherite_ingot', name: 'Незеритовый слиток', in: { [I.NETHERITE_SCRAP]: 4, [I.GOLD_INGOT]: 4 }, out: { id: I.NETHERITE_INGOT, n: 1 }, table: true },
];
const UPGRADES = [
  [I.DIA_PICK, I.NETH_PICK], [I.DIA_AXE, I.NETH_AXE], [I.DIA_SHOVEL, I.NETH_SHOVEL], [I.DIA_SWORD, I.NETH_SWORD],
  [I.DIA_HELM, I.NETH_HELM], [I.DIA_CHEST, I.NETH_CHEST], [I.DIA_LEGS, I.NETH_LEGS], [I.DIA_BOOTS, I.NETH_BOOTS],
];
for (const [from, to] of UPGRADES) {
  SHAPELESS.push({ id: 'up_' + to, name: itemName(to), in: { [from]: 1, [I.NETHERITE_INGOT]: 1 }, out: { id: to, n: 1 }, table: true, upgrade: true });
}

function normalize(pattern) {
  // drop empty rows/cols, keep as rectangular 0-padded later
  const p = pattern.map((r) => r.map((x) => x || 0));
  return p;
}
function patternFits(grid, size, pat, ox, oy, mirror) {
  const h = pat.length, w = pat[0].length;
  if (oy + h > size || ox + w > size) return null;
  const used = [];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x;
    let need = 0;
    if (y >= oy && y < oy + h && x >= ox && x < ox + w) {
      const px = mirror ? (w - 1 - (x - ox)) : (x - ox);
      need = pat[y - oy][px] || 0;
    }
    const got = grid[i] || 0;
    if (need === 0) { if (got) return null; }
    else { if (got !== need) return null; used.push(i); }
  }
  return used;
}

export function matchRecipe(bag, size) {
  const grid = gridItems(bag);
  for (const rec of SHAPED) {
    if (rec.table && size < 3) continue;
    const pat = normalize(rec.pattern);
    const h = pat.length, w = pat[0].length;
    if (h > size || w > size) continue;
    for (let oy = 0; oy <= size - h; oy++) for (let ox = 0; ox <= size - w; ox++) {
      for (const mir of [false, true]) {
        const used = patternFits(grid, size, pat, ox, oy, mir);
        if (used) return { ...rec, used };
      }
    }
  }
  // shapeless
  const have = {};
  const used = [];
  for (let i = 0; i < grid.length; i++) if (grid[i]) { have[grid[i]] = (have[grid[i]] || 0) + (bag[i]?.n > 0 ? 1 : 0); used.push(i); }
  // shapeless counts unique cells, not stack size — each cell contributes 1 per craft if n>=1
  // For 4 scrap + 4 gold we need 8 cells or stacked? MC uses counts in the grid (stacks allowed). Use stack counts:
  const counts = {};
  const usedAll = [];
  for (let i = 0; i < bag.length; i++) if (bag[i]) { counts[bag[i].id] = (counts[bag[i].id] || 0) + bag[i].n; usedAll.push(i); }
  for (const rec of SHAPELESS) {
    if (rec.table && size < 3) continue;
    let ok = true;
    for (const [id, n] of Object.entries(rec.in)) if ((counts[id] || 0) < n) ok = false;
    for (const id of Object.keys(counts)) if (!rec.in[id] && !rec.in[+id]) ok = false;
    if (!ok) continue;
    // used: consume from cells, prefer listing all cells that contain ingredients
    return { ...rec, used: usedAll, out: rec.out };
  }
  return null;
}

export function peekCraft(inv, workbench) {
  const bag = workbench ? inv.work : inv.craft;
  const rec = matchRecipe(bag, workbench ? 3 : 2);
  return rec ? stack(rec.out.id, rec.out.n) : null;
}

// Совместимость со старым {t:'craft'} по id из списка (книга рецептов / тесты)
export const RECIPES = [
  { id: 'planks', name: 'Доски ×4', in: { [B.LOG]: 1 }, out: { [B.PLANKS]: 4 }, table: false },
  { id: 'sticks', name: 'Палки ×4', in: { [B.PLANKS]: 2 }, out: { [I.STICK]: 4 }, table: false },
  { id: 'table', name: 'Верстак', in: { [B.PLANKS]: 4 }, out: { [B.CRAFTING_TABLE]: 1 }, table: false },
  { id: 'dinner', name: 'Обеденный стол', in: { [B.PLANKS]: 3, [I.STICK]: 2 }, out: { [B.TABLE]: 1 }, table: false },
  { id: 'door', name: 'Дверь', in: { [B.PLANKS]: 6 }, out: { [B.DOOR]: 1 }, table: true },
  { id: 'dust', name: 'Искровая пыль ×8', in: { [I.IRON_INGOT]: 1, [I.COAL]: 1 }, out: { 63: 8 }, table: false },
  { id: 'spark', name: 'Искровой блок', in: { 63: 4 }, out: { 65: 1 }, table: false },
  { id: 'button', name: 'Кнопка', in: { [B.STONE]: 1 }, out: { 66: 1 }, table: false },
  { id: 'lever', name: 'Рычаг', in: { [I.STICK]: 1, [B.COBBLE]: 1 }, out: { 68: 1 }, table: false },
  { id: 'observer', name: 'Наблюдатель', in: { [B.COBBLE]: 6, 63: 2, [I.IRON_INGOT]: 1 }, out: { 70: 1 }, table: true },
  { id: 'signal', name: 'Сигнальная лампа', in: { 63: 4, [B.GLASS]: 1 }, out: { 78: 1 }, table: true },
  { id: 'lock', name: 'Замок', in: { [I.IRON_INGOT]: 4 }, out: { 317: 1 }, table: false },
  { id: 'bucket', name: 'Ведро', in: { [I.IRON_INGOT]: 3 }, out: { 285: 1 }, table: true },
  { id: 'doorkey', name: 'Ключ от двери', in: { [I.IRON_INGOT]: 1, [I.STICK]: 1 }, out: { 284: 1 }, table: false },
  { id: 'mil0', name: 'Военный шлем', in: { [I.IRON_INGOT]: 4, [B.LEAVES]: 1 }, out: { [262]: 1 }, table: true },
  { id: 'mil1', name: 'Военный жилет', in: { [I.IRON_INGOT]: 7, [B.LEAVES]: 1 }, out: { [263]: 1 }, table: true },
  { id: 'mil2', name: 'Военные штаны', in: { [I.IRON_INGOT]: 6, [B.LEAVES]: 1 }, out: { [264]: 1 }, table: true },
  { id: 'mil3', name: 'Военные берцы', in: { [I.IRON_INGOT]: 2, [B.LEAVES]: 2 }, out: { [265]: 1 }, table: true },
  { id: 'knife', name: 'Нож', in: { [I.IRON_INGOT]: 1, [I.STICK]: 1 }, out: { [266]: 1 }, table: true },
  { id: 'butterfly', name: 'Нож-бабочка', in: { [I.IRON_INGOT]: 2, [I.STICK]: 1 }, out: { [267]: 1 }, table: true },
  { id: 'karambit', name: 'Керамбит', in: { [I.IRON_INGOT]: 2, [I.STICK]: 1 }, out: { [268]: 1 }, table: true },
  { id: 'str', name: 'Зелье силы 1', in: { [I.COAL]: 1, [B.GLASS]: 1 }, out: { [270]: 1 }, table: true },
  { id: 'invis', name: 'Зелье невидимости 1:00', in: { [I.DIAMOND]: 1, [B.GLASS]: 1 }, out: { [275]: 1 }, table: true },
  { id: 'speed', name: 'Зелье скорости 2:00', in: { [B.SAND]: 1, [B.GLASS]: 1 }, out: { [278]: 1 }, table: true },
  { id: 'bed', name: 'Кровать', in: { [B.WOOL]: 3, [B.PLANKS]: 3 }, out: { [B.BED]: 1 }, table: true },
  { id: 'chest', name: 'Сундук', in: { [B.PLANKS]: 8 }, out: { [B.CHEST]: 1 }, table: true },
  { id: 'furnace', name: 'Печка', in: { [B.COBBLE]: 8 }, out: { [B.FURNACE]: 1 }, table: true },
  { id: 'bookshelf', name: 'Книжная полка', in: { [B.PLANKS]: 6, [I.STICK]: 3 }, out: { [B.BOOKSHELF]: 1 }, table: true },
  { id: 'desk', name: 'Стол', in: { [B.PLANKS]: 3, [I.STICK]: 2 }, out: { [B.DESK]: 1 }, table: true },
  { id: 'lamp', name: 'Лампа', in: { [B.GLASS]: 1, [I.COAL]: 1, [I.STICK]: 1 }, out: { [B.LAMP]: 1 }, table: false },
  { id: 'flint_steel', name: 'Огниво', in: { [I.IRON_INGOT]: 1, [I.FLINT]: 1 }, out: { [I.FLINT_STEEL]: 1 }, table: false },
  { id: 'netherite_scrap', name: 'Незеритовый лом', in: { [B.ANCIENT_DEBRIS]: 1 }, out: { [I.NETHERITE_SCRAP]: 1 }, table: false },
  { id: 'netherite_ingot', name: 'Незеритовый слиток', in: { [I.NETHERITE_SCRAP]: 4, [I.GOLD_INGOT]: 4 }, out: { [I.NETHERITE_INGOT]: 1 }, table: true },
  { id: 'netherite_pick', name: 'Незеритовая кирка', in: { [I.DIA_PICK]: 1, [I.NETHERITE_INGOT]: 1 }, out: { [I.NETH_PICK]: 1 }, table: true },
];
for (const [, , ids] of toolSets) {
  // book recipes omitted — верстак; оставляем только совместимость палок/досок
}
export function canCraft(inv, recipe, creative) {
  const c = isBagInv(inv) ? countsOf(inv) : inv;
  if (creative) return true;
  for (const [id, n] of Object.entries(recipe.in)) if ((c[id] || 0) < n) return false;
  return true;
}
export function applyCraft(inv, recipe, creative) {
  if (!canCraft(inv, recipe, creative)) return false;
  if (isBagInv(inv)) {
    if (!creative) for (const [id, n] of Object.entries(recipe.in)) takeFromInv(inv, +id, n);
    const outId = recipe.out.id ?? +Object.keys(recipe.out)[0];
    const outN = recipe.out.n ?? recipe.out[outId];
    addToInv(inv, outId, outN);
    return true;
  }
  if (!creative) {
    for (const [id, n] of Object.entries(recipe.in)) { inv[id] = (inv[id] || 0) - n; if (inv[id] <= 0) delete inv[id]; }
  }
  if (recipe.out.id) inv[recipe.out.id] = (inv[recipe.out.id] || 0) + recipe.out.n;
  else for (const [id, n] of Object.entries(recipe.out)) inv[id] = (inv[id] || 0) + n;
  return true;
}

export function returnCraftItems(inv) {
  for (const key of ['craft', 'work']) {
    const bag = inv[key];
    for (let i = 0; i < bag.length; i++) {
      if (!bag[i]) continue;
      const left = bag[i].n - addToInv(inv, bag[i].id, bag[i].n, bag[i].dur);
      bag[i] = left > 0 ? stack(bag[i].id, left, bag[i].dur) : null;
    }
  }
}

export const CREATIVE_TABS = [
  { id: 'blocks', name: 'Блоки', ids: PLACEABLE.filter((i) => !MECH_ITEMS.includes(i)) },
  { id: 'mech', name: 'Механизмы', ids: MECH_ITEMS },
  { id: 'tools', name: 'Инструменты', ids: [...TOOLS, 248, 249, 266, 267, 268, 284] },
  { id: 'armor', name: 'Броня', ids: [...ARMORS, 229, 246, 247] },
  { id: 'food', name: 'Еда', ids: [304, 305, 306, 307, 308, 301, 302, 303, 289, 290, 291, 292, 293, 294, 295, 296, 297, 298, 299, 300, 231, 232, 250, 251, 252, 253, 254, 255, 256, 257] },
  { id: 'potions', name: 'Зелья', ids: [270, 271, 272, 273, 274, 275, 276, 277, 278, 279, 280, 281, 282] },
  { id: 'ench', name: 'Чары', ids: [240, 241, 242, 243, 244, 245] },
  { id: 'items', name: 'Предметы', ids: [317, 284, 285, 286, 287, I.BULLET, 226, 227, 228, 229, 230, 231, 232, 233, 238, 239, 258, 259, 234, 235, 236, 237, I.EGG_PIG, I.EGG_COW, I.EGG_SHEEP, 309, 310, 311, 312, 313, 314, 315, 316, I.STICK, I.FLINT, I.FLINT_STEEL, I.COAL, I.IRON_INGOT, I.GOLD_INGOT, I.DIAMOND, I.NETHERITE_SCRAP, I.NETHERITE_INGOT] },
];

export function registerModItems(definitions) {
  if (!definitions || !Array.isArray(definitions.weapons) || !Array.isArray(definitions.armor)) {
    throw new Error('Некорректный mods.json: нужны массивы weapons и armor');
  }
  const seenIds = new Set();
  const add = (mod, kind) => {
    if (!mod || typeof mod.id !== 'string' || !/^[a-z][a-z0-9_]*$/.test(mod.id) ||
        !Number.isSafeInteger(mod.gameId) || mod.gameId <= 0 || ITEMS[mod.gameId] || BLOCKS[mod.gameId] ||
        ITEM_ALIASES[mod.id] !== mod.gameId || seenIds.has(mod.gameId) ||
        typeof mod.name !== 'string' || !mod.name.trim()) {
      throw new Error(`Некорректный предмет в mods.json: ${mod?.id || 'без id'}`);
    }
    seenIds.add(mod.gameId);
    const bounded = (value, max) => Number.isFinite(value) && value > 0 && value <= max;
    let item;
    if (kind === 'weapon') {
      if (!['melee', 'ranged'].includes(mod.type) || !bounded(mod.damage, 100) ||
          !bounded(mod.range, 100) || (mod.durability != null && !bounded(mod.durability, 100000))) {
        throw new Error(`Некорректные характеристики оружия в mods.json: ${mod.id}`);
      }
      item = {
        name: mod.name,
        weapon: mod.type,
        damage: mod.damage,
        range: mod.range,
        ...(mod.type === 'melee' ? { tool: 'sword', tier: 'iron' } : {}),
        ...(mod.durability ? { dur: mod.durability } : {}),
        unstack: true,
      };
      TOOLS.push(mod.gameId);
      if (mod.type === 'melee') ITEM_ALIASES.steel_sword = mod.gameId;
      else if (mod.id === 'gun_pistol') ITEM_ALIASES.pistol = mod.gameId;
    } else {
      const armorSlot = SLOT_NAMES.indexOf(mod.slot);
      if (armorSlot < 0 || !bounded(mod.defense, 20) ||
          !Number.isFinite(mod.speedBonus) || mod.speedBonus < 0 || mod.speedBonus > 10 ||
          !bounded(mod.durability, 100000) || typeof mod.color !== 'string' || !/^#[\da-f]{6}$/i.test(mod.color)) {
        throw new Error(`Некорректные характеристики брони в mods.json: ${mod.id}`);
      }
      item = {
        name: mod.name,
        armor: SLOT_NAMES[armorSlot],
        armorSlot,
        tier: 'iron',
        points: mod.defense,
        defense: mod.defense,
        speedBonus: mod.speedBonus,
        dur: mod.durability,
        color: Number.parseInt(mod.color.slice(1), 16),
        unstack: true,
      };
      ARMORS.push(mod.gameId);
    }
    ITEMS[mod.gameId] = item;
    GIVEABLE.push(mod.gameId);
  };
  for (const weapon of definitions.weapons) add(weapon, 'weapon');
  for (const armor of definitions.armor) add(armor, 'armor');
}

export function parseItem(v) {
  if (v == null) return NaN;
  if (typeof v === 'number') return v;
  const s = String(v).trim().toLowerCase().replace(/\s+/g, '_');
  if (ITEM_ALIASES[s] != null) return ITEM_ALIASES[s];
  const n = Number(s);
  return Number.isInteger(n) ? n : NaN;
}
export { TIER_RANK, ARMOR, SLOT_NAMES };
export const MAX_HEALTH = 20;
