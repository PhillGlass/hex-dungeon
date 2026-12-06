/**
 * hex-grid.js
 *
 * Generic hex grid math. Knows nothing about the game (no HP, no
 * items, no enemies) — only coordinates, adjacency, distance and
 * pixel conversion. Pointy-top hexagons, "odd-r" offset layout: each
 * row has the same column count (the design doc's fixed width of 5),
 * and odd rows are shifted half a hex to the right.
 *
 * Coordinates:
 *  - offset  {col, row}      -> how the level data is stored/authored
 *  - axial   {q, r}          -> used internally for distance/adjacency
 *
 * Hex pixel size is a parameter, not a constant: the UI is horizontally
 * responsive (hex size is derived from the available width so the fixed
 * 5-column width always fills the screen edge to edge) but NOT vertically
 * responsive (rows keep whatever size that implies, and the viewport
 * scrolls vertically instead of shrinking — see ui/renderer.js).
 */

window.Game = window.Game || {};

(function () {
  const DEFAULT_HEX_SIZE = 34; // pixel radius of a single hex, center to corner, used when no size is given

  /**
   * Cells are drawn smaller than the spacing between their centers would
   * allow — a deliberate visible gap between adjacent hexes, matched
   * from the approved visual design (see style.css's --hex-gap-ratio,
   * the same number, kept here too since this is the module that owns
   * hex geometry). Callers that place cell CENTERS (hexToPixel) always
   * use the full size; callers that draw the cell's own shape
   * (hexCorners) should multiply by this ratio first.
   */
  const HEX_DRAW_RATIO = 0.91;

  function offsetToAxial(col, row) {
    const q = col - (row - (row & 1)) / 2;
    const r = row;
    return { q, r };
  }

  function axialToOffset(q, r) {
    const col = q + (r - (r & 1)) / 2;
    const row = r;
    return { col, row };
  }

  function key(col, row) {
    return col + ',' + row;
  }

  const AXIAL_DIRECTIONS = [
    { q: 1, r: 0 }, { q: 1, r: -1 }, { q: 0, r: -1 },
    { q: -1, r: 0 }, { q: -1, r: 1 }, { q: 0, r: 1 },
  ];

  function neighbors(col, row) {
    const a = offsetToAxial(col, row);
    return AXIAL_DIRECTIONS.map((d) => {
      const off = axialToOffset(a.q + d.q, a.r + d.r);
      return off;
    });
  }

  function axialDistance(a, b) {
    return (Math.abs(a.q - b.q) + Math.abs(a.q + a.r - b.q - b.r) + Math.abs(a.r - b.r)) / 2;
  }

  function distance(colA, rowA, colB, rowB) {
    const a = offsetToAxial(colA, rowA);
    const b = offsetToAxial(colB, rowB);
    return axialDistance(a, b);
  }

  // --- Cube coordinates + line drawing, used for line-of-sight tracing. ---
  // (Rob "redblobgames" hex-grid line algorithm — standard approach for
  // deciding which cells a sightline from A to B actually passes through.)

  function axialToCube(q, r) {
    return { x: q, z: r, y: -q - r };
  }

  function cubeToAxial(cube) {
    return { q: cube.x, r: cube.z };
  }

  function cubeRound(cube) {
    let rx = Math.round(cube.x);
    let ry = Math.round(cube.y);
    let rz = Math.round(cube.z);
    const xDiff = Math.abs(rx - cube.x);
    const yDiff = Math.abs(ry - cube.y);
    const zDiff = Math.abs(rz - cube.z);
    if (xDiff > yDiff && xDiff > zDiff) rx = -ry - rz;
    else if (yDiff > zDiff) ry = -rx - rz;
    else rz = -rx - ry;
    return { x: rx, y: ry, z: rz };
  }

  function cubeLerp(a, b, t) {
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
  }

  /**
   * The ordered sequence of hexes a straight sightline from A to B passes
   * through, inclusive of both ends. Used for line-of-sight occlusion
   * checks (see level/fog-of-war.js) — every wall cell strictly between
   * the two ends blocks visibility of everything past it.
   */
  function hexLine(colA, rowA, colB, rowB) {
    const a = offsetToAxial(colA, rowA);
    const b = offsetToAxial(colB, rowB);
    const cubeA = axialToCube(a.q, a.r);
    const cubeB = axialToCube(b.q, b.r);
    const n = axialDistance(a, b);
    const results = [];
    for (let i = 0; i <= n; i++) {
      const t = n === 0 ? 0 : i / n;
      const rounded = cubeRound(cubeLerp(cubeA, cubeB, t));
      const axial = cubeToAxial(rounded);
      results.push(axialToOffset(axial.q, axial.r));
    }
    return results;
  }

  /**
   * Pixel center of a hex, for pointy-top odd-r layout, at the given hex size.
   * Row 0 is the BOTTOM of the level on screen (entrance at the bottom, exit
   * at the top — design doc §2), so screen Y grows as the row DEcreases:
   * `totalRows` (the level's full height in rows) is therefore required.
   */
  function hexToPixel(col, row, size, totalRows) {
    if (!Number.isFinite(totalRows)) throw new Error('hexToPixel: totalRows is required');
    const s = size || DEFAULT_HEX_SIZE;
    const x = s * Math.sqrt(3) * (col + 0.5 * (row & 1));
    const y = s * 1.5 * (totalRows - 1 - row);
    return { x: x + s, y: y + s };
  }

  /** SVG polygon points for a pointy-top hex centered at (cx, cy), at the given hex size. */
  function hexCorners(cx, cy, size) {
    const s = size || DEFAULT_HEX_SIZE;
    const pts = [];
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI / 180) * (60 * i - 30);
      pts.push((cx + s * Math.cos(angle)).toFixed(1) + ',' + (cy + s * Math.sin(angle)).toFixed(1));
    }
    return pts.join(' ');
  }

  const HEX_CORNER_ROUND = 0.08; // fraction of each edge cut for corner rounding, matches the approved visual design

  /**
   * The 6 sharp vertices of a pointy-top hex, before rounding.
   */
  function hexVertices(cx, cy, size) {
    const s = size || DEFAULT_HEX_SIZE;
    const pts = [];
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI / 180) * (60 * i - 30);
      pts.push({ x: cx + s * Math.cos(angle), y: cy + s * Math.sin(angle) });
    }
    return pts;
  }

  /**
   * Same hexagon as hexCorners, but with gently rounded corners — an SVG
   * path `d` string instead of a polygon `points` string. This is used
   * for every drawn cell now (floor cells directly as an SVG <path>;
   * walls reuse the exact same string as a CSS clip-path, since
   * `clip-path: path(...)` accepts the same syntax). Standard "cut each
   * corner, curve back through the original vertex" technique.
   */
  function roundedHexPath(cx, cy, size) {
    const v = hexVertices(cx, cy, size);
    const n = v.length;
    const cut = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

    let d = '';
    for (let i = 0; i < n; i++) {
      const prev = v[(i - 1 + n) % n];
      const curr = v[i];
      const next = v[(i + 1) % n];
      const startCut = cut(curr, prev, HEX_CORNER_ROUND);
      const endCut = cut(curr, next, HEX_CORNER_ROUND);
      d += (i === 0 ? 'M ' : 'L ') + startCut.x.toFixed(2) + ' ' + startCut.y.toFixed(2) + ' ';
      d += 'Q ' + curr.x.toFixed(2) + ' ' + curr.y.toFixed(2) + ' ' + endCut.x.toFixed(2) + ' ' + endCut.y.toFixed(2) + ' ';
    }
    return d + 'Z';
  }

  /**
   * Total pixel size of a `cols`-wide, `rows`-tall odd-r grid at the given
   * hex size, including the half-hex offset on odd rows. Used to size the
   * SVG element itself (see ui/renderer.js) rather than to render anything.
   */
  function gridPixelSize(cols, rows, size) {
    const s = size || DEFAULT_HEX_SIZE;
    return {
      width: s * Math.sqrt(3) * (cols + 0.5) + 2,
      height: s * (1.5 * rows + 0.5) + 2,
    };
  }

  /** Hex size such that `cols` columns exactly fill `pixelWidth`. */
  function hexSizeForWidth(cols, pixelWidth) {
    return (pixelWidth - 2) / (Math.sqrt(3) * (cols + 0.5));
  }

  window.Game.HexGrid = {
    DEFAULT_HEX_SIZE,
    HEX_DRAW_RATIO,
    key,
    offsetToAxial,
    axialToOffset,
    neighbors,
    distance,
    hexLine,
    hexToPixel,
    hexCorners,
    roundedHexPath,
    gridPixelSize,
    hexSizeForWidth,
  };
})();
