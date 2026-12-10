// Lobby Lies server — node server.js  (needs: npm install)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const LL = require('./public/shared.js');

const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' };

// ---------- maps ----------
function loadMaps() {
  const maps = {};
  const dir = path.join(PUB, 'maps');
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    try {
      const m = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      const err = LL.validateMap(m);
      if (err) { console.log('map', f, 'skipped:', err); continue; }
      maps[f.replace(/\.json$/, '')] = m;
    } catch (e) { console.log('map', f, 'failed to load:', e.message); }
  }
  return maps;
}
let MAPS = loadMaps();

// ---------- http ----------
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  if (p === '/api/maps') { MAPS = loadMaps(); res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(Object.keys(MAPS).map(k => ({ id: k, name: MAPS[k].name })))); }
  const fp = path.join(PUB, path.normalize(p));
  if (!fp.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(fp, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream', 'Cache-Control': p.endsWith('.png') ? 'public, max-age=86400' : 'no-cache' });
    res.end(data);
  });
});
const wss = new WebSocketServer({ server, maxPayload: 8192 });

// ---------- helpers ----------
const rooms = {};
let nextId = 1;
let nextBotId = -1;
const BOT_NAMES = ['Mochi', 'Biscuit', 'Pickles', 'Noodle', 'Waffles', 'Pebble', 'Mittens', 'Sprout', 'Pudding', 'Miso', 'Button', 'Toffee', 'Bean', 'Paws'];
const now = () => Date.now();
const rand = (a, b) => a + Math.random() * (b - a);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const shuffle = arr => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };
const send = (p, o) => { if (p.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify(o)); };
const cleanName = s => String(s || '').replace(/[^\w \-!.?]/g, '').trim().slice(0, 12) || 'Cat';

const DEFAULTS = {
  map: 'cat-cafe', maxPlayers: 15, impostors: 1,
  shotgunner: true, ant: true, squadder: true,
  engineer: true, detective: true, guardian: true,
  jester: true, fishthief: true,
  killCooldown: 25, killRange: 90, speed: 170, tasksPerPlayer: 5,
  discussionTime: 30, votingTime: 45, emergencyMeetings: 1, emergencyCooldown: 15,
  visionCrew: 300, visionImp: 420, antTime: 20, squadMult: 1.5, alarmTime: 6,
  confirmEjects: true, fishGoal: 6, sabotageCooldown: 30
};
const LIMITS = {
  maxPlayers: [1, 15], impostors: [1, 3], killCooldown: [5, 60], killRange: [50, 160], speed: [100, 260], tasksPerPlayer: [1, 10],
  discussionTime: [0, 120], votingTime: [10, 120], emergencyMeetings: [0, 5], emergencyCooldown: [0, 60],
  visionCrew: [120, 600], visionImp: [120, 700], antTime: [5, 90], squadMult: [1, 3], alarmTime: [2, 15], fishGoal: [2, 12], sabotageCooldown: [10, 90]
};

function makeCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (;;) { let c = ''; for (let i = 0; i < 4; i++) c += A[Math.floor(Math.random() * A.length)]; if (!rooms[c]) return c; }
}
function newRoom() {
  const code = makeCode();
  return (rooms[code] = { code, players: [], host: null, phase: 'lobby', settings: { ...DEFAULTS }, g: null });
}
function pubPlayer(p, r) { return { id: p.id, name: p.name, color: p.color, host: r.host === p.id, bot: !!p.bot }; }
function lobbyInfo(r) {
  return { t: 'room', code: r.code, phase: r.phase, host: r.host, settings: r.settings, players: r.players.map(p => pubPlayer(p, r)), maps: Object.keys(MAPS).map(k => ({ id: k, name: MAPS[k].name })) };
}
function broadcast(r, o) { for (const p of r.players) send(p, o); }
function sendLobby(r) { broadcast(r, lobbyInfo(r)); }
function pickColor(r, want) {
  const used = new Set(r.players.map(p => p.color));
  if (want != null && !used.has(want) && want >= 0 && want < 20) return want;
  for (let i = 0; i < 20; i++) if (!used.has(i)) return i;
  return 0;
}

// ---------- game setup ----------
const isImp = p => LL.ROLES[p.role].team === 'imp';
const isCrewTeam = p => LL.ROLES[p.role].team === 'crew';

function fillBots(r) {
  const wanted = Math.max(0, (r.settings.maxPlayers || 15) - r.players.length);
  const usedNames = new Set(r.players.map(p => p.name));
  for (let i = 0; i < wanted; i++) {
    let name = BOT_NAMES.find(n => !usedNames.has(n)) || `Cat${i + 1}`;
    usedNames.add(name);
    const bot = {
      id: nextBotId--, ws: null, room: r, name, color: pickColor(r, null), bot: true,
      x: 0, y: 0, dx: 0, dy: 0, face: 1, moving: false, busy: false,
      alive: true, inVent: -1, tasks: [], lastIn: now(), botThinkAt: 0,
      botTarget: null, botStuckAt: 0, botLastX: 0, botLastY: 0
    };
    r.players.push(bot);
  }
}

