// shared between server and client: colours, roles, map collision
(function (root) {
  const COLORS = [
    ['white', '#e7e3ee'], ['black', '#3b3742'], ['red', '#ce222a'], ['blue', '#2e40cb'], ['green', '#3e7b45'],
    ['yellow', '#f9cf4d'], ['orange', '#f46d2e'], ['pink', '#e967c0'], ['purple', '#8e3ebd'], ['brown', '#85584b'],
    ['cyan', '#7aecf5'], ['lime', '#bfe950'], ['maroon', '#9c3949'], ['rose', '#f8b7d0'], ['gray', '#9495aa'],
    ['tan', '#dbb99b'], ['coral', '#f88d7f'], ['lavender', '#e0baf5'], ['mint', '#b7edc9'], ['navy', '#465488']
  ];

  // team: imp / crew / neutral
  const ROLES = {
    crew:       { name: 'Crewmate',   team: 'crew',    desc: 'Finish your tasks and find the impostors.' },
    engineer:   { name: 'Engineer',   team: 'crew',    desc: 'You can use the vents. Sneak around and fix things fast.', key: 'engineer' },
    detective:  { name: 'Detective',  team: 'crew',    desc: 'Press Q near a cat to scan them. Impostors and neutrals look suspicious.', key: 'detective' },
    guardian:   { name: 'Guardian',   team: 'crew',    desc: 'Press Q near a cat to shield them once. A shield blocks one kill.', key: 'guardian' },
    impostor:   { name: 'Impostor',   team: 'imp',     desc: 'Kill the crew. Sabotage. Do not get caught.' },
    shotgunner: { name: 'Shotgunner', team: 'imp',     desc: 'Your kills ring a HUGE alarm for everyone. Make it count.', key: 'shotgunner' },
    ant:        { name: 'Ant',        team: 'imp',     desc: 'A swarm of ants disintegrates your victims. Be quick, they vanish.', key: 'ant' },
    squadder:   { name: 'Squadder',   team: 'imp',     desc: 'Your kill hits 2 cats at once, then you go on cooldown.', key: 'squadder' },
    jester:     { name: 'Jester',     team: 'neutral', desc: 'Get voted out to win. Act suspicious.', key: 'jester' },
    fishthief:  { name: 'Fish Thief', team: 'neutral', desc: 'Steal enough fish hidden around the map to win alone.', key: 'fishthief' }
  };

  function inRect(r, x, y) { return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; }
  function inFloor(map, x, y) { for (const f of map.floors) if (inRect(f, x, y)) return true; return false; }
  function inObstacle(map, x, y) { for (const o of map.obstacles) if (inRect(o, x, y)) return true; return false; }
  const HW = 11, HH = 6;
  function canStand(map, x, y) {
    const pts = [[x - HW, y - HH], [x + HW, y - HH], [x - HW, y + HH], [x + HW, y + HH], [x, y - HH], [x, y + HH], [x - HW, y], [x + HW, y]];
    for (const p of pts) { if (!inFloor(map, p[0], p[1]) || inObstacle(map, p[0], p[1])) return false; }
    return true;
  }
  function moveWithCollision(map, x, y, dx, dy, ghost) {
    if (ghost) return [Math.max(0, Math.min(map.width, x + dx)), Math.max(0, Math.min(map.height, y + dy))];
    let nx = x, ny = y;
    if (dx && canStand(map, x + dx, y)) nx = x + dx;
    if (dy && canStand(map, nx, y + dy)) ny = y + dy;
    return [nx, ny];
  }
  function validateMap(m) {
    if (!m || typeof m !== 'object') return 'not an object';
    m.name = String(m.name || 'Unnamed map').slice(0, 40);
    m.width = +m.width || 2000; m.height = +m.height || 1300;
    for (const k of ['floors', 'obstacles', 'tasks', 'vents']) if (!Array.isArray(m[k])) m[k] = [];
    if (!m.floors.length) return 'map has no floors';
    m.spawn = m.spawn || { x: m.floors[0].x + 20, y: m.floors[0].y + 20 };
    m.button = m.button || { x: m.spawn.x, y: m.spawn.y - 60 };
    m.lights = m.lights || null;
    return null;
  }
  const api = { COLORS, ROLES, inFloor, inObstacle, canStand, moveWithCollision, validateMap, HW, HH };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LL = api;
})(typeof window !== 'undefined' ? window : globalThis);
