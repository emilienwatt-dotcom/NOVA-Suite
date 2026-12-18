// For the item types this game implements, material counts and patterns follow
// Mojang's Minecraft behavior-pack recipes:
// https://github.com/Mojang/bedrock-samples/tree/main/behavior_pack/recipes
// The game's IDs log/planks/table mean oak log/oak planks/crafting table.
// Extra Minecraft material variants are deliberately limited to supported items.

function recipe(id, pattern, key, count = 1) {
  return Object.freeze({
    id,
    pattern: Object.freeze(pattern),
    key: Object.freeze(key),
    output: Object.freeze({item: id, count}),
  });
}

export const RECIPES = Object.freeze([
  recipe('planks', ['L'], {L: 'log'}, 4),
  recipe('stick', ['P', 'P'], {P: 'planks'}, 4),
  recipe('table', ['PP', 'PP'], {P: 'planks'}),
  recipe('wooden_pickaxe', ['PPP', ' S ', ' S '], {P: 'planks', S: 'stick'}),
  recipe('stone_pickaxe', ['CCC', ' S ', ' S '], {C: 'cobblestone', S: 'stick'}),
  recipe('wooden_axe', ['PP', 'PS', ' S'], {P: 'planks', S: 'stick'}),
  recipe('stone_axe', ['CC', 'CS', ' S'], {C: 'cobblestone', S: 'stick'}),
  recipe('wooden_sword', ['P', 'P', 'S'], {P: 'planks', S: 'stick'}),
  recipe('stone_sword', ['C', 'C', 'S'], {C: 'cobblestone', S: 'stick'}),
  recipe('furnace', ['CCC', 'C C', 'CCC'], {C: 'cobblestone'}),
  recipe('stone_bricks', ['SS', 'SS'], {S: 'stone'}, 4),
  recipe('torch', ['C', 'S'], {C: 'coal', S: 'stick'}, 4),
]);

export const SMELTING = Object.freeze({
  cobblestone: Object.freeze({item: 'stone', count: 1}),
  raw_beef: Object.freeze({item: 'cooked_beef', count: 1}),
});

export const FUEL = Object.freeze({coal: 8});

const recipesById = new Map(RECIPES.map(value => [value.id, value]));

export function getRecipe(id) {
  return recipesById.get(id) ?? null;
}

const invalid = Symbol('invalid craft slot');

function slotItem(entry) {
  if (entry === null || entry === undefined || entry === '') return null;
  if (typeof entry === 'string') return entry;
  if (typeof entry === 'object') {
    const item = entry.item ?? entry.type;
    if (typeof item === 'string' && item && Number.isInteger(entry.count) && entry.count > 0) {
      return item;
    }
  }
  return invalid;
}

function normalizeGrid(grid, width, height) {
  if (width !== height || ![2, 3].includes(width) ||
      !Array.isArray(grid) || grid.length !== width * height) {
    return null;
  }
  const items = Array.from(grid, slotItem);
  return items.includes(invalid) ? null : items;
}

function checkPattern(candidate, items, width, height) {
  const pattern = candidate.pattern;
  const patternHeight = pattern.length;
  const patternWidth = pattern[0].length;
  if (patternWidth > width || patternHeight > height) return null;
  for (let top = 0; top <= height - patternHeight; top++) {
    for (let left = 0; left <= width - patternWidth; left++) {
      for (const mirrored of [false, true]) {
        const slots = [];
        let fits = true;
        for (let index = 0; index < items.length; index++) {
          const x = index % width - left;
          const y = Math.floor(index / width) - top;
          const symbol = x >= 0 && x < patternWidth && y >= 0 && y < patternHeight
            ? pattern[y][mirrored ? patternWidth - 1 - x : x]
            : ' ';
          const required = symbol === ' ' ? null : candidate.key[symbol];
          if (required !== items[index]) {
            fits = false;
            break;
          }
          if (required !== null) slots.push(index);
        }
        if (fits) return slots;
      }
    }
  }
  return null;
}

// Lightly reusable pattern matcher for tests (especially asymmetric patterns)
// and future first-party recipes. The result is in row-major order.
export function matchingSlots(candidate, grid, width = 3, height = width) {
  const items = normalizeGrid(grid, width, height);
  if (!items || !Array.isArray(candidate?.pattern) ||
      typeof candidate.pattern[0] !== 'string' || !candidate.pattern[0].length ||
      !candidate.pattern.every(row =>
        typeof row === 'string' && row.length === candidate.pattern[0].length) ||
      !candidate.key || typeof candidate.key !== 'object') {
    return null;
  }
  const slots = checkPattern(candidate, items, width, height);
  return slots?.length ? slots : null;
}

// Flat row-major grid. Empty slots are null/undefined/"". Each matched slot
// consumes one item, even if it holds a stack. Calling this never mutates it.
export function matchRecipe(grid, width = 3, height = width) {
  const items = normalizeGrid(grid, width, height);
  if (!items) return null;
  for (const candidate of RECIPES) {
    const slots = checkPattern(candidate, items, width, height);
    if (slots) return {id: candidate.id, output: candidate.output, slots};
  }
  return null;
}
