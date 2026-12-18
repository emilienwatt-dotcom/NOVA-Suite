# Little Block Wilderness

An original, small 3D browser survival prototype made for FederalShrimp. Explore a 56 × 56 block world, gather and place blocks, find apples and loose stones, craft a table and pickaxe, and manage hunger. This is an early prototype, not a complete Minecraft replica.

## Play

Use a desktop browser with WebGL, a keyboard and a mouse. Click **Play**, then:

- **W A S D:** walk; **mouse:** look; **Space:** jump.
- **Hold left mouse:** break a block (watch the progress percentage). Stone needs a pickaxe.
- **1–9:** choose a hotbar slot; **right mouse:** place the selected block or open a crafting table.
- **E:** eat an apple when hungry; **Escape:** release the mouse and open basic crafting.

The nine-slot hotbar automatically stacks matching items up to 64, then fills empty slots. Leaves sometimes drop apples; grass and dirt sometimes yield loose stone. Items that cannot fit in the hotbar are not collected. Food restores hunger, and a little health. Walking uses hunger; at zero hunger, health slowly falls. If health runs out, you respawn with your inventory.

## Recipes

- From the basic crafting menu: **1 log → 4 planks**, **4 planks → 1 crafting table**.
- Place a crafting table and right-click it: **3 stone + 2 planks → 1 pickaxe**.
- The pickaxe works while it is anywhere in the hotbar; it need not be selected and has no durability.

## Run or modify

Download the repository, then serve the directory as static files, for example:

```sh
python3 -m http.server 38471
```

Open `http://localhost:38471/` in your browser. If that port is in use, choose another. Run inventory tests with `npm test` (Node.js required); the game itself needs no npm install. `index.html` and `style.css` provide the interface, `world.js` creates the terrain and procedural textures, `inventory.js` handles stacks and recipes, and `game.js` handles movement, gameplay and rendering. Three.js 0.180.0 is bundled in `vendor/` under its MIT license; see `vendor/LICENSE`. The original game code is MIT licensed; see `LICENSE`.

## Current limitations

There is **no save**: the world and inventory reset on reload. There are no animals, coal, furnace, multiplayer, mobs, touch controls, larger inventory screen or item rearranging yet. There is one food type (apples); the world is finite, blocks are simple, and performance depends on your computer and browser. Basic tests do not cover every game mechanic or device.
