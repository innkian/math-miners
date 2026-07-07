// Quest definitions — short Lego-style missions with 3-star ratings.
// Stars: 1 = finish the quest, 2 = find all 3 golden blocks, 3 = lose no hearts.
const MISSIONS = [
  {
    id: 'm1', emoji: '⛏️', name: 'First Dig',
    desc: 'Mine 10 blocks, then survive the night!',
    world: { w: 160, ponds: 2, gold: 3 },
    nightSpawns: true, startTime: 0.55, // start in the afternoon
    goalText: g => g.blocksMined < 10
      ? `⛏️ Mine ${10 - g.blocksMined} more blocks`
      : (g.days < 1 ? '🌙 Survive until morning!' : ''),
    done: g => g.blocksMined >= 10 && g.days >= 1,
  },
  {
    id: 'm2', emoji: '🌊', name: 'River Rush',
    desc: 'Cross the dangerous river to reach the flag. Build a bridge… or swim!',
    world: { w: 160, river: true, ponds: 0, gold: 3, flagX: -10 },
    nightSpawns: false, startTime: 0.05, soggiesInRiver: 2,
    goalText: () => '🚩 Reach the flag across the river',
    done: g => g.atFlag,
  },
  {
    id: 'm3', emoji: '🧟', name: 'Groaner Night',
    desc: 'The Groaners are coming! Survive TWO whole nights.',
    world: { w: 140, ponds: 2, gold: 3 },
    nightSpawns: true, angry: true, startTime: 0.62,
    goalText: g => `🌙 Survive ${2 - g.days} more night${2 - g.days === 1 ? '' : 's'}`,
    done: g => g.days >= 2,
  },
  {
    id: 'm4', emoji: '🐺', name: 'Wolf Friend',
    desc: 'Find the wild wolf, tame it with a maths treat, and walk it to the flag.',
    world: { w: 180, ponds: 2, gold: 3, flagX: -12 },
    nightSpawns: true, startTime: 0.05, wolves: 2,
    goalText: g => g.hasTamedWolf ? '🚩 Walk your wolf to the flag!' : '🐺 Find and tame a wolf',
    done: g => g.hasTamedWolf && g.atFlag,
  },
  {
    id: 'm5', emoji: '🔮', name: 'The Deep Guardian',
    desc: 'Sneak into the deep cave. Mine 3 crystals — but wrong answers make NOISE, and the blind Guardian hunts by sound!',
    world: { w: 140, h: 72, ponds: 0, gold: 3, arena: true, caves: 3, flagX: 8 },
    nightSpawns: false, startTime: 0.05, guardian: true,
    goalText: g => g.crystals < 3 ? `🔮 Mine ${3 - g.crystals} more crystals` : '🚩 Escape to the flag!',
    done: g => g.crystals >= 3 && g.atFlag,
  },
];

const Missions = {
  byId: id => MISSIONS.find(m => m.id === id),
  unlocked(profile, id) {
    const i = MISSIONS.findIndex(m => m.id === id);
    if (i <= 0) return true;
    return (profile.stars[MISSIONS[i - 1].id] || 0) >= 1;
  },
  stars(g) {
    let s = 1;
    if (g.goldFound >= g.goldTotal) s++;
    if (!g.heartsLost) s++;
    return s;
  },
};
