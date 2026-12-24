'use strict';

/* Prism Garden — level generator.
   Every level is built from loose glass pieces placed on a grid.
   Red, green and blue pieces add like light. A target is made by construction,
   so every level always has at least one solution. */

const LEVEL_COUNT = 100;

const CHAPTERS = [
  { name: 'First Light', accent: '#ffd27a' },
  { name: 'Dew & Roses', accent: '#ff9bac' },
  { name: 'Emerald Shade', accent: '#7fe3a8' },
  { name: 'Violet Hour', accent: '#b9a4ff' },
  { name: 'Golden Arbor', accent: '#ffbe7a' },
  { name: 'Sea of Glass', accent: '#6fe4e0' },
  { name: 'Moonlit Frame', accent: '#c7c9ff' },
  { name: 'Star Conservatory', accent: '#ffe08a' },
  { name: 'Aurora Hall', accent: '#8cf0c8' },
  { name: 'The Heart of Light', accent: '#fff1cf' },
];

const MASK_INFO = [
  { name: 'dark', base: '#ffffff', light: '#ffffff' },
  { name: 'rose', base: '#ff5d7e', light: '#ffc1ce' },
  { name: 'emerald', base: '#4cdc8d', light: '#b8ffd5' },
  { name: 'gold', base: '#ffd056', light: '#fff1bd' },
  { name: 'azure', base: '#5b8cff', light: '#bcd0ff' },
  { name: 'orchid', base: '#f25fca', light: '#ffc2f0' },
  { name: 'aqua', base: '#45dedc', light: '#bdf8f4' },
  { name: 'pearl', base: '#fff0d2', light: '#ffffff' },
];

const PRIMARY_BIT = { R: 1, G: 2, B: 4 };
const PRIMARY_COLOR = { R: '#ff5d7e', G: '#4cdc8d', B: '#5b8cff' };

const SHAPES = {
  I2: [[0, 0], [1, 0]],
  I3: [[0, 0], [1, 0], [2, 0]],
  L3: [[0, 0], [1, 0], [0, 1]],
  I4: [[0, 0], [1, 0], [2, 0], [3, 0]],
  O4: [[0, 0], [1, 0], [0, 1], [1, 1]],
  T4: [[0, 0], [1, 0], [2, 0], [1, 1]],
  L4: [[0, 0], [0, 1], [0, 2], [1, 2]],
  J4: [[1, 0], [1, 1], [1, 2], [0, 2]],
  S4: [[0, 0], [1, 0], [1, 1], [2, 1]],
  Z4: [[1, 0], [2, 0], [0, 1], [1, 1]],
  P5: [[0, 0], [1, 0], [0, 1], [1, 1], [0, 2]],
  T5: [[0, 0], [1, 0], [2, 0], [1, 1], [1, 2]],
  U5: [[0, 0], [2, 0], [0, 1], [1, 1], [2, 1]],
  W5: [[0, 0], [0, 1], [1, 1], [1, 2], [2, 2]],
  F5: [[1, 0], [2, 0], [0, 1], [1, 1], [1, 2]],
};

const SHAPES_BY_SIZE = {
  2: ['I2'],
  3: ['I3', 'L3'],
  4: ['I4', 'O4', 'T4', 'L4', 'J4', 'S4', 'Z4'],
  5: ['P5', 'T5', 'U5', 'W5', 'F5'],
};

function normalizeCells(cells) {
  let minX = Infinity;
  let minY = Infinity;
  for (const c of cells) {
    if (c[0] < minX) minX = c[0];
    if (c[1] < minY) minY = c[1];
  }
  const out = cells.map((c) => [c[0] - minX, c[1] - minY]);
  out.sort((a, b) => (a[1] - b[1]) || (a[0] - b[0]));
  return out;
}

function rotateCells(cells, rot) {
  let out = cells.map((c) => [c[0], c[1]]);
  const turns = ((rot % 4) + 4) % 4;
  for (let i = 0; i < turns; i++) {
    out = out.map((c) => [-c[1], c[0]]);
  }
  return normalizeCells(out);
}

const shapeCache = {};

function shapeCells(shapeKey, rot) {
  const r = ((rot % 4) + 4) % 4;
  const key = shapeKey + ':' + r;
  if (!shapeCache[key]) shapeCache[key] = rotateCells(SHAPES[shapeKey], r);
  return shapeCache[key];
}

