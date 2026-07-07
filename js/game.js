// Math Miners — main engine: screens, world loop, player, questions, HUD.
const Game = (() => {
  const $ = id => document.getElementById(id);
  const canvas = $('game-canvas');
  const ctx = canvas.getContext('2d');

  const DAY_FRAMES = 7200, NIGHT_FRAMES = 3600, CYCLE = DAY_FRAMES + NIGHT_FRAMES;
  const REACH = TILE * 3.2;
  const HOTBAR_TILES = [T.DIRT, T.STONE, T.PLANK, T.SAND];

  // Build-menu catalogue. Costs are refunded when the item is removed.
  // plank/sand come from mining trees/sand; gems come from correct answers.
  const FURN_CATALOG = [
    { id: 'door',   tile: T.DOOR,  icon: '🚪', name: 'Door',   cost: { plank: 2 }, hint: 'You fit through — Groaners don\'t!' },
    { id: 'window', tile: T.GLASS, icon: '🪟', name: 'Window', cost: { sand: 1 },  hint: 'Sand turns into glass!' },
    { id: 'table',  tile: T.TABLE, icon: '🪑', name: 'Table',  cost: { plank: 2 } },
    { id: 'chair',  tile: T.CHAIR, icon: '💺', name: 'Chair',  cost: { plank: 1 } },
    { id: 'bed',    tile: T.BED,   icon: '🛏️', name: 'Bed',    cost: { plank: 2 }, hint: 'Tap it at night to sleep!' },
    { id: 'couch',  tile: T.COUCH, icon: '🛋️', name: 'Couch',  cost: { gems: 3 } },
    { id: 'lamp',   tile: T.LAMP,  icon: '💡', name: 'Lamp',   cost: { gems: 2 }, hint: 'Glows at night' },
    { id: 'tv',     tile: T.TV,    icon: '📺', name: 'TV',     cost: { gems: 4 } },
    { id: 'car',    car: true,     icon: '🚗', name: 'Car',    cost: { gems: 10 }, hint: 'Tap it to drive!' },
  ];
  const CAR_COLORS = ['#e83030', '#2196f3', '#ffb300', '#9c5fd4', '#4caf50'];

  // ---------- state ----------
  let wd = null;
  let mode = null;            // 'mission' | 'free' | 'mp'
  let missionDef = null;
  let survival = true;
  let player = null;
  let cam = { x: 0, y: 0, vw: 0, vh: 0 };
  let frame = 0, timeOfDay = 0, days = 0;
  let hearts = 3, breath = 600, invuln = 0, heartsLost = false;
  let gems = 0, goldFound = 0, blocksMined = 0, crystals = 0;
  let inventory = {}, hotbarSel = 0;
  let frozen = false, paused = false, running = false, ended = false;
  let noise = null;           // {x, y, t} — what the blind Guardian hears
  let pendingMine = null, currentQ = null, streak = 0, guardStreak = 0;
  let tameCd = 0, tameWolfRef = null;
  let spawnTimer = 0, saveTimer = 0;
  let particles = [];
  let furnSel = null;         // armed catalogue item, placed on next tap
  let cars = [], driving = null;
  let placedSet = new Set();  // tile indexes the player placed — pick up free

  const TILE_NAMES = {
    [T.GRASS]: 'Grass', [T.DIRT]: 'Dirt', [T.STONE]: 'Stone', [T.WOOD]: 'Wood',
    [T.LEAF]: 'Leaves', [T.SAND]: 'Sand', [T.GOLD]: 'Golden Block',
    [T.PLANK]: 'Planks', [T.BERRY]: 'Berry Leaves', [T.CRYSTAL]: 'Crystal',
  };
  let toastTimer = null;
  const keys = {};

  // ---------- screens ----------
  function show(id) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    $(id).classList.add('active');
  }

  // ---------- toast ----------
  function toast(msg, ms) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), ms || 2600);
  }

  // ========== TITLE / PROFILES ==========
  function faceStyle(p) {
    const s = Profiles.skinOf(p);
    return `background: linear-gradient(${s.top} 45%, ${s.bottom} 45%)`;
  }
  function renderTitle() {
    Profiles.loadAll();
    const box = $('profile-list');
    box.innerHTML = '';
    for (const p of Profiles.list) {
      const card = document.createElement('div');
      card.className = 'profile-card';
      const starCount = Object.values(p.stars).reduce((a, b) => a + b, 0);
      card.innerHTML = `<div class="profile-face" style="${faceStyle(p)}"></div>
        <div class="profile-name">${esc(p.name)}</div>
        <div class="profile-meta">age ${p.age} · ⭐${starCount} · 💎${p.gems}</div>
        <button class="profile-del">✕</button>`;
      card.querySelector('.profile-del').onclick = (e) => {
        e.stopPropagation();
        if (confirm(`Delete miner "${p.name}"? A grown-up should say yes.`)) {
          Profiles.remove(p.id);
          renderTitle();
        }
      };
      card.onclick = () => { Profiles.select(p.id); renderHome(); show('screen-home'); };
      box.appendChild(card);
    }
  }
  function esc(s) { const d = document.createElement('div'); d.textContent = s; return d.innerHTML; }

  // create form
  let pickedAge = 7, pickedSkin = 'grass';
  function renderCreate() {
    const ages = $('create-ages');
    ages.innerHTML = '';
    for (let a = 5; a <= 10; a++) {
      const b = document.createElement('div');
      b.className = 'pick-item' + (a === pickedAge ? ' sel' : '');
      b.textContent = a;
      b.onclick = () => { pickedAge = a; renderCreate(); };
      ages.appendChild(b);
    }
    const skins = $('create-skins');
    skins.innerHTML = '';
    for (const s of Profiles.SKINS) {
      const d = document.createElement('div');
      d.className = 'pick-skin' + (s.id === pickedSkin ? ' sel' : '');
      d.style.cssText = `background: linear-gradient(${s.top} 45%, ${s.bottom} 45%)`;
      d.onclick = () => { pickedSkin = s.id; renderCreate(); };
      skins.appendChild(d);
    }
  }

  // ========== HOME ==========
  function renderHome() {
    const p = Profiles.current;
    $('home-who').innerHTML = `<div class="profile-face" style="${faceStyle(p)}"></div> ${esc(p.name)}`;
    $('home-gems').textContent = `💎 ${p.gems}`;
    const map = $('mission-map');
    map.innerHTML = '';
    for (const m of MISSIONS) {
      const unlocked = Missions.unlocked(p, m.id);
      const stars = p.stars[m.id] || 0;
      const card = document.createElement('div');
      card.className = 'mission-card' + (unlocked ? '' : ' locked');
      card.innerHTML = `<div class="mission-emoji">${m.emoji}</div>
        <div class="mission-name">${m.name}</div>
        <div class="mission-stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</div>`;
      card.onclick = () => {
        if (!unlocked) { toast('Finish the quest before it first!'); return; }
        startMission(m.id);
      };
      map.appendChild(card);
    }
    $('home-pets').innerHTML = p.pets.length
      ? `🐺 Your pets: ${p.pets.map(w => esc(w.name)).join(', ')} — they join your games!`
      : '🐺 Tame a wolf in a quest and it becomes your pet forever!';
  }

  // ========== GAME SETUP ==========
  function baseReset() {
    frame = 0; days = 0;
    hearts = 3; breath = 600; invuln = 0; heartsLost = false;
    gems = 0; goldFound = 0; blocksMined = 0; crystals = 0;
    inventory = {}; hotbarSel = 0;
    frozen = false; paused = false; ended = false;
    noise = null; streak = 0; guardStreak = 0; tameCd = 0;
    particles = [];
    furnSel = null; cars = []; driving = null;
    placedSet = new Set();
    $('build-modal').classList.add('hidden');
    Mobs.clear();
    MathGen.resetSession();
    $('pause-modal').classList.add('hidden');
    $('question-modal').classList.add('hidden');
    $('tame-modal').classList.add('hidden');
  }

  function makePlayer() {
    player = {
      x: wd.spawn.x * TILE + 6, y: wd.spawn.y * TILE - 12,
      w: 22, h: 44, vx: 0, vy: 0, dir: 1, onGround: false, inWater: false, headWater: false,
    };
  }

  function spawnPets() {
    const p = Profiles.current;
    if (p.pets.length) {
      Mobs.spawnWolf(player.x - TILE, player.y);
      const w = Mobs.list[Mobs.list.length - 1];
      w.tamed = true;
      w.petName = p.pets[0].name;
    }
  }

  function surfaceYpx(tx) {
    tx = Math.max(0, Math.min(wd.w - 1, tx));
    for (let y = 0; y < wd.h; y++) {
      if (World.isSolid(World.get(wd, tx, y))) return (y - 2) * TILE;
    }
    return 0;
  }

  function startMission(id) {
    missionDef = Missions.byId(id);
    mode = 'mission';
    survival = true;
    const cfg = { seed: Math.floor(Math.random() * 2147483647), ...missionDef.world };
    wd = World.gen(cfg);
    baseReset();
    timeOfDay = missionDef.startTime || 0.05;
    makePlayer();
    spawnPets();
    if (missionDef.wolves) {
      for (let i = 0; i < missionDef.wolves; i++) {
        const tx = Math.floor(wd.w * (0.4 + 0.2 * i)) + Math.floor(Math.random() * 10);
        Mobs.spawnWolf(tx * TILE, surfaceYpx(tx));
      }
    }
    if (missionDef.guardian && wd.arena) {
      Mobs.spawnGuardian(wd.arena.x * TILE - 40, (wd.arena.y + wd.arena.h - 3) * TILE);
    }
    if (missionDef.soggiesInRiver) {
      for (let i = 0; i < missionDef.soggiesInRiver; i++) {
        const tx = Math.floor(wd.w / 2) + (i * 5 - 2);
        Mobs.spawnGroaner(tx * TILE, (wd.surface[tx] + 2) * TILE);
        Mobs.list[Mobs.list.length - 1].type = 'soggy';
      }
    }
    toast(`${missionDef.emoji} ${missionDef.name}: ${missionDef.desc}`, 4200);
    beginPlay();
  }

  function startFree(creative) {
    missionDef = null;
    mode = 'free';
    survival = !creative;
    const p = Profiles.current;
    let seed = Math.floor(Math.random() * 2147483647);
    let savedTiles = null, savedCars = [];
    if (creative) {
      const saved = loadCreativeWorld(p.id);
      if (saved) { seed = saved.seed; savedTiles = saved.tiles; savedCars = saved.cars; }
    }
    wd = World.gen({ seed, w: 200, ponds: 3, gold: 3 });
    if (savedTiles && savedTiles.length === wd.t.length) wd.t.set(savedTiles);
    baseReset();
    for (const c of savedCars) {
      cars.push({ x: c.x, y: c.y, w: 62, h: 26, vx: 0, vy: 0, dir: 1, roll: 0, onGround: false, color: c.color });
    }
    timeOfDay = 0.05;
    makePlayer();
    spawnPets();
    for (let i = 0; i < 2; i++) {
      const tx = 30 + Math.floor(Math.random() * (wd.w - 60));
      Mobs.spawnWolf(tx * TILE, surfaceYpx(tx));
    }
    toast(creative ? '🎨 Creative: build anything! Maths still opens blocks.' : '⚔️ Survival: 3 hearts. Watch the night!', 3600);
    beginPlay();
  }

  function startMP(seed, mpMode) {
    missionDef = null;
    mode = 'mp';
    survival = mpMode === 'survival';
    wd = World.gen({ seed, w: 200, ponds: 3, gold: 3 });
    baseReset();
    timeOfDay = 0.05;
    makePlayer();
    if (MP.state.role === 'guest') player.x += TILE * 2;
    spawnPets();
    toast(`👫 Friend world! Code: ${MP.state.code}`, 3000);
    beginPlay();
  }

  function beginPlay() {
    show('screen-game');
    renderHotbar();
    updateHud();
    resize();
    if (!running) { running = true; requestAnimationFrame(loop); }
  }

  // creative world persistence
  function saveCreativeWorld() {
    if (mode !== 'free' || survival || !wd) return;
    try {
      let bin = '';
      for (let i = 0; i < wd.t.length; i += 4096) bin += String.fromCharCode(...wd.t.subarray(i, i + 4096));
      const carSaves = cars.map(c => ({ x: Math.round(c.x), y: Math.round(c.y), color: c.color }));
      localStorage.setItem('mathminers_world_' + Profiles.current.id, JSON.stringify({ seed: wd.seed, b64: btoa(bin), cars: carSaves }));
    } catch (e) {}
  }
  function loadCreativeWorld(pid) {
    try {
      const raw = localStorage.getItem('mathminers_world_' + pid);
      if (!raw) return null;
      const o = JSON.parse(raw);
      const bin = atob(o.b64);
      const tiles = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) tiles[i] = bin.charCodeAt(i);
      return { seed: o.seed, tiles, cars: o.cars || [] };
    } catch (e) { return null; }
  }

  // ========== QUESTIONS ==========
  function askMine(tx, ty) {
    pendingMine = { tx, ty };
    currentQ = MathGen.next(Profiles.current.age);
    frozen = true;
    // show exactly which block this is about
    const tile = World.get(wd, tx, ty);
    $('q-block-name').textContent = TILE_NAMES[tile] || 'block';
    const qc = $('q-swatch').getContext('2d');
    qc.clearRect(0, 0, TILE, TILE);
    World.drawTile(qc, tile, 0, 0, tx, ty, performance.now());
    $('q-cancel').style.visibility = 'visible';
    $('q-text').textContent = currentQ.text;
    $('q-streak').textContent = streak >= 2 ? `🔥 ${streak} in a row!` : (currentQ.retry ? '💪 You can get this one!' : '');
    const danger = survival && Mobs.list.some(m =>
      (m.type === 'groaner' || m.type === 'soggy') &&
      Math.abs(m.x - player.x) < 6 * TILE && Math.abs(m.y - player.y) < 5 * TILE);
    $('q-mob-warn').classList.toggle('hidden', !danger);
    const box = $('q-answers');
    box.innerHTML = '';
    for (const opt of currentQ.options) {
      const b = document.createElement('button');
      b.className = 'q-ans';
      b.textContent = opt;
      b.onclick = () => answer(opt, b);
      box.appendChild(b);
    }
    $('question-modal').classList.remove('hidden');
  }

  function answer(val, btn) {
    if (!currentQ) return;
    $('q-cancel').style.visibility = 'hidden'; // answered — too late to change your mind
    const ok = val === currentQ.answer;
    MathGen.record(currentQ, ok);
    document.querySelectorAll('#q-answers .q-ans').forEach(b => {
      b.disabled = true;
      if (Number(b.textContent) === currentQ.answer) b.classList.add('right');
    });
    if (ok) {
      btn.classList.add('right');
      Sfx.correct();
      streak++;
      gems++;
      if (streak > 0 && streak % 5 === 0) { gems += 3; toast(`🔥 ${streak} in a row! +3 bonus gems!`); }
      // 3 correct in a row stuns the blind Guardian
      const g = Mobs.guardian();
      if (g) {
        guardStreak++;
        if (guardStreak >= 3 && g.stun <= 0) {
          g.stun = 420;
          guardStreak = 0;
          toast('💫 The Guardian is dizzy! Mine fast!');
        }
      }
      setTimeout(() => {
        closeQuestion();
        if (pendingMine) breakBlock(pendingMine.tx, pendingMine.ty);
        pendingMine = null;
      }, 350);
    } else {
      btn.classList.add('wrong');
      Sfx.wrong();
      streak = 0;
      guardStreak = 0;
      if (survival) {
        noise = { x: player.x + player.w / 2, y: player.y, t: performance.now() };
        angryBoost = 240;
      }
      $('q-streak').textContent = `The answer was ${currentQ.answer}. The block held on!`;
      setTimeout(() => { closeQuestion(); pendingMine = null; }, 1400);
    }
    currentQ = null;
  }

  function closeQuestion() {
    $('question-modal').classList.add('hidden');
    frozen = false;
  }

  let angryBoost = 0; // mobs speed up briefly after a wrong answer

  // ---- wolf taming ----
  function askTame(wolf) {
    if (frozen || tameCd > 0) return;
    tameWolfRef = wolf;
    frozen = true;
    const q = MathGen.next(Profiles.current.age);
    currentTameQ = q;
    $('tame-q').textContent = q.text;
    const box = $('tame-answers');
    box.innerHTML = '';
    for (const opt of q.options) {
      const b = document.createElement('button');
      b.className = 'q-ans';
      b.textContent = opt;
      b.onclick = () => {
        const ok = opt === q.answer;
        MathGen.record(q, ok);
        $('tame-modal').classList.add('hidden');
        frozen = false;
        tameCd = 360;
        if (ok) {
          Sfx.bark();
          tameWolfRef.tamed = true;
          const p = Profiles.current;
          const name = 'Pup ' + (p.pets.length + 1);
          tameWolfRef.petName = name;
          if (p.pets.length < 3) { p.pets.push({ name, color: 'grey' }); Profiles.save(); }
          gems += 2;
          toast(`🐺 ${name} is your friend forever! It fights Groaners for you.`, 3600);
        } else {
          Sfx.wrong();
          tameWolfRef.vx = (tameWolfRef.x > player.x ? 1 : -1) * 3;
          tameWolfRef.wanderT = 120;
          toast(`It was ${q.answer}. The wolf ran off — find it and try again!`);
        }
      };
      box.appendChild(b);
    }
    $('tame-modal').classList.remove('hidden');
  }
  let currentTameQ = null;

  // ========== MINING / PLACING ==========
  function breakBlock(tx, ty) {
    const tile = World.get(wd, tx, ty);
    if (!World.isMineable(tile)) return;
    World.set(wd, tx, ty, T.AIR);
    if (MP.state.active) MP.sendEdit(tx + ty * wd.w, T.AIR);
    placedSet.delete(tx + ty * wd.w);
    blocksMined++;
    Sfx.breakBlock();
    puff(tx * TILE + TILE / 2, ty * TILE + TILE / 2, '#a98', 10);
    if (tile === T.GOLD) {
      goldFound++;
      Sfx.gold();
      toast(`🟨 Golden block! ${goldFound}/${wd.goldTotal} found!`);
    } else if (tile === T.CRYSTAL) {
      crystals++;
      Sfx.gem();
      noise = { x: tx * TILE, y: ty * TILE, t: performance.now() }; // crystals are noisy!
      toast(`🔮 Crystal ${crystals}/3! The Guardian heard that…`);
    } else if (tile === T.BERRY) {
      if (survival && hearts < 3) { hearts++; toast('🫐 Berries! +1 heart'); }
      else gems++;
      Sfx.gem();
    } else {
      const drop = { [T.GRASS]: T.DIRT, [T.DIRT]: T.DIRT, [T.STONE]: T.STONE, [T.WOOD]: T.PLANK, [T.PLANK]: T.PLANK, [T.SAND]: T.SAND }[tile];
      if (drop !== undefined) {
        inventory[drop] = (inventory[drop] || 0) + 1;
        renderHotbar();
      }
    }
    updateHud();
  }

  function placeBlock(tx, ty) {
    const sel = HOTBAR_TILES[hotbarSel];
    const have = survival ? (inventory[sel] || 0) : Infinity;
    if (have <= 0) { toast('No blocks! Mine some first.'); return; }
    // don't place inside yourself or a mob
    const rect = { x: tx * TILE, y: ty * TILE, w: TILE, h: TILE };
    const hits = e => rect.x < e.x + e.w && rect.x + rect.w > e.x && rect.y < e.y + e.h && rect.y + rect.h > e.y;
    if (hits(player) || Mobs.list.some(hits)) return;
    World.set(wd, tx, ty, sel);
    if (MP.state.active) MP.sendEdit(tx + ty * wd.w, sel);
    placedSet.add(tx + ty * wd.w);
    if (survival) { inventory[sel]--; renderHotbar(); }
    puff(tx * TILE + TILE / 2, ty * TILE + TILE / 2, '#cfc', 5);
    Sfx.place();
  }

  function tapWorld(cx, cy) {
    if (frozen || paused || ended || !wd) return;
    const wx = cx + cam.x, wy = cy + cam.y;
    const tx = Math.floor(wx / TILE), ty = Math.floor(wy / TILE);
    const pcx = player.x + player.w / 2, pcy = player.y + player.h / 2;

    // tap a car: hop in (or out, if it's the one you're driving)
    const carHit = cars.find(c => wx >= c.x - 8 && wx <= c.x + c.w + 8 && wy >= c.y - 14 && wy <= c.y + c.h + 8);
    if (carHit) {
      if (driving === carHit) { exitCar(); return; }
      if (!driving && Math.hypot(wx - pcx, wy - pcy) < REACH * 1.5) { enterCar(carHit); return; }
    }
    if (driving) return; // hands on the wheel!

    if (Math.hypot(wx - pcx, wy - pcy) > REACH) return;
    const tile = World.get(wd, tx, ty);

    if (World.isFurniture(tile)) { interactFurniture(tx, ty, tile); return; }

    // a block you placed yourself picks straight back up — no question
    if (World.isMineable(tile) && placedSet.has(tx + ty * wd.w)) { pickUpPlaced(tx, ty, tile); return; }

    // furniture armed: place it on the nearest open spot (a tap that lands
    // inside the ground snaps up to the space on top of it)
    if (furnSel) {
      const spot = findOpenSpot(wx, wy, tx, ty, tile);
      if (spot) placeFurniture(spot.tx, spot.ty);
      else if (World.isMineable(tile)) askMine(tx, ty);
      return;
    }

    if (World.isMineable(tile)) { askMine(tx, ty); return; }

    if (tile === T.AIR || tile === T.WATER) {
      // forgiving aim: a tap that just misses a block still means that block
      const near = edgeNeighbours(wx, wy, tx, ty).find(n => {
        const t = World.get(wd, n.tx, n.ty);
        return World.isMineable(t) || World.isFurniture(t);
      });
      if (near) {
        const t = World.get(wd, near.tx, near.ty);
        if (World.isFurniture(t)) interactFurniture(near.tx, near.ty, t);
        else if (placedSet.has(near.tx + near.ty * wd.w)) pickUpPlaced(near.tx, near.ty, t);
        else askMine(near.tx, near.ty);
        return;
      }
      placeBlock(tx, ty);
    }
  }

  // neighbouring tiles whose edge the tap point is within SNAP px of,
  // nearest first — a fat-fingered tap usually means the closest block
  const SNAP = 10;
  function edgeNeighbours(wx, wy, tx, ty) {
    const fx = wx - tx * TILE, fy = wy - ty * TILE;
    const out = [];
    if (fx < SNAP) out.push({ tx: tx - 1, ty, d: fx });
    if (fx > TILE - SNAP) out.push({ tx: tx + 1, ty, d: TILE - fx });
    if (fy < SNAP) out.push({ tx, ty: ty - 1, d: fy });
    if (fy > TILE - SNAP) out.push({ tx, ty: ty + 1, d: TILE - fy });
    return out.sort((a, b) => a.d - b.d);
  }

  function findOpenSpot(wx, wy, tx, ty, tile) {
    const open = t => t === T.AIR || t === T.WATER;
    if (open(tile)) return { tx, ty };
    const near = edgeNeighbours(wx, wy, tx, ty).find(n => open(World.get(wd, n.tx, n.ty)));
    if (near) return near;
    // tapped the ground itself: put the item on top of it
    if (World.isSolid(tile) && open(World.get(wd, tx, ty - 1))) return { tx, ty: ty - 1 };
    return null;
  }

  function pickUpPlaced(tx, ty, tile) {
    setTile(tx, ty, T.AIR);
    placedSet.delete(tx + ty * wd.w);
    if (survival) { inventory[tile] = (inventory[tile] || 0) + 1; renderHotbar(); }
    puff(tx * TILE + TILE / 2, ty * TILE + TILE / 2, '#8f8', 6);
    Sfx.breakBlock();
    toast('👍 Picked it back up!');
  }

  // ---- furniture place / interact ----
  function placeFurniture(tx, ty) {
    const item = furnSel;
    if (!canAfford(item.cost)) { toast(`Not enough! You need ${costText(item.cost)}.`); furnSel = null; renderHotbar(); return; }
    const rect = { x: tx * TILE, y: ty * TILE, w: TILE, h: TILE };
    const hits = e => rect.x < e.x + e.w && rect.x + rect.w > e.x && rect.y < e.y + e.h && rect.y + rect.h > e.y;
    if (hits(player) || Mobs.list.some(hits)) return;

    if (item.car) {
      payCost(item.cost);
      cars.push({
        x: tx * TILE - 14, y: ty * TILE, w: 62, h: 26, vx: 0, vy: 0, dir: 1, roll: 0, onGround: false,
        color: CAR_COLORS[cars.length % CAR_COLORS.length],
      });
      Sfx.place();
      toast('🚗 Beep beep! Tap the car to drive it!');
      return;
    }
    if (item.tile === T.DOOR) {
      // doors are two tiles tall so the miner fits through the gap
      if (World.get(wd, tx, ty - 1) !== T.AIR) { toast('A door needs space above it!'); return; }
      payCost(item.cost);
      setTile(tx, ty, T.DOOR);
      setTile(tx, ty - 1, T.DOORTOP);
    } else {
      payCost(item.cost);
      setTile(tx, ty, item.tile);
    }
    Sfx.place();
  }

  function setTile(tx, ty, v) {
    World.set(wd, tx, ty, v);
    if (MP.state.active) MP.sendEdit(tx + ty * wd.w, v);
  }

  function interactFurniture(tx, ty, tile) {
    // bed at night = sleep until morning
    if (tile === T.BED && timeOfDay > 2 / 3) {
      timeOfDay = 0.9999; // dawn arrives next frame; Groaners poof there
      toast('💤 Zzz… good night!');
      return;
    }
    // otherwise tap = pick it back up (full refund, no question — it's yours)
    const pair = tile === T.DOORTOP ? { tx, ty: ty + 1 } : (tile === T.DOOR ? { tx, ty: ty - 1 } : null);
    const item = FURN_CATALOG.find(f => f.tile === tile || (pair && (f.tile === T.DOOR)));
    setTile(tx, ty, T.AIR);
    if (pair) setTile(pair.tx, pair.ty, T.AIR);
    if (item) refundCost(item.cost);
    puff(tx * TILE + TILE / 2, ty * TILE + TILE / 2, '#c0a060', 8);
    Sfx.breakBlock();
    if (item) toast(`${item.icon} ${item.name} picked up${survival ? ' — you got your stuff back' : ''}!`);
  }

  // ---- cars ----
  function enterCar(car) {
    driving = car;
    Sfx.jump();
    toast('🚗 Vroom! Arrows drive, jump button hops. Tap the car to get out.');
  }
  function exitCar() {
    const car = driving;
    driving = null;
    player.x = car.x + car.w / 2 - player.w / 2;
    player.y = car.y - player.h - 2;
    player.vy = 0;
  }

  function updateCars() {
    for (const car of cars) {
      const drive = driving === car;
      if (drive) {
        const left = keys.ArrowLeft || keys.a || touch.left;
        const right = keys.ArrowRight || keys.d || touch.right;
        const jump = keys.ArrowUp || keys.w || keys[' '] || touch.jump;
        if (left) { car.vx = -6; car.dir = -1; }
        else if (right) { car.vx = 6; car.dir = 1; }
        else car.vx *= 0.82;
        if (jump && car.onGround) { car.vy = -7.5; Sfx.jump(); }
      } else car.vx *= 0.8;

      const inWater = tileAtPx(car.x + car.w / 2, car.y + car.h / 2) === T.WATER;
      if (inWater) { car.vx *= 0.6; car.vy = Math.min(car.vy + 0.12, 1.4); }
      else car.vy = Math.min(car.vy + 0.55, 11);

      // collide with tiles (same scheme as the player, wider box)
      car.x += car.vx;
      if (car.vx > 0 && (solidAtPx(car.x + car.w, car.y + 4) || solidAtPx(car.x + car.w, car.y + car.h - 4))) {
        car.x = Math.floor((car.x + car.w) / TILE) * TILE - car.w - 0.01;
        car.vx = 0;
      } else if (car.vx < 0 && (solidAtPx(car.x, car.y + 4) || solidAtPx(car.x, car.y + car.h - 4))) {
        car.x = (Math.floor(car.x / TILE) + 1) * TILE + 0.01;
        car.vx = 0;
      }
      car.x = Math.max(0, Math.min(wd.w * TILE - car.w, car.x));
      car.y += car.vy;
      car.onGround = false;
      if (car.vy > 0) {
        if (solidAtPx(car.x + 6, car.y + car.h) || solidAtPx(car.x + car.w - 6, car.y + car.h)) {
          car.y = Math.floor((car.y + car.h) / TILE) * TILE - car.h - 0.01;
          car.vy = 0;
          car.onGround = true;
        }
      } else if (car.vy < 0) {
        if (solidAtPx(car.x + 6, car.y) || solidAtPx(car.x + car.w - 6, car.y)) {
          car.y = (Math.floor(car.y / TILE) + 1) * TILE + 0.01;
          car.vy = 0;
        }
      }
      car.roll += car.vx / 9;

      if (drive) {
        // the miner rides along (camera + multiplayer follow the player)
        player.x = car.x + car.w / 2 - player.w / 2;
        player.y = car.y + car.h - player.h;
        player.dir = car.dir;
        player.vx = car.vx;
        // squash Groaners!
        for (const m of Mobs.list) {
          if ((m.type === 'groaner' || m.type === 'soggy') && !m.dead &&
              car.x < m.x + m.w && car.x + car.w > m.x && car.y < m.y + m.h && car.y + car.h > m.y) {
            m.dead = true;
            gems++;
            Sfx.gem();
            puff(m.x + m.w / 2, m.y + m.h / 2, '#4a9a3a', 10);
            toast('🚗💥 Squashed a Groaner! +1 gem');
          }
        }
      }
    }
  }

  function drawCar(car, now) {
    const x = car.x - cam.x, y = car.y - cam.y;
    if (x < -120 || x > cam.vw + 120) return;
    const night = timeOfDay > 2 / 3;
    if (night && driving === car) { // headlight beam
      ctx.fillStyle = 'rgba(255,240,160,0.28)';
      ctx.beginPath();
      const fx = car.dir > 0 ? x + car.w : x;
      ctx.moveTo(fx, y + 10);
      ctx.lineTo(fx + car.dir * 150, y - 16);
      ctx.lineTo(fx + car.dir * 150, y + 34);
      ctx.fill();
    }
    ctx.fillStyle = car.color;
    ctx.fillRect(x, y + 6, car.w, 14);                       // body
    ctx.fillRect(x + 14, y - 6, car.w - 28, 14);             // roof
    ctx.fillStyle = 'rgba(200,235,255,0.9)';                 // window
    ctx.fillRect(x + 17, y - 3, car.w - 34, 9);
    ctx.fillStyle = '#ffe28a';                               // headlight
    ctx.fillRect(car.dir > 0 ? x + car.w - 4 : x, y + 8, 4, 5);
    for (const wx of [x + 13, x + car.w - 13]) {             // wheels
      ctx.fillStyle = '#222';
      ctx.beginPath(); ctx.arc(wx, y + car.h - 2, 8, 0, 7); ctx.fill();
      ctx.strokeStyle = '#888';
      ctx.beginPath();
      ctx.moveTo(wx - Math.cos(car.roll) * 6, y + car.h - 2 - Math.sin(car.roll) * 6);
      ctx.lineTo(wx + Math.cos(car.roll) * 6, y + car.h - 2 + Math.sin(car.roll) * 6);
      ctx.stroke();
    }
  }

  // ========== HOTBAR / HUD ==========
  function renderHotbar() {
    const bar = $('hotbar');
    bar.innerHTML = '';
    const colors = { [T.DIRT]: '#8a5a32', [T.STONE]: '#8d8d95', [T.PLANK]: '#c09050', [T.SAND]: '#e0d08a' };
    HOTBAR_TILES.forEach((t, i) => {
      const slot = document.createElement('div');
      slot.className = 'hot-slot' + (i === hotbarSel && !furnSel ? ' sel' : '');
      const cnt = survival ? (inventory[t] || 0) : '∞';
      slot.innerHTML = `<div class="swatch" style="background:${colors[t]}"></div><span class="cnt">${cnt}</span>`;
      slot.onclick = () => { hotbarSel = i; furnSel = null; renderHotbar(); };
      bar.appendChild(slot);
    });
    // build-menu slot: shows the armed furniture item, or 🛋️
    const build = document.createElement('div');
    build.className = 'hot-slot' + (furnSel ? ' sel' : '');
    build.innerHTML = `<span class="pick-icon">${furnSel ? furnSel.icon : '🛋️'}</span>`;
    build.onclick = openBuildMenu;
    bar.appendChild(build);
  }

  // ---- build menu ----
  function costText(c) {
    const bits = [];
    if (c.plank) bits.push(`${c.plank} 🟫 plank`);
    if (c.sand) bits.push(`${c.sand} 🟨 sand`);
    if (c.gems) bits.push(`${c.gems} 💎`);
    return survival ? bits.join(' + ') : 'free!';
  }
  function canAfford(c) {
    if (!survival) return true;
    if (c.plank && (inventory[T.PLANK] || 0) < c.plank) return false;
    if (c.sand && (inventory[T.SAND] || 0) < c.sand) return false;
    if (c.gems && gems + Profiles.current.gems < c.gems) return false;
    return true;
  }
  function payCost(c) {
    if (!survival) return;
    if (c.plank) inventory[T.PLANK] -= c.plank;
    if (c.sand) inventory[T.SAND] -= c.sand;
    if (c.gems) gems -= c.gems; // may dip into profile gems, settled on save
    renderHotbar();
    updateHud();
  }
  function refundCost(c) {
    if (!survival) return;
    if (c.plank) inventory[T.PLANK] = (inventory[T.PLANK] || 0) + c.plank;
    if (c.sand) inventory[T.SAND] = (inventory[T.SAND] || 0) + c.sand;
    if (c.gems) gems += c.gems;
    renderHotbar();
    updateHud();
  }

  function openBuildMenu() {
    if (ended) return;
    paused = true;
    const grid = $('build-grid');
    grid.innerHTML = '';
    for (const item of FURN_CATALOG) {
      const el = document.createElement('div');
      el.className = 'build-item' + (furnSel === item ? ' sel' : '') + (canAfford(item.cost) ? '' : ' cant');
      el.innerHTML = `<div class="build-icon">${item.icon}</div>
        <div class="build-name">${item.name}</div>
        <div class="build-cost">${costText(item.cost)}</div>`;
      el.onclick = () => {
        if (!canAfford(item.cost)) { toast(`Not enough! You need ${costText(item.cost)}.`); return; }
        furnSel = item;
        paused = false;
        $('build-modal').classList.add('hidden');
        renderHotbar();
        toast(`${item.icon} Tap the ground to put your ${item.name.toLowerCase()} down!${item.hint ? ' ' + item.hint : ''}`, 3200);
      };
      grid.appendChild(el);
    }
    $('build-modal').classList.remove('hidden');
  }

  function missionState() {
    return {
      blocksMined, days, crystals, goldFound, heartsLost,
      goldTotal: wd.goldTotal,
      hasTamedWolf: !!Mobs.tamedWolf(),
      atFlag: wd.flag
        ? Math.hypot((wd.flag.x + 0.5) * TILE - (player.x + player.w / 2), (wd.flag.y + 0.5) * TILE - (player.y + player.h / 2)) < TILE * 1.8
        : false,
    };
  }

  function updateHud() {
    $('hud-hearts').textContent = survival ? '❤️'.repeat(hearts) + '🖤'.repeat(Math.max(0, 3 - hearts)) : '🎨';
    const wallet = Math.max(0, (Profiles.current ? Profiles.current.gems : 0) + gems);
    $('hud-gems').textContent = `💎 ${wallet}`;
    $('hud-gold').textContent = `🟨 ${goldFound}/${wd ? wd.goldTotal : 3}`;
    const night = timeOfDay > 2 / 3;
    let goal = missionDef ? missionDef.goalText(missionState()) : (night ? '🌙 Night…' : '☀️ Day');
    if (mode === 'mp' && MP.state.partnerLeft) goal = '😢 Your friend left';
    $('hud-goal').textContent = goal || '';
    const bre = $('hud-breath');
    if (player && player.headWater && survival) {
      bre.classList.remove('hidden');
      bre.textContent = '💧'.repeat(Math.max(0, Math.ceil(breath / 100)));
    } else bre.classList.add('hidden');
  }

  // ========== PLAYER ==========
  function hurt(dmg) {
    if (!survival || invuln > 0 || ended || driving) return; // safe inside a car
    hearts -= dmg;
    heartsLost = true;
    invuln = 90;
    Sfx.hurt();
    puff(player.x + player.w / 2, player.y + player.h / 2, '#e05a47', 8);
    if (hearts <= 0) {
      Sfx.lose();
      toast('💔 Ouch! Back to camp you go…', 3000);
      player.x = wd.spawn.x * TILE + 6;
      player.y = wd.spawn.y * TILE - 12;
      player.vx = player.vy = 0;
      hearts = 3;
      breath = 600;
    }
    updateHud();
  }

  function tileAtPx(px, py) { return World.get(wd, Math.floor(px / TILE), Math.floor(py / TILE)); }
  function solidAtPx(px, py) { return World.isSolid(tileAtPx(px, py)); }

  function updatePlayer() {
    const left = keys.ArrowLeft || keys.a || touch.left;
    const right = keys.ArrowRight || keys.d || touch.right;
    const jump = keys.ArrowUp || keys.w || keys[' '] || touch.jump;

    player.inWater = tileAtPx(player.x + player.w / 2, player.y + player.h * 0.7) === T.WATER;
    player.headWater = tileAtPx(player.x + player.w / 2, player.y + 6) === T.WATER;

    const speed = player.inWater ? 2.3 : 3.4;
    player.vx = left ? -speed : right ? speed : 0;
    if (left) player.dir = -1;
    if (right) player.dir = 1;

    if (player.inWater) {
      player.vy = Math.min(player.vy + 0.16, 2.2);
      if (jump) player.vy = -2.6;
    } else {
      player.vy = Math.min(player.vy + 0.55, 11);
      if (jump && player.onGround) { player.vy = -10.2; Sfx.jump(); }
    }

    // breath
    if (player.headWater && survival) {
      if (breath === 600) Sfx.splash();
      breath -= 1;
      if (breath <= 0) { breath = 240; hurt(1); }
    } else breath = 600;

    // horizontal
    player.x += player.vx;
    if (player.vx > 0 && (solidAtPx(player.x + player.w, player.y + 3) || solidAtPx(player.x + player.w, player.y + player.h - 3))) {
      player.x = Math.floor((player.x + player.w) / TILE) * TILE - player.w - 0.01;
    } else if (player.vx < 0 && (solidAtPx(player.x, player.y + 3) || solidAtPx(player.x, player.y + player.h - 3))) {
      player.x = (Math.floor(player.x / TILE) + 1) * TILE + 0.01;
    }
    player.x = Math.max(0, Math.min(wd.w * TILE - player.w, player.x));

    // vertical
    player.y += player.vy;
    player.onGround = false;
    if (player.vy > 0) {
      if (solidAtPx(player.x + 3, player.y + player.h) || solidAtPx(player.x + player.w - 3, player.y + player.h)) {
        player.y = Math.floor((player.y + player.h) / TILE) * TILE - player.h - 0.01;
        player.vy = 0;
        player.onGround = true;
      }
    } else if (player.vy < 0) {
      if (solidAtPx(player.x + 3, player.y) || solidAtPx(player.x + player.w - 3, player.y)) {
        player.y = (Math.floor(player.y / TILE) + 1) * TILE + 0.01;
        player.vy = 0;
      }
    }
    if (player.y > wd.h * TILE) { // fell out of the world somehow
      player.x = wd.spawn.x * TILE; player.y = wd.spawn.y * TILE - 12; player.vy = 0;
    }
    if (invuln > 0) invuln--;
  }

  // ========== NIGHT / SPAWNING ==========
  function updateDayNight() {
    const prev = timeOfDay;
    timeOfDay += 1 / CYCLE;
    if (timeOfDay >= 1) {
      timeOfDay -= 1;
      days++;
      // dawn: Groaners and Soggies poof away
      let poofed = 0;
      for (const m of Mobs.list) {
        if (m.type === 'groaner' || m.type === 'soggy') { m.dead = true; poofed++; puff(m.x, m.y, '#4a9a3a', 6); }
      }
      if (poofed) toast('☀️ Morning! The Groaners melted away!');
    }
    const night = timeOfDay > 2 / 3;
    if (night && prev <= 2 / 3) {
      if (survival && nightSpawnsOn()) { toast('🌙 Night time… Groaners are coming!'); Sfx.night(); }
    }
    // spawn waves at night
    if (night && survival && nightSpawnsOn()) {
      spawnTimer--;
      const count = Mobs.list.filter(m => m.type === 'groaner' || m.type === 'soggy').length;
      const max = missionDef && missionDef.angry ? 6 : 3;
      if (spawnTimer <= 0 && count < max) {
        spawnTimer = missionDef && missionDef.angry ? 100 : 180;
        const side = Math.random() < 0.5 ? -1 : 1;
        const tx = Math.floor(player.x / TILE) + side * (12 + Math.floor(Math.random() * 6));
        if (tx > 2 && tx < wd.w - 3) {
          Mobs.spawnGroaner(tx * TILE, surfaceYpx(tx));
          Sfx.zombie();
        }
      }
    }
  }
  function nightSpawnsOn() {
    if (mode === 'mission') return missionDef.nightSpawns;
    return true; // free play + MP survival get night Groaners
  }

  // ========== PARTICLES ==========
  function puff(x, y, color, n) {
    for (let i = 0; i < n; i++) {
      particles.push({
        x, y,
        vx: (Math.random() - 0.5) * 5, vy: -Math.random() * 4,
        life: 30 + Math.random() * 20, color,
      });
    }
  }
  function updateParticles() {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx; p.y += p.vy; p.vy += 0.25; p.life--;
      if (p.life <= 0) particles.splice(i, 1);
    }
  }

  // ========== MAIN LOOP ==========
  function loop(now) {
    if (!running) return;
    frame++;

    if (!paused && !frozen && !ended) {
      if (!driving) updatePlayer();
      else if (invuln > 0) invuln--;
      updateCars();
      updateDayNight();
      Mobs.update({
        wd, player, noise, time: now,
        angry: angryBoost > 0 || (missionDef && missionDef.angry),
        peaceful: !survival,
        onPlayerHurt: (m, dmg) => hurt(dmg || 1),
        onGroanerDown: () => { gems++; Sfx.gem(); updateHud(); },
        onWolfNear: (m) => askTame(m),
      });
      if (angryBoost > 0) angryBoost--;
      if (tameCd > 0) tameCd--;
      updateParticles();

      // mission complete?
      if (missionDef && missionDef.done(missionState())) endMission();

      // autosave creative builds every ~10s
      if (mode === 'free' && !survival && ++saveTimer > 600) { saveTimer = 0; saveCreativeWorld(); }
    }

    if (MP.state.active && player) MP.publish(player);
    if (frame % 20 === 0) updateHud();

    render(now);
    requestAnimationFrame(loop);
  }

  // ========== MISSION END ==========
  function endMission() {
    ended = true;
    Sfx.win();
    const g = missionState();
    const starsEarned = Missions.stars(g);
    const p = Profiles.current;
    p.stars[missionDef.id] = Math.max(p.stars[missionDef.id] || 0, starsEarned);
    p.gems = Math.max(0, p.gems + gems); // session gems can be negative after big purchases
    Profiles.save();
    const rep = MathGen.report();
    setTimeout(() => {
      $('end-title').textContent = `${missionDef.emoji} ${missionDef.name} — Complete!`;
      $('end-stars').textContent = '★'.repeat(starsEarned) + '☆'.repeat(3 - starsEarned);
      let html = `<p>💎 Gems earned: <b>${gems}</b></p>
        <p>🧮 Maths: <b>${rep.correct}/${rep.asked}</b> correct</p>
        <p>🟨 Golden blocks: <b>${g.goldFound}/${g.goldTotal}</b>${g.goldFound < g.goldTotal ? ' — find them all for ★★' : ''}</p>
        <p>❤️ ${g.heartsLost ? 'Hearts were lost — keep all 3 for ★★★' : '<b>No hearts lost!</b>'}</p>`;
      if (rep.missedTexts.length) {
        html += `<p><b>To practise:</b> ${rep.missedTexts.map(esc).join(' · ')}</p>`;
      }
      $('end-report').innerHTML = html;
      show('screen-end');
    }, 900);
  }

  function quitToHome() {
    saveCreativeWorld();
    const p = Profiles.current;
    if (!ended && p) { p.gems = Math.max(0, p.gems + gems); Profiles.save(); }
    MP.leave();
    Mobs.clear();
    running = false;
    renderHome();
    show('screen-home');
  }

  // ========== RENDER ==========
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cam.vw = window.innerWidth;
    cam.vh = window.innerHeight;
    canvas.width = cam.vw * dpr;
    canvas.height = cam.vh * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function skyColors() {
    // day -> sunset -> night
    const t = timeOfDay;
    if (t < 0.6) return ['#78c4ff', '#c8ecff'];
    if (t < 2 / 3) { // sunset
      const f = (t - 0.6) / (2 / 3 - 0.6);
      return [lerpC('#78c4ff', '#28304a', f), lerpC('#c8ecff', '#e8845a', f)];
    }
    if (t < 0.95) return ['#101425', '#28304a'];
    const f = (t - 0.95) / 0.05; // dawn
    return [lerpC('#101425', '#78c4ff', f), lerpC('#28304a', '#c8ecff', f)];
  }
  function lerpC(a, b, f) {
    const pa = [1, 3, 5].map(i => parseInt(a.substr(i, 2), 16));
    const pb = [1, 3, 5].map(i => parseInt(b.substr(i, 2), 16));
    return '#' + pa.map((v, i) => Math.round(v + (pb[i] - v) * f).toString(16).padStart(2, '0')).join('');
  }

  function render(now) {
    if (!wd || !player) return;
    // camera follows player
    cam.x = Math.max(0, Math.min(wd.w * TILE - cam.vw, player.x + player.w / 2 - cam.vw / 2));
    cam.y = Math.max(0, Math.min(wd.h * TILE - cam.vh, player.y + player.h / 2 - cam.vh / 2));

    // sky
    const [top, bot] = skyColors();
    const grad = ctx.createLinearGradient(0, 0, 0, cam.vh);
    grad.addColorStop(0, top);
    grad.addColorStop(1, bot);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, cam.vw, cam.vh);

    // sun / moon
    const night = timeOfDay > 2 / 3;
    ctx.font = '40px sans-serif';
    ctx.fillText(night ? '🌙' : '☀️', cam.vw - 80, 60);

    // tiles in view
    const x0 = Math.floor(cam.x / TILE), x1 = Math.ceil((cam.x + cam.vw) / TILE);
    const y0 = Math.floor(cam.y / TILE), y1 = Math.ceil((cam.y + cam.vh) / TILE);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        World.drawTile(ctx, World.get(wd, x, y), x * TILE - cam.x, y * TILE - cam.y, x, y, now);
      }
    }

    // remote friend
    if (MP.state.active) {
      const r = MP.smoothRemote();
      if (r) {
        const skin = Profiles.SKINS.find(s => s.id === r.skin) || Profiles.SKINS[0];
        drawMiner(r.x - cam.x, r.y - cam.y, r.dir || 1, r.moving, skin, now);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 13px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(r.name || '?', r.x - cam.x + 11, r.y - cam.y - 8);
        ctx.textAlign = 'left';
      }
    }

    // mobs + pet name
    Mobs.draw(ctx, cam, now);
    const pet = Mobs.tamedWolf();
    if (pet && pet.petName) {
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText(pet.petName, pet.x - cam.x + 4, pet.y - cam.y - 8);
    }

    // the block a question is asking about pulses so you can double-check
    if (frozen && pendingMine) {
      const bx = pendingMine.tx * TILE - cam.x, by = pendingMine.ty * TILE - cam.y;
      ctx.lineWidth = 4;
      ctx.strokeStyle = `rgba(255,255,120,${0.55 + 0.4 * Math.sin(now / 130)})`;
      ctx.strokeRect(bx - 2, by - 2, TILE + 4, TILE + 4);
      ctx.lineWidth = 1;
    }

    // cars (behind the player)
    for (const car of cars) drawCar(car, now);

    // player (blinks while invulnerable; hidden while driving)
    if (!driving && invuln % 10 < 6) {
      drawMiner(player.x - cam.x, player.y - cam.y, player.dir, player.vx !== 0, Profiles.skinOf(Profiles.current), now);
    }

    // particles
    for (const p of particles) {
      ctx.fillStyle = p.color;
      ctx.globalAlpha = Math.min(1, p.life / 20);
      ctx.fillRect(p.x - cam.x, p.y - cam.y, 5, 5);
    }
    ctx.globalAlpha = 1;

    // night darkness with a glow around the player
    if (night && timeOfDay < 0.95) {
      const px = player.x + player.w / 2 - cam.x, py = player.y + player.h / 2 - cam.y;
      const g2 = ctx.createRadialGradient(px, py, 60, px, py, 320);
      g2.addColorStop(0, 'rgba(4,6,18,0)');
      g2.addColorStop(1, 'rgba(4,6,18,0.72)');
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, cam.vw, cam.vh);
      // lamps and TVs shine through the dark
      ctx.globalCompositeOperation = 'lighter';
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const tl = World.get(wd, x, y);
          if (tl !== T.LAMP && tl !== T.TV) continue;
          const lx = x * TILE + TILE / 2 - cam.x, ly = y * TILE + TILE / 3 - cam.y;
          const glow = ctx.createRadialGradient(lx, ly, 4, lx, ly, tl === T.LAMP ? 130 : 80);
          glow.addColorStop(0, tl === T.LAMP ? 'rgba(255,220,120,0.55)' : 'rgba(140,190,255,0.4)');
          glow.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = glow;
          ctx.fillRect(lx - 130, ly - 130, 260, 260);
        }
      }
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  function drawMiner(x, y, dir, moving, skin, now) {
    const step = moving ? Math.sin(now / 90) * 4 : 0;
    ctx.fillStyle = '#31425c'; // legs (jeans)
    ctx.fillRect(x + 3, y + 30 + step, 7, 14 - step);
    ctx.fillRect(x + 12, y + 30 - step, 7, 14 + step);
    ctx.fillStyle = skin.bottom; // shirt
    ctx.fillRect(x + 2, y + 15, 18, 16);
    ctx.fillStyle = '#e8b088'; // head
    ctx.fillRect(x + 3, y, 16, 15);
    ctx.fillStyle = skin.top; // hair/helmet
    ctx.fillRect(x + 3, y, 16, 5);
    ctx.fillStyle = '#111'; // eyes
    const ex = dir > 0 ? 4 : 0;
    ctx.fillRect(x + 5 + ex, y + 7, 3, 3);
    ctx.fillRect(x + 11 + ex, y + 7, 3, 3);
    // pickaxe hand
    ctx.fillStyle = '#e8b088';
    ctx.fillRect(dir > 0 ? x + 19 : x - 4, y + 17, 7, 5);
  }

  // ========== INPUT ==========
  const touch = { left: false, right: false, jump: false };
  function bindHold(id, key) {
    const el = $(id);
    const on = e => { e.preventDefault(); touch[key] = true; };
    const off = e => { e.preventDefault(); touch[key] = false; };
    el.addEventListener('pointerdown', on);
    el.addEventListener('pointerup', off);
    el.addEventListener('pointercancel', off);
    el.addEventListener('pointerleave', off);
  }

  function init() {
    // touch vs keyboard
    if (!('ontouchstart' in window)) document.body.classList.add('no-touch');
    window.addEventListener('keydown', e => { keys[e.key] = true; });
    window.addEventListener('keyup', e => { keys[e.key] = false; });
    window.addEventListener('resize', resize);
    document.addEventListener('pointerdown', () => Sfx.unlock(), { once: true });

    bindHold('tc-left', 'left');
    bindHold('tc-right', 'right');
    bindHold('tc-jump', 'jump');

    canvas.addEventListener('pointerdown', e => {
      const r = canvas.getBoundingClientRect();
      tapWorld(e.clientX - r.left, e.clientY - r.top);
    });

    // title / create
    $('btn-new-profile').onclick = () => { $('create-name').value = ''; renderCreate(); show('screen-create'); };
    $('btn-create-back').onclick = () => show('screen-title');
    $('btn-create-go').onclick = () => {
      const name = $('create-name').value.trim() || 'Miner';
      const p = Profiles.create(name, pickedAge, pickedSkin);
      Profiles.select(p.id);
      renderHome();
      show('screen-home');
    };
    $('btn-switch').onclick = () => { renderTitle(); show('screen-title'); };

    // home
    $('btn-free-survival').onclick = () => startFree(false);
    $('btn-free-creative').onclick = () => startFree(true);
    $('btn-mp-host').onclick = () => {
      $('mp-host-box').classList.remove('hidden');
      $('mp-join-box').classList.add('hidden');
      $('mp-code').textContent = '----';
      $('mp-wait').textContent = 'First pick a mode:';
      show('screen-mp');
    };
    $('btn-mp-join').onclick = () => {
      $('mp-host-box').classList.add('hidden');
      $('mp-join-box').classList.remove('hidden');
      $('mp-join-code').value = '';
      $('mp-join-msg').textContent = '';
      show('screen-mp');
    };
    $('btn-mp-back').onclick = () => { MP.leave(); show('screen-home'); };

    // multiplayer lobby
    MP.state.onStart = (seed, mpMode) => startMP(seed, mpMode);
    MP.state.onEdit = e => {
      if (!wd) return;
      const x = e.i % wd.w, y = Math.floor(e.i / wd.w);
      World.set(wd, x, y, e.v);
      puff(x * TILE + TILE / 2, y * TILE + TILE / 2, '#ccc', 6);
    };
    const host = async mpMode => {
      try {
        $('mp-wait').textContent = 'Making your world…';
        const code = await MP.createRoom(mpMode);
        $('mp-code').textContent = code;
        $('mp-wait').textContent = 'Waiting for a friend to join…';
      } catch (err) {
        $('mp-wait').textContent = '😢 Could not connect. Ask a grown-up to check the internet.';
      }
    };
    $('mp-host-survival').onclick = () => host('survival');
    $('mp-host-creative').onclick = () => host('creative');
    $('mp-join-go').onclick = async () => {
      const code = $('mp-join-code').value.trim().toUpperCase();
      if (code.length !== 4) { $('mp-join-msg').textContent = 'The code has 4 letters!'; return; }
      $('mp-join-msg').textContent = 'Joining…';
      try {
        await MP.joinRoom(code);
      } catch (err) {
        $('mp-join-msg').textContent = err.message === 'no-room'
          ? 'No world with that code — check the letters!'
          : '😢 Could not connect. Try again?';
      }
    };

    // build menu
    $('btn-build-close').onclick = () => { paused = false; $('build-modal').classList.add('hidden'); };

    // saying no is always allowed — no penalty, no noise
    $('q-cancel').onclick = () => { currentQ = null; pendingMine = null; closeQuestion(); };
    $('tame-cancel').onclick = () => { $('tame-modal').classList.add('hidden'); frozen = false; tameCd = 600; };

    // pause / end
    $('btn-pause').onclick = () => { paused = true; $('pause-modal').classList.remove('hidden'); };
    $('btn-resume').onclick = () => { paused = false; $('pause-modal').classList.add('hidden'); };
    $('btn-quit').onclick = () => { paused = false; quitToHome(); };
    $('btn-end-home').onclick = () => quitToHome();
    $('btn-end-retry').onclick = () => startMission(missionDef.id);

    renderTitle();
    show('screen-title');
  }

  document.addEventListener('DOMContentLoaded', init);
  return { toast };
})();
