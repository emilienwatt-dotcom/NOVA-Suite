import assert from 'node:assert/strict';
import {FUEL, RECIPES, SMELTING, getRecipe, matchingSlots, matchRecipe} from '../recipes.js';

const expect = (id, count, slots, grid, width = 3) =>
  assert.deepEqual(matchRecipe(grid, width), {id, output: {item: id, count}, slots});

assert.equal(new Set(RECIPES.map(r => r.id)).size, RECIPES.length);
for (const r of RECIPES) assert.equal(getRecipe(r.id), r);
assert.equal(getRecipe('missing'), null);

expect('planks', 4, [3], [null, null, null, {type: 'log', count: 64}], 2);
expect('stick', 4, [1, 3], [null, 'planks', null, 'planks'], 2);
assert.equal(matchRecipe(['planks', 'planks', null, null], 2), null);
expect('table', 1, [0, 1, 2, 3], Array(4).fill('planks'), 2);
expect('table', 1, [4, 5, 7, 8], [null, null, null, null, 'planks', 'planks', null, 'planks', 'planks']);
expect('stone_bricks', 4, [0, 1, 2, 3], Array(4).fill('stone'), 2);
assert.equal(matchRecipe(Array(4).fill('cobblestone'), 2), null);
expect('torch', 4, [1, 3], [null, 'coal', null, 'stick'], 2);
assert.equal(matchRecipe([null, 'stick', null, 'coal'], 2), null);

for (const [kind, material] of [['wooden', 'planks'], ['stone', 'cobblestone']]) {
  const r = {item: material, count: 14};
  const grid = Object.freeze([r, r, r, null, 'stick', null, null, 'stick', null]);
  expect(kind + '_pickaxe', 1, [0, 1, 2, 4, 7], grid);
  assert.equal(r.count, 14, 'matching does not spend a stack');
  for (let column = 0; column < 3; column++) {
    const sword = Array(9).fill(null);
    sword[column] = material;
    sword[column + 3] = material;
    sword[column + 6] = 'stick';
    expect(kind + '_sword', 1, [column, column + 3, column + 6], sword);
  }
}
assert.equal(matchRecipe(['stone', 'stone', 'stone', null, 'stick', null, null, 'stick', null]), null);
assert.equal(matchRecipe(['planks', 'planks', 'stick', 'stick'], 2), null);

for (const [kind, material] of [['wooden', 'planks'], ['stone', 'cobblestone']]) {
  expect(kind + '_axe', 1, [0, 1, 3, 4, 7],
      [material, material, null, material, 'stick', null, null, 'stick', null]);
  expect(kind + '_axe', 1, [1, 2, 4, 5, 7],
      [null, material, material, null, 'stick', material, null, 'stick', null]);
  assert.equal(matchRecipe([material, material, material, 'stick'], 2), null);
  assert.equal(matchRecipe([material, material, null, 'stick', material, null, null, 'stick', null]), null);
}
assert.equal(matchRecipe(['stone', 'stone', null, 'stone', 'stick', null, null, 'stick', null]), null);

const ring = Array(9).fill('cobblestone');
ring[4] = null;
expect('furnace', 1, [0, 1, 2, 3, 5, 6, 7, 8], ring);
assert.equal(matchRecipe(Array(9).fill('cobblestone')), null);
assert.equal(matchRecipe(ring.map(x => x === 'cobblestone' ? 'stone' : x)), null);

const extra = ring.slice();
extra[4] = 'log';
assert.equal(matchRecipe(extra), null);
assert.equal(matchRecipe(['log', null, null, {item: 'log', count: 0}], 2), null);
assert.equal(matchRecipe([null, false, null, 'log'], 2), null);
assert.equal(matchRecipe(['log'], 2), null);
assert.equal(matchRecipe(Array(8).fill(null), 4, 2), null);
assert.equal(matchRecipe(null), null);

const asymmetric = {pattern: ['AB', ' A'], key: {A: 'log', B: 'planks'}};
assert.deepEqual(matchingSlots(asymmetric,
  ['planks', 'log', null, 'log', null, null, null, null, null]), [0, 1, 3]);
assert.deepEqual(matchingSlots(asymmetric,
  [null, null, null, null, 'log', 'planks', null, null, 'log']), [4, 5, 8]);
assert.equal(matchingSlots(asymmetric, ['log', 'planks', 'log', null], 2), null);

assert.deepEqual(SMELTING.cobblestone, {item: 'stone', count: 1});
assert.deepEqual(SMELTING.raw_beef, {item: 'cooked_beef', count: 1});
assert.equal(FUEL.coal, 8);
console.log('Recipe tests passed.');
