# Entity sprites

PNG images for the character and enemies, rendered on the hex grid
(see `src/ui/renderer-entities.js`).

## Naming convention

One file per entity type, named after its data id, lowercase, `.png`:

- Enemies: `{typeId}.png`, where `typeId` is the entity's id in
  `src/data/enemies-data.js` (e.g. `dungeon_rat.png`).
- The player character has a picture per category of what it wears on the body: `char-{category}.png` (and `char-{category}-sprite.png`, below), where
  `{category}` is the `equipType` of the item in the Body slot (`light_armor`, `heavy_armor`, `robe`, `unarmored`: every Body item declares one); with nothing on the
  body it is `char-unarmored`. An item's own picture, `char-{id}` (the id in `items-data.js`), is tried first: the file in the folder is enough; an item can
  borrow another's with `sprite`, tried before its own. When a picture is missing
  the game falls back, in this order (for a Light Armor):
  1. `char-light_armor-sprite.png` (8-direction sheet)
  2. `char-light_armor.png`
  3. `character-sprite.png` (the default sheet)
  4. `character.png` (the default single image)
  5. the vector icon
  An item with a picture of its own (say the Dark Robes) tries `char-dark_robes-sprite.png` and `char-dark_robes.png` before those of its category.

- The people of the shops (merchant, armourer, alchemist, arcanist: objects of `src/data/objects-data.js` with `npc`): `npc-{id}-{theme}` first,
  the picture of the theme of the floor (`{theme}` an id of `themes-data.js`: the merchant of the crypts can be a cultist), then the generic
  `npc-{id}`, each as a sheet (`-sprite.png`) and then as a single image; last the object's icon. They always face the character; a single
  image of theirs is never rotated (it stands as drawn), only a sheet turns them. No HP bar.

Adding a new enemy is a data change plus a matching PNG here; no code
changes are needed.

A single image is authored facing **down** (toward the camera); the
renderer rotates it to face any direction. An entity with no direction
yet is shown facing **up** (toward the exit): frame N of a sheet, or the
single image rotated by 180°.

## 8-direction sprite sheets (optional, higher fidelity)

Instead of (or in addition to) the single `.png` above, an entity can
have an **8-direction sheet** named `{typeId}-sprite.png`
(`character-sprite.png` for the player). When present, the renderer
shows the pre-drawn frame for the entity's current facing instead of
rotating one image — sharper for hand-drawn/painted art, where rotating
a single frame looks wrong past ~45°. Any entity may have one.

Format, fixed:

- **8 frames, same size, side by side, left to right, no padding** — e.g. 8 × 400×400 = one 3200×400 PNG. The frame size is the sheet's
  width ÷ 8 and its height; the width must divide by 8.
- **Fixed pixel density: 400 px of a frame are the side of the normal square** on the board, in width and in height. A 400×400 frame is the
  normal square. A **wider** frame (e.g. 8 × 500×400 = 4000×400) is drawn wider, **centred on the cell**, and spills out of it on both
  sides: room for a bigger creature. A **taller** frame (e.g. 3200×600) is **anchored at the bottom**, so the extra height rises out of the
  cell, like a pillar. Both together work too (4000×600). Each sheet has its own size: a small creature can stay at 3200.
- Taps count only on the normal square: on what spills over, a tap reaches the cell or creature under it.
- Frame order, clockwise starting from north:
  **N, NE, E, SE, S, SW, W, NW** — where N is the entity facing "up"
  (away from the camera) and S is facing "down" (toward the camera).
  This order is defined in `renderer-entities.js` (`SPRITE_SHEET_DIRECTIONS`),
  the one place to update if it ever changes.
- Each frame drawn like a single-image sprite: transparent background,
  subject centered, filling most of the frame.

## Fallback chain

For a given entity, the renderer tries, in order, remembering per
`typeId` (or `character`) whichever tier actually worked so it never
re-attempts a failed one:

1. **`{typeId}-sprite.png`** — 8-direction sheet, frame picked by
   facing, no rotation.
2. **`{typeId}.png`** — single image, rotated continuously to face any
   angle.
3. **Vector shape** — a plain circle (character) or rectangle (enemy),
   no art needed at all.

A missing or failed-to-load file at any tier demotes to the next one
(see `buildVisual()` in `renderer-entities.js`), so incomplete art never breaks
the game.

## Image guidelines

- Transparent background (PNG with alpha).
- Single image: roughly square canvas, subject centered and filling most of the
  frame — the renderer scales the image to a fixed size and centers it
  on the entity's cell, so extra empty margin in the source file just
  makes the sprite look smaller on the board.
- Sheet: the size on the board follows the pixels (400 px = the normal square), so keep the same scale of drawing across sheets and
  widen the frame, not the subject, when a creature needs more room.

## Size multiplier

An enemy entry in `enemies-data.js` may set `spriteScale`, a multiplier
over the normal sprite size, read by the renderer per entity. It only
changes the picture; it does not make the creature occupy more cells.

## Pictures of a status

A creature in a status can have its own picture: `{id}-{status}-sprite.png` (an 8-direction sheet, same layout) or `{id}-{status}.png` (a single
image, drawn as it is: it is NOT rotated toward the target), e.g. `goblin_archer-prone.png`. They are tried before the usual pictures, the last
status taken first; a missing one is looked for once.
For the character the ids of its chain are used (`char-light_armor-prone…`, then `character-prone…`).
