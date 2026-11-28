// Предметы, инструменты, рецепты и правила добычи (общее для сервера и клиента)
import { B, BLOCKS } from './worldgen.js';

export const I = {
  STICK: 100, FLINT: 101, FLINT_STEEL: 102, COAL: 130, IRON_INGOT: 131, DIAMOND: 132,
  WOOD_PICK: 110, WOOD_AXE: 111, WOOD_SHOVEL: 112, WOOD_SWORD: 113,
  STONE_PICK: 114, STONE_AXE: 115, STONE_SHOVEL: 116, STONE_SWORD: 117,
  IRON_PICK: 118, IRON_AXE: 119, IRON_SHOVEL: 120, IRON_SWORD: 121,
  DIA_PICK: 122, DIA_AXE: 123, DIA_SHOVEL: 124, DIA_SWORD: 125,
};

export const DIMS = {
  overworld: { id: 'overworld', name: 'Обычный мир', short: 'Мир' },
  nether: { id: 'nether', name: 'Ад', short: 'Ад' },
  end: { id: 'end', name: 'Энд', short: 'Энд' },
};
export const DIM_IDS = Object.keys(DIMS);
export const isDim = (d) => !!DIMS[d];

const TIER = { wood: 2, stone: 4, iron: 6, diamond: 8 };
export const ITEMS = {
  [I.STICK]: { name: 'Палка' },
  [I.FLINT]: { name: 'Кремень' },
  [I.FLINT_STEEL]: { name: 'Огниво' },
  [I.COAL]: { name: 'Уголь' },
  [I.IRON_INGOT]: { name: 'Железный слиток' },
  [I.DIAMOND]: { name: 'Алмаз' },
  [I.WOOD_PICK]: { name: 'Деревянная кирка', tool: 'pickaxe', tier: 'wood' },
  [I.WOOD_AXE]: { name: 'Деревянный топор', tool: 'axe', tier: 'wood' },
  [I.WOOD_SHOVEL]: { name: 'Деревянная лопата', tool: 'shovel', tier: 'wood' },
  [I.WOOD_SWORD]: { name: 'Деревянный меч', tool: 'sword', tier: 'wood' },
  [I.STONE_PICK]: { name: 'Каменная кирка', tool: 'pickaxe', tier: 'stone' },
  [I.STONE_AXE]: { name: 'Каменный топор', tool: 'axe', tier: 'stone' },
  [I.STONE_SHOVEL]: { name: 'Каменная лопата', tool: 'shovel', tier: 'stone' },
  [I.STONE_SWORD]: { name: 'Каменный меч', tool: 'sword', tier: 'stone' },
  [I.IRON_PICK]: { name: 'Железная кирка', tool: 'pickaxe', tier: 'iron' },
  [I.IRON_AXE]: { name: 'Железный топор', tool: 'axe', tier: 'iron' },
  [I.IRON_SHOVEL]: { name: 'Железная лопата', tool: 'shovel', tier: 'iron' },
  [I.IRON_SWORD]: { name: 'Железный меч', tool: 'sword', tier: 'iron' },
  [I.DIA_PICK]: { name: 'Алмазная кирка', tool: 'pickaxe', tier: 'diamond' },
  [I.DIA_AXE]: { name: 'Алмазный топор', tool: 'axe', tier: 'diamond' },
  [I.DIA_SHOVEL]: { name: 'Алмазная лопата', tool: 'shovel', tier: 'diamond' },
  [I.DIA_SWORD]: { name: 'Алмазный меч', tool: 'sword', tier: 'diamond' },
};

export const TOOLS = Object.keys(ITEMS).map(Number).filter((id) => ITEMS[id].tool);
export const isTool = (id) => !!(ITEMS[id] && ITEMS[id].tool);
export const isItem = (id) => !!ITEMS[id];
export function itemName(id) { return ITEMS[id]?.name || BLOCKS[id]?.name || ('Предмет ' + id); }

