// Play-together over Firebase Realtime Database (same project as the
// racing game — rooms live under /rooms, this game uses 4-letter codes).
//
// The host creates a room with a world seed; friends join with the code and
// generate the identical world locally. Player positions stream ~10x/s and
// every mined/placed block is pushed to rooms/CODE/edits so both worlds
// stay in sync.
const MP = (() => {
  const state = {
    active: false,
    role: null,        // 'host' | 'guest'
    code: null,
    remote: null,      // latest snapshot of the other miner
    remoteDisp: null,  // smoothed position for drawing
    partnerLeft: false,
    onStart: null,     // cb(seed, mode) fired when the game should begin
    onEdit: null,      // cb({i, v}) fired for every remote block change
  };

  let db = null, roomRef = null, lastPub = 0;
  const editsSeen = new Set();

  function getDb() {
    if (db) return db;
    if (typeof firebase === 'undefined' || !FIREBASE_CONFIG.databaseURL) return null;
    try {
      firebase.initializeApp(FIREBASE_CONFIG);
      db = firebase.database();
    } catch (e) { db = null; }
    return db;
  }
  const timeout = ms => new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms));

  const LETTERS = 'ABCDEFGHJKLMNPRSTUVWXYZ'; // no I/O/Q — easy to read aloud
  function randomCode() {
    let c = '';
    for (let i = 0; i < 4; i++) c += LETTERS[Math.floor(Math.random() * LETTERS.length)];
    return c;
  }

  async function createRoom(mode) {
    const d = getDb();
    if (!d) throw new Error('no-sdk');
    const code = randomCode();
    const seed = Math.floor(Math.random() * 2147483647);
    roomRef = d.ref('rooms/' + code);
    await Promise.race([
      roomRef.set({
        game: 'mathminers',
        created: firebase.database.ServerValue.TIMESTAMP,
        seed, mode,
        state: 'waiting',
      }),
      timeout(6000),
    ]);
    roomRef.onDisconnect().remove();
    state.role = 'host';
    state.code = code;
    // start the moment a guest appears
    roomRef.child('players/guest').on('value', snap => {
      if (snap.exists() && !state.active) {
        roomRef.child('state').set('playing');
        begin(seed, mode);
      }
    });
    return code;
  }

  async function joinRoom(code) {
    const d = getDb();
    if (!d) throw new Error('no-sdk');
    code = code.toUpperCase().trim();
    roomRef = d.ref('rooms/' + code);
    const snap = await Promise.race([roomRef.get(), timeout(6000)]);
    if (!snap.exists()) throw new Error('no-room');
    const room = snap.val();
    if (room.game !== 'mathminers') throw new Error('no-room');
    state.role = 'guest';
    state.code = code;
    const p = Profiles.current;
    await roomRef.child('players/guest').set({
      name: p ? p.name : 'Friend', skin: p ? p.skin : 'ocean',
      joined: firebase.database.ServerValue.TIMESTAMP,
    });
    roomRef.child('players/guest').onDisconnect().remove();
    begin(room.seed, room.mode);
  }

  function begin(seed, mode) {
    state.active = true;
    state.remote = null;
    state.remoteDisp = null;
    state.partnerLeft = false;
    editsSeen.clear();

    const other = state.role === 'host' ? 'guest' : 'host';
    roomRef.child('players/' + other).on('value', snap => {
      const v = snap.val();
      if (v && v.x !== undefined) { state.remote = v; state.partnerLeft = false; }
      else if (state.active && state.remote) state.partnerLeft = true;
    });
    roomRef.child('edits').on('child_added', snap => {
      const e = snap.val();
      if (!e || editsSeen.has(snap.key)) return;
      editsSeen.add(snap.key);
      if (e.by !== state.role && state.onEdit) state.onEdit(e);
    });
    if (state.onStart) state.onStart(seed, mode);
  }

  // stream my position (~10x/s)
  function publish(player) {
    if (!state.active || !roomRef) return;
    const now = Date.now();
    if (now - lastPub < 100) return;
    lastPub = now;
    const p = Profiles.current;
    roomRef.child('players/' + state.role).update({
      x: Math.round(player.x), y: Math.round(player.y),
      dir: player.dir, moving: player.vx !== 0,
      name: p ? p.name : '?', skin: p ? p.skin : 'grass',
    });
  }

  // broadcast a block change: i = tile index, v = new tile value
  function sendEdit(i, v) {
    if (!state.active || !roomRef) return;
    const ref = roomRef.child('edits').push();
    editsSeen.add(ref.key);
    ref.set({ i, v, by: state.role });
  }

  // smooth the remote player toward its latest network position
  function smoothRemote() {
    if (!state.remote) return null;
    if (!state.remoteDisp) state.remoteDisp = { x: state.remote.x, y: state.remote.y };
    state.remoteDisp.x += (state.remote.x - state.remoteDisp.x) * 0.25;
    state.remoteDisp.y += (state.remote.y - state.remoteDisp.y) * 0.25;
    return { ...state.remote, x: state.remoteDisp.x, y: state.remoteDisp.y };
  }

  function leave() {
    state.active = false;
    if (roomRef) {
      try {
        roomRef.child('edits').off();
        roomRef.child('players/host').off();
        roomRef.child('players/guest').off();
        roomRef.child('state').off();
        if (state.role === 'host') roomRef.remove();
        else roomRef.child('players/guest').remove();
      } catch (e) {}
      roomRef = null;
    }
    state.role = null;
    state.code = null;
    state.remote = null;
    state.remoteDisp = null;
  }

  return { state, createRoom, joinRoom, publish, sendEdit, smoothRemote, leave };
})();
