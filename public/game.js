'use strict';
const $ = id => document.getElementById(id);
const { COLORS, ROLES } = LL;
let ws = null, myId = null, room = null, G = null, leaving = false;
const send = o => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
const hex = i => COLORS[i] ? COLORS[i][1] : '#fff';
const show = id => { for (const s of document.querySelectorAll('.screen')) s.classList.toggle('on', s.id === id); };
const TEAMCOL = { imp: '#ff5d6c', crew: '#5eead4', neutral: '#fbbf24' };

// ---------------- audio ----------------
let ac = null;
function au() { if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} } return ac; }
function tone(f, d, type = 'sine', v = 0.12, when = 0, to) {
  const a = au(); if (!a) return;
  const o = a.createOscillator(), g = a.createGain(), t = a.currentTime + when;
  o.type = type; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + d);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + d + 0.02);
}
const sfx = {
  task: () => { tone(520, .12, 'triangle'); tone(780, .2, 'triangle', .12, .1); },
  kill: () => { tone(160, .35, 'sawtooth', .2, 0, 40); },
  meeting: () => { tone(660, .3, 'square', .1); tone(440, .5, 'square', .1, .25); },
  alarm: () => { tone(900, .25, 'sawtooth', .18); tone(600, .25, 'sawtooth', .18, .25); },
  vote: () => tone(500, .1, 'triangle'),
  toast: () => tone(700, .08, 'sine', .08),
  win: () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, .25, 'triangle', .13, i * .12)); },
  lose: () => { [400, 330, 262].forEach((f, i) => tone(f, .35, 'sawtooth', .1, i * .2)); },
  vent: () => tone(240, .2, 'square', .08, 0, 120)
};
addEventListener('pointerdown', () => { const a = au(); if (a && a.state === 'suspended') a.resume(); }, { once: false });

// ---------------- menu ----------------
$('name').value = (() => { try { return localStorage.getItem('ll_name') || ''; } catch (e) { return ''; } })();
function saveName() { try { localStorage.setItem('ll_name', $('name').value); } catch (e) {} }
function menuErr(m) { $('err').textContent = m || ''; }
function connect(msg) {
  saveName(); menuErr('');
  leaving = false;
  const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
  try { ws = new WebSocket(proto + location.host); } catch (e) { return menuErr('Could not connect.'); }
  ws.onopen = () => send(msg);
  ws.onmessage = e => { try { handle(JSON.parse(e.data)); } catch (err) { console.error(err); } };
  ws.onclose = () => { if (!leaving) { menuErr('Disconnected from the server.'); goMenu(); } };
}
function goMenu() { G = null; room = null; closeMini(); show('menu'); }
$('bCreate').onclick = () => connect({ t: 'create', name: $('name').value, color: Math.floor(Math.random() * 20) });
$('bJoin').onclick = () => { const c = $('code').value.trim(); if (c.length < 4) return menuErr('Type the 4 letter room code.'); connect({ t: 'join', name: $('name').value, code: c, color: Math.floor(Math.random() * 20) }); };
$('bLeave').onclick = () => { leaving = true; if (ws) ws.close(); goMenu(); };
$('bStart').onclick = () => send({ t: 'start' });
$('bAgain').onclick = () => send({ t: 'again' });

// ---------------- lobby ----------------
const NUMS = [['impostors', 'Impostors'], ['killCooldown', 'Kill cooldown (s)'], ['killRange', 'Kill range'], ['speed', 'Move speed'], ['tasksPerPlayer', 'Tasks each'],
  ['discussionTime', 'Discussion (s)'], ['votingTime', 'Voting (s)'], ['emergencyMeetings', 'Meetings each'], ['emergencyCooldown', 'Meeting cooldown (s)'],
  ['visionCrew', 'Crew vision'], ['visionImp', 'Impostor vision'], ['sabotageCooldown', 'Lights cooldown (s)'], ['antTime', 'Ant disintegrate (s)'],
  ['squadMult', 'Squadder cooldown ×'], ['alarmTime', 'Shotgun alarm (s)'], ['fishGoal', 'Fish to win']];
const ROLE_T = [['shotgunner', 'Shotgunner (imp)'], ['ant', 'Ant (imp)'], ['squadder', 'Squadder (imp)'], ['engineer', 'Engineer (crew)'], ['detective', 'Detective (crew)'],
  ['guardian', 'Guardian (crew)'], ['jester', 'Jester (neutral)'], ['fishthief', 'Fish Thief (neutral)']];