function startGame(r) {
  fillBots(r);
  const s = r.settings;
  const map = MAPS[s.map] || MAPS['cat-cafe'] || Object.values(MAPS)[0];
  const ps = shuffle(r.players.slice());
  const n = ps.length;
  const roleOf = {};

  // Solo rooms are a relaxed practice mode: one crewmate can complete tasks
  // without needing another player to act as an impostor.
  if (n === 1) {
    roleOf[ps[0].id] = 'crew';
  } else {
    const nImp = Math.max(1, Math.min(s.impostors, Math.floor((n - 1) / 2) || 1));
    const impRoles = ['impostor', 'shotgunner', 'ant', 'squadder'].filter(k => k === 'impostor' || s[k]);
    const impPool = impRoles.slice();
    for (let i = 0; i < nImp; i++) {
      const role = i === 0 && impPool.length > 1 && Math.random() < 0.7 ? impPool[1 + Math.floor(Math.random() * (impPool.length - 1))] : impRoles[Math.floor(Math.random() * impRoles.length)];
      roleOf[ps[i].id] = role;
    }
  }
  const nImp = n === 1 ? 0 : ps.filter(p => LL.ROLES[roleOf[p.id]] && LL.ROLES[roleOf[p.id]].team === 'imp').length;
  const rest = ps.filter(p => !roleOf[p.id]);
  const special = shuffle(['engineer', 'detective', 'guardian', 'jester', 'fishthief'].filter(k => s[k]));
  // keep at least 2 plain crew-ish cats
  let idx = 0;
  while (special.length && idx < rest.length - 2) { roleOf[rest[idx].id] = special.pop(); idx++; }
  for (const p of rest) if (!roleOf[p.id]) roleOf[p.id] = 'crew';

  const g = {
    map, mapId: s.map, start: now(), bodies: [], nextBody: 1, meetingsLeft: {}, lastMeeting: now(), alarm: null,
    lights: { off: false, cd: now() + 15000 }, fish: [], fishCollected: 0, meeting: null, over: null, taskPool: map.tasks
  };
  r.g = g; r.phase = 'playing';
  const taskPool = map.tasks;
  r.players.forEach((p, i) => {
    p.role = roleOf[p.id]; p.alive = true; p.busy = false; p.inVent = -1; p.dx = 0; p.dy = 0; p.face = 1; p.moving = false;
    p.killCd = now() + 12000; p.abilCd = 0; p.shield = false; p.guardUsed = false; p.sabCd = now() + 20000; p.fishes = 0;
    p.tasks = shuffle(taskPool.slice()).slice(0, Math.min(s.tasksPerPlayer, taskPool.length)).map(t => ({ id: t.id, done: false }));
    g.meetingsLeft[p.id] = s.emergencyMeetings;
    p.lastIn = now();
    if (p.bot) { p.botThinkAt = 0; p.botTarget = null; p.botStuckAt = now(); p.botLastX = p.x; p.botLastY = p.y; }
  });
  placeSpawn(r);
  if (r.players.some(p => p.role === 'fishthief')) {
    const floors = map.floors;
    let tries = 0;
    while (g.fish.length < Math.max(s.fishGoal * 2, 10) && tries++ < 500) {
      const f = floors[Math.floor(Math.random() * floors.length)];
      const x = f.x + 30 + Math.random() * Math.max(1, f.w - 60), y = f.y + 30 + Math.random() * Math.max(1, f.h - 60);
      if (LL.canStand(map, x, y)) g.fish.push({ id: g.fish.length + 1, x: Math.round(x), y: Math.round(y) });
    }
  }
  const imps = r.players.filter(isImp);
  for (const p of r.players) {
    send(p, {
      t: 'start', map: { ...map, id: s.map }, role: p.role, tasks: p.tasks, color: p.color, settings: s,
      mates: isImp(p) ? imps.map(m => ({ id: m.id, role: m.role })) : [],
      players: r.players.map(q => pubPlayer(q, r))
    });
  }
}
function placeSpawn(r) {
  const g = r.g, sp = g.map.spawn, n = r.players.length;
  r.players.forEach((p, i) => {
    const a = (i / n) * Math.PI * 2;
    let placed = false;
    for (let rad = 55; rad < 260 && !placed; rad += 20) {
      for (let k = 0; k < 12 && !placed; k++) {
        const aa = a + k * 0.5;
        const x = sp.x + Math.cos(aa) * rad, y = sp.y + Math.sin(aa) * rad * 0.7;
        if (LL.canStand(g.map, x, y)) { p.x = x; p.y = y; placed = true; }
      }
    }
    if (!placed) { p.x = sp.x; p.y = sp.y; }
    p.inVent = -1; p.dx = p.dy = 0;
  });
}

// ---------- win conditions ----------
function taskTotals(r) {
  let total = 0, done = 0;
  for (const p of r.players) if (isCrewTeam(p)) for (const t of p.tasks) { total++; if (t.done) done++; }
  return { total, done };
}
function endGame(r, winner, text) {
  const g = r.g; if (!g || g.over) return;
  g.over = { winner, text };
  r.phase = 'ended';
  broadcast(r, { t: 'end', winner, text, roles: r.players.map(p => ({ id: p.id, name: p.name, color: p.color, role: p.role, alive: p.alive })) });
}
function checkWin(r) {
  const g = r.g; if (!g || g.over) return false;
  // Solo practice mode: only end when the player finishes their tasks.
  if (r.players.length === 1) {
    const { total, done } = taskTotals(r);
    if (total > 0 && done >= total) {
      endGame(r, 'crew', 'All tasks finished. The crew wins!');
      return true;
    }
    return false;
  }
  const alive = r.players.filter(p => p.alive);
  const aImp = alive.filter(isImp).length, aOther = alive.length - aImp;
  const { total, done } = taskTotals(r);
  if (aImp === 0) { endGame(r, 'crew', 'All impostors are gone. The crew wins!'); return true; }
  if (aImp >= aOther) { endGame(r, 'imp', 'The impostors took over the cafe!'); return true; }
  if (total > 0 && done >= total) { endGame(r, 'crew', 'All tasks finished. The crew wins!'); return true; }
  const ft = r.players.find(p => p.role === 'fishthief' && p.fishes >= r.settings.fishGoal);
  if (ft) { endGame(r, 'fishthief', `${ft.name} stole all the fish. The Fish Thief wins!`); return true; }
  return false;
}