function shapeDims(shapeKey, rot) {
  const cells = shapeCells(shapeKey, rot);
  let w = 0;
  let h = 0;
  for (const c of cells) {
    if (c[0] + 1 > w) w = c[0] + 1;
    if (c[1] + 1 > h) h = c[1] + 1;
  }
  return { w, h };
}

function shapeSignature(shapeKey, rot) {
  return shapeCells(shapeKey, rot).map((c) => c[0] + ',' + c[1]).join(';');
}

function sameShape(shapeKey, rotA, rotB) {
  return shapeSignature(shapeKey, rotA) === shapeSignature(shapeKey, rotB);
}

/* Rotating a piece clockwise `rot` times. Returns absolute board cells. */
function pieceCells(piece, rot, x, y) {
  const r = rot === undefined ? piece.rot : rot;
  const px = x === undefined ? piece.x : x;
  const py = y === undefined ? piece.y : y;
  return shapeCells(piece.shape, r).map((c) => [c[0] + px, c[1] + py]);
}

function makeRng(seed) {
  let s = seed >>> 0;
  return function rng() {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

function shuffle(list, rng) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = list[i];
    list[i] = list[j];
    list[j] = tmp;
  }
  return list;
}

function seedForLevel(level) {
  return ((Math.imul(level, 2654435761) ^ 0x9e3779b9) >>> 0);
}

/* The first three panes are hand-made to teach dragging, turning and mixing. */
const HANDCRAFTED = {
  1: {
    n: 3,
    specs: [{ shape: 'I3', color: 'R', x: 1, y: 0, rot: 1 }],
  },
  2: {
    n: 4,
    specs: [
      { shape: 'L3', color: 'R', x: 0, y: 1, rot: 0 },
      { shape: 'I3', color: 'G', x: 1, y: 2, rot: 0 },
    ],
  },
  3: {
    n: 4,
    specs: [
      { shape: 'I2', color: 'R', x: 1, y: 1, rot: 0 },
      { shape: 'I2', color: 'G', x: 2, y: 1, rot: 1 },
    ],
  },
};

function chooseInitialRotation(shapeKey, targetRot, rng) {
  const candidates = [];
  for (const k of [1, 2]) {
    const initRot = (targetRot - k + 4) % 4;
    if (!sameShape(shapeKey, initRot, targetRot)) {
      candidates.push({ k, initRot });
    }
  }
  if (candidates.length === 0) return { k: 0, initRot: targetRot };
  if (candidates.length === 1) return candidates[0];
  return rng() < 0.65 ? candidates[0] : candidates[1];
}

function finalizeLevel(level, n, targetSpecs, rng) {
  const target = new Array(n * n).fill(0);
  for (const sp of targetSpecs) {
    for (const c of shapeCells(sp.shape, sp.rot)) {
      const tx = sp.x + c[0];
      const ty = sp.y + c[1];
      target[ty * n + tx] |= PRIMARY_BIT[sp.color];
    }
  }

  const order = targetSpecs.map((_, i) => i);
  shuffle(order, rng);

  let rotNeeded = 0;
  const pieces = [];
  order.forEach((specIndex, id) => {
    const sp = targetSpecs[specIndex];
    const pick = chooseInitialRotation(sp.shape, sp.rot, rng);
    rotNeeded += pick.k;
    pieces.push({
      id,
      shape: sp.shape,
      color: sp.color,
      size: SHAPES[sp.shape].length,
      x: sp.x,
      y: sp.y,
      rot: pick.initRot,
      inTray: true,
      z: 0,
      targetX: sp.x,
      targetY: sp.y,
      targetRot: sp.rot,
    });
  });

  return {
    level,
    n,
    target,
    pieces,
    pieceCount: pieces.length,
    par: pieces.length + rotNeeded,
    rotNeeded,
    seed: seedForLevel(level),
  };
}

