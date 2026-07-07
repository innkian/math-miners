// Miner profiles saved in localStorage — name, age, skin, stars, gems, pets.
const Profiles = (() => {
  const KEY = 'mathminers_profiles';
  const SKINS = [
    { id: 'grass',  top: '#5cb54a', bottom: '#7a5230' },
    { id: 'ocean',  top: '#3f9bd8', bottom: '#2c5e8a' },
    { id: 'berry',  top: '#d85fa0', bottom: '#8a3c6c' },
    { id: 'lava',   top: '#e0793f', bottom: '#8a422c' },
    { id: 'shadow', top: '#6b6b7d', bottom: '#3c3c4a' },
    { id: 'gold',   top: '#e8c033', bottom: '#a07a1a' },
  ];

  let list = [];
  let current = null;

  function loadAll() {
    try { list = JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { list = []; }
    return list;
  }
  function saveAll() {
    try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) {}
  }

  function create(name, age, skinId) {
    const p = {
      id: 'p' + Date.now().toString(36),
      name, age, skin: skinId,
      gems: 0,
      stars: {},          // missionId -> 0..3
      pets: [],           // [{name, color}]
      created: Date.now(),
    };
    list.push(p);
    saveAll();
    return p;
  }
  function remove(id) {
    list = list.filter(p => p.id !== id);
    saveAll();
  }
  function select(id) {
    current = list.find(p => p.id === id) || null;
    if (current) MathGen.load(current.id);
    return current;
  }
  function save() { saveAll(); }
  function skinOf(p) { return SKINS.find(s => s.id === p.skin) || SKINS[0]; }

  return {
    loadAll, create, remove, select, save, skinOf,
    SKINS,
    get list() { return list; },
    get current() { return current; },
  };
})();