let settingsBuilt = false, mapsKey = '';
function catIcon(color, frame = 0) { return `<div class="catbox"><div class="cat" style="background-position:-${frame * 85}px -${color * 88}px"></div></div>`; }
function buildSettings() {
  const sg = $('setgrid'); sg.innerHTML = '';
  const m = document.createElement('div'); m.className = 'set'; m.style.gridColumn = '1/-1';
  m.innerHTML = '<span>Map</span><select id="s_map" style="width:auto"></select>';
  sg.appendChild(m);
  $('s_map').onchange = pushSettings;
  const cap = document.createElement('div'); cap.className = 'set'; cap.style.gridColumn = '1/-1';
  cap.innerHTML = '<span>Lobby size (players)</span><select id="s_maxPlayers"><option value="1">1 player</option><option value="2">2 players</option><option value="3">3 players</option><option value="4">4 players</option><option value="5">5 players</option><option value="6">6 players</option><option value="7">7 players</option><option value="8">8 players</option><option value="9">9 players</option><option value="10">10 players</option><option value="11">11 players</option><option value="12">12 players</option><option value="13">13 players</option><option value="14">14 players</option><option value="15">15 players</option></select>';
  sg.appendChild(cap); $('s_maxPlayers').onchange = pushSettings;
  for (const [k, l] of NUMS) {
    const d = document.createElement('div'); d.className = 'set';
    d.innerHTML = `<span>${l}</span><input type="number" id="s_${k}" step="any">`; sg.appendChild(d);
    d.querySelector('input').onchange = pushSettings;
  }
  const d = document.createElement('div'); d.className = 'set';
  d.innerHTML = '<span>Confirm ejects</span><input type="checkbox" id="s_confirmEjects">'; sg.appendChild(d); d.querySelector('input').onchange = pushSettings;
  const rg = $('rolegrid'); rg.innerHTML = '';
  for (const [k, l] of ROLE_T) {
    const e = document.createElement('div'); e.className = 'set';
    e.innerHTML = `<span>${l}</span><input type="checkbox" id="s_${k}">`; rg.appendChild(e); e.querySelector('input').onchange = pushSettings;
  }
  settingsBuilt = true;
}
function pushSettings() {
  if (!room || room.host !== myId) return;
  const s = { map: $('s_map').value, maxPlayers: parseInt($('s_maxPlayers').value, 10), confirmEjects: $('s_confirmEjects').checked };
  for (const [k] of NUMS) s[k] = parseFloat($('s_' + k).value);
  for (const [k] of ROLE_T) s[k] = $('s_' + k).checked;
  send({ t: 'settings', s });
}
function renderLobby() {
  $('rcode').textContent = room.code;
  const key = room.maps.map(m => m.id + m.name).join('|');
  if (!settingsBuilt) buildSettings();
  if (key !== mapsKey) { mapsKey = key; $('s_map').innerHTML = room.maps.map(m => `<option value="${m.id}">${m.name}</option>`).join(''); }
  const host = room.host === myId, s = room.settings;
  $('hostnote').textContent = host ? '(you are the host)' : '(only the host can change these)';
  $('s_map').value = s.map; $('s_map').disabled = !host;
  $('s_maxPlayers').value = String(s.maxPlayers || 15); $('s_maxPlayers').disabled = !host;
  for (const [k] of NUMS) { const el = $('s_' + k); if (document.activeElement !== el) el.value = s[k]; el.disabled = !host; }
  for (const k of ['confirmEjects', ...ROLE_T.map(r => r[0])]) { const el = $('s_' + k); el.checked = !!s[k]; el.disabled = !host; }
  $('pcount').textContent = `(${room.players.length}/${s.maxPlayers || 15})`;
  $('plist').innerHTML = room.players.map(p => `<div class="pl">${catIcon(p.color)}<div style="overflow:hidden;text-overflow:ellipsis">${esc(p.name)}${p.bot ? '<small>BOT</small>' : p.host ? '<small>HOST</small>' : ''}</div></div>`).join('');
  const used = new Set(room.players.map(p => p.color));
  const me = room.players.find(p => p.id === myId);
  $('swatches').innerHTML = COLORS.map((c, i) => `<div class="sw${me && me.color === i ? ' sel' : ''}${used.has(i) && !(me && me.color === i) ? ' used' : ''}" data-c="${i}" style="background:${c[1]}" title="${c[0]}"></div>`).join('');
  for (const el of $('swatches').children) el.onclick = () => send({ t: 'color', c: +el.dataset.c });
  $('bStart').style.display = host ? '' : 'none';
  $('bStart').disabled = room.players.length < 1;
  $('bStart').textContent = 'Start match (bots fill empty spots)';
}
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

// ---------------- message handling ----------------
function handle(m) {
  switch (m.t) {
    case 'welcome': myId = m.id; break;
    case 'err': menuErr(m.msg); if (!room) { leaving = true; if (ws) ws.close(); } break;
    case 'room':
      room = m;
      if (m.phase === 'lobby') { G = null; $('endscr').classList.remove('on'); $('meeting').classList.remove('on'); show('lobby'); renderLobby(); }
      break;
    case 'start': startGame(m); break;
    case 's': onSnap(m); break;
    case 'meeting': onMeeting(m); break;
    case 'mt': if (G && G.meeting) { G.meeting.until = Date.now() + m.left * 1000; } break;
    case 'chat': addChat(m); break;
    case 'result': onResult(m); break;
    case 'toast': toast(m.msg); break;
    case 'died': if (G) { banner(`You were killed by ${m.by}!`, 3500); sfx.kill(); G.deadFlash = Date.now(); } break;
    case 'left': toast(`${m.name} left the game.`); if (room && m.host) room.host = m.host; break;
    case 'end': onEnd(m); break;
  }
}
function toast(msg) {
  const d = document.createElement('div'); d.className = 'toast'; d.textContent = msg; $('toasts').appendChild(d); sfx.toast();
  setTimeout(() => d.remove(), 4000);
  while ($('toasts').children.length > 4) $('toasts').firstChild.remove();
}
let bannerT = 0;
function banner(txt, ms = 2500, color = '#fff') { const b = $('banner'); b.textContent = txt; b.style.color = color; b.style.display = 'block'; clearTimeout(bannerT); bannerT = setTimeout(() => b.style.display = 'none', ms); }

// ---------------- game start ----------------
const atlas = new Image(); atlas.src = 'img/cats.png';
let floorPat = null;
function makePattern() {
  const c = document.createElement('canvas'); c.width = c.height = 48; const x = c.getContext('2d');
  x.strokeStyle = 'rgba(0,0,0,.14)'; x.lineWidth = 2; x.strokeRect(0, 0, 48, 48);
  x.fillStyle = 'rgba(255,255,255,.04)'; x.fillRect(0, 0, 24, 24); x.fillRect(24, 24, 24, 24);
  return c;
}
function startGame(m) {
  const players = {};
  for (const p of m.players) players[p.id] = { id: p.id, name: p.name, color: p.color, x: 0, y: 0, tx: 0, ty: 0, vis: false, f: 1, m: 0, b: 0, a: 1 };
  G = {
    map: m.map, role: m.role, team: ROLES[m.role].team, tasks: m.tasks.map(t => ({ id: t.id, done: false })), settings: m.settings, mates: m.mates,
    players, bodies: [], fish: [], prog: 0, lights: 0, alarm: null, me: null, x: m.map.spawn.x, y: m.map.spawn.y, face: 1, moving: false,
    phase: 'playing', inited: false, serverOff: 0, mini: null, lastIn: 0, lastDx: 0, lastDy: 0, lastBusy: 0, myColor: m.color,
    meeting: null, alarmId: 0, lastAlarmSnd: 0, bg: null, ended: false, deadFlash: 0
  };
  if (m.map.background) { G.bg = new Image(); G.bg.src = 'maps/' + m.map.background; }
  floorPat = floorPat || makePattern();
  $('endscr').classList.remove('on'); $('meeting').classList.remove('on');
  show('game');
  document.getElementById('game').classList.toggle('touch', 'ontouchstart' in window || navigator.maxTouchPoints > 0);
  const R = ROLES[m.role];
  $('rolechip').textContent = R.name; $('rolechip').style.color = TEAMCOL[R.team];
  buildActs(); renderTasks(); resize();
  const sp = $('splash');
  const mates = m.mates.filter(x => x.id !== myId).map(x => `<span style="color:#ff8b97">${esc(players[x.id].name)}</span> (${ROLES[x.role].name})`).join(', ');
  sp.innerHTML = `<div class="muted" style="font-size:18px">${R.team === 'imp' ? 'IMPOSTOR TEAM' : R.team === 'crew' ? 'CREW TEAM' : 'NEUTRAL'}</div><h1 style="color:${TEAMCOL[R.team]}">${R.name}</h1><div style="font-size:20px;max-width:520px">${R.desc}</div>${mates ? `<div style="margin-top:14px;font-size:18px">Your team: ${mates}</div>` : ''}`;
  sp.classList.add('on'); setTimeout(() => sp.classList.remove('on'), 4200);
  sfx.meeting();
}

