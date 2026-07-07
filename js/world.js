// Tile world: seeded generation (so multiplayer worlds match) + tile drawing.
const T = {
  AIR: 0, GRASS: 1, DIRT: 2, STONE: 3, WOOD: 4, LEAF: 5, SAND: 6,
  WATER: 7, GOLD: 8, BEDROCK: 9, PLANK: 10, BERRY: 11, CRYSTAL: 12, FLAG: 13,
  // furniture & building extras (placed by players, refunded when removed)
  GLASS: 14, DOOR: 15, DOORTOP: 16, TABLE: 17, CHAIR: 18, BED: 19,
  COUCH: 20, LAMP: 21, TV: 22,
};
const TILE = 34; // px

const World = (() => {
  // deterministic RNG so host + guest generate identical worlds from one seed
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const SOLID = new Set([T.GRASS, T.DIRT, T.STONE, T.SAND, T.GOLD, T.BEDROCK, T.PLANK, T.CRYSTAL, T.GLASS]);
  const MINEABLE = new Set([T.GRASS, T.DIRT, T.STONE, T.WOOD, T.LEAF, T.SAND, T.GOLD, T.PLANK, T.BERRY, T.CRYSTAL]);
  // player-placed decorations: tap to interact/remove (no maths question)
  const FURNITURE = new Set([T.GLASS, T.DOOR, T.DOORTOP, T.TABLE, T.CHAIR, T.BED, T.COUCH, T.LAMP, T.TV]);

  function gen(cfg) {
    const w = cfg.w || 200, h = cfg.h || 64;
    const rnd = mulberry32(cfg.seed >>> 0);
    const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
    const t = new Uint8Array(w * h);
    const idx = (x, y) => x + y * w;

    // --- heightmap: control points every 8 cols, cosine interpolation ---
    const step = 8;
    const pts = [];
    for (let i = 0; i <= Math.ceil(w / step); i++) pts.push(ri(Math.floor(h * 0.34), Math.floor(h * 0.52)));
    const surface = new Int16Array(w);
    for (let x = 0; x < w; x++) {
      const i = Math.floor(x / step), f = (x % step) / step;
      const m = (1 - Math.cos(f * Math.PI)) / 2;
      surface[x] = Math.round(pts[i] * (1 - m) + pts[i + 1] * m);
    }

    // --- base terrain ---
    for (let x = 0; x < w; x++) {
      const s = surface[x];
      t[idx(x, s)] = T.GRASS;
      for (let y = s + 1; y < h; y++) {
        t[idx(x, y)] = y < s + 5 ? T.DIRT : T.STONE;
      }
      t[idx(x, h - 1)] = T.BEDROCK;
      t[idx(x, h - 2)] = T.BEDROCK;
    }

    // --- caves: random walks carving through stone ---
    const caves = cfg.caves !== undefined ? cfg.caves : 6;
    for (let c = 0; c < caves; c++) {
      let cx = ri(6, w - 6), cy = ri(0, 20) + Math.floor(h * 0.6) - 10;
      for (let s = 0; s < 70; s++) {
        const r = ri(1, 2);
        for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
          const x = cx + dx, y = cy + dy;
          if (x > 1 && x < w - 2 && y > surface[x] + 4 && y < h - 2) t[idx(x, y)] = T.AIR;
        }
        cx += ri(-2, 2); cy += ri(-1, 1);
        cx = Math.max(3, Math.min(w - 4, cx));
        cy = Math.max(Math.floor(h * 0.5), Math.min(h - 4, cy));
      }
    }

    // --- ponds: carve a basin below the surface and fill with water ---
    const pondSpots = [];
    const ponds = cfg.ponds !== undefined ? cfg.ponds : 3;
    for (let p = 0; p < ponds; p++) {
      const cx = ri(15, w - 15), rw = ri(4, 7), rd = ri(3, 5);
      const rim = surface[cx];
      pondSpots.push(cx);
      for (let dx = -rw; dx <= rw; dx++) {
        const depth = Math.round(rd * Math.sqrt(Math.max(0, 1 - (dx / rw) * (dx / rw))));
        const x = cx + dx;
        if (x < 2 || x > w - 3) continue;
        for (let y = rim; y <= rim + depth; y++) t[idx(x, y)] = T.WATER;
        if (rim + depth + 1 < h - 2) t[idx(x, rim + depth + 1)] = T.SAND;
        surface[x] = rim; // flatten banks so water sits level
        for (let y = rim - 1; y >= 0; y--) if (t[idx(x, y)] !== T.AIR) t[idx(x, y)] = T.AIR;
      }
    }

    // --- big river across the middle (River Rush quest) ---
    if (cfg.river) {
      const cx = Math.floor(w / 2), half = 9;
      const rim = Math.max(surface[cx - half - 1], surface[cx + half + 1]);
      for (let x = cx - half; x <= cx + half; x++) {
        const edge = Math.abs(x - cx) / half;
        const depth = Math.round(8 * Math.sqrt(Math.max(0.1, 1 - edge * edge))) + 2;
        for (let y = 0; y < rim; y++) t[idx(x, y)] = T.AIR;
        for (let y = rim; y <= rim + depth; y++) t[idx(x, y)] = T.WATER;
        for (let y = rim + depth + 1; y < h - 2; y++) t[idx(x, y)] = y < rim + depth + 4 ? T.SAND : T.STONE;
        surface[x] = rim;
      }
      pondSpots.push(cx);
    }

    // --- trees (trunks + leaf blobs are background, walk-through) ---
    if (cfg.trees !== false) {
      let x = ri(4, 9);
      while (x < w - 5) {
        if (t[idx(x, surface[x])] === T.GRASS && !nearWater(x)) {
          const s = surface[x], th = ri(3, 5);
          for (let y = s - th; y < s; y++) t[idx(x, y)] = T.WOOD;
          for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 0; dy++) {
            const lx = x + dx, ly = s - th + dy - 1;
            if (lx > 0 && lx < w && ly > 0 && Math.abs(dx) + Math.abs(dy) < 4 && t[idx(lx, ly)] === T.AIR) {
              t[idx(lx, ly)] = rnd() < 0.12 ? T.BERRY : T.LEAF;
            }
          }
        }
        x += ri(6, 13);
      }
    }
    function nearWater(x) {
      for (let dx = -3; dx <= 3; dx++) {
        const c = x + dx;
        if (c >= 0 && c < w && t[idx(c, surface[c])] === T.WATER) return true;
      }
      return false;
    }

    // --- boss arena (Deep Guardian quest): big cavern with crystals ---
    let arena = null;
    if (cfg.arena) {
      const ax = Math.floor(w / 2), ay = Math.floor(h * 0.7), aw = 26, ah = 10;
      for (let dx = -aw; dx <= aw; dx++) for (let dy = -ah; dy <= ah; dy++) {
        const x = ax + dx, y = ay + dy;
        if (x > 1 && x < w - 2 && y > 2 && y < h - 2 && (dx * dx) / (aw * aw) + (dy * dy) / (ah * ah) <= 1) {
          t[idx(x, y)] = T.AIR;
        }
      }
      // crystals embedded in the arena walls
      const spots = [[ax - aw + 1, ay], [ax + aw - 1, ay], [ax, ay + ah]];
      for (const [sx, sy] of spots) {
        let x = sx, y = sy;
        while (t[idx(x, y)] === T.AIR) y++;
        t[idx(x, y)] = T.CRYSTAL;
      }
      // entry shaft from the surface down to the arena
      for (let y = surface[ax - aw - 2]; y < ay; y++) {
        t[idx(ax - aw - 2, y)] = T.AIR;
        t[idx(ax - aw - 3, y)] = T.AIR;
      }
      arena = { x: ax, y: ay, w: aw, h: ah };
    }

    // --- hidden golden blocks (the collectibles) ---
    const goldCount = cfg.gold !== undefined ? cfg.gold : 3;
    let placed = 0, guard = 0;
    while (placed < goldCount && guard++ < 400) {
      const kind = ri(0, 2);
      let x = ri(8, w - 8), y;
      if (kind === 0) {            // buried underground
        y = surface[x] + ri(6, 14);
      } else if (kind === 1 && pondSpots.length) { // under water
        x = pondSpots[ri(0, pondSpots.length - 1)] + ri(-2, 2);
        y = surface[x] + ri(2, 5);
      } else {                     // up in a treetop
        y = surface[x] - ri(5, 8);
        if (t[idx(x, y)] !== T.LEAF) continue;
      }
      if (y > 2 && y < h - 3 && t[idx(x, y)] !== T.GOLD && t[idx(x, y)] !== T.BEDROCK && t[idx(x, y)] !== T.CRYSTAL) {
        t[idx(x, y)] = T.GOLD;
        placed++;
      }
    }

    // --- spawn + flag ---
    const spawnX = cfg.spawnX !== undefined ? cfg.spawnX : 6;
    const spawn = { x: spawnX, y: surface[spawnX] - 2 };
    let flag = null;
    if (cfg.flagX !== undefined) {
      const fx = cfg.flagX < 0 ? w + cfg.flagX : cfg.flagX;
      t[idx(fx, surface[fx] - 1)] = T.FLAG;
      flag = { x: fx, y: surface[fx] - 1 };
    }

    return { w, h, t, surface, spawn, flag, arena, goldTotal: placed, seed: cfg.seed };
  }

  // ---------- drawing ----------
  const COLORS = {
    [T.GRASS]:  ['#5cb54a', '#4a9a3a'],
    [T.DIRT]:   ['#8a5a32', '#754b28'],
    [T.STONE]:  ['#8d8d95', '#77777f'],
    [T.WOOD]:   ['#7a5230', '#68452a'],
    [T.LEAF]:   ['#3d8f3d', '#337c33'],
    [T.SAND]:   ['#e0d08a', '#cbbb74'],
    [T.WATER]:  ['#3f7fd8', '#3670c2'],
    [T.GOLD]:   ['#ffd23f', '#e0b020'],
    [T.BEDROCK]:['#3a3a42', '#2e2e35'],
    [T.PLANK]:  ['#c09050', '#a87c42'],
    [T.BERRY]:  ['#3d8f3d', '#337c33'],
    [T.CRYSTAL]:['#7fe8e0', '#4fc8c0'],
  };

  function drawTile(ctx, tile, px, py, x, y, time) {
    if (tile === T.AIR) return;
    if (FURNITURE.has(tile)) { drawFurniture(ctx, tile, px, py, x, time); return; }
    if (tile === T.FLAG) {
      ctx.fillStyle = '#6b4a2a';
      ctx.fillRect(px + TILE * 0.45, py - TILE * 0.6, TILE * 0.1, TILE * 1.6);
      ctx.fillStyle = '#e83030';
      ctx.beginPath();
      ctx.moveTo(px + TILE * 0.55, py - TILE * 0.6);
      ctx.lineTo(px + TILE * 1.15, py - TILE * 0.35);
      ctx.lineTo(px + TILE * 0.55, py - TILE * 0.1);
      ctx.fill();
      return;
    }
    const c = COLORS[tile];
    if (!c) return;
    if (tile === T.WATER) {
      ctx.fillStyle = 'rgba(63,127,216,0.75)';
      ctx.fillRect(px, py, TILE, TILE);
      ctx.fillStyle = 'rgba(255,255,255,0.15)';
      const wob = Math.sin(time / 400 + x * 1.3) * 2;
      ctx.fillRect(px, py + 3 + wob, TILE, 2);
      return;
    }
    ctx.fillStyle = c[0];
    ctx.fillRect(px, py, TILE, TILE);
    // deterministic pixel speckles for a blocky texture
    ctx.fillStyle = c[1];
    const s = (x * 7 + y * 13) % 5;
    ctx.fillRect(px + 4 + s * 4, py + 6, 6, 6);
    ctx.fillRect(px + 20 - s * 3, py + 20, 7, 5);
    if (tile === T.GRASS) { ctx.fillStyle = '#6ecb5b'; ctx.fillRect(px, py, TILE, 8); }
    if (tile === T.GOLD) {
      ctx.fillStyle = '#fff2b0';
      ctx.fillRect(px + 8, py + 8, 5, 5);
      ctx.fillRect(px + 20, py + 18, 4, 4);
    }
    if (tile === T.BERRY) {
      ctx.fillStyle = '#e83060';
      ctx.beginPath(); ctx.arc(px + 10, py + 12, 4, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(px + 24, py + 22, 4, 0, 7); ctx.fill();
    }
    if (tile === T.CRYSTAL) {
      ctx.fillStyle = '#bffff8';
      ctx.beginPath();
      ctx.moveTo(px + TILE / 2, py + 4); ctx.lineTo(px + TILE - 6, py + TILE / 2);
      ctx.lineTo(px + TILE / 2, py + TILE - 4); ctx.lineTo(px + 6, py + TILE / 2);
      ctx.fill();
    }
    // border
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
  }

  function drawFurniture(ctx, tile, px, py, x, time) {
    const S = TILE;
    if (tile === T.GLASS) {
      ctx.fillStyle = 'rgba(200,232,255,0.35)';
      ctx.fillRect(px, py, S, S);
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 2;
      ctx.strokeRect(px + 1, py + 1, S - 2, S - 2);
      ctx.beginPath();
      ctx.moveTo(px + S / 2, py); ctx.lineTo(px + S / 2, py + S);
      ctx.moveTo(px, py + S / 2); ctx.lineTo(px + S, py + S / 2);
      ctx.stroke();
      ctx.lineWidth = 1;
    } else if (tile === T.DOOR || tile === T.DOORTOP) {
      ctx.fillStyle = '#8a5a2a';
      ctx.fillRect(px + 5, py, S - 10, S);
      ctx.fillStyle = '#6b4520';
      ctx.fillRect(px + 9, tile === T.DOORTOP ? py + 6 : py + 4, S - 18, S - 12);
      if (tile === T.DOOR) { // knob on the bottom half
        ctx.fillStyle = '#ffd23f';
        ctx.beginPath(); ctx.arc(px + S - 11, py + 12, 3, 0, 7); ctx.fill();
      }
    } else if (tile === T.TABLE) {
      ctx.fillStyle = '#a8763e';
      ctx.fillRect(px + 1, py + 8, S - 2, 6);
      ctx.fillRect(px + 4, py + 14, 5, S - 14);
      ctx.fillRect(px + S - 9, py + 14, 5, S - 14);
    } else if (tile === T.CHAIR) {
      ctx.fillStyle = '#a8763e';
      ctx.fillRect(px + 6, py + 16, S - 12, 5);       // seat
      ctx.fillRect(px + 6, py + 2, 5, 19);            // backrest
      ctx.fillRect(px + 8, py + 21, 4, S - 21);       // legs
      ctx.fillRect(px + S - 12, py + 21, 4, S - 21);
    } else if (tile === T.BED) {
      ctx.fillStyle = '#7a5230';
      ctx.fillRect(px, py + 24, S, 8);
      ctx.fillStyle = '#e05a47';                       // blanket
      ctx.fillRect(px + 10, py + 14, S - 10, 12);
      ctx.fillStyle = '#fff';                          // pillow
      ctx.fillRect(px + 2, py + 14, 8, 8);
    } else if (tile === T.COUCH) {
      ctx.fillStyle = '#3f6bd8';
      ctx.fillRect(px + 2, py + 14, S - 4, 12);        // seat
      ctx.fillRect(px + 2, py + 2, 7, 24);             // backrest
      ctx.fillRect(px + S - 8, py + 8, 6, 18);         // armrest
      ctx.fillStyle = '#2c4ea8';
      ctx.fillRect(px + 4, py + 26, S - 8, 6);
    } else if (tile === T.LAMP) {
      ctx.fillStyle = '#555';
      ctx.fillRect(px + S / 2 - 2, py + 10, 4, S - 12);
      ctx.fillRect(px + S / 2 - 8, py + S - 4, 16, 4);
      ctx.fillStyle = '#ffe28a';                       // shade
      ctx.beginPath();
      ctx.moveTo(px + S / 2 - 9, py + 12); ctx.lineTo(px + S / 2 + 9, py + 12);
      ctx.lineTo(px + S / 2 + 6, py + 2); ctx.lineTo(px + S / 2 - 6, py + 2);
      ctx.fill();
    } else if (tile === T.TV) {
      ctx.fillStyle = '#222';
      ctx.fillRect(px + 2, py + 4, S - 4, 22);         // frame
      ctx.fillRect(px + S / 2 - 3, py + 26, 6, 4);     // stand
      ctx.fillRect(px + S / 2 - 9, py + 30, 18, 3);
      // flickering cartoon on screen
      const f = Math.floor(time / 250) + x;
      ctx.fillStyle = `hsl(${(f * 47) % 360}, 75%, 60%)`;
      ctx.fillRect(px + 5, py + 7, S - 10, 16);
      ctx.fillStyle = `hsl(${(f * 89 + 120) % 360}, 80%, 70%)`;
      ctx.fillRect(px + 7 + (f % 3) * 5, py + 10, 8, 8);
    }
  }

  return {
    gen, drawTile,
    isSolid: tile => SOLID.has(tile),
    isMineable: tile => MINEABLE.has(tile),
    isFurniture: tile => FURNITURE.has(tile),
    get: (wd, x, y) => (x < 0 || x >= wd.w || y < 0 || y >= wd.h) ? T.BEDROCK : wd.t[x + y * wd.w],
    set: (wd, x, y, v) => { if (x >= 0 && x < wd.w && y >= 0 && y < wd.h) wd.t[x + y * wd.w] = v; },
  };
})();
