# Cell images

PNG images for the cells of the map: terrains (floor, wall, rubble, ...), special cells (entrance,
exit) and the objects that sit on a cell (fountain, adventurer remains, ...). Every type can have
pictures; none is required.

## Naming and folders

`{type}` is the id of the type in `src/data/terrain-data.js` (a terrain such as `rubble` or
`shallow_water`, or `entrance` / `exit`) or in `src/data/objects-data.js` (`fountain`, `remains`),
lowercase, `.png`. `{theme}` is the id of a theme in `src/data/themes-data.js`
(`crypt`, `fungal_cavern`, ...): the look of a region's floors, **not** the floor number nor the region (several regions can share a theme).

- **Default image** for every theme: `assets/cells/{type}.png`
- **Image for one theme** (overrides the default in that kind of dungeon): `assets/cells/themes/{theme}/{type}.png`

## Objects: two states

An object has two pictures, one per state, named:

- not consumed: `{type}.png` (fountain: active)
- consumed: `{type}-used.png` (fountain: dry; a chest would be open, a trap disarmed or sprung)

Each state is looked up on its own, with the same order of priority below. If the picture of one
state is missing, the **icon** of that state is drawn, never the picture of the other state.
Adventurer remains have no consumed state: their picture stays when the loot is gone.

## Which one is drawn (order of priority)

1. the image of the theme: `themes/{theme}/{type}.png`
2. the default image: `{type}.png`
3. no image: the placeholder, the colour of the type from the data plus its icon (if it has one)

An object's picture is drawn **on top of** the picture of the cell under it; it does not replace it.
Adding a picture is only adding the file here: no code changes. Adding a new cell type is a data
change in `terrain-data.js` or `objects-data.js`. The same order of priority as the entity sprites
(`assets/entities/README.md`): picture first, placeholder if there is none.

## Format: two ways to lay a picture out

Each type is one of two kinds (field `art` in the data file of the type). The values below are for the hexagon the game actually draws; in the
guide pictures (`assets/cells/_guide/`) the hexagon is already marked.

**Fill** (floor, remains, rubble, shallow_water, chasm, entrance, exit; `art: 'fill'`, the default)
- The picture fills the cell and is **cropped to a pointy-top hexagon**. Draw it on a rectangle whose width/height ratio is about **0.866**
  (e.g. 400 × 462) with the hexagon filling it; whatever falls outside the hexagon is not shown.
- Guide: `_guide/fill.png`.

**Stand** (wall, pillar, thicket, fog, and the fountain; `art: 'stand'`)
- The picture is an object **standing on the floor cell** (the floor, with its own picture if it has one, is always drawn under it).
- **Fixed width, any height**: the **width of the picture is the width of the hexagon**; the height is whatever you draw (the game keeps the
  proportions), so a pillar can be as tall as you want.
- **Anchor at the base**: the **bottom edge** of the picture sits on the **lowest point of the hexagon**. So the bottom of the picture (about
  115% of its width, the height of the hexagon) is the cell's footprint, and everything above it rises over the cells behind.
- **Not cropped**: the alpha channel is yours (soft edges, shadow, the parts that stick out). The game adds no shadow to a standing picture.
- Guide: `_guide/stand.png` (the footprint of the hexagon is marked at the bottom).
- It is drawn in front of/behind creatures by its height on screen: a creature in the **same** cell is drawn in front of a standing picture; **fog**
  is drawn **over** the creatures of its cell and of the cells behind it (the creature stays under the picture, so draw the fog with the
  transparency you want).
- Pictures never take taps: a finger on a part that sticks out onto another cell taps the **cell under the finger**.

A **wall** or any cell that blocks sight and cannot be entered also stands: draw it as a block on the floor.
Transparency is allowed everywhere. 256–512 px of width is plenty; the game scales the picture to the cell.