// ---------------- action buttons ----------------
const ACTS = [['aMap', '🗺️', 'Map', 'M'], ['aSab', '💡', 'Lights', 'F'], ['aVent', '🕳️', 'Vent', 'V'], ['aAbil', '✨', 'Ability', 'Q'], ['aKill', '🔪', 'Kill', 'Q'], ['aRep', '📢', 'Report', 'R'], ['aUse', '✋', 'Use', 'E']];
function buildActs() {
  $('acts').innerHTML = ACTS.map(a => `<button class="act${a[0] === 'aKill' ? ' kill' : ''}" id="${a[0]}"><span class="ic">${a[1]}</span><span class="lb">${a[2]}</span><small>${a[3]}</small><div class="cd"></div></button>`).join('');
  $('aMap').onclick = toggleMap; $('aSab').onclick = doSab; $('aVent').onclick = doVent; $('aAbil').onclick = doAbil; $('aKill').onclick = doKill; $('aRep').onclick = doReport; $('aUse').onclick = doUse;
}
const D = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const isImpT = () => G.team === 'imp';
function nearestBody() { let b = null, bd = 110; for (const o of G.bodies) { const d = D(o, G); if (d < bd) { bd = d; b = o; } } return b; }
function nearestVent() { let b = -1, bd = 90; G.map.vents.forEach((v, i) => { const d = D(v, G); if (d < bd) { bd = d; b = i; } }); return b; }
function killTarget() { let t = null, bd = G.settings.killRange; for (const id in G.players) { const p = G.players[id]; if (!p.vis || !p.a || p.v || p.r) continue; const d = D(p, G); if (d <= bd) { bd = d; t = p; } } return t; }
function abilTarget() { let t = null, bd = 110; for (const id in G.players) { const p = G.players[id]; if (!p.vis || !p.a || p.v) continue; const d = D(p, G); if (d < bd) { bd = d; t = p; } } return t; }
function getUse() {
  const me = G.me; if (!me) return null;
  if (G.lights && me.alive && G.map.lights && D(G.map.lights, G) < 110) return { k: 'lights', l: 'Fix' };
  for (let i = 0; i < G.tasks.length; i++) {
    const t = G.tasks[i]; if (t.done) continue;
    const def = G.map.tasks.find(x => x.id === t.id); if (def && D(def, G) < 90) return { k: 'task', def, l: 'Task' };
  }
  if (me.alive && D(G.map.button, G) < 100) return { k: 'meet', l: 'Meeting', dis: !(me.em > 0 && me.emcd === 0 && !G.lights) };
  return null;
}
function updateActs() {
  const me = G.me; if (!me) return;
  const alive = me.alive, imp = isImpT(), inVent = me.vent >= 0;
  const set = (id, vis, dis, glow, cd, label) => {
    const el = $(id); el.style.display = vis ? '' : 'none'; el.classList.toggle('dis', !!dis); el.classList.toggle('glow', !!glow);
    const c = el.querySelector('.cd'); if (c) { c.style.display = cd > 0 ? 'flex' : 'none'; c.textContent = cd > 0 ? cd : ''; }
    if (label) el.querySelector('.lb').textContent = label;
  };
  const kt = imp && alive && !inVent ? killTarget() : null;
  set('aKill', imp && alive, !kt || me.kcd > 0 || inVent, kt && me.kcd === 0, me.kcd);
  set('aSab', imp && alive && !!G.map.lights, G.lights || me.scd > 0, false, me.scd);
  const canVent = (imp || G.role === 'engineer') && alive;
  set('aVent', canVent, !inVent && nearestVent() < 0, !inVent && nearestVent() >= 0, 0, inVent ? 'Exit' : 'Vent');
  const abil = G.role === 'detective' || G.role === 'guardian';
  set('aAbil', abil && alive, G.role === 'guardian' ? me.gu : me.acd > 0, false, G.role === 'detective' ? me.acd : 0, G.role === 'guardian' ? 'Shield' : 'Scan');
  const rb = alive && !inVent && nearestBody();
  set('aRep', alive, !rb, !!rb);
  const u = !inVent && getUse();
  set('aUse', true, !u || u.dis, u && !u.dis, 0, u ? u.l : 'Use');
  // vent bar
  const vb = $('ventbar');
  if (inVent && me.vl) { vb.style.display = 'flex'; const key = me.vl.join(','); if (vb.dataset.k !== key) { vb.dataset.k = key; vb.innerHTML = me.vl.map((to, i) => `<button class="btn alt" data-to="${to}">🕳️ Vent ${i + 1}</button>`).join(''); for (const b of vb.children) b.onclick = () => { send({ t: 'ventmove', to: +b.dataset.to }); sfx.vent(); }; } }
  else { vb.style.display = 'none'; vb.dataset.k = ''; }
}
function doKill() { if (G && G.phase === 'playing' && G.me.alive && isImpT()) send({ t: 'kill' }); }
function doSab() { if (G && isImpT()) send({ t: 'sabotage' }); }
function doVent() { if (G && G.me.alive) { send({ t: 'vent' }); sfx.vent(); } }
function doAbil() { if (G && G.me.alive) send({ t: 'ability' }); }
function doReport() { if (G && G.me.alive && nearestBody()) send({ t: 'report' }); }
function doUse() {
  if (!G || G.mini) return;
  const u = getUse(); if (!u || u.dis) return;
  if (u.k === 'meet') send({ t: 'emergency' });
  else if (u.k === 'lights') openMini({ type: 'hold', name: 'Fix the lights', time: 2000 }, () => send({ t: 'fixlights' }));
  else if (u.k === 'task') openMini(u.def, () => { send({ t: 'task', id: u.def.id }); const t = G.tasks.find(x => x.id === u.def.id); if (t) t.done = true; renderTasks(); sfx.task(); });
}
function renderTasks() {
  const fake = G.team !== 'crew';
  if (G.role === 'fishthief') { $('tlist').innerHTML = `<div>🐟 Fish stolen: <b id="fishn">0</b>/${G.settings.fishGoal}</div><div class="muted">Find fish hidden around the map.</div>`; $('bar').style.display = 'none'; return; }
  $('bar').style.display = '';
  $('tlist').innerHTML = (fake ? '<div class="muted">Fake tasks (blend in)</div>' : '') + G.tasks.map(t => { const d = G.map.tasks.find(x => x.id === t.id); return `<div class="${t.done ? 'd' : fake ? 'f' : ''}">${t.done ? '✓' : '•'} ${esc(d ? d.name : t.id)}</div>`; }).join('');
}