export const GIVEABLE = [
  I.WOOD_PICK, I.WOOD_AXE, I.WOOD_SHOVEL, I.WOOD_SWORD,
  I.STONE_PICK, I.STONE_AXE, I.STONE_SHOVEL, I.STONE_SWORD,
  I.IRON_PICK, I.IRON_AXE, I.IRON_SHOVEL, I.IRON_SWORD,
  I.DIA_PICK, I.DIA_AXE, I.DIA_SHOVEL, I.DIA_SWORD,
  I.FLINT_STEEL, I.STICK, I.COAL, I.IRON_INGOT, I.DIAMOND, I.FLINT,
];

export const ITEM_ALIASES = {
  wood_pick: I.WOOD_PICK, wooden_pickaxe: I.WOOD_PICK, деревянная_кирка: I.WOOD_PICK, кирка: I.WOOD_PICK,
  wood_axe: I.WOOD_AXE, топор: I.WOOD_AXE, wood_shovel: I.WOOD_SHOVEL, лопата: I.WOOD_SHOVEL, wood_sword: I.WOOD_SWORD, меч: I.WOOD_SWORD,
  stone_pick: I.STONE_PICK, каменная_кирка: I.STONE_PICK, stone_axe: I.STONE_AXE, stone_shovel: I.STONE_SHOVEL, stone_sword: I.STONE_SWORD,
  iron_pick: I.IRON_PICK, железная_кирка: I.IRON_PICK, iron_axe: I.IRON_AXE, iron_shovel: I.IRON_SHOVEL, iron_sword: I.IRON_SWORD,
  diamond_pick: I.DIA_PICK, dia_pick: I.DIA_PICK, алмазная_кирка: I.DIA_PICK,
  diamond_axe: I.DIA_AXE, diamond_shovel: I.DIA_SHOVEL, diamond_sword: I.DIA_SWORD,
  flint: I.FLINT_STEEL, огниво: I.FLINT_STEEL, flint_steel: I.FLINT_STEEL,
  stick: I.STICK, палка: I.STICK, coal: I.COAL, уголь: I.COAL,
  iron: I.IRON_INGOT, слиток: I.IRON_INGOT, diamond: I.DIAMOND, алмаз: I.DIAMOND,
};

export function toolClass(blockId) {
  const d = BLOCKS[blockId];
  return d?.tool || 'hand';
}

export function breakMultiplier(toolId, blockId) {
  const need = toolClass(blockId);
  const it = ITEMS[toolId];
  const tier = it?.tier ? TIER[it.tier] : 1;
  if (!it) return 1;
  if (it.tool === need) return tier;
  if (it.tool === 'sword' && need === 'axe') return Math.max(1.2, tier * 0.2);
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
    return TIER[it.tier] >= TIER[d.minTier];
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
  if (creative) return null; // в креативе дропа нет
  if (!canHarvest(toolId, blockId, false)) return null;
  if (d.drop === 0) return null;
  return d.drop ?? blockId;
}

export const STARTER = { [I.WOOD_PICK]: 1, [I.WOOD_AXE]: 1, [I.WOOD_SHOVEL]: 1, [I.WOOD_SWORD]: 1, [I.FLINT_STEEL]: 1, [I.STICK]: 8, [B.PLANKS]: 16 };