// ---------- actions ----------
function killTargets(r, p) {
  const s = r.settings;
  const cand = r.players.filter(q => q.alive && q.id !== p.id && !isImp(q) && q.inVent < 0 && dist(p, q) <= s.killRange).sort((a, b) => dist(p, a) - dist(p, b));
  return cand.slice(0, p.role === 'squadder' ? 2 : 1);
}
function doKill(r, p) {
  const g = r.g, s = r.settings;
  if (!g || r.phase !== 'playing' || !p.alive || !isImp(p) || p.inVent >= 0 || now() < p.killCd) return;
  const targets = killTargets(r, p);
  if (!targets.length) return;
  let killed = 0;
  for (const t of targets) {
    if (t.shield) {
      t.shield = false;
      const gd = r.players.find(q => q.role === 'guardian');
      if (gd) send(gd, { t: 'toast', msg: `Your shield on ${t.name} blocked a kill!` });
      send(t, { t: 'toast', msg: 'Your shield saved you from a kill!' });
      send(p, { t: 'toast', msg: 'The kill was blocked by a shield!' });
      continue;
    }
    t.alive = false; t.busy = false; killed++;
    const body = { id: g.nextBody++, x: t.x, y: t.y, color: t.color, pid: t.id, name: t.name };
    if (p.role === 'ant') body.antEnd = now() + s.antTime * 1000, body.antStart = now();
    g.bodies.push(body);
    send(t, { t: 'died', by: p.name });
  }
  const mult = p.role === 'squadder' ? s.squadMult : 1;
  p.killCd = now() + s.killCooldown * 1000 * mult;
  if (killed && p.role === 'shotgunner') {
    g.alarm = { x: p.x, y: p.y, until: now() + s.alarmTime * 1000, id: now() };
  }
  if (killed) { const t0 = targets[0]; p.x = t0.x; p.y = t0.y; }
  checkWin(r);
}
function nearbyBody(r, p) { return r.g.bodies.find(b => (!b.antEnd || b.antEnd > now()) && dist(p, b) < 110); }
function startMeeting(r, caller, bodyId) {
  const g = r.g, s = r.settings;
  if (g.meeting || r.phase !== 'playing') return;
  r.phase = 'meeting';
  for (const p of r.players) { p.inVent = -1; p.dx = p.dy = 0; p.busy = false; }
  const body = bodyId ? g.bodies.find(b => b.id === bodyId) : null;
  g.alarm = null;
  g.meeting = {
    sub: s.discussionTime > 0 ? 'discuss' : 'vote', until: now() + (s.discussionTime > 0 ? s.discussionTime : s.votingTime) * 1000,
    caller: caller.id, body: body ? body.name : null, votes: {}, chat: [],
    suspicions: {}, lastStatement: null, lastStatementKind: 'general', lastAccusation: null,
    // Each bot gets a couple of scheduled lines from fixed dialogue lists.
    botChat: r.players.filter(p => p.bot && p.alive).map(p => ({
      id: p.id, nextAt: now() + rand(1800, 6500), lines: 0,
      maxLines: s.discussionTime >= 18 ? 3 : 1
    }))
  };
  g.lights.off = false;
  broadcast(r, meetingInfo(r));
}
function meetingInfo(r) {
  const m = r.g.meeting;
  return {
    t: 'meeting', sub: m.sub, left: Math.max(0, Math.round((m.until - now()) / 1000)), caller: m.caller, body: m.body,
    players: r.players.map(p => ({ id: p.id, name: p.name, color: p.color, alive: p.alive, voted: m.votes[p.id] !== undefined }))
  };
}
function resolveVotes(r) {
  const g = r.g, m = g.meeting;
  const tally = {};
  let skips = 0;
  for (const [vid, tgt] of Object.entries(m.votes)) {
    if (tgt === 'skip') skips++; else tally[tgt] = (tally[tgt] || 0) + 1;
  }
  let top = null, topN = 0, tie = false;
  for (const [id, n] of Object.entries(tally)) { if (n > topN) { top = +id; topN = n; tie = false; } else if (n === topN) tie = true; }
  let ejected = null;
  if (top !== null && !tie && topN > skips) ejected = r.players.find(p => p.id === top);
  const votes = Object.entries(m.votes).map(([v, t]) => ({ voter: +v, target: t }));
  m.sub = 'result'; m.until = now() + 7000;
  let text = 'No one was ejected. (Skipped)';
  if (tie && topN > 0) text = 'No one was ejected. (Tie)';
  let jesterWin = null;
  if (ejected) {
    ejected.alive = false; ejected.inVent = -1;
    text = r.settings.confirmEjects ? `${ejected.name} was ejected. They were ${LL.ROLES[ejected.role].name === 'Impostor' ? 'an' : 'a'} ${LL.ROLES[ejected.role].name}.` : `${ejected.name} was ejected.`;
    if (ejected.role === 'jester') jesterWin = ejected;
  }
  m.result = { ejected: ejected ? ejected.id : null, text, jesterWin: jesterWin ? jesterWin.id : null };
  broadcast(r, { t: 'result', votes, text, ejected: ejected ? { id: ejected.id, name: ejected.name, color: ejected.color } : null });
}
function finishMeeting(r) {
  const g = r.g, m = g.meeting;
  const jw = m.result && m.result.jesterWin;
  g.meeting = null;
  if (jw) { const j = r.players.find(p => p.id === jw); endGame(r, 'jester', `${j.name} tricked everyone. The Jester wins!`); return; }
  if (checkWin(r)) return;
  r.phase = 'playing';
  g.bodies = []; g.lastMeeting = now(); g.alarm = null;
  for (const p of r.players) { p.killCd = Math.max(p.killCd, now() + 10000); p.sabCd = Math.max(p.sabCd, now() + 15000); }
  placeSpawn(r);
}