// ---------------- minigames ----------------
function openMini(def, onDone) {
  const body = $('miniB'); body.innerHTML = ''; $('miniT').textContent = def.name || 'Task';
  let finished = false, cleanup = null;
  const done = () => { if (finished) return; finished = true; setTimeout(() => { closeMini(); onDone(); }, 350); };
  G.mini = { close: () => { if (cleanup) cleanup(); } };
  const T = def.type;
  if (T === 'wires') {
    const pal = ['#ef4444', '#3b82f6', '#eab308', '#22c55e', '#ec4899'].sort(() => Math.random() - .5).slice(0, 4);
    const L = pal.slice(), R = pal.slice().sort(() => Math.random() - .5);
    body.innerHTML = '<div class="wires" id="wbox"><canvas id="wc" style="position:absolute;left:0;top:0;pointer-events:none"></canvas><div class="wcol" id="wl"></div><div class="wcol" id="wr"></div></div><div class="muted" style="margin-top:8px">Connect matching colours.</div>';
    let sel = -1; const ok = new Set(), links = [];
    const mk = (col, side) => col.map((c, i) => { const d = document.createElement('div'); d.className = 'wp'; d.style.background = c; d.dataset.i = i; (side === 'l' ? $('wl') : $('wr')).appendChild(d); return d; });
    const le = mk(L, 'l'), re = mk(R, 'r');
    const draw = () => {
      const box = $('wbox'), c = $('wc'); if (!box || !c) return;
      c.width = box.clientWidth; c.height = box.clientHeight; const x = c.getContext('2d'), cr = box.getBoundingClientRect();
      x.lineWidth = 9; x.lineCap = 'round';
      for (const [a, b] of links) { const ra = le[a].getBoundingClientRect(), rb = re[b].getBoundingClientRect(); x.strokeStyle = L[a]; x.beginPath(); x.moveTo(ra.right - cr.left, ra.top + ra.height / 2 - cr.top); x.lineTo(rb.left - cr.left, rb.top + rb.height / 2 - cr.top); x.stroke(); }
    };
    le.forEach((el, i) => el.onclick = () => { if (ok.has('l' + i)) return; sel = i; le.forEach(e => e.classList.remove('sel')); el.classList.add('sel'); });
    re.forEach((el, j) => el.onclick = () => {
      if (sel < 0 || ok.has('r' + j)) return;
      if (L[sel] === R[j]) { ok.add('l' + sel); ok.add('r' + j); links.push([sel, j]); le[sel].classList.add('ok'); el.classList.add('ok'); le.forEach(e => e.classList.remove('sel')); sel = -1; draw(); sfx.vote(); if (links.length === 4) done(); }
      else { le.forEach(e => e.classList.remove('sel')); sel = -1; toast('Wrong wire!'); }
    });
  } else if (T === 'numbers') {
    const nums = [1, 2, 3, 4, 5, 6, 7, 8, 9].sort(() => Math.random() - .5); let next = 1;
    body.innerHTML = '<div class="muted" style="margin-bottom:8px">Tap 1 to 9 in order.</div><div class="numgrid"></div>';
    const grid = body.querySelector('.numgrid');
    nums.forEach(n => { const b = document.createElement('button'); b.textContent = n; b.onclick = () => { if (n === next) { b.classList.add('ok'); next++; sfx.vote(); if (next > 9) done(); } else { next = 1; grid.querySelectorAll('button').forEach(x => x.classList.remove('ok')); toast('Wrong order, start again!'); } }; grid.appendChild(b); });
  } else if (T === 'hold') {
    const time = def.time || 2500;
    body.innerHTML = `<button class="holdbtn" id="hb">Hold me!</button><div class="pbar"><i id="hp"></i></div>`;
    let t0 = 0, iv = null;
    const stop = () => { clearInterval(iv); iv = null; t0 = 0; $('hp').style.width = '0'; };
    const start = e => { e.preventDefault(); if (iv || finished) return; t0 = Date.now(); iv = setInterval(() => { const p = Math.min(1, (Date.now() - t0) / time); $('hp').style.width = p * 100 + '%'; if (p >= 1) { clearInterval(iv); iv = null; done(); } }, 30); };
    const hb = $('hb'); hb.addEventListener('pointerdown', start); hb.addEventListener('pointerup', stop); hb.addEventListener('pointerleave', stop); hb.addEventListener('pointercancel', stop);
    cleanup = () => clearInterval(iv);
  } else if (T === 'fish') {
    body.innerHTML = '<div class="muted" style="margin-bottom:8px">Catch 4 fish!</div><div class="fishbox" id="fb"></div>';
    let got = 0; const fb = $('fb');
    const f = document.createElement('span'); f.textContent = '🐟'; f.style.transition = 'all .6s ease-in-out'; fb.appendChild(f);
    const mv = () => { f.style.left = Math.random() * 80 + '%'; f.style.top = Math.random() * 75 + '%'; };
    mv(); const iv = setInterval(mv, 650); cleanup = () => clearInterval(iv);
    f.onpointerdown = e => { e.preventDefault(); got++; sfx.vote(); mv(); if (got >= 4) { clearInterval(iv); done(); } };
  } else { body.innerHTML = '<button class="btn" id="okb">Do the thing</button>'; $('okb').onclick = done; }
  $('mini').classList.add('on');
}
function closeMini() { if (G && G.mini) { G.mini.close(); G.mini = null; } $('mini').classList.remove('on'); }
$('miniX').onclick = closeMini;