export const RECIPES = [
  { id: 'planks', name: 'Доски ×4', in: { [B.LOG]: 1 }, out: { [B.PLANKS]: 4 } },
  { id: 'sticks', name: 'Палки ×4', in: { [B.PLANKS]: 2 }, out: { [I.STICK]: 4 } },
  { id: 'wood_pick', name: 'Деревянная кирка', in: { [B.PLANKS]: 3, [I.STICK]: 2 }, out: { [I.WOOD_PICK]: 1 } },
  { id: 'wood_axe', name: 'Деревянный топор', in: { [B.PLANKS]: 3, [I.STICK]: 2 }, out: { [I.WOOD_AXE]: 1 } },
  { id: 'wood_shovel', name: 'Деревянная лопата', in: { [B.PLANKS]: 1, [I.STICK]: 2 }, out: { [I.WOOD_SHOVEL]: 1 } },
  { id: 'wood_sword', name: 'Деревянный меч', in: { [B.PLANKS]: 2, [I.STICK]: 1 }, out: { [I.WOOD_SWORD]: 1 } },
  { id: 'stone_pick', name: 'Каменная кирка', in: { [B.COBBLE]: 3, [I.STICK]: 2 }, out: { [I.STONE_PICK]: 1 } },
  { id: 'stone_axe', name: 'Каменный топор', in: { [B.COBBLE]: 3, [I.STICK]: 2 }, out: { [I.STONE_AXE]: 1 } },
  { id: 'stone_shovel', name: 'Каменная лопата', in: { [B.COBBLE]: 1, [I.STICK]: 2 }, out: { [I.STONE_SHOVEL]: 1 } },
  { id: 'stone_sword', name: 'Каменный меч', in: { [B.COBBLE]: 2, [I.STICK]: 1 }, out: { [I.STONE_SWORD]: 1 } },
  { id: 'iron_pick', name: 'Железная кирка', in: { [I.IRON_INGOT]: 3, [I.STICK]: 2 }, out: { [I.IRON_PICK]: 1 } },
  { id: 'iron_axe', name: 'Железный топор', in: { [I.IRON_INGOT]: 3, [I.STICK]: 2 }, out: { [I.IRON_AXE]: 1 } },
  { id: 'iron_shovel', name: 'Железная лопата', in: { [I.IRON_INGOT]: 1, [I.STICK]: 2 }, out: { [I.IRON_SHOVEL]: 1 } },
  { id: 'iron_sword', name: 'Железный меч', in: { [I.IRON_INGOT]: 2, [I.STICK]: 1 }, out: { [I.IRON_SWORD]: 1 } },
  { id: 'dia_pick', name: 'Алмазная кирка', in: { [I.DIAMOND]: 3, [I.STICK]: 2 }, out: { [I.DIA_PICK]: 1 } },
  { id: 'dia_axe', name: 'Алмазный топор', in: { [I.DIAMOND]: 3, [I.STICK]: 2 }, out: { [I.DIA_AXE]: 1 } },
  { id: 'dia_shovel', name: 'Алмазная лопата', in: { [I.DIAMOND]: 1, [I.STICK]: 2 }, out: { [I.DIA_SHOVEL]: 1 } },
  { id: 'dia_sword', name: 'Алмазный меч', in: { [I.DIAMOND]: 2, [I.STICK]: 1 }, out: { [I.DIA_SWORD]: 1 } },
  { id: 'flint_steel', name: 'Огниво', in: { [I.IRON_INGOT]: 1, [I.FLINT]: 1 }, out: { [I.FLINT_STEEL]: 1 } },
];

export function canCraft(inv, recipe, creative) {
  if (creative) return true;
  for (const [id, n] of Object.entries(recipe.in)) if ((inv[id] || 0) < n) return false;
  return true;
}
export function applyCraft(inv, recipe, creative) {
  if (!canCraft(inv, recipe, creative)) return false;
  if (!creative) {
    for (const [id, n] of Object.entries(recipe.in)) {
      inv[id] = (inv[id] || 0) - n;
      if (inv[id] <= 0) delete inv[id];
    }
  }
  for (const [id, n] of Object.entries(recipe.out)) inv[id] = (inv[id] || 0) + n;
  return true;
}

const TIER_RANK = { wood: 1, stone: 2, iron: 3, diamond: 4 };
export function parseItem(v) {
  if (v == null) return NaN;
  if (typeof v === 'number') return v;
  const s = String(v).trim().toLowerCase().replace(/\s+/g, '_');
  if (ITEM_ALIASES[s] != null) return ITEM_ALIASES[s];
  const n = Number(s);
  return Number.isInteger(n) ? n : NaN;
}
export { TIER_RANK, TIER };