function configForLevel(level) {
  let n;
  if (level <= 15) n = 4;
  else if (level <= 35) n = 5;
  else if (level <= 55) n = 6;
  else if (level <= 78) n = 7;
  else n = 8;

  let count;
  if (level <= 5) count = 2;
  else if (level <= 8) count = 3;
  else if (level <= 14) count = 4;
  else if (level === 15) count = 5;
  else if (level <= 18) count = 4;
  else if (level <= 30) count = 5;
  else if (level <= 35) count = 6;
  else if (level <= 45) count = 6;
  else if (level <= 55) count = 7;
  else if (level <= 62) count = 7;
  else if (level <= 78) count = 8;
  else if (level <= 86) count = 8;
  else if (level <= 95) count = 9;
  else count = 10;

  let sizeTable;
  if (level <= 8) sizeTable = [[2, 0.45], [3, 0.55]];
  else if (level <= 15) sizeTable = [[2, 0.12], [3, 0.5], [4, 0.38]];
  else if (level <= 30) sizeTable = [[3, 0.55], [4, 0.45]];
  else if (level <= 55) sizeTable = [[3, 0.28], [4, 0.54], [5, 0.18]];
  else if (level <= 78) sizeTable = [[3, 0.16], [4, 0.54], [5, 0.30]];
  else sizeTable = [[3, 0.08], [4, 0.52], [5, 0.40]];

  let colorCount;
  if (level <= 4) colorCount = 1;
  else if (level <= 5) colorCount = 2;
  else colorCount = 3;

  return {
    n,
    count,
    sizeTable,
    colorCount,
    mixChance: level <= 5 ? 0 : 0.68,
    minComposites: level < 6 ? 0 : level < 30 ? 1 : level < 60 ? 2 : 3,
    areaCap: Math.floor(n * n * 0.82),
    minSize: level <= 15 ? 2 : 3,
  };
}

function pickSize(rng, table) {
  const r = rng();
  let acc = 0;
  for (const entry of table) {
    acc += entry[1];
    if (r <= acc) return entry[0];
  }
  return table[table.length - 1][0];
}

function countComposites(target) {
  let count = 0;
  let lit = 0;
  for (const mask of target) {
    if (mask !== 0) lit++;
    if (mask === 3 || mask === 5 || mask === 6 || mask === 7) count++;
  }
  return { composites: count, lit };
}

function isConnected(target, n) {
  let start = -1;
  for (let i = 0; i < target.length; i++) {
    if (target[i] !== 0) { start = i; break; }
  }
  if (start < 0) return false;
  const seen = new Uint8Array(target.length);
  const stack = [start];
  seen[start] = 1;
  let found = 0;
  while (stack.length) {
    const idx = stack.pop();
    found++;
    const x = idx % n;
    const y = (idx - x) / n;
    const neighbours = [];
    if (x > 0) neighbours.push(idx - 1);
    if (x < n - 1) neighbours.push(idx + 1);
    if (y > 0) neighbours.push(idx - n);
    if (y < n - 1) neighbours.push(idx + n);
    for (const nb of neighbours) {
      if (!seen[nb] && target[nb] !== 0) {
        seen[nb] = 1;
        stack.push(nb);
      }
    }
  }
  let lit = 0;
  for (const mask of target) if (mask !== 0) lit++;
  return found === lit;
}

