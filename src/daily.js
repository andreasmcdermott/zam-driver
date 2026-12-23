import { DAILY, RINK } from './config.js';
import { capsuleDistance, playAreaDistance, roundedRectSignedDistance } from './rink.js';

function hashSeed(text) {
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

function makeRandom(text) {
  let a = hashSeed(text);
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (min, max) => min + (max - min) * next(),
    pick: (list) => list[Math.floor(next() * list.length)],
    chance: (p) => next() < p,
    sign: () => (next() < 0.5 ? -1 : 1),
  };
}

const WALL = DAILY.wallRadius;
const capsule = (ax, az, bx, bz, r = WALL) => ({ ax, az, bx, bz, r });

// Where a wall leaving (x, z) along the z direction `side` meets the boards, sunk slightly into them.
function boardAnchor(x, side) {
  let lo = 0;
  let hi = RINK.halfWidth + 1;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (roundedRectSignedDistance(x, side * mid) < DAILY.wallSink) lo = mid;
    else hi = mid;
  }
  return side * lo;
}

function peninsula(x, side, length) {
  const start = boardAnchor(x, side);
  return capsule(x, start, x, side * (RINK.halfWidth - length));
}

// Each block fills one slot of the rink: `x` is the slot centre, `w` its width along the rink.
const BLOCKS = {
  open: () => [],
  island: (rng, { x, w }) => {
    const r = rng.range(1.6, 3.6);
    const half = Math.max(0, w / 2 - DAILY.slotGap / 2 - r);
    const z = rng.range(-1.5, 1.5);
    return [capsule(x - half, z, x + half, z, r)];
  },
  divider: (rng, { x, w }) => {
    const half = w / 2 - DAILY.slotGap / 2;
    const z = rng.range(-2, 2);
    return [capsule(x - half, z, x + half, z)];
  },
  pillars: (rng, { x }) => {
    const r = rng.range(0.9, 1.5);
    const z = rng.range(4.6, 5.4);
    return [capsule(x, -z, x, -z, r), capsule(x, z, x, z, r)];
  },
  pillar: (rng, { x }) => {
    const r = rng.range(1.2, 2.4);
    const z = rng.range(-3, 3);
    return [capsule(x, z, x, z, r)];
  },
  peninsula: (rng, { x, index }) => {
    const side = index % 2 ? 1 : -1;
    return [peninsula(x, side * rng.flip, rng.range(13, 17))];
  },
  doorway: (rng, { x }) => {
    const gap = rng.range(7, 9.5);
    const centre = rng.range(-4, 4);
    return [
      capsule(x, boardAnchor(x, -1), x, centre - gap / 2),
      capsule(x, centre + gap / 2, x, boardAnchor(x, 1)),
    ];
  },
  diagonal: (rng, { x, w }) => {
    const dx = Math.min(w / 2 - DAILY.slotGap / 2, 4.5) * rng.sign();
    const z = rng.range(4, 5.5);
    return [capsule(x - dx, -z, x + dx, z)];
  },
  cross: (rng, { x }) => {
    const arm = rng.range(2.5, 4);
    return [capsule(x - arm, 0, x + arm, 0), capsule(x, -arm, x, arm)];
  },
  tee: (rng, { x, index }) => {
    const side = (index % 2 ? 1 : -1) * rng.flip;
    const length = rng.range(10, 12.5);
    const tip = side * (RINK.halfWidth - length);
    const cap = rng.range(2, 3.2);
    return [peninsula(x, side, length), capsule(x - cap, tip, x + cap, tip)];
  },
};

const slotsAcross = (count) => {
  const [from, to] = DAILY.buildRangeX;
  const w = (to - from) / count;
  return Array.from({ length: count }, (_, index) => ({ index, x: from + w * (index + 0.5), w }));
};

const fill = (rng, count, choose) => slotsAcross(count).flatMap((slot) => BLOCKS[choose(slot)](rng, slot));

const THEMES = [
  {
    name: 'Donut',
    weight: 1,
    build: (rng) => {
      const r = rng.range(3, 4.5);
      const half = rng.range(8, 15);
      return [capsule(4 - half, 0, 4 + half, 0, r)];
    },
  },
  { name: 'S-bend', weight: 1, build: (rng) => fill(rng, rng.pick([2, 3]), () => 'peninsula') },
  { name: 'Slalom', weight: 1, build: (rng) => fill(rng, rng.pick([4, 5]), () => 'pillar') },
  { name: 'Chambers', weight: 1, build: (rng) => fill(rng, rng.pick([2, 3]), () => 'doorway') },
  {
    name: 'Pinball',
    weight: 1,
    build: (rng) => fill(rng, 4, () => rng.pick(['pillars', 'pillar', 'cross', 'diagonal'])),
  },
  {
    name: 'Back alleys',
    weight: 1,
    build: (rng) => fill(rng, 3, () => rng.pick(['tee', 'divider', 'peninsula', 'island'])),
  },
  {
    name: 'Mixed bag',
    weight: 3,
    build: (rng) => {
      const names = Object.keys(BLOCKS);
      return fill(rng, rng.pick([3, 4]), () => rng.pick(names));
    },
  },
];