// ---------------- map overlay ----------------
function toggleMap() { const o = $('mapov'); if (o.classList.contains('on')) { o.classList.remove('on'); return; } if (!G) return; drawMapOverlay(); o.classList.add('on'); }
$('mapov').onclick = () => $('mapov').classList.remove('on');
function drawMapOverlay() {
  const cv = $('mapcv'), c = cv.getContext('2d'), m = G.map; const s = Math.min(cv.width / m.width, cv.height / m.height);
  c.clearRect(0, 0, cv.width, cv.height); c.save(); c.scale(s, s);
  for (const f of m.floors) { c.fillStyle = f.c || '#555'; c.fillRect(f.x, f.y, f.w, f.h); }
  c.fillStyle = '#000a'; for (const o of m.obstacles) c.fillRect(o.x, o.y, o.w, o.h);
  c.fillStyle = 'rgba(255,255,255,.7)'; c.font = 'bold 34px sans-serif'; for (const f of m.floors) if (f.name) c.fillText(f.name, f.x + 14, f.y + 40);
  c.fillStyle = '#ff3b4a'; c.beginPath(); c.arc(m.button.x, m.button.y, 18, 0, 7); c.fill();
  c.fillStyle = '#ffe066'; for (const t of G.tasks) if (!t.done) { const d = m.tasks.find(x => x.id === t.id); if (d) { c.beginPath(); c.arc(d.x, d.y, 16, 0, 7); c.fill(); } }
  c.fillStyle = hex(G.myColor); c.strokeStyle = '#fff'; c.lineWidth = 6; c.beginPath(); c.arc(G.x, G.y, 22, 0, 7); c.fill(); c.stroke();
  c.restore();
}

// ---------------- meeting ----------------
function onMeeting(m) {
  if (!G) return;
  const first = G.phase !== 'meeting';
  G.phase = 'meeting'; closeMini(); $('mapov').classList.remove('on');
  for (const p of m.players) if (G.players[p.id]) { G.players[p.id].alive = p.alive; }
  G.meeting = { sub: m.sub, until: Date.now() + m.left * 1000, players: m.players, caller: m.caller, body: m.body, myVote: G.meeting && !first ? G.meeting.myVote : null, result: null };
  if (first) {
    $('chatlog').innerHTML = ''; $('mresult').style.display = 'none'; sfx.meeting();
    $('mtitle').textContent = m.body ? `📢 ${m.body}'s body was reported by ${nm(m.caller)}` : `🚨 Emergency meeting called by ${nm(m.caller)}`;
    sendInput(0, 0, true);
  }
  $('meeting').classList.add('on'); renderMeeting();
}
const nm = id => G && G.players[id] ? G.players[id].name : '?';
function renderMeeting() {
  const M = G.meeting, me = G.players[myId], iAlive = G.me ? G.me.alive : true;
  const voting = M.sub === 'vote' && iAlive && M.myVote == null;
  $('mcards').innerHTML = M.players.map(p => {
    const can = voting && p.alive;
    const dots = M.result ? M.result.votes.filter(v => v.target === p.id).map(v => `<i style="background:${hex(G.players[v.voter] ? G.players[v.voter].color : 0)}"></i>`).join('') : '';
    return `<div class="mc${p.alive ? '' : ' dead'}${can ? ' can' : ''}${M.result && M.result.ejected && M.result.ejected.id === p.id ? ' ej' : ''}" data-id="${p.id}">${catIcon(p.color, p.alive ? 0 : 16)}<div style="min-width:0"><div class="nm">${esc(p.name)}${p.id === myId ? ' (you)' : ''}</div><div class="vt">${p.voted && !M.result ? '✔ voted' : ''}${M.myVote === p.id ? ' · your vote' : ''}</div></div><div class="dots">${dots}</div></div>`;
  }).join('');
  for (const el of $('mcards').children) if (el.classList.contains('can')) el.onclick = () => castVote(+el.dataset.id);
  const sk = $('bSkip'); sk.style.display = voting ? '' : 'none';
  $('mnote').textContent = !iAlive ? 'You are dead. Watch the vote.' : M.sub === 'discuss' ? 'Discuss! Voting opens soon.' : M.sub === 'vote' ? (M.myVote != null ? 'Vote locked in. Waiting for others...' : 'Pick who to eject, or skip.') : '';
  const canChat = iAlive && M.sub !== 'result';
  $('chatin').style.display = canChat ? '' : 'none';
  const targetSel=$('presetTarget');
  const oldTarget=targetSel.value;
  targetSel.innerHTML='<option value="">Choose a player</option>'+M.players.filter(p=>p.alive&&p.id!==myId).map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('');
  if([...targetSel.options].some(o=>o.value===oldTarget))targetSel.value=oldTarget;
  $('chatpresets').style.display=canChat?'':'none';
  if (M.result) { const k = M.result.votes.filter(v => v.target === 'skip').length; if (k) $('mnote').textContent = `${k} cat(s) skipped.`; }
}
function castVote(t) { if (!G.meeting || G.meeting.myVote != null) return; G.meeting.myVote = t; send({ t: 'vote', target: t }); sfx.vote(); renderMeeting(); }
$('bSkip').onclick = () => castVote('skip');
function onResult(m) {
  if (!G || !G.meeting) return;
  G.meeting.sub = 'result'; G.meeting.result = { votes: m.votes, ejected: m.ejected, text: m.text }; G.meeting.until = Date.now() + 7000;
  const r = $('mresult'); r.textContent = m.text; r.style.display = 'block';
  if (m.ejected && m.ejected.id === myId) { G.me && (G.me.alive = false); }
  renderMeeting(); sfx.meeting();
}
function addChat(m) {
  const d = document.createElement('div'); const b = document.createElement('b'); b.style.color = hex(m.color); b.textContent = m.name + ': ';
  d.appendChild(b); d.appendChild(document.createTextNode(m.text)); $('chatlog').appendChild(d); $('chatlog').scrollTop = 1e6;
}
function sendChat() { const v = $('chattxt').value.trim(); if (v) send({ t: 'chat', text: v }); $('chattxt').value = ''; }
$('bSend').onclick = sendChat;
function sendPresetChat(kind) {
  if(!G||!G.meeting)return;
  const targetId=$('presetTarget').value;
  const target=targetId?G.meeting.players.find(p=>String(p.id)===targetId):null;
  let phrase='';
  if(kind==='accuse') phrase=target?`I think ${nm(target.id)} is suspicious.`:'I think someone is suspicious.';
  else if(kind==='saw') phrase=target?`I saw ${nm(target.id)} near the body.`:'I saw someone near the body.';
  else if(kind==='trust') phrase=target?`I trust ${nm(target.id)}. I don't think they did it.`:'I trust my own evidence.';
  else if(kind==='where') phrase=target?`Where was ${nm(target.id)} when it happened?`:'Where was everyone when it happened?';
  else if(kind==='evidence') phrase='Does anyone have evidence or proof?';
  if(phrase) send({t:'chat',text:phrase});
}
for(const b of document.querySelectorAll('.quick')) b.onclick=()=>sendPresetChat(b.dataset.phrase);
$('chattxt').addEventListener('keydown', e => { if (e.key === 'Enter') sendChat(); });
setInterval(() => {
  if (G && G.meeting && $('meeting').classList.contains('on')) {
    const left = Math.max(0, Math.round((G.meeting.until - Date.now()) / 1000));
    $('mtimer').textContent = (G.meeting.sub === 'discuss' ? 'Discussion ' : G.meeting.sub === 'vote' ? 'Voting ' : 'Result ') + left + 's';
  }
}, 250);