function nearTask(g, p, id) {
  const t = g.map.tasks.find(t => t.id === id);
  return t && Math.hypot(t.x - p.x, t.y - p.y) < 130 ? t : null;
}

// ---------- messages ----------
function onMessage(p, msg) {
  const r = p.room;
  if (!r) return;
  const g = r.g, s = r.settings;
  switch (msg.t) {
    case 'color':
      if (r.phase === 'lobby') { const used = r.players.some(q => q.id !== p.id && q.color === msg.c); if (!used && msg.c >= 0 && msg.c < 20) { p.color = msg.c | 0; sendLobby(r); } }
      break;
    case 'settings':
      if (r.host !== p.id || r.phase !== 'lobby' || !msg.s) break;
      for (const k of Object.keys(DEFAULTS)) {
        if (!(k in msg.s)) continue;
        const v = msg.s[k];
        if (typeof DEFAULTS[k] === 'boolean') s[k] = !!v;
        else if (k === 'map') { if (MAPS[v]) s.map = v; }
        else if (typeof DEFAULTS[k] === 'number') { const L = LIMITS[k]; let n = +v; if (isFinite(n)) { if (L) n = Math.max(L[0], Math.min(L[1], n)); if (k === 'maxPlayers') n = Math.max(n, r.players.length); s[k] = n; } }
      }
      sendLobby(r);
      break;
    case 'start':
      if (r.host !== p.id || r.phase !== 'lobby') break;
      if (r.players.length < 1) { send(p, { t: 'toast', msg: 'You need to be in the room to start.' }); break; }
      startGame(r);
      break;
    case 'again':
      if (r.host !== p.id || r.phase !== 'ended') break;
      r.phase = 'lobby'; r.g = null; sendLobby(r);
      break;
    case 'in':
      if (r.phase !== 'playing') break;
      p.lastIn = now(); p.busy = !!msg.busy;
      if (p.inVent >= 0) { p.dx = p.dy = 0; break; }
      { let dx = +msg.dx || 0, dy = +msg.dy || 0; const m = Math.hypot(dx, dy); if (m > 1) { dx /= m; dy /= m; } p.dx = dx; p.dy = dy; if (dx) p.face = dx > 0 ? 1 : -1; }
      break;
    case 'kill': doKill(r, p); break;
    case 'report':
      if (r.phase !== 'playing' || !p.alive || p.inVent >= 0) break;
      { const b = nearbyBody(r, p); if (b) startMeeting(r, p, b.id); }
      break;
    case 'emergency':
      if (r.phase !== 'playing' || !p.alive || p.inVent >= 0) break;
      if (Math.hypot(g.map.button.x - p.x, g.map.button.y - p.y) > 110) break;
      if ((g.meetingsLeft[p.id] || 0) <= 0) { send(p, { t: 'toast', msg: 'No emergency meetings left.' }); break; }
      if (now() - g.lastMeeting < s.emergencyCooldown * 1000) { send(p, { t: 'toast', msg: 'The button is recharging...' }); break; }
      if (g.lights.off) { send(p, { t: 'toast', msg: 'Fix the lights first!' }); break; }
      g.meetingsLeft[p.id]--; startMeeting(r, p, null);
      break;
    case 'vent':
      if (r.phase !== 'playing' || !p.alive) break;
      if (!(isImp(p) || p.role === 'engineer')) break;
      if (p.inVent >= 0) { p.inVent = -1; break; }
      { let bi = -1, bd = 90; g.map.vents.forEach((v, i) => { const d = Math.hypot(v.x - p.x, v.y - p.y); if (d < bd) { bd = d; bi = i; } });
        if (bi >= 0) { p.inVent = bi; p.x = g.map.vents[bi].x; p.y = g.map.vents[bi].y; p.dx = p.dy = 0; } }
      break;
    case 'ventmove':
      if (r.phase !== 'playing' || p.inVent < 0) break;
      { const v = g.map.vents[p.inVent]; const to = msg.to | 0; if (v && v.links && v.links.includes(to) && g.map.vents[to]) { p.inVent = to; p.x = g.map.vents[to].x; p.y = g.map.vents[to].y; } }
      break;
    case 'ability':
      if (r.phase !== 'playing' || !p.alive || p.inVent >= 0) break;
      if (p.role === 'detective') {
        if (now() < p.abilCd) break;
        const t = r.players.filter(q => q.alive && q.id !== p.id && dist(p, q) < 110).sort((a, b) => dist(p, a) - dist(p, b))[0];
        if (!t) { send(p, { t: 'toast', msg: 'Nobody close enough to scan.' }); break; }
        p.abilCd = now() + 20000;
        const sus = LL.ROLES[t.role].team !== 'crew';
        send(p, { t: 'toast', msg: sus ? `${t.name} looks SUSPICIOUS...` : `${t.name} seems innocent.` });
      } else if (p.role === 'guardian') {
        if (p.guardUsed) { send(p, { t: 'toast', msg: 'You already used your shield.' }); break; }
        const t = r.players.filter(q => q.alive && q.id !== p.id && dist(p, q) < 110).sort((a, b) => dist(p, a) - dist(p, b))[0];
        if (!t) { send(p, { t: 'toast', msg: 'Nobody close enough to shield.' }); break; }
        t.shield = true; p.guardUsed = true; p.shieldOn = t.id;
        send(p, { t: 'toast', msg: `${t.name} is now shielded.` });
      }
      break;
    case 'sabotage':
      if (r.phase !== 'playing' || !p.alive || !isImp(p) || !g.map.lights || g.lights.off) break;
      if (now() < p.sabCd) break;
      p.sabCd = now() + s.sabotageCooldown * 1000; g.lights.off = true;
      break;
    case 'fixlights':
      if (r.phase !== 'playing' || !p.alive || !g.lights.off || !g.map.lights) break;
      if (Math.hypot(g.map.lights.x - p.x, g.map.lights.y - p.y) < 130) { g.lights.off = false; broadcast(r, { t: 'toast', msg: 'The lights are back on.' }); }
      break;
    case 'task':
      if (r.phase !== 'playing' && r.phase !== 'meeting') break;
      if (r.phase !== 'playing') break;
      { const t = p.tasks.find(t => t.id === msg.id);
        if (!t || t.done || !nearTask(g, p, t.id)) break;
        t.done = true;
        if (checkWin(r)) break; }
      break;
    case 'chat':
      if (r.phase !== 'meeting' || !g.meeting || g.meeting.sub === 'result' || !p.alive) break;
      { const text = String(msg.text || '').slice(0, 120).trim(); if (!text) break;
        if (now() - (p.lastChat || 0) < 400) break; p.lastChat = now();
        broadcast(r, { t: 'chat', id: p.id, name: p.name, color: p.color, text });
        processMeetingStatement(r, p, text); }
      break;
    case 'vote':
      if (r.phase !== 'meeting' || !g.meeting || g.meeting.sub !== 'vote' || !p.alive) break;
      if (g.meeting.votes[p.id] !== undefined) break;
      { let tg = msg.target; if (tg !== 'skip') { tg = tg | 0; const tp = r.players.find(q => q.id === tg && q.alive); if (!tp) break; }
        g.meeting.votes[p.id] = tg;
        broadcast(r, meetingInfo(r));
        const aliveP = r.players.filter(q => q.alive);
        if (aliveP.every(q => g.meeting.votes[q.id] !== undefined)) resolveVotes(r); }
      break;
  }
}