const GOALS = [
  {
    kind: 'coverage',
    title: 'Full sheet',
    weight: 3,
    make: (rng) => ({ coverage: rng.pick([0.92, 0.94, 0.95, 0.96]), tankRinkAreas: rng.pick([1.6, 1.8, 2]) }),
  },
  {
    kind: 'thrift',
    title: 'Low water',
    weight: 1,
    make: (rng) => ({ coverage: 0.92, tankRinkAreas: rng.pick([1.15, 1.2, 1.25]) }),
  },
  {
    kind: 'edges',
    title: 'Edge work',
    weight: 1,
    make: () => ({ coverage: 0.9, tankRinkAreas: 0.7, goalBand: DAILY.edgeBand }),
  },
];

function weighted(rng, list) {
  let roll = rng.next() * list.reduce((sum, item) => sum + item.weight, 0);
  for (const item of list) {
    roll -= item.weight;
    if (roll < 0) return item;
  }
  return list[list.length - 1];
}

// Coarse check that a zamboni can reach, and so clean, nearly all the ice a layout leaves.
function uncleanableFraction(obstacles) {
  const step = DAILY.checkCell;
  const cols = Math.ceil((2 * RINK.halfLength) / step);
  const rows = Math.ceil((2 * RINK.halfWidth) / step);
  const ice = new Uint8Array(cols * rows);
  const drivable = new Uint8Array(cols * rows);
  let iceCount = 0;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const d = playAreaDistance(-RINK.halfLength + (i + 0.5) * step, -RINK.halfWidth + (j + 0.5) * step, obstacles);
      if (d > 0) continue;
      ice[j * cols + i] = 1;
      iceCount++;
      if (d <= -DAILY.driveClearance) drivable[j * cols + i] = 1;
    }
  }

  const start = Math.floor(rows / 2) * cols + Math.round((DAILY.entryX + RINK.halfLength) / step);
  if (!drivable[start]) return 1;
  const reached = new Uint8Array(cols * rows);
  const queue = [start];
  reached[start] = 1;
  while (queue.length) {
    const k = queue.pop();
    const i = k % cols;
    for (const n of [i > 0 ? k - 1 : -1, i < cols - 1 ? k + 1 : -1, k - cols, k + cols]) {
      if (n < 0 || n >= reached.length || reached[n] || !drivable[n]) continue;
      reached[n] = 1;
      queue.push(n);
    }
  }

  const reach = Math.ceil(DAILY.cleanReach / step);
  const cleanable = new Uint8Array(cols * rows);
  for (let k = 0; k < reached.length; k++) {
    if (!reached[k]) continue;
    const i0 = k % cols;
    const j0 = (k - i0) / cols;
    for (let j = Math.max(0, j0 - reach); j <= Math.min(rows - 1, j0 + reach); j++) {
      for (let i = Math.max(0, i0 - reach); i <= Math.min(cols - 1, i0 + reach); i++) cleanable[j * cols + i] = 1;
    }
  }
  let missed = 0;
  for (let k = 0; k < ice.length; k++) if (ice[k] && !cleanable[k]) missed++;
  return missed / iceCount;
}

function tooCrowded(obstacles) {
  for (let a = 0; a < obstacles.length; a++) {
    const o = obstacles[a];
    if (Math.min(o.ax, o.bx) - o.r < DAILY.buildRangeX[0] - 3) return true;
    for (let b = a + 1; b < obstacles.length; b++) {
      const p = obstacles[b];
      const samples = 8;
      let nearest = Infinity;
      for (let i = 0; i <= samples; i++) {
        const t = i / samples;
        nearest = Math.min(nearest, capsuleDistance(p, o.ax + (o.bx - o.ax) * t, o.az + (o.bz - o.az) * t) - o.r);
      }
      if (nearest > 0.05 && nearest < DAILY.minGap) return true;
    }
  }
  return false;
}

export function todayKey(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

export function generateDaily(seed) {
  let theme;
  let obstacles = [];
  let attempt = 0;
  for (; attempt < DAILY.maxAttempts; attempt++) {
    const rng = makeRandom(`${seed}/layout/${attempt}`);
    rng.flip = rng.sign();
    theme = weighted(rng, THEMES);
    obstacles = theme.build(rng);
    if (obstacles.length && !tooCrowded(obstacles) && uncleanableFraction(obstacles) <= DAILY.maxUncleanable) break;
  }
  if (attempt === DAILY.maxAttempts) {
    theme = THEMES[0];
    obstacles = [capsule(-6, 0, 14, 0, 3.5)];
  }

  const rng = makeRandom(`${seed}/goal`);
  const goal = weighted(rng, GOALS);
  const minimap = rng.chance(0.75);
  return {
    id: 'daily',
    seed,
    name: `${theme.name} · ${goal.title}`,
    theme: theme.name,
    goalKind: goal.kind,
    largestPatchAllowed: DAILY.largestPatchAllowed,
    minimap,
    obstacles,
    bestKey: null,
    ...goal.make(rng),
  };
}