// ---------------- end ----------------
function onEnd(m) {
  if (!G) return; G.ended = true; closeMini(); $('meeting').classList.remove('on');
  const mine = m.winner === 'crew' ? G.team === 'crew' : m.winner === 'imp' ? G.team === 'imp' : (G.role === m.winner);
  $('endT').textContent = mine ? 'VICTORY' : 'DEFEAT'; $('endT').style.color = mine ? '#5eead4' : '#ff5d6c';
  $('endS').textContent = m.text;
  $('roles').innerHTML = m.roles.map(r => `<div class="mc${r.alive ? '' : ' dead'}">${catIcon(r.color, r.alive ? 0 : 16)}<div style="min-width:0"><div class="nm">${esc(r.name)}</div><div class="vt" style="color:${TEAMCOL[ROLES[r.role].team]}">${ROLES[r.role].name}</div></div></div>`).join('');
  const host = room && room.host === myId; $('bAgain').style.display = host ? '' : 'none';
  if (!host) $('endS').textContent += '  (waiting for the host to go back to the lobby)';
  $('endscr').classList.add('on'); (mine ? sfx.win : sfx.lose)();
}

// ---------------- snapshots ----------------
function onSnap(m) {
  if (!G) return;
  if (G.phase === 'meeting') { G.phase = 'playing'; G.meeting = null; $('meeting').classList.remove('on'); G.inited = false; }
  G.serverOff = m.now - Date.now();
  const me = m.me; G.me = me;
  if (!G.inited || me.vent >= 0 || Math.hypot(me.x - G.x, me.y - G.y) > 110) { G.x = me.x; G.y = me.y; G.inited = true; }
  else { const k = G.moving ? 0.04 : 0.25; G.x += (me.x - G.x) * k; G.y += (me.y - G.y) * k; }
  me.tasks.forEach((d, i) => { if (G.tasks[i]) G.tasks[i].done = !!d; });
  if (!G.tasksRendered || G.tasksRenderedN !== me.tasks.join('')) { G.tasksRendered = true; G.tasksRenderedN = me.tasks.join(''); renderTasks(); }
  if (G.role === 'fishthief' && $('fishn')) $('fishn').textContent = me.fish;
  for (const id in G.players) G.players[id].vis = false;
  for (const o of m.p) {
    const p = G.players[o.id]; if (!p) continue;
    if (!p.vis && Math.hypot(p.x - o.x, p.y - o.y) > 100) { p.x = o.x; p.y = o.y; }
    p.tx = o.x; p.ty = o.y; p.f = o.f; p.m = o.m; p.b = o.b; p.a = o.a; p.v = o.v || 0; p.r = o.r || null; p.sh = o.sh || 0; p.vis = true;
  }
  G.bodies = m.bodies; G.fish = m.fish || []; G.prog = m.prog; G.lights = m.lights;
  $('barf').style.width = (m.prog * 100) + '%';
  G.alarm = m.alarm || null;
  if (G.alarm && G.alarm.id !== G.alarmId) { G.alarmId = G.alarm.id; banner('💥 GUNSHOT!', 2000, '#ff5d6c'); }
  const ban = !me.alive ? '👻 You are a ghost. Finish your tasks!' : m.lights && !isImpT() ? '💡 The lights are out! Fix them at the panel.' : '';
  if (ban && !G.permBan) { G.permBan = true; } G.statusText = ban;
}

// ---------------- input ----------------
const keys = {};
let joy = { x: 0, y: 0 };
const typing = () => { const a = document.activeElement; return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT'); };
addEventListener('keydown', e => {
  if (typing()) return;
  const k = e.key.toLowerCase(); keys[k] = true;
  if (!G || G.phase !== 'playing' || G.ended) return;
  if (k === 'escape') { closeMini(); $('mapov').classList.remove('on'); }
  if (G.mini) return;
  if (k === 'e' || k === ' ') { doUse(); e.preventDefault(); }
  else if (k === 'q') { if (isImpT()) doKill(); else doAbil(); }
  else if (k === 'r') doReport();
  else if (k === 'v') doVent();
  else if (k === 'f') doSab();
  else if (k === 'm' || k === 'tab') { toggleMap(); e.preventDefault(); }
  else if (G.me && G.me.vent >= 0 && G.me.vl && '123'.includes(k) && G.me.vl[+k - 1] !== undefined) { send({ t: 'ventmove', to: G.me.vl[+k - 1] }); sfx.vent(); }
});
addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
// touch joystick
(function () {
  const j = $('joy'), kn = $('knob'); let id = null;
  const upd = t => { const r = j.getBoundingClientRect(); let dx = (t.clientX - (r.left + r.width / 2)) / 55, dy = (t.clientY - (r.top + r.height / 2)) / 55; const m = Math.hypot(dx, dy); if (m > 1) { dx /= m; dy /= m; } joy.x = Math.abs(dx) < .15 ? 0 : dx; joy.y = Math.abs(dy) < .15 ? 0 : dy; kn.style.left = 43 + dx * 40 + 'px'; kn.style.top = 43 + dy * 40 + 'px'; };
  j.addEventListener('touchstart', e => { e.preventDefault(); const t = e.changedTouches[0]; id = t.identifier; upd(t); }, { passive: false });
  j.addEventListener('touchmove', e => { e.preventDefault(); for (const t of e.changedTouches) if (t.identifier === id) upd(t); }, { passive: false });
  const end = e => { for (const t of e.changedTouches) if (t.identifier === id) { id = null; joy.x = joy.y = 0; kn.style.left = kn.style.top = '43px'; } };
  j.addEventListener('touchend', end); j.addEventListener('touchcancel', end);
})();
function sendInput(dx, dy, force) {
  const busy = G && G.mini ? 1 : 0, t = Date.now();
  if (force || dx !== G.lastDx || dy !== G.lastDy || busy !== G.lastBusy || t - G.lastIn > 120) {
    send({ t: 'in', dx, dy, busy }); G.lastDx = dx; G.lastDy = dy; G.lastBusy = busy; G.lastIn = t;
  }
}

// ---------------- main loop ----------------
const cv = $('cv'), ctx = cv.getContext('2d'), dark = document.createElement('canvas'), dctx = dark.getContext('2d');
let W = 0, H = 0, DPR = 1;
function resize() { DPR = Math.min(2, window.devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = W * DPR; cv.height = H * DPR; dark.width = W * DPR; dark.height = H * DPR; }
addEventListener('resize', resize);
let last = performance.now();
const CW = 85, CH = 88, DW = 66, DH = 68;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!G || !document.getElementById('game').classList.contains('on')) return;
  if (G.phase === 'playing' && G.me && !G.ended) {
    let dx = (keys['d'] || keys['arrowright'] ? 1 : 0) - (keys['a'] || keys['arrowleft'] ? 1 : 0);
    let dy = (keys['s'] || keys['arrowdown'] ? 1 : 0) - (keys['w'] || keys['arrowup'] ? 1 : 0);
    if (joy.x || joy.y) { dx = joy.x; dy = joy.y; }
    const mv = Math.hypot(dx, dy); if (mv > 1) { dx /= mv; dy /= mv; }
    if (G.mini || G.me.vent >= 0 || $('splash').classList.contains('on') && false) { dx = dy = 0; }
    if (dx) G.face = dx > 0 ? 1 : -1;
    sendInput(dx, dy);
    G.moving = false;
    if ((dx || dy) && G.me.vent < 0) {
      const sp = G.settings.speed * (G.me.alive ? 1 : 1.15) * dt;
      const r = LL.moveWithCollision(G.map, G.x, G.y, dx * sp, dy * sp, !G.me.alive);
      G.moving = r[0] !== G.x || r[1] !== G.y; G.x = r[0]; G.y = r[1];
    }
    updateActs();
    if (G.alarm && now - G.lastAlarmSnd > 500) { G.lastAlarmSnd = now; sfx.alarm(); }
  }
  for (const id in G.players) { const p = G.players[id]; if (p.vis) { p.x += (p.tx - p.x) * Math.min(1, dt * 14); p.y += (p.ty - p.y) * Math.min(1, dt * 14); } }
  draw(now);
}
requestAnimationFrame(frame);