// ---------- simple server-controlled bot brains ----------
function botMoveToward(p, target) {
  if (!target) { p.dx = p.dy = 0; return; }
  const dx = target.x - p.x, dy = target.y - p.y;
  const d = Math.hypot(dx, dy);
  if (d < 12) { p.dx = p.dy = 0; return; }
  p.dx = dx / d; p.dy = dy / d;
  if (Math.abs(p.dx) > 0.05) p.face = p.dx > 0 ? 1 : -1;
}
function thinkBot(r, p, t) {
  if (!p.bot || !p.alive || r.phase !== 'playing') return;
  p.lastIn = t;
  if (t < (p.botThinkAt || 0)) return;
  p.botThinkAt = t + 350 + Math.random() * 250;

  // Impostor bots hunt the closest living non-impostor.
  if (isImp(p)) {
    const target = r.players.filter(q => q.alive && q.id !== p.id && !isImp(q) && q.inVent < 0)
      .sort((a, b) => dist(p, a) - dist(p, b))[0];
    if (target) {
      if (dist(p, target) <= r.settings.killRange && t >= p.killCd) { p.dx = p.dy = 0; doKill(r, p); }
      else botMoveToward(p, target);
    }
    return;
  }

  // Fish Thief bots head for the nearest fish.
  if (p.role === 'fishthief' && r.g.fish.length) {
    const fish = r.g.fish.slice().sort((a, b) => dist(p, a) - dist(p, b))[0];
    botMoveToward(p, fish);
    return;
  }

  // Crew and other neutral bots work through their assigned tasks.
  const task = (p.tasks || []).find(x => !x.done);
  if (task) {
    const def = r.g.map.tasks.find(x => x.id === task.id);
    if (def && dist(p, def) < 105) {
      task.done = true;
      p.dx = p.dy = 0;
      checkWin(r);
    } else if (def) botMoveToward(p, def);
  } else {
    if (!p.botTarget || dist(p, p.botTarget) < 35 || t - (p.botStuckAt || 0) > 4500) {
      const floors = r.g.map.floors;
      const f = floors[Math.floor(Math.random() * floors.length)];
      p.botTarget = { x: f.x + f.w * (0.2 + Math.random() * 0.6), y: f.y + f.h * (0.2 + Math.random() * 0.6) };
      p.botStuckAt = t;
    }
    botMoveToward(p, p.botTarget);
  }
}
// Preset chat phrases the bots recognise; quick-chat sends these exact patterns.
const BOT_LISTEN_PRESETS = [
  { kind: 'accuse', pattern: /(i think .+ is suspicious|.+ is suspicious|i suspect .+|.+ did it|.+ is the impostor)/i },
  { kind: 'evidence', pattern: /(i saw .+|i watched .+|i caught .+|.+ was venting|.+ killed .+|.+ near the body)/i },
  { kind: 'defend', pattern: /(i trust .+|.+ is innocent|.+ did not do it|.+ wasn't the killer|.+ is not suspicious)/i },
  { kind: 'question', pattern: /(where were you|where was .+|anyone see .+|does anyone have evidence)/i },
  { kind: 'agree', pattern: /(i agree|same here|that makes sense|i believe .+)/i },
  { kind: 'disagree', pattern: /(i disagree|i don't believe that|that isn't proof|not enough evidence)/i }
];
const BOT_MEETING_LINES = {
  idle: ['Has anyone seen anything suspicious?','I was doing my tasks. I didn’t see much.','Can we get some evidence before voting?','Where was everyone when it happened?','I think we should be careful with this vote.','I’m not voting without a reason.','Did anyone see who was near the body?','Can someone explain what they saw?','I saw someone nearby, but I’m not certain.','Let’s hear everyone out first.','That is a pretty serious accusation.','Does anyone have an actual reason to suspect them?','I don’t think guessing will help us.','I’m still trying to work out what happened.','Who was the last person seen with them?','We should compare where everyone was.'],
  defend: ['That wasn’t me. I was doing tasks.','I understand why you’re asking, but I didn’t do it.','You need more than that to accuse me.','I can explain where I was if that helps.','I’m being blamed without any proof here.','No, that accusation is wrong.','I wasn’t near that area.','Please don’t vote me out based on a guess.'],
  agree: ['I agree, that does sound suspicious.','Yeah, that matches what I heard too.','I was thinking the same thing.','That explanation makes sense to me.','I think that is worth looking into.','You make a fair point.','I noticed that too.','I’m leaning the same way, but I’m not certain.'],
  disagree: ['I’m not sure I agree with that.','That doesn’t prove anything yet.','I think we might be jumping to conclusions.','There could be another explanation.','I don’t think we should pile on without evidence.','That story doesn’t quite add up to me.'],
  evidence: ['What did you actually see?','Do you have any proof?','Where and when did that happen?','Did anyone else see it?','Can you explain why you suspect them?','Was anyone able to confirm that?','Which room were they in?'],
  vote: ['I’m making my vote now.','I hope we get this right.','I’m not completely sure about this one.','Please don’t vote randomly.','I’m voting based on what was said.','I still think we need stronger evidence.'],
  accuse: ['I think {name} is suspicious. Can anyone back that up?','I have a bad feeling about {name}.','I think we should question {name}. Their explanation is not convincing me.','Has anyone else noticed {name}? I think we should look into them.','I’m leaning towards {name}, but I want to hear what everyone else thinks.','Something about {name} feels off to me.','I don’t fully trust {name}.','I think {name} needs to explain where they were.']
};
function mentionedPlayers(text, players, excludeId) {
  const raw=String(text||'').toLowerCase();
  return players.filter(q=>{
    if(q.id===excludeId||!q.alive||!q.name)return false;
    const name=String(q.name).toLowerCase().trim();
    if(!name)return false;
    // Match whole names, allowing punctuation around them.
    return new RegExp('(^|[^a-z0-9_])'+name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'($|[^a-z0-9_])','i').test(raw);
  });
}
function processMeetingStatement(r,speaker,text) {
  const m=r.g&&r.g.meeting; if(!m)return;
  const lower=String(text||'').toLowerCase();
  const targets=mentionedPlayers(text,r.players,speaker.id);
  const negated=/(don't think|do not think|not saying|isn't|is not|wasn't|was not|didn't|did not|not sus|not suspicious|innocent|trusts?|defend)/.test(lower);
  const presetKind=BOT_LISTEN_PRESETS.find(x=>x.pattern.test(String(text||'')))?.kind;
  const accusation=presetKind==='accuse'||presetKind==='evidence'||/(sus|suspicious|accus|vote|did it|killed|killer|impost|lying|lied|vent(ed|ing)?|saw|caught|following|chasing|near the body|at the body|reported|sabotag)/.test(lower);
  let target=null;
  if(targets.length) {
    // Prefer the first named player in a direct accusation/defence.
    target=targets[0];
    if(negated) {
      m.suspicions[target.id]=Math.max(0,(m.suspicions[target.id]||0)-2);
      m.lastStatementKind='defense'; m.lastDefended=target.id;
      m.lastAccusation=null;
    } else if(accusation) {
      const strong=/(i saw|i watched|caught|killed|vented|was venting|at the body|near the body|reported|sabotag)/.test(lower);
      m.suspicions[target.id]=(m.suspicions[target.id]||0)+(strong?3:2);
      m.lastAccusation={target:target.id,speaker:speaker.id,at:now(),text:String(text||'').slice(0,120),strength:strong?'evidence':'accusation'};
      m.lastStatementKind=strong?'evidence':'accusation';
    } else if(presetKind==='question') {
      m.lastStatementKind='evidence';
      m.lastAccusation=null;
    } else {
      m.lastStatementKind='general';
      m.lastAccusation=null;
    }
  } else {
    m.lastAccusation=null;
    if(presetKind==='question'||/(evidence|proof|where were|where was|saw|witness|report)/.test(lower)) m.lastStatementKind='evidence';
    else if(/(agree|same|right|exactly|true|makes sense)/.test(lower)) m.lastStatementKind='agree';
    else if(/(disagree|don't agree|do not agree|not true|wrong|jumping to conclusions)/.test(lower)) m.lastStatementKind='disagree';
    else m.lastStatementKind='general';
  }
  m.lastStatement={speaker:speaker.id,text:String(text||'').slice(0,120),at:now(),target:target?target.id:null};
  // Wake other bots so they react to the player's statement promptly.
  if(Array.isArray(m.botChat)) for(const e of m.botChat) if(e.id!==speaker.id&&e.lines<e.maxLines)e.nextAt=Math.min(e.nextAt,now()+rand(500,1300));
}
function botMakeAccusation(r,p) {
  const m=r.g.meeting;
  if(!m || m.sub!=='discuss' || (m.lastStatement&&now()-m.lastStatement.at<8000) || (m.lastAccusation&&m.lastAccusation.target===p.id) || Math.random()>.24) return null;
  const candidates=r.players.filter(q=>q.alive&&q.id!==p.id);
  if(!candidates.length)return null;
  // Bots tend to challenge another bot, but can also question the human player.
  const bots=candidates.filter(q=>q.bot);
  const pool=bots.length&&Math.random()<.72?bots:candidates;
  const target=pool[Math.floor(Math.random()*pool.length)];
  const line=BOT_MEETING_LINES.accuse[Math.floor(Math.random()*BOT_MEETING_LINES.accuse.length)].replace(/\{name\}/g,target.name);
  m.suspicions[target.id]=(m.suspicions[target.id]||0)+1;
  m.lastAccusation={target:target.id,speaker:p.id,at:now()};
  m.lastStatementKind='accusation';
  m.lastStatement={speaker:p.id,text:line.slice(0,120),at:now()};
  return line;
}
function botReactionLine(r,p) {
  const m=r.g.meeting, st=m.lastStatement;
  if(!st)return BOT_MEETING_LINES.idle[Math.floor(Math.random()*BOT_MEETING_LINES.idle.length)];
  const accused=m.lastAccusation&&m.lastAccusation.target===p.id;
  let pool;
  if(accused) {
    const accuser=r.players.find(q=>q.id===m.lastAccusation.speaker);
    const replies=[
      `No, ${accuser?accuser.name:'you'}! That isn't true. I was doing tasks.`,
      `Why are you accusing me? You haven't shown any proof.`,
      `I didn't do it. Check with someone who was there.`,
      `That's not what happened. I can explain where I was.`,
      `You're blaming me, but I don't think you have the full story.`
    ];
    return replies[Math.floor(Math.random()*replies.length)];
  }
  else if(m.lastStatementKind==='accusation'||m.lastStatementKind==='evidence') {
    const target=m.lastAccusation&&r.players.find(q=>q.id===m.lastAccusation.target);
    if(target&&Math.random()<.72) {
      const direct=[
        `${target.name}? That is worth looking into.`,
        `If ${target.name} did that, we need to hear their explanation.`,
        `Does anyone else have information about ${target.name}?`,
        `I'm going to keep an eye on ${target.name}.`,
        `That is a serious claim about ${target.name}.`,
        `I want to know where ${target.name} was.`
      ];
      let line=direct[Math.floor(Math.random()*direct.length)];
      const speaker=r.players.find(q=>q.id===st.speaker);
      if(speaker&&speaker.id!==p.id&&Math.random()<.35)line=`I hear you, ${speaker.name}. ${line}`;
      return line;
    }
    pool=Math.random()<.58?BOT_MEETING_LINES.evidence:BOT_MEETING_LINES.agree;
  }
  else if(m.lastStatementKind==='defense')pool=Math.random()<.5?BOT_MEETING_LINES.disagree:BOT_MEETING_LINES.evidence;
  else if(m.lastStatementKind==='evidence')pool=Math.random()<.55?BOT_MEETING_LINES.evidence:BOT_MEETING_LINES.agree;
  else if(m.lastStatementKind==='agree')pool=BOT_MEETING_LINES.agree;
  else if(m.lastStatementKind==='disagree')pool=BOT_MEETING_LINES.disagree;
  else pool=BOT_MEETING_LINES.idle;
  let line=pool[Math.floor(Math.random()*pool.length)];
  const speaker=r.players.find(q=>q.id===st.speaker);
  if(speaker&&speaker.id!==p.id&&Math.random()<.28)line=`I hear you, ${speaker.name}. ${line}`;
  return line;
}
function botMeetingChat(r,t) {
  const m=r.g&&r.g.meeting; if(!m||m.sub==='result'||!Array.isArray(m.botChat))return;
  const entry=m.botChat.find(e=>e.lines<e.maxLines&&t>=e.nextAt); if(!entry)return;
  const p=r.players.find(q=>q.id===entry.id);
  if(!p||!p.bot||!p.alive){entry.lines=entry.maxLines;return;}
  const pool= m.sub==='vote'?BOT_MEETING_LINES.vote:null;
  const line=pool?pool[Math.floor(Math.random()*pool.length)]:(botMakeAccusation(r,p)||botReactionLine(r,p));
  broadcast(r,{t:'chat',id:p.id,name:p.name,color:p.color,text:line});
  if(!m.lastStatement || m.lastStatement.speaker!==p.id || m.lastStatement.text!==line.slice(0,120)) processMeetingStatement(r,p,line);
  entry.lines++; entry.nextAt=t+rand(6500,11000);
}
function botMeetingVotes(r) {
  const m=r.g&&r.g.meeting; if(!m||m.sub!=='vote')return;
  for(const p of r.players) {
    if(!p.bot||!p.alive||m.votes[p.id]!==undefined)continue;
    const candidates=r.players.filter(q=>q.alive&&q.id!==p.id);
    const ranked=candidates.map(q=>({player:q,score:m.suspicions[q.id]||0})).sort((a,b)=>b.score-a.score);
    let target='skip';
    if(ranked.length&&ranked[0].score>0&&Math.random()<.82){const top=ranked[0].score;const tied=ranked.filter(x=>x.score===top);target=tied[Math.floor(Math.random()*tied.length)].player.id;}
    else if(candidates.length&&Math.random()<.12)target=candidates[Math.floor(Math.random()*candidates.length)].id;
    m.votes[p.id]=target;
  }
  const living=r.players.filter(p=>p.alive); if(living.length&&living.every(p=>m.votes[p.id]!==undefined))resolveVotes(r);
}

// ---------- game loop ----------
const DT = 1 / 30;
function tick(r) {
  const g = r.g; if (!g || g.over) return;
  const s = r.settings, t = now();
  if (r.phase === 'playing') {
    for (const p of r.players) {
      if (p.bot) thinkBot(r, p, t);
      else if (t - p.lastIn > 1500) { p.dx = p.dy = 0; }
      if (p.dx || p.dy) {
        const sp = s.speed * (p.alive ? 1 : 1.15) * DT;
        const [nx, ny] = LL.moveWithCollision(g.map, p.x, p.y, p.dx * sp, p.dy * sp, !p.alive);
        p.moving = nx !== p.x || ny !== p.y; p.x = nx; p.y = ny;
      } else p.moving = false;
      if (p.role === 'fishthief' && p.alive) {
        for (let i = g.fish.length - 1; i >= 0; i--) if (Math.hypot(g.fish[i].x - p.x, g.fish[i].y - p.y) < 45) { g.fish.splice(i, 1); p.fishes++; }
        if (p.fishes >= s.fishGoal) checkWin(r);
      }
    }
    g.bodies = g.bodies.filter(b => !b.antEnd || b.antEnd > t);
    if (g.alarm && g.alarm.until < t) g.alarm = null;
  } else if (r.phase === 'meeting' && g.meeting) {
    const m = g.meeting;
    botMeetingChat(r, t);
    botMeetingVotes(r);
    if (t >= m.until) {
      if (m.sub === 'discuss') { m.sub = 'vote'; m.until = t + s.votingTime * 1000; broadcast(r, meetingInfo(r)); }
      else if (m.sub === 'vote') resolveVotes(r);
      else if (m.sub === 'result') finishMeeting(r);
    }
  }
}
function snapshot(r) {
  const g = r.g, s = r.settings, t = now();
  if (!g || g.over) return;
  if (r.phase === 'meeting') {
    // keep timers synced
    for (const p of r.players) if (g.meeting) send(p, { t: 'mt', left: Math.max(0, Math.round((g.meeting.until - t) / 1000)), sub: g.meeting.sub });
    return;
  }
  if (r.phase !== 'playing') return;
  const tot = taskTotals(r);
  for (const p of r.players) {
    const ghost = !p.alive;
    const vis = ghost ? 1e9 : (isImp(p) ? s.visionImp : (g.lights.off ? 110 : s.visionCrew)) + 60;
    const others = [];
    for (const q of r.players) {
      if (q.id === p.id) continue;
      if (!q.alive && !ghost) continue;
      if (q.inVent >= 0 && !ghost) continue;
      if (!ghost && dist(p, q) > vis) continue;
      const o = { id: q.id, x: Math.round(q.x), y: Math.round(q.y), f: q.face, m: q.moving ? 1 : 0, b: q.busy ? 1 : 0, a: q.alive ? 1 : 0 };
      if (q.inVent >= 0) o.v = 1;
      if (isImp(p) && isImp(q)) o.r = q.role;
      if (p.role === 'guardian' && q.shield) o.sh = 1;
      others.push(o);
    }
    const bodies = g.bodies.filter(b => ghost || dist(p, b) <= vis).map(b => ({ id: b.id, x: Math.round(b.x), y: Math.round(b.y), c: b.color, n: b.name, ant: b.antEnd ? [b.antStart, b.antEnd] : 0 }));
    const me = {
      x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, alive: p.alive, vent: p.inVent,
      kcd: isImp(p) ? Math.max(0, Math.ceil((p.killCd - t) / 1000)) : 0,
      acd: Math.max(0, Math.ceil((p.abilCd - t) / 1000)), scd: isImp(p) ? Math.max(0, Math.ceil((p.sabCd - t) / 1000)) : 0,
      gu: p.guardUsed ? 1 : 0, fish: p.fishes, tasks: p.tasks.map(x => x.done ? 1 : 0),
      em: g.meetingsLeft[p.id] || 0, emcd: Math.max(0, Math.ceil((s.emergencyCooldown * 1000 - (t - g.lastMeeting)) / 1000)),
      vl: p.inVent >= 0 ? g.map.vents[p.inVent].links : null
    };
    const o = { t: 's', now: t, me, p: others, bodies, prog: tot.total ? tot.done / tot.total : 0, lights: g.lights.off ? 1 : 0 };
    if (g.alarm) o.alarm = { x: Math.round(g.alarm.x), y: Math.round(g.alarm.y), id: g.alarm.id };
    if (p.role === 'fishthief') o.fish = g.fish;
    send(p, o);
  }
}

setInterval(() => { for (const c in rooms) tick(rooms[c]); }, 1000 / 30);
setInterval(() => { for (const c in rooms) snapshot(rooms[c]); }, 1000 / 20);

// ---------- connections ----------
function leave(p) {
  const r = p.room; if (!r) return;
  r.players = r.players.filter(q => q !== p);
  p.room = null;
  const humans = r.players.filter(q => !q.bot);
  if (!humans.length) { delete rooms[r.code]; return; }
  if (r.host === p.id) r.host = humans[0].id;
  if (r.phase === 'lobby' || r.phase === 'ended') { sendLobby(r); return; }
  if (r.g) {
    if (r.phase === 'meeting' && r.g.meeting) {
      delete r.g.meeting.votes[p.id];
      const aliveP = r.players.filter(q => q.alive);
      if (r.g.meeting.sub === 'vote' && aliveP.length && aliveP.every(q => r.g.meeting.votes[q.id] !== undefined)) resolveVotes(r);
      else broadcast(r, meetingInfo(r));
    }
    broadcast(r, { t: 'left', id: p.id, name: p.name, host: r.host });
    if (r.phase !== 'meeting') checkWin(r);
  }
}
wss.on('connection', ws => {
  const p = { id: nextId++, ws, room: null, name: 'Cat', color: 0 };
  ws.on('message', raw => {
    let msg; try { msg = JSON.parse(raw); } catch (e) { return; }
    if (!msg || typeof msg.t !== 'string') return;
    if (!p.room) {
      if (msg.t === 'create' || msg.t === 'join') {
        p.name = cleanName(msg.name);
        let r;
        if (msg.t === 'create') r = newRoom();
        else {
          r = rooms[String(msg.code || '').toUpperCase().trim()];
          if (!r) return send(p, { t: 'err', msg: 'Room not found.' });
          if (r.phase !== 'lobby') return send(p, { t: 'err', msg: 'That game already started.' });
          if (r.players.length >= (r.settings.maxPlayers || 15)) return send(p, { t: 'err', msg: `Room is full (${r.settings.maxPlayers || 15} cats max).` });
        }
        p.room = r; p.color = pickColor(r, msg.color);
        r.players.push(p);
        if (!r.host) r.host = p.id;
        send(p, { t: 'welcome', id: p.id, code: r.code });
        sendLobby(r);
      }
      return;
    }
    onMessage(p, msg);
  });
  ws.on('close', () => leave(p));
  ws.on('error', () => {});
});
server.listen(PORT, () => console.log('Lobby Lies running on port ' + PORT));