function tryBuildRandom(level, cfg, rng) {
  const n = cfg.n;
  const count = cfg.count;

  // Piece sizes, kept inside the area cap.
  const sizes = [];
  let totalArea = 0;
  for (let i = 0; i < count; i++) {
    let size = pickSize(rng, cfg.sizeTable);
    const minRest = (count - i - 1) * cfg.minSize;
    while (size > cfg.minSize && totalArea + size + minRest > cfg.areaCap) size--;
    if (totalArea + size + minRest > cfg.areaCap) return null;
    sizes.push(size);
    totalArea += size;
  }

  // Balanced primary colors.
  const cols = ['R', 'G', 'B'].slice(0, cfg.colorCount);
  const colors = [];
  for (let i = 0; i < count; i++) colors.push(cols[i % cols.length]);
  shuffle(colors, rng);

  const bits = new Array(n * n).fill(0);
  const singleOwner = new Array(n * n).fill(-1);
  const excl = new Array(count).fill(0);
  const placed = [];
  let coloredCells = 0;

  for (let i = 0; i < count; i++) {
    const color = colors[i];
    const bit = PRIMARY_BIT[color];
    const size = sizes[i];
    const shapeList = SHAPES_BY_SIZE[size];
    const shape = shapeList[randInt(rng, 0, shapeList.length - 1)];
    const wantsOverlap = coloredCells > 0 && i > 0 && rng() < cfg.mixChance;

    let bestAny = null;
    let bestConnected = null;
    let bestNoOverlap = null;
    let bestNoOverlapConnected = null;
    let bestOverlap = null;

    for (let attempt = 0; attempt < 150; attempt++) {
      const rot = randInt(rng, 0, 3);
      const dims = shapeDims(shape, rot);
      if (dims.w > n || dims.h > n) continue;
      const x = randInt(rng, 0, n - dims.w);
      const y = randInt(rng, 0, n - dims.h);
      const cells = shapeCells(shape, rot);
      const idxs = [];
      let ok = true;
      let overlaps = 0;
      let empties = 0;
      const lost = new Array(count).fill(0);

      for (const c of cells) {
        const idx = (y + c[1]) * n + (x + c[0]);
        if (bits[idx] & bit) { ok = false; break; }
        if (bits[idx] === 0) {
          empties++;
        } else {
          overlaps++;
          if (singleOwner[idx] >= 0) lost[singleOwner[idx]]++;
        }
        idxs.push(idx);
      }
      if (!ok || empties < 1) continue;

      for (let p = 0; p < i; p++) {
        if (lost[p] > 0 && lost[p] >= excl[p]) { ok = false; break; }
      }
      if (!ok) continue;

      // How many new cells sit next to existing glass?
      let touch = 0;
      for (const idx of idxs) {
        const cx = idx % n;
        const cy = (idx - cx) / n;
        let near = false;
        if (cx > 0 && bits[idx - 1] !== 0) near = true;
        else if (cx < n - 1 && bits[idx + 1] !== 0) near = true;
        else if (cy > 0 && bits[idx - n] !== 0) near = true;
        else if (cy < n - 1 && bits[idx + n] !== 0) near = true;
        if (near) touch++;
      }

      const connected = overlaps > 0 || touch > 0;
      const roll = rng();
      const candidate = { shape, color, x, y, rot, idxs, overlaps, empties, touch, scoreSeed: roll };

      if (!bestAny || roll > bestAny.scoreSeed) bestAny = candidate;
      if (connected) {
        const sc = touch + overlaps * 1.5 + roll;
        if (!bestConnected || sc > bestConnected.connectScore) {
          candidate.connectScore = sc;
          bestConnected = candidate;
        }
      }
      if (overlaps === 0) {
        if (!bestNoOverlap || roll > bestNoOverlap.scoreSeed) bestNoOverlap = candidate;
        if (connected) {
          const sc = touch + roll * 0.5;
          if (!bestNoOverlapConnected || sc > bestNoOverlapConnected.noOvScore) {
            candidate.noOvScore = sc;
            bestNoOverlapConnected = candidate;
          }
        }
      }
      if (overlaps > 0) {
        const sc = overlaps * 5 + touch + roll;
        if (!bestOverlap || sc > bestOverlap.ovScore) {
          candidate.ovScore = sc;
          bestOverlap = candidate;
        }
      }
    }

    let chosen;
    if (i === 0) chosen = bestAny;
    else if (wantsOverlap) chosen = bestOverlap || bestConnected || bestAny;
    else chosen = bestNoOverlapConnected || bestNoOverlap || bestConnected || bestAny;

    if (!chosen) return null;

    // Commit this piece to the construction board.
    for (const idx of chosen.idxs) {
      if (bits[idx] === 0) {
        bits[idx] = bit;
        singleOwner[idx] = i;
        coloredCells++;
      } else {
        if (singleOwner[idx] >= 0) excl[singleOwner[idx]]--;
        bits[idx] |= bit;
        singleOwner[idx] = -1;
      }
    }
    excl[i] = chosen.empties;
    placed.push({
      shape: chosen.shape,
      color: chosen.color,
      x: chosen.x,
      y: chosen.y,
      rot: chosen.rot,
    });
  }

  return placed;
}

function generateLevel(level) {
  const rng = makeRng(seedForLevel(level) ^ 0x51f15e);
  if (HANDCRAFTED[level]) {
    const h = HANDCRAFTED[level];
    return finalizeLevel(level, h.n, h.specs, rng);
  }

  const cfg = configForLevel(level);
  let fallback = null;

  for (let attempt = 0; attempt < 90; attempt++) {
    const placed = tryBuildRandom(level, cfg, rng);
    if (!placed) continue;
    const built = finalizeLevel(level, cfg.n, placed, rng);
    fallback = built;
    if (!isConnected(built.target, cfg.n)) continue;
    const counts = countComposites(built.target);
    if (counts.composites < cfg.minComposites) continue;
    return built;
  }

  // The construction is always solvable. This fallback only relaxes looks.
  if (fallback) return fallback;
  throw new Error('Could not build level ' + level);
}

const LevelGen = {
  LEVEL_COUNT,
  CHAPTERS,
  MASK_INFO,
  PRIMARY_BIT,
  PRIMARY_COLOR,
  SHAPES,
  shapeCells,
  shapeDims,
  sameShape,
  pieceCells,
  generateLevel,
  configForLevel,
  countComposites,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = LevelGen;
}
if (typeof window !== 'undefined') {
  window.LevelGen = LevelGen;
}
