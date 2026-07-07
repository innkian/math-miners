// Mobs: Groaners (zombie-ish), Soggies (what a Groaner becomes in water),
// Pixel Pups (tameable wolves) and the Deep Guardian (blind boss).
const Mobs = (() => {
  let mobs = [];

  const tileAt = (wd, px, py) => World.get(wd, Math.floor(px / TILE), Math.floor(py / TILE));
  // doors count as walls for mobs — the player walks through, Groaners can't
  const solidAt = (wd, px, py) => {
    const t = tileAt(wd, px, py);
    return World.isSolid(t) || t === T.DOOR || t === T.DOORTOP;
  };

  // axis-separated AABB vs tile collision
  function physics(wd, e, gravity) {
    e.inWater = tileAt(wd, e.x + e.w / 2, e.y + e.h / 2) === T.WATER;
    const g = e.inWater ? gravity * 0.25 : gravity;
    e.vy = Math.min(e.vy + g, e.inWater ? 2 : 11);

    // horizontal
    e.x += e.vx;
    if (e.vx > 0) {
      if (solidAt(wd, e.x + e.w, e.y + 2) || solidAt(wd, e.x + e.w, e.y + e.h - 2)) {
        e.x = Math.floor((e.x + e.w) / TILE) * TILE - e.w - 0.01;
        e.blocked = true;
      } else e.blocked = false;
    } else if (e.vx < 0) {
      if (solidAt(wd, e.x, e.y + 2) || solidAt(wd, e.x, e.y + e.h - 2)) {
        e.x = (Math.floor(e.x / TILE) + 1) * TILE + 0.01;
        e.blocked = true;
      } else e.blocked = false;
    }

    // vertical
    e.y += e.vy;
    e.onGround = false;
    if (e.vy > 0) {
      if (solidAt(wd, e.x + 2, e.y + e.h) || solidAt(wd, e.x + e.w - 2, e.y + e.h)) {
        e.y = Math.floor((e.y + e.h) / TILE) * TILE - e.h - 0.01;
        e.vy = 0;
        e.onGround = true;
      }
    } else if (e.vy < 0) {
      if (solidAt(wd, e.x + 2, e.y) || solidAt(wd, e.x + e.w - 2, e.y)) {
        e.y = (Math.floor(e.y / TILE) + 1) * TILE + 0.01;
        e.vy = 0;
      }
    }
  }

  // ---------- spawning ----------
  function spawnGroaner(x, y) {
    mobs.push({ type: 'groaner', x, y, w: 22, h: 42, vx: 0, vy: 0, dir: 1, waterTime: 0, hitCd: 0 });
  }
  function spawnWolf(x, y) {
    mobs.push({ type: 'wolf', x, y, w: 34, h: 26, vx: 0, vy: 0, dir: 1, tamed: false, wanderT: 0, attackT: 0, petName: null });
  }
  function spawnGuardian(x, y) {
    mobs.push({ type: 'guardian', x, y, w: 80, h: 88, vx: 0, vy: 0, dir: 1, stun: 0, hitCd: 0, roarT: 0 });
  }
  function clear() { mobs = []; }
  function tamedWolf() { return mobs.find(m => m.type === 'wolf' && m.tamed); }
  function guardian() { return mobs.find(m => m.type === 'guardian'); }

  // ---------- update ----------
  // ctx: { wd, player, noise:{x,y,t}, time, onPlayerHurt(), onGroanerDown(m), onWolfNear(m), peaceful }
  function update(ctx) {
    const { wd, player } = ctx;
    for (let i = mobs.length - 1; i >= 0; i--) {
      const m = mobs[i];
      if (m.dead) { mobs.splice(i, 1); continue; }
      if (m.type === 'groaner') updateGroaner(m, ctx);
      else if (m.type === 'soggy') updateSoggy(m, ctx);
      else if (m.type === 'wolf') updateWolf(m, ctx);
      else if (m.type === 'guardian') updateGuardian(m, ctx);
      // fell out of the world
      if (m.y > wd.h * TILE + 200) mobs.splice(i, 1);
    }
  }

  function chasePlayer(m, ctx, speed) {
    const { player } = ctx;
    const dx = (player.x + player.w / 2) - (m.x + m.w / 2);
    m.dir = dx > 0 ? 1 : -1;
    if (Math.abs(dx) > 6) m.vx = m.dir * speed;
    else m.vx = 0;
    if (m.blocked && m.onGround) m.vy = -8.5;   // hop over blocks
  }

  function touching(m, p) {
    return m.x < p.x + p.w && m.x + m.w > p.x && m.y < p.y + p.h && m.y + m.h > p.y;
  }

  function updateGroaner(m, ctx) {
    chasePlayer(m, ctx, ctx.angry ? 1.6 : 1.0);
    physics(ctx.wd, m, 0.5);
    // deep water for a while -> becomes a Soggy!
    if (m.inWater) {
      m.waterTime += 1;
      if (m.waterTime > 90) {
        m.type = 'soggy';
        Sfx.splash();
      }
    } else m.waterTime = 0;
    m.hitCd = Math.max(0, m.hitCd - 1);
    if (!ctx.peaceful && m.hitCd === 0 && touching(m, ctx.player)) {
      ctx.onPlayerHurt(m);
      m.hitCd = 90;
    }
    if (Math.random() < 0.004) Sfx.zombie();
  }

  function updateSoggy(m, ctx) {
    if (m.inWater) {
      // swims: steer straight at the player
      const px = ctx.player.x + ctx.player.w / 2, py = ctx.player.y + ctx.player.h / 2;
      const dx = px - (m.x + m.w / 2), dy = py - (m.y + m.h / 2);
      const len = Math.hypot(dx, dy) || 1;
      m.vx = (dx / len) * 1.7;
      m.vy = (dy / len) * 1.4;
      m.dir = dx > 0 ? 1 : -1;
      // custom water motion: no gravity pull
      m.x += m.vx; m.y += m.vy;
      m.inWater = tileAt(ctx.wd, m.x + m.w / 2, m.y + m.h / 2) === T.WATER;
      if (!m.inWater) { /* swam out of the pool edge — resume normal physics next frame */ }
    } else {
      chasePlayer(m, ctx, 0.7); // slow on land
      physics(ctx.wd, m, 0.5);
    }
    m.hitCd = Math.max(0, (m.hitCd || 0) - 1);
    if (!ctx.peaceful && m.hitCd === 0 && touching(m, ctx.player)) {
      ctx.onPlayerHurt(m);
      m.hitCd = 90;
    }
  }

  function updateWolf(m, ctx) {
    if (m.tamed) {
      // follow the owner; pounce on nearby Groaners
      let target = null, best = 5 * TILE;
      for (const o of mobs) {
        if ((o.type === 'groaner' || o.type === 'soggy') && !o.dead) {
          const d = Math.abs(o.x - m.x) + Math.abs(o.y - m.y);
          if (d < best) { best = d; target = o; }
        }
      }
      const goal = target || ctx.player;
      const dx = (goal.x + goal.w / 2) - (m.x + m.w / 2);
      m.dir = dx > 0 ? 1 : -1;
      m.vx = Math.abs(dx) > (target ? 4 : TILE * 1.6) ? m.dir * 2.4 : 0;
      if (m.blocked && m.onGround) m.vy = -8.5;
      if (target && touching(m, target)) {
        m.attackT++;
        if (m.attackT > 40) {
          target.dead = true;
          m.attackT = 0;
          Sfx.bark();
          ctx.onGroanerDown(target);
        }
      } else m.attackT = 0;
      // teleport to owner if left far behind
      if (Math.abs(ctx.player.x - m.x) > 14 * TILE) {
        m.x = ctx.player.x; m.y = ctx.player.y - TILE;
      }
    } else {
      // wild: amble around, notice a close-by player
      m.wanderT--;
      if (m.wanderT <= 0) {
        m.vx = (Math.random() < 0.4 ? 0 : (Math.random() < 0.5 ? 1 : -1)) * 1.2;
        m.dir = m.vx >= 0 ? 1 : -1;
        m.wanderT = 60 + Math.random() * 120;
      }
      if (m.blocked && m.onGround) m.vy = -7;
      const d = Math.abs(ctx.player.x - m.x) + Math.abs(ctx.player.y - m.y);
      if (d < TILE * 2.2) ctx.onWolfNear(m);
    }
    physics(ctx.wd, m, 0.5);
  }

  function updateGuardian(m, ctx) {
    m.hitCd = Math.max(0, m.hitCd - 1);
    if (m.stun > 0) {
      m.stun--;
      m.vx = 0;
      physics(ctx.wd, m, 0.5);
      return;
    }
    // blind: walks toward the last NOISE it heard, not the player
    const noise = ctx.noise;
    if (noise && ctx.time - noise.t < 6000) {
      const dx = noise.x - (m.x + m.w / 2);
      m.dir = dx > 0 ? 1 : -1;
      m.vx = Math.abs(dx) > 10 ? m.dir * 1.9 : 0;
    } else {
      m.vx = m.dir * 0.5; // slow prowl
      if (m.blocked) m.dir *= -1;
    }
    if (m.blocked && m.onGround) m.vy = -9;
    physics(ctx.wd, m, 0.5);
    if (!ctx.peaceful && m.hitCd === 0 && touching(m, ctx.player)) {
      ctx.onPlayerHurt(m, 2); // guardian knocks harder
      m.hitCd = 120;
    }
    m.roarT--;
    if (m.roarT < 0) { Sfx.guardian(); m.roarT = 300 + Math.random() * 300; }
  }

  // ---------- drawing ----------
  function draw(ctx2d, cam, time) {
    for (const m of mobs) {
      const x = m.x - cam.x, y = m.y - cam.y;
      if (x < -150 || x > cam.vw + 150 || y < -150 || y > cam.vh + 150) continue;
      if (m.type === 'groaner') drawGroaner(ctx2d, m, x, y, '#4a9a3a', '#2c6e1a');
      else if (m.type === 'soggy') drawGroaner(ctx2d, m, x, y, '#3f9bd8', '#20608a');
      else if (m.type === 'wolf') drawWolf(ctx2d, m, x, y, time);
      else if (m.type === 'guardian') drawGuardian(ctx2d, m, x, y, time);
    }
  }

  function drawGroaner(c, m, x, y, skin, shirt) {
    const step = Math.sin(Date.now() / 150) * 3;
    c.fillStyle = '#385'; // legs
    c.fillRect(x + 3, y + 28 + step, 7, 14 - step);
    c.fillRect(x + 12, y + 28 - step, 7, 14 + step);
    c.fillStyle = shirt;
    c.fillRect(x + 2, y + 14, 18, 15);
    c.fillStyle = skin; // head
    c.fillRect(x + 3, y, 16, 14);
    c.fillStyle = '#111'; // eyes
    const ex = m.dir > 0 ? 4 : 0;
    c.fillRect(x + 5 + ex, y + 4, 3, 3);
    c.fillRect(x + 11 + ex, y + 4, 3, 3);
    // zombie arms straight out
    c.fillStyle = skin;
    c.fillRect(m.dir > 0 ? x + 18 : x - 8, y + 15, 12, 5);
  }

  function drawWolf(c, m, x, y, time) {
    const trot = m.vx !== 0 ? Math.sin(time / 100) * 3 : 0;
    c.fillStyle = m.tamed ? '#d8d8e0' : '#9a9aa5';
    c.fillRect(x + 4, y + 4, 26, 13);              // body
    c.fillRect(x + (m.dir > 0 ? 24 : -2), y, 12, 11); // head
    c.fillStyle = m.tamed ? '#c0c0cc' : '#84848f';
    c.fillRect(x + 6, y + 16 + trot, 4, 10 - trot);   // legs
    c.fillRect(x + 22, y + 16 - trot, 4, 10 + trot);
    // ears + tail
    c.fillRect(x + (m.dir > 0 ? 26 : 4), y - 4, 3, 5);
    c.fillRect(x + (m.dir > 0 ? 31 : -1), y - 4, 3, 5);
    c.fillRect(x + (m.dir > 0 ? 0 : 30), y + 2, 5, 4);
    c.fillStyle = '#111';
    c.fillRect(x + (m.dir > 0 ? 32 : 2), y + 3, 2, 2); // eye
    if (m.tamed) { // red collar
      c.fillStyle = '#e83030';
      c.fillRect(x + (m.dir > 0 ? 22 : 8), y + 8, 4, 6);
    }
  }

  function drawGuardian(c, m, x, y, time) {
    const breathe = Math.sin(time / 300) * 2;
    c.fillStyle = m.stun > 0 ? '#4a7a8a' : '#12414a';
    c.fillRect(x, y + breathe, m.w, m.h - breathe);
    c.fillStyle = '#0a2a30';
    c.fillRect(x + 8, y + 10 + breathe, m.w - 16, 20); // head band
    // glowing chest core (flashes when stunned)
    c.fillStyle = m.stun > 0 ? '#ffd23f' : (Math.sin(time / 200) > 0 ? '#4fe8d8' : '#2fb8a8');
    c.fillRect(x + m.w / 2 - 7, y + 40, 14, 18);
    // no eyes — it is blind! antler-ish horns instead
    c.fillStyle = '#0a2a30';
    c.fillRect(x + 6, y - 12 + breathe, 8, 16);
    c.fillRect(x + m.w - 14, y - 12 + breathe, 8, 16);
    if (m.stun > 0) {
      c.fillStyle = '#fff';
      c.font = '22px sans-serif';
      c.fillText('💫', x + m.w / 2 - 11, y - 10);
    }
  }

  return { update, draw, spawnGroaner, spawnWolf, spawnGuardian, clear, tamedWolf, guardian, get list() { return mobs; } };
})();