function sprite(x, y, col, fr, flip, alpha) {
  ctx.save(); ctx.globalAlpha = alpha; ctx.translate(x, y); if (flip) ctx.scale(-1, 1);
  ctx.drawImage(atlas, fr * CW, col * CH, CW, CH, -DW / 2, -DH + 10, DW, DH); ctx.restore();
}
function draw(now) {
  const Z = Math.max(0.7, Math.min(1.35, Math.min(W, H) / 720));
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = '#0c0816'; ctx.fillRect(0, 0, W, H);
  if (!G.me) return;
  const m = G.map, ghost = !G.me.alive;
  const cx = G.x, cy = G.y;
  ctx.save(); ctx.translate(W / 2, H / 2); ctx.scale(Z, Z); ctx.translate(-cx, -cy);
  const vx0 = cx - W / 2 / Z - 60, vx1 = cx + W / 2 / Z + 60, vy0 = cy - H / 2 / Z - 60, vy1 = cy + H / 2 / Z + 60;
  const vis = r => r.x < vx1 && r.x + r.w > vx0 && r.y < vy1 && r.y + r.h > vy0;
  const usingBg = G.bg && G.bg.complete && G.bg.naturalWidth;
  if (usingBg) ctx.drawImage(G.bg, 0, 0, m.width, m.height);
  else {
    ctx.fillStyle = '#2a2040'; for (const f of m.floors) if (vis(f)) ctx.fillRect(f.x - 14, f.y - 14, f.w + 28, f.h + 28);
    for (const f of m.floors) if (vis(f)) { ctx.fillStyle = f.c || '#5a5360'; ctx.fillRect(f.x, f.y, f.w, f.h); ctx.fillStyle = ctx.createPattern(floorPat, 'repeat'); ctx.fillRect(f.x, f.y, f.w, f.h); }
    ctx.font = 'bold 24px sans-serif'; ctx.fillStyle = 'rgba(255,255,255,.16)'; for (const f of m.floors) if (f.name && vis(f)) ctx.fillText(f.name, f.x + 14, f.y + 34);
    for (const o of m.obstacles) if (vis(o)) { ctx.fillStyle = '#3b2b25'; ctx.fillRect(o.x, o.y, o.w, o.h); ctx.fillStyle = '#5a4237'; ctx.fillRect(o.x, o.y, o.w, Math.min(14, o.h)); ctx.strokeStyle = '#1b120f'; ctx.lineWidth = 3; ctx.strokeRect(o.x, o.y, o.w, o.h); }
  }
  const pulse = 0.5 + 0.5 * Math.sin(now / 250);
  // task stations
  const mine = new Set(G.tasks.filter(t => !t.done).map(t => t.id));
  for (const t of m.tasks) {
    ctx.fillStyle = '#1c1530'; ctx.fillRect(t.x - 16, t.y - 12, 32, 22); ctx.fillStyle = mine.has(t.id) ? '#ffe066' : '#6a5a9a'; ctx.fillRect(t.x - 11, t.y - 8, 22, 6);
    if (mine.has(t.id)) { ctx.strokeStyle = `rgba(255,224,102,${.4 + .5 * pulse})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(t.x, t.y, 24 + pulse * 4, 0, 7); ctx.stroke(); ctx.fillStyle = '#ffe066'; ctx.font = 'bold 26px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('!', t.x, t.y - 22 - pulse * 3); ctx.textAlign = 'left'; }
  }
  // vents
  const canSeeVents = isImpT() || G.role === 'engineer' || ghost;
  m.vents.forEach((v, i) => {
    ctx.fillStyle = '#0a0710'; ctx.beginPath(); ctx.ellipse(v.x, v.y, 26, 14, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = canSeeVents ? '#8b7aa8' : '#3d3350'; ctx.lineWidth = 3; ctx.stroke();
    ctx.strokeStyle = '#3d3350'; ctx.lineWidth = 2; for (let k = -12; k <= 12; k += 8) { ctx.beginPath(); ctx.moveTo(v.x + k, v.y - 8); ctx.lineTo(v.x + k, v.y + 8); ctx.stroke(); }
    if (G.me.vl && G.me.vl.includes(i)) { ctx.strokeStyle = `rgba(94,234,212,${.5 + .5 * pulse})`; ctx.lineWidth = 4; ctx.beginPath(); ctx.ellipse(v.x, v.y, 34, 20, 0, 0, 7); ctx.stroke(); ctx.fillStyle = '#5eead4'; ctx.font = 'bold 20px sans-serif'; ctx.fillText(G.me.vl.indexOf(i) + 1, v.x - 5, v.y - 26); }
  });
  // button + lights panel
  ctx.fillStyle = '#000a'; ctx.beginPath(); ctx.arc(m.button.x, m.button.y + 4, 26, 0, 7); ctx.fill();
  ctx.fillStyle = '#e11d2e'; ctx.beginPath(); ctx.arc(m.button.x, m.button.y, 22, 0, 7); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke();
  if (m.lights) { ctx.fillStyle = '#1c1530'; ctx.fillRect(m.lights.x - 18, m.lights.y - 14, 36, 28); ctx.fillStyle = G.lights ? `rgba(255,224,102,${.4 + .6 * pulse})` : '#6a5a9a'; ctx.font = '22px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('⚡', m.lights.x, m.lights.y + 8); ctx.textAlign = 'left'; }
  // fish (thief only)
  for (const f of G.fish) { ctx.font = '26px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('🐟', f.x, f.y + 8 + Math.sin(now / 300 + f.id) * 2); ctx.textAlign = 'left'; }
  // bodies
  const tNow = Date.now() + G.serverOff;
  for (const b of G.bodies) {
    sprite(b.x, b.y, b.c, 16, false, 1);
    if (b.ant) {
      const p = Math.min(1, (tNow - b.ant[0]) / (b.ant[1] - b.ant[0])), n = 8 + Math.floor(p * 14);
      ctx.globalAlpha = 1 - p * 0.35; ctx.fillStyle = '#1a0f0a';
      for (let i = 0; i < n; i++) { const a = now / (500 + i * 37) + i * 2.4, r = 10 + (i % 5) * 7; ctx.beginPath(); ctx.arc(b.x + Math.cos(a) * r * 1.5, b.y - 12 + Math.sin(a * 1.3) * r * .6, 2.2, 0, 7); ctx.fill(); }
      ctx.globalAlpha = 1;
    }
  }
  // players
  const list = [];
  for (const id in G.players) { const p = G.players[id]; if (+id === myId) continue; if (p.vis && (p.a || ghost) && !p.v) list.push(p); }
  const mePl = { me: true, x: G.x, y: G.y, color: G.myColor, a: G.me.alive ? 1 : 0, f: G.face, m: G.moving ? 1 : 0, b: G.mini ? 1 : 0, id: myId, name: G.players[myId] ? G.players[myId].name : '', r: isImpT() ? G.role : null };
  if (G.me.vent < 0) list.push(mePl);
  list.sort((a, b) => a.y - b.y);
  for (const p of list) {
    let fr, alpha = 1, bob = 0;
    if (!p.a) { alpha = .5; bob = Math.sin(now / 400 + p.id) * 4; }
    if (G.alarm && p.a) fr = 18; else if (p.b && p.a) fr = 17; else if (p.m) fr = 4 + Math.floor(now / 85 + p.id) % 6; else fr = Math.floor(now / 260 + p.id) % 4;
    if (p.sh) { ctx.strokeStyle = '#5eead4aa'; ctx.lineWidth = 4; ctx.beginPath(); ctx.ellipse(p.x, p.y - 22, 34, 40, 0, 0, 7); ctx.stroke(); }
    sprite(p.x, p.y + bob, p.color, fr, p.f < 0, alpha);
    ctx.font = 'bold 14px sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 4; ctx.strokeStyle = '#000c';
    const tag = p.name || ''; const ty = p.y - DH + 2 + bob;
    ctx.strokeText(tag, p.x, ty); ctx.fillStyle = (p.r || (p.me && isImpT())) && isImpT() ? '#ff5d6c' : '#fff'; ctx.fillText(tag, p.x, ty); ctx.textAlign = 'left';
  }
  ctx.restore();
  // darkness
  if (!ghost) {
    const R = (isImpT() ? G.settings.visionImp : G.lights ? 110 : G.settings.visionCrew) * Z;
    dctx.setTransform(1, 0, 0, 1, 0, 0); dctx.globalCompositeOperation = 'source-over'; dctx.clearRect(0, 0, dark.width, dark.height);
    dctx.fillStyle = 'rgba(6,3,12,.97)'; dctx.fillRect(0, 0, dark.width, dark.height);
    dctx.globalCompositeOperation = 'destination-out';
    const px = W / 2 * DPR, py = (H / 2 - 20 * Z) * DPR, rr = R * DPR;
    const g = dctx.createRadialGradient(px, py, rr * 0.55, px, py, rr); g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    dctx.fillStyle = g; dctx.beginPath(); dctx.arc(px, py, rr, 0, 7); dctx.fill();
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(dark, 0, 0); ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  // alarm arrow + flash
  $('alarmflash').style.display = G.alarm ? 'block' : 'none'; if (G.alarm) $('alarmflash').style.opacity = .4 + .6 * Math.abs(Math.sin(now / 160));
  if (G.alarm) {
    const dx = G.alarm.x - G.x, dy = G.alarm.y - G.y, d = Math.hypot(dx, dy);
    if (d * Z > Math.min(W, H) * .35) { const a = Math.atan2(dy, dx), r = Math.min(W, H) * .38; ctx.save(); ctx.translate(W / 2 + Math.cos(a) * r, H / 2 + Math.sin(a) * r); ctx.rotate(a); ctx.fillStyle = '#ff2040'; ctx.beginPath(); ctx.moveTo(22, 0); ctx.lineTo(-14, -16); ctx.lineTo(-14, 16); ctx.fill(); ctx.restore(); }
  }
  if (G.deadFlash && Date.now() - G.deadFlash < 700) { ctx.fillStyle = `rgba(200,0,20,${.6 * (1 - (Date.now() - G.deadFlash) / 700)})`; ctx.fillRect(0, 0, W, H); }
  if (G.statusText && $('banner').style.display === 'none') { ctx.font = 'bold 20px sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 5; ctx.strokeStyle = '#000'; ctx.fillStyle = '#ffe066'; ctx.strokeText(G.statusText, W / 2, 110); ctx.fillText(G.statusText, W / 2, 110); ctx.textAlign = 'left'; }
}
resize();
