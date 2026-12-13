'use strict';
/* Rooftop Garden Tactics — sunbeams are your artillery.
   Turn-based tactics on a 10x7 rooftop. A two-column sunbeam sweeps one
   tile east every round: gardeners inside it hit +3 and heal, pigeons
   pecking from shadow hit -2, the Mega Tomato only fires from sunlight.
   Pure DOM + WebAudio, no assets, no network. ?seed=n shares a run,
   ?shot=1..4 renders screenshot states, ?test=bot|lose playtests. */

var W = 10, H = 7;
var params = new URLSearchParams(location.search);
var SEED = parseInt(params.get('seed') || '7', 10) || 7;
var SHOT = parseInt(params.get('shot') || '0', 10) || 0;
var TEST = params.get('test') || '';
var FAST = !!TEST || !!SHOT;

/* deterministic rng (mulberry32) so ?seed= replays the same run */
var rngState = SEED >>> 0;
function rng() {
  rngState = (rngState + 0x6D2B79F5) >>> 0;
  var t = rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function ri(n) { return Math.floor(rng() * n); }
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function manhattan(a, b) { return Math.abs(a.x - b.x) + Math.abs(a.y - b.y); }
function key(x, y) { return x + ',' + y; }
function inGrid(x, y) { return x >= 0 && x < W && y >= 0 && y < H; }

/* ---------------- unit types ---------------- */
var TYPES = {
  maya:      { side:'garden', name:'Maya the Sprayer', face:'👩‍🌾', hp:24, move:3, range:[1,3], dmg:6, speed:8,
               ability:'Soak Spray', abilityCd:3,
               blurb:'Hose hero. Soak Spray drenches every pigeon within 2 tiles.' },
  scarecrow: { side:'garden', name:'Scarecrow', face:'🎃', hp:34, move:2, range:[1,1], dmg:6, speed:5,
               ability:'Taunt', abilityCd:3,
               blurb:'Straw tank. Taunt forces nearby pigeons to peck him instead.' },
  catapult:  { side:'garden', name:'Tomato Catapult', face:'🍅', hp:20, move:2, range:[2,4], dmg:7, speed:4,
               ability:'Mega Tomato', abilityCd:3, splash:3,
               blurb:'Splash damage. Mega Tomato (12 + splash) only fires from a sunbeam tile!' },
  beekeeper: { side:'garden', name:'Beekeeper', face:'🍯', hp:22, move:3, range:[1,2], dmg:4, speed:7,
               ability:'Honey Heal', abilityCd:2,
               blurb:'Heals an ally +9. Press B to summon a guard bee.' },
  bee:       { side:'garden', name:'Guard Bee', face:'🐝', hp:10, move:4, range:[1,1], dmg:5, speed:9,
               ability:'Sting Dash', abilityCd:2,
               blurb:'Summoned guard. Fast, stingy, expendable.' },
  pecker:    { side:'pigeon', name:'Pecker', face:'🐦', hp:13, move:3, range:[1,1], dmg:5, speed:6,
               blurb:'Basic rooftop bully.' },
  spitter:   { side:'pigeon', name:'Seed Spitter', face:'🕊️', hp:11, move:2, range:[2,3], dmg:4, speed:5,
               blurb:'Spits seeds from range. Useless up close.' },
  thief:     { side:'pigeon', name:'Seed Thief', face:'🐤', hp:12, move:4, range:[1,1], dmg:3, speed:9,
               blurb:'Grabs the seed pile and flees east. Stop it!' },
  tank:      { side:'pigeon', name:'Tank Pigeon', face:'🦆', hp:36, move:2, range:[1,1], dmg:8, speed:3,
               blurb:'A feathered wrecking ball.' },
  king:      { side:'pigeon', name:'King Pigeon', face:'🐦', hp:58, move:2, range:[1,1], dmg:9, speed:6, boss:true,
               blurb:'Boss. At half HP he summons the flock and hits harder.' }
};

/* terrain chars: . grass/bed, r roof tile, P flowerpot (blocked, cover),
   ~ puddle (move cost 2), H beehive (blocked, stings), S seed pile */
var LEVELS = [
  { name:'Rooftop 1 · First Feathers', gardenHp:30, sunStart:1,
    rows:[ 'rr..P..rr.',
           '..~~..P...',
           '.P....~~.r',
           '..S..P....',
           '.P....~~.r',
           '..~~..P...',
           'rr..P..rr.' ],
    gardeners:[['maya',1,1],['scarecrow',1,3],['catapult',0,5],['beekeeper',1,5]],
    pigeons:[['pecker',8,1],['pecker',9,3],['pecker',8,5],['spitter',9,1],['thief',9,5]] },
  { name:'Rooftop 2 · The Seed Heist', gardenHp:30, sunStart:3,
    rows:[ 'r.P..~~.Pr',
           '..P....P..',
           '~~..H...~~',
           '.P.S...P..',
           '~~......~~',
           '..P....P..',
           'r.P..~~.Pr' ],
    gardeners:[['maya',1,1],['scarecrow',1,3],['catapult',0,5],['beekeeper',1,5]],
    pigeons:[['pecker',8,0],['pecker',9,2],['pecker',8,6],['spitter',9,0],['spitter',9,6],
             ['thief',9,3],['tank',8,3]] },
  { name:'Rooftop 3 · Long Live the King', gardenHp:36, sunStart:0,
    rows:[ 'rr.P...Prr',
           '..~~.P....',
           '.P...~~.P.',
           '...S.H....',
           '.P...~~.P.',
           '..~~.P....',
           'rr.P...Prr' ],
    gardeners:[['maya',1,1],['scarecrow',1,3],['catapult',0,5],['beekeeper',1,5]],
    pigeons:[['king',8,3],['tank',8,1],['pecker',9,0],['pecker',9,6],['spitter',9,3],['thief',9,5]] }
];

/* ---------------- state ---------------- */
var S = null;
var uid = 0;
function makeUnit(type, x, y) {
  var t = TYPES[type];
  return { id:++uid, type:type, side:t.side, name:t.name, face:t.face, boss:!!t.boss,
           x:x, y:y, hp:t.hp, maxHp:t.hp, move:t.move, range:t.range, dmg:t.dmg,
           speed:t.speed, splash:t.splash || 0, cd:0, beeCd:0, taunt:0,
           carrying:false, phase2:false, alive:true, moved:false };
}
function newGame() {
  rngState = SEED >>> 0; uid = 0;
  S = { level:0, round:0, score:0, kills:0, sunKills:0, gardenHp:0, gardenMax:0,
        units:[], queue:[], current:null, terrain:[], sunX:0, over:false, won:false,
        mode:'move', cursor:{x:1,y:1}, hover:null, log:[], fx:[], paused:false,
        muted:false, banner:'', bannerSub:'', forecastPin:null, seedsStolen:0 };
  startLevel(0, null);
}
function startLevel(idx, carryGardeners) {
  var L = LEVELS[idx];
  S.level = idx; S.round = 0; S.queue = []; S.current = null; S.mode = 'move';
  S.gardenHp = L.gardenHp; S.gardenMax = L.gardenHp; S.sunX = L.sunStart;
  S.terrain = L.rows.map(function (r) { return r.split(''); });
  S.units = [];
  L.gardeners.forEach(function (g, i) {
    var u = makeUnit(g[0], g[1], g[2]);
    if (carryGardeners && carryGardeners[i]) {
      /* survivors keep half their wounds patched between rooftops */
      u.hp = clamp(Math.ceil(carryGardeners[i].hp + u.maxHp * 0.5), 1, u.maxHp);
    }
    S.units.push(u);
  });
  L.pigeons.forEach(function (p) {
    var x = p[1], y = p[2];
    if (!SHOT) { /* seed jitters spawn rows so ?seed= changes the fight */
      var dy = ri(3) - 1, ny = clamp(y + dy, 0, H - 1);
      if (!unitAt(x, ny) && !blocked(x, ny)) y = ny;
    }
    S.units.push(makeUnit(p[0], x, y));
  });
  log('☀️ ' + L.name + ' — sunbeam on columns ' + (S.sunX + 1) + '–' + (S.sunX + 2) + ', sweeping east each round.');
  beginRound();
}
function terrainAt(x, y) { return inGrid(x, y) ? S.terrain[y][x] : 'P'; }
function blocked(x, y) { var t = terrainAt(x, y); return t === 'P' || t === 'H'; }
function unitAt(x, y) {
  for (var i = 0; i < S.units.length; i++) {
    var u = S.units[i];
    if (u.alive && u.x === x && u.y === y) return u;
  }
  return null;
}
function alive(side) { return S.units.filter(function (u) { return u.alive && u.side === side; }); }
function inSun(x) { return x === S.sunX || x === S.sunX + 1; }
function seedPile() {
  for (var y = 0; y < H; y++) for (var x = 0; x < W; x++)
    if (S.terrain[y][x] === 'S') return { x:x, y:y };
  return null;
}
function log(msg) { S.log.push(msg); if (S.log.length > 30) S.log.shift(); }
function addFx(x, y, text, cls) { S.fx.push({ x:x, y:y, text:text, cls:cls || 'dmg', id:Date.now() + Math.random() }); }

/* ---------------- movement (BFS, puddles cost 2) ---------------- */
function reachable(u) {
  var dist = {}, prev = {}, q = [{ x:u.x, y:u.y, c:0 }];
  dist[key(u.x, u.y)] = 0;
  while (q.length) {
    q.sort(function (a, b) { return a.c - b.c; });
    var cur = q.shift();
    if (cur.c > dist[key(cur.x, cur.y)]) continue;
    var dirs = [[1,0],[-1,0],[0,1],[0,-1]];
    for (var i = 0; i < 4; i++) {
      var nx = cur.x + dirs[i][0], ny = cur.y + dirs[i][1];
      if (!inGrid(nx, ny) || blocked(nx, ny)) continue;
      var occ = unitAt(nx, ny);
      if (occ && occ !== u) continue;
      var step = terrainAt(nx, ny) === '~' ? 2 : 1;
      var nc = cur.c + step;
      if (nc > u.move) continue;
      if (dist[key(nx, ny)] === undefined || nc < dist[key(nx, ny)]) {
        dist[key(nx, ny)] = nc; prev[key(nx, ny)] = key(cur.x, cur.y);
        q.push({ x:nx, y:ny, c:nc });
      }
    }
  }
  return { dist:dist, prev:prev };
}
/* cheapest route toward a goal tile, ignoring the move cap (for AI) */
function pathToward(u, gx, gy) {
  var dist = {}, prev = {}, q = [{ x:u.x, y:u.y, c:0 }];
  dist[key(u.x, u.y)] = 0;
  while (q.length) {
    q.sort(function (a, b) { return a.c - b.c; });
    var cur = q.shift();
    if (cur.c > dist[key(cur.x, cur.y)]) continue;
    if (cur.x === gx && cur.y === gy) break;
    var dirs = [[1,0],[-1,0],[0,1],[0,-1]];
    for (var i = 0; i < 4; i++) {
      var nx = cur.x + dirs[i][0], ny = cur.y + dirs[i][1];
      if (!inGrid(nx, ny) || blocked(nx, ny)) continue;
      var occ = unitAt(nx, ny);
      if (occ && occ !== u && !(nx === gx && ny === gy)) continue;
      var nc = cur.c + (terrainAt(nx, ny) === '~' ? 2 : 1);
      if (dist[key(nx, ny)] === undefined || nc < dist[key(nx, ny)]) {
        dist[key(nx, ny)] = nc; prev[key(nx, ny)] = key(cur.x, cur.y);
        q.push({ x:nx, y:ny, c:nc });
      }
    }
  }
  if (dist[key(gx, gy)] === undefined) return null;
  var path = [], k = key(gx, gy);
  while (k && k !== key(u.x, u.y)) {
    var p = k.split(','); path.unshift({ x:+p[0], y:+p[1] }); k = prev[k];
  }
  return path;
}
function moveAlong(u, path) {
  /* walk the path spending move points; puddles slow you down */
  var budget = u.move, last = null;
  for (var i = 0; i < path.length; i++) {
    var t = path[i];
    if (unitAt(t.x, t.y)) break;
    var cost = terrainAt(t.x, t.y) === '~' ? 2 : 1;
    if (cost > budget) break;
    budget -= cost; u.x = t.x; u.y = t.y; last = t;
  }
  return last;
}

/* ---------------- damage math + forecast ---------------- */
function hasCover(u) {
  var dirs = [[1,0],[-1,0],[0,1],[0,-1]];
  for (var i = 0; i < 4; i++)
    if (terrainAt(u.x + dirs[i][0], u.y + dirs[i][1]) === 'P') return true;
  return false;
}
function forecast(atk, def, mode) {
  var base = mode === 'mega' ? 12 : atk.dmg;
  var lines = ['Base ' + base];
  var dmg = base;
  if (atk.side === 'garden' && inSun(atk.x)) { dmg += 3; lines.push('☀️ sunbeam +3'); }
  if (atk.side === 'pigeon' && !inSun(atk.x)) { dmg -= 2; lines.push('🌑 shadow −2'); }
  if (atk.side === 'pigeon' && inSun(atk.x)) lines.push('☀️ pigeon in sun: no penalty');
  if (hasCover(def)) { dmg -= 2; lines.push('🪴 flowerpot cover −2'); }
  dmg = Math.max(1, dmg);
  var splash = 0;
  if (mode === 'mega') splash = 6; else if (atk.splash) splash = atk.splash;
  return { dmg:dmg, lines:lines, lethal:dmg >= def.hp, splash:splash };
}
function canAttack(u, target) {
  if (!target || !target.alive || target.side === u.side) return false;
  var d = manhattan(u, target);
  return d >= u.range[0] && d <= u.range[1];
}
function attackTargets(u) {
  return S.units.filter(function (t) { return canAttack(u, t); });
}

/* ---------------- combat ---------------- */
function hurt(target, dmg, attacker, label) {
  if (!target.alive) return;
  target.hp -= dmg;
  addFx(target.x, target.y, '-' + dmg, dmg >= 10 ? 'big' : 'dmg');
  if (target.hp <= 0) {
    target.hp = 0; target.alive = false;
    if (target.side === 'pigeon') {
      S.kills++;
      var bonus = attacker && attacker.side === 'garden' && inSun(attacker.x) ? 50 : 0;
      if (bonus) S.sunKills++;
      S.score += 100 + bonus + (target.boss ? 500 : 0);
      log('💥 ' + target.name + ' is beaten!' + (bonus ? ' ☀️ Sunbeam kill +50.' : ''));
      if (target.carrying) { log('🌰 The stolen seeds spill back into the garden!'); S.score += 75; }
    } else {
      S.gardenHp = Math.max(0, S.gardenHp - 6);
      log('🥀 ' + target.name + ' is down! Garden HP −6.');
    }
  } else if (target.boss && !target.phase2 && target.hp <= target.maxHp / 2) {
    kingPhase2(target);
  }
  if (label) log(label);
}
function kingPhase2(king) {
  king.phase2 = true; king.dmg += 2;
  S.banner = '👑 KING PIGEON ENRAGED!'; S.bannerSub = 'Phase 2: the flock answers his call (+2 damage)';
  log('👑 King Pigeon shrieks — two peckers swoop in! His pecks now hit harder.');
  blip(160, 0.25, 'sawtooth');
  [[9,1],[9,5],[8,0],[8,6],[9,3]].forEach(function (spot) {
    if (alive('pigeon').length >= 8) return;
    if (!unitAt(spot[0], spot[1]) && !blocked(spot[0], spot[1])) {
      var p = makeUnit('pecker', spot[0], spot[1]);
      S.units.push(p); S.queue.push(p);
    }
  });
  S.queue.sort(function (a, b) { return b.speed - a.speed; });
}
function doAttack(atk, def, mode) {
  var f = forecast(atk, def, mode);
  var what = mode === 'mega' ? '☄️ MEGA TOMATO' : atk.face + ' ' + atk.name;
  log(what + ' hits ' + def.name + ' for ' + f.dmg + ' (' + f.lines.join(', ') + ').');
  blip(mode === 'mega' ? 90 : 320, mode === 'mega' ? 0.3 : 0.12, mode === 'mega' ? 'sawtooth' : 'square');
  hurt(def, f.dmg, atk);
  if (f.splash > 0) {
    addFx(def.x, def.y, '🍅💦', 'info');
    S.units.slice().forEach(function (t) {
      if (t.alive && t.side !== atk.side && t !== def && manhattan(t, def) <= 1) {
        log('🍅 Splash catches ' + t.name + ' for ' + f.splash + '.');
        hurt(t, f.splash, atk);
      }
    });
  }
  checkEnd();
}
function healUnit(u, amount, why) {
  if (!u.alive || u.hp >= u.maxHp) return 0;
  var got = Math.min(amount, u.maxHp - u.hp);
  u.hp += got; addFx(u.x, u.y, '+' + got + '💚', 'heal');
  if (why) log(why);
  return got;
}

/* ---------------- abilities ---------------- */
function abilityReady(u) {
  if (!u || u.side !== 'garden' || u.cd > 0) return false;
  if (u.type === 'catapult' && !inSun(u.x)) return false; /* Mega Tomato needs sunlight */
  return true;
}
function useAbility(u, target) {
  var t = TYPES[u.type];
  if (u.type === 'maya') {
    var hit = 0;
    S.units.slice().forEach(function (e) {
      if (e.alive && e.side === 'pigeon' && manhattan(u, e) <= 2) {
        var d = 4 + (inSun(u.x) ? 3 : 0);
        log('💦 Soak Spray drenches ' + e.name + ' for ' + d + '.');
        hurt(e, d, u); hit++;
      }
    });
    if (!hit) log('💦 Maya sprays the empty air. No pigeons within 2 tiles.');
    blip(520, 0.18, 'sine');
  } else if (u.type === 'scarecrow') {
    var n = 0;
    S.units.forEach(function (e) {
      if (e.alive && e.side === 'pigeon' && manhattan(u, e) <= 3) { e.taunt = 2; n++; }
    });
    addFx(u.x, u.y, '🎃‼️', 'info');
    log('🎃 Scarecrow rattles his straw — ' + n + ' pigeon(s) taunted for 2 rounds!');
    blip(200, 0.2, 'triangle');
  } else if (u.type === 'catapult') {
    if (!target) return false;
    doAttack(u, target, 'mega');
  } else if (u.type === 'beekeeper') {
    if (!target || target.side !== 'garden') return false;
    healUnit(target, 9, '🍯 Honey Heal: ' + target.name + ' +9 HP.');
    blip(660, 0.2, 'sine');
  } else if (u.type === 'bee') {
    if (!target) return false;
    var bd = 7 + (inSun(u.x) ? 3 : 0);
    log('🐝 Sting Dash! ' + target.name + ' takes ' + bd + '.');
    hurt(target, bd, u); blip(880, 0.12, 'square');
  }
  u.cd = t.abilityCd;
  checkEnd();
  return true;
}
function summonBee(u) {
  if (u.type !== 'beekeeper' || u.beeCd > 0) return false;
  if (alive('garden').filter(function (g) { return g.type === 'bee'; }).length >= 2) {
    log('🐝 Two guard bees already patrol. That is plenty.'); return false;
  }
  var dirs = [[1,0],[0,1],[0,-1],[-1,0],[1,1],[1,-1],[-1,1],[-1,-1]];
  for (var i = 0; i < dirs.length; i++) {
    var x = u.x + dirs[i][0], y = u.y + dirs[i][1];
    if (inGrid(x, y) && !blocked(x, y) && !unitAt(x, y)) {
      var bee = makeUnit('bee', x, y);
      S.units.push(bee);
      log('🐝 A guard bee joins the garden patrol!');
      addFx(x, y, '🐝!', 'info'); blip(990, 0.15, 'sine');
      u.beeCd = 3;
      return true;
    }
  }
  log('🐝 No free tile beside the Beekeeper for a bee.');
  return false;
}

/* ---------------- enemy AI: hunt / steal / flee / taunt-bait ---------------- */
function aiTarget(u) {
  var gardeners = alive('garden');
  if (!gardeners.length) return null;
  var scare = gardeners.filter(function (g) { return g.type === 'scarecrow'; })[0];
  if (u.taunt > 0 && scare) return scare;               /* taunt-baited */
  gardeners.sort(function (a, b) {
    var da = manhattan(u, a) + (a.hp <= 8 ? -2 : 0);    /* finish the wounded */
    var db = manhattan(u, b) + (b.hp <= 8 ? -2 : 0);
    return da - db;
  });
  return gardeners[0];
}
function aiMoveToward(u, gx, gy, wantRange) {
  /* step along the cheapest path until inside wantRange of the goal */
  var path = pathToward(u, gx, gy);
  if (!path) return;
  var budget = u.move;
  for (var i = 0; i < path.length; i++) {
    var t = path[i];
    if (unitAt(t.x, t.y)) break;
    var dNow = Math.abs(u.x - gx) + Math.abs(u.y - gy);
    if (wantRange && dNow >= wantRange[0] && dNow <= wantRange[1]) break;
    var cost = terrainAt(t.x, t.y) === '~' ? 2 : 1;
    if (cost > budget) break;
    budget -= cost; u.x = t.x; u.y = t.y;
  }
}
function enemyAct(u) {
  if (!u.alive || S.over) return;
  var pile = seedPile();
  if (u.type === 'thief' && !u.carrying && pile) {
    if (u.x === pile.x && u.y === pile.y) {
      u.carrying = true; S.terrain[pile.y][pile.x] = '.';
      log('🌰 Seed Thief grabbed the seed pile! It flees east — intercept it!');
      addFx(u.x, u.y, '🌰 GOT IT!', 'info'); blip(740, 0.15, 'square');
    } else {
      aiMoveToward(u, pile.x, pile.y, null);
      if (u.x === pile.x && u.y === pile.y) {
        u.carrying = true; S.terrain[pile.y][pile.x] = '.';
        log('🌰 Seed Thief grabbed the seed pile! It flees east — intercept it!');
        addFx(u.x, u.y, '🌰 GOT IT!', 'info');
      }
      return;
    }
  }
  if (u.type === 'thief' && u.carrying) {
    if (u.x >= W - 1) {
      u.alive = false; u.escaped = true; S.seedsStolen++;
      S.gardenHp = Math.max(0, S.gardenHp - 6);
      log('💨 The Seed Thief escaped east with the seeds! Garden HP −6.');
      checkEnd(); return;
    }
    aiMoveToward(u, W - 1, u.y, null);
    if (u.x >= W - 1) log('⚠️ Seed Thief is at the east edge — one more turn and it is gone!');
    return;
  }
  var target = aiTarget(u);
  if (!target) return;
  if (!canAttack(u, target)) aiMoveToward(u, target.x, target.y, u.range);
  if (canAttack(u, target)) doAttack(u, target);
  else if (pile && manhattan(u, pile) <= 1) {
    S.gardenHp = Math.max(0, S.gardenHp - 2);
    addFx(pile.x, pile.y, '🌱-2', 'dmg');
    log('🐦 ' + u.name + ' pecks the garden beds! Garden HP −2.');
    checkEnd();
  }
}

/* ---------------- turn flow ---------------- */
function beginRound() {
  S.round++;
  if (S.round > 1) {
    S.sunX = (S.sunX + 1) % (W - 1);           /* sunbeam sweeps east, wraps */
    log('☀️ Round ' + S.round + ' — sunbeam slides east to columns ' + (S.sunX + 1) + '–' + (S.sunX + 2) + '.');
  }
  if (S.round > 40) {                            /* dusk pressure: no stalemates */
    S.gardenHp = Math.max(0, S.gardenHp - 1);
    log('🌆 Dusk creeps in. Garden HP −1.');
  }
  S.units.forEach(function (u) {
    if (!u.alive) return;
    if (u.cd > 0) u.cd--;
    if (u.beeCd > 0) u.beeCd--;
    if (u.taunt > 0) u.taunt--;
    u.moved = false;
    if (u.side === 'garden' && inSun(u.x)) healUnit(u, 2);   /* sunbeam mends */
  });
  /* beehives sting pigeons loitering beside them */
  for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
    if (S.terrain[y][x] !== 'H') continue;
    S.units.slice().forEach(function (u) {
      if (u.alive && u.side === 'pigeon' && Math.abs(u.x - x) + Math.abs(u.y - y) <= 1) {
        log('🐝 The beehive stings ' + u.name + ' for 2.');
        hurt(u, 2, null);
      }
    });
  }
  S.queue = S.units.filter(function (u) { return u.alive; }).sort(function (a, b) {
    if (b.speed !== a.speed) return b.speed - a.speed;
    return (a.side === 'garden' ? 0 : 1) - (b.side === 'garden' ? 0 : 1);
  });
  checkEnd();
}
function checkEnd() {
  if (S.over) return;
  if (S.gardenHp <= 0 || alive('garden').length === 0) {
    S.over = true; S.won = false;
    log('🥀 The garden has fallen to the flock…');
    return;
  }
  if (alive('pigeon').length === 0) {
    if (S.level >= LEVELS.length - 1) {
      S.over = true; S.won = true;
      S.score += S.gardenHp * 10;
      log('🏆 Every rooftop reclaimed! The King Pigeon abdicates.');
    } else {
      S.score += 250 + S.gardenHp * 5;
      S.banner = '🌻 ROOFTOP RECLAIMED!'; S.bannerSub = 'The flock retreats east… next rooftop awaits';
      log('🌻 Rooftop reclaimed! +250 and the gardeners patch up.');
      var carry = LEVELS[S.level].gardeners.map(function (g) {
        return S.units.filter(function (u) { return u.type === g[0]; })[0] || null;
      });
      startLevel(S.level + 1, carry);
    }
  }
}
var pumpTimer = null;
function pump() {
  if (S.over || S.paused) { render(); return; }
  while (true) {
    if (S.over) break;
    if (!S.queue.length) { beginRound(); if (S.over) break; continue; }
    var u = S.queue[0];
    if (!u.alive) { S.queue.shift(); continue; }
    S.current = u;
    if (u.side === 'pigeon') {
      if (!FAST) {
        render();
        clearTimeout(pumpTimer);
        pumpTimer = setTimeout(function () {
          S.queue.shift(); enemyAct(u); S.fx = S.fx.slice(-6); pump();
        }, 480);
        return;
      }
      S.queue.shift(); enemyAct(u); continue;
    }
    /* gardener turn */
    if (TEST === 'bot') { S.queue.shift(); botAct(u); continue; }
    if (TEST === 'lose') { S.queue.shift(); log('😴 ' + u.name + ' waits…'); continue; }
    S.mode = 'move'; S.cursor = { x:u.x, y:u.y };
    render();
    return;
  }
  render();
}
function endTurn() {
  if (S.current && S.queue[0] === S.current) S.queue.shift();
  S.current = null; S.mode = 'move'; S.forecastPin = null;
  checkEnd(); pump();
}

/* ---------------- greedy playtest bot ----------------
   Scores every reachable tile x every attack: lethal first, then damage,
   sunbeam tiles, thief interception, healing, taunting, bee summoning. */
function botAct(u) {
  if (!u.alive || S.over) return;
  if (u.type === 'beekeeper') {
    var hurtAlly = alive('garden').filter(function (g) { return g.hp <= g.maxHp - 9; })
      .sort(function (a, b) { return a.hp - b.hp; })[0];
    if (hurtAlly && u.cd === 0 && manhattan(u, hurtAlly) <= 3) { useAbility(u, hurtAlly); return; }
    if (u.beeCd === 0 && summonBee(u)) { /* bee summoned, still act below */ }
  }
  if (u.type === 'scarecrow' && u.cd === 0) {
    var near = alive('pigeon').filter(function (e) { return manhattan(u, e) <= 3; }).length;
    if (near >= 2) { useAbility(u); return; }
  }
  if (u.type === 'maya' && u.cd === 0) {
    var inSoak = alive('pigeon').filter(function (e) { return manhattan(u, e) <= 2; });
    if (inSoak.length >= 2) { useAbility(u); return; }
  }
  var reach = reachable(u).dist;
  var best = null;
  Object.keys(reach).forEach(function (k) {
    var p = k.split(','), tx = +p[0], ty = +p[1];
    var ox = u.x, oy = u.y; u.x = tx; u.y = ty;
    alive('pigeon').forEach(function (e) {
      if (!canAttack(u, e)) return;
      var modes = ['normal'];
      if (u.type === 'catapult' && u.cd === 0 && inSun(tx)) modes.push('mega');
      if (u.type === 'bee' && u.cd === 0) modes.push('sting');
      modes.forEach(function (mode) {
        var f = mode === 'sting'
          ? { dmg: 7 + (inSun(tx) ? 3 : 0), splash: 0 }
          : forecast(u, e, mode);
        var splashValue = 0;
        if (f.splash) alive('pigeon').forEach(function (o) {
          if (o !== e && manhattan(o, e) <= 1) splashValue += Math.min(f.splash, o.hp);
        });
        var score = Math.min(f.dmg, e.hp) * 10 + splashValue * 8
          + (f.dmg >= e.hp ? 120 : 0)
          + (e.type === 'thief' ? 90 : 0) + (e.carrying ? 160 : 0)
          + (e.boss ? 25 : 0)
          + (inSun(tx) ? 18 : 0)
          - reach[k] * 1.5;
        if (!best || score > best.score) best = { score:score, x:tx, y:ty, target:e, mode:mode };
      });
    });
    /* no attack from here: value closing distance + sunbeam + thief chase */
    var foes = alive('pigeon');
    if (foes.length) {
      var nearest = Math.min.apply(null, foes.map(function (e) {
        return manhattan(u, e) - (e.type === 'thief' ? 2 : 0);
      }));
      var idleScore = -nearest * 6 + (inSun(tx) ? 14 : 0) - reach[k];
      if (!best || idleScore > best.score) best = { score:idleScore, x:tx, y:ty, target:null, mode:'move' };
    }
    u.x = ox; u.y = oy;
  });
  if (!best) return;
  u.x = best.x; u.y = best.y; u.moved = true;
  if (best.target && best.target.alive) {
    if (best.mode === 'mega' || best.mode === 'sting') useAbility(u, best.target);
    else doAttack(u, best.target);
  } else if (u.type === 'beekeeper' && u.cd === 0) {
    var ally = alive('garden').filter(function (g) { return g.hp < g.maxHp && manhattan(u, g) <= 3; })
      .sort(function (a, b) { return a.hp - b.hp; })[0];
    if (ally) useAbility(u, ally);
  } else if (u.type === 'scarecrow' && u.cd === 0 &&
             alive('pigeon').some(function (e) { return manhattan(u, e) <= 3; })) {
    useAbility(u);
  } else if (u.type === 'maya' && u.cd === 0 &&
             alive('pigeon').some(function (e) { return manhattan(u, e) <= 2; })) {
    useAbility(u);
  }
  checkEnd();
}

/* ---------------- WebAudio blips ---------------- */
var audioCtx = null;
function blip(freq, dur, type) {
  if (S.muted || FAST) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    var o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type || 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.12, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
    o.connect(g); g.connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + dur);
  } catch (e) { /* audio is a garnish, never a blocker */ }
}

/* ---------------- rendering ---------------- */
var $ = function (id) { return document.getElementById(id); };
var TERRAIN_FACE = { P:'🪴', '~':'💧', H:'🐝', S:'🌰' };
var TERRAIN_NAME = { P:'pot cover', '~':'puddle', H:'beehive', S:'seed pile' };
function highlights() {
  var move = {}, atk = {}, abil = {};
  var u = S.current;
  if (!u || u.side !== 'garden' || S.over || TEST) return { move:move, atk:atk, abil:abil };
  if (S.mode === 'move') {
    if (!u.moved) {
      var d = reachable(u).dist;
      Object.keys(d).forEach(function (k) { if (d[k] > 0) move[k] = true; });
    }
    attackTargets(u).forEach(function (t) { atk[key(t.x, t.y)] = t; });
  } else if (S.mode === 'ability') {
    if (u.type === 'catapult' || u.type === 'bee') {
      alive('pigeon').forEach(function (t) {
        var dd = manhattan(u, t);
        var r = u.type === 'bee' ? [1, 1] : u.range;
        if (dd >= r[0] && dd <= r[1]) abil[key(t.x, t.y)] = t;
      });
    } else if (u.type === 'beekeeper') {
      alive('garden').forEach(function (t) {
        if (manhattan(u, t) <= 3) abil[key(t.x, t.y)] = t;
      });
    }
  }
  return { move:move, atk:atk, abil:abil };
}
function render() {
  /* header stats */
  $('stats').innerHTML =
    '<span class="pill">🏠 ' + LEVELS[S.level].name.split('·')[0].trim() + ' ' + (S.level + 1) + '/3</span>' +
    '<span class="pill">🔁 Round ' + Math.max(1, S.round) + '</span>' +
    '<span class="pill garden">🌱 Garden HP ' + S.gardenHp + '/' + S.gardenMax + '</span>' +
    '<span class="pill">⭐ Score ' + S.score + '</span>';
  /* initiative bar: current first, then queue, done units faded */
  var order = S.queue.slice();
  var done = S.units.filter(function (u) { return u.alive && order.indexOf(u) < 0; });
  var chips = '<span class="lbl">TURN ORDER ▸</span>';
  order.concat(done).forEach(function (u, i) {
    var cls = 'init-chip' + (u.side === 'pigeon' ? ' enemy' : '') +
      (i === 0 && !S.over ? ' now' : '') + (i >= order.length ? ' done' : '');
    chips += '<div class="' + cls + '" title="' + u.name + ' HP ' + u.hp + '/' + u.maxHp + '">' +
      u.face + (u.boss ? '👑' : '') +
      '<span class="hpmini"><i style="width:' + Math.round(100 * u.hp / u.maxHp) + '%"></i></span></div>';
  });
  $('initiative').innerHTML = chips;
  /* sunbeam label tracks the golden columns */
  var sunLabel = $('sun-label');
  sunLabel.textContent = '☀️ SUNBEAM +3 →';
  sunLabel.style.left = (10 + S.sunX * 79) + 'px';
  /* board */
  var hl = highlights();
  var html = '';
  for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
    var t = S.terrain[y][x];
    var cls = 'tile' + ((x + y) % 2 ? ' alt' : '') + (t === 'r' ? ' roof' : '') + (inSun(x) ? ' sun' : '');
    if (hl.move[key(x, y)]) cls += ' move-ok';
    if (hl.atk[key(x, y)]) cls += ' atk-ok';
    if (hl.abil[key(x, y)]) cls += ' ability-ok';
    if (!TEST && S.cursor.x === x && S.cursor.y === y && S.current && S.current.side === 'garden') cls += ' cursor';
    html += '<div class="' + cls + '" data-x="' + x + '" data-y="' + y + '">';
    if (TERRAIN_FACE[t]) {
      html += '<span class="terrain' + (t === 'S' || t === 'H' ? ' big' : '') + '">' + TERRAIN_FACE[t] + '</span>' +
        '<span class="terrain-label">' + TERRAIN_NAME[t] + '</span>';
    }
    var u = unitAt(x, y);
    if (u) {
      var badges = (u.boss ? '👑' : '') + (u.carrying ? '🌰' : '') + (u.taunt > 0 ? '💢' : '') +
        (u.side === 'garden' && inSun(x) ? '☀️' : '');
      html += '<div class="unit ' + (u.side === 'pigeon' ? 'enemy' : '') + (u.boss ? ' boss' : '') +
        (S.current === u && !S.over ? ' active' : '') + '">' +
        '<span class="badges">' + badges + '</span>' +
        '<span class="face">' + u.face + '</span>' +
        '<span class="tag">' + u.name.split(' ')[0] + '</span></div>' +
        '<div class="hpbar' + (u.side === 'pigeon' ? ' enemy' : '') + '"><i style="width:' +
        Math.round(100 * u.hp / u.maxHp) + '%"></i><span>' + u.hp + '/' + u.maxHp + '</span></div>';
    }
    html += '</div>';
  }
  $('board').innerHTML = html;
  /* floating fx */
  S.fx.forEach(function (f) {
    var el = document.createElement('div');
    el.className = 'fx ' + f.cls; el.textContent = f.text;
    el.style.left = (10 + f.x * 79) + 'px'; el.style.top = (34 + f.y * 79) + 'px';
    el.style.width = '76px';
    $('board-wrap').appendChild(el);
    if (!FAST) setTimeout(function () { el.remove(); }, 1200);
  });
  if (!FAST) S.fx = [];
  renderPanel(hl);
  /* banner + overlay */
  var banner = $('banner');
  if (S.banner) {
    banner.innerHTML = S.banner + (S.bannerSub ? '<small>' + S.bannerSub + '</small>' : '');
    banner.classList.remove('hidden');
    if (!FAST) setTimeout(function () { S.banner = ''; banner.classList.add('hidden'); }, 2100);
  } else banner.classList.add('hidden');
  var ov = $('overlay');
  if (S.over) {
    ov.innerHTML = S.won
      ? '<h1>🏆🌻 VICTORY!</h1><p>All three rooftops reclaimed. Final score <b>' + S.score +
        '</b> · ' + S.kills + ' pigeons beaten · ' + S.sunKills + ' sunbeam kills · Garden HP ' +
        S.gardenHp + ' left. The King Pigeon abdicates at dawn.</p>' +
        '<button onclick="location.reload()">Play again</button>'
      : '<h1>🥀 The Garden Falls</h1><p>The flock wins this dawn. Score <b>' + S.score +
        '</b> · reached ' + LEVELS[S.level].name + ', round ' + S.round +
        '. Tip: end turns inside the sunbeam — it moves east every round, so plan one round ahead.</p>' +
        '<button onclick="location.reload()">Try again</button>';
    ov.classList.remove('hidden');
  } else if (S.paused) {
    ov.innerHTML = '<h1>⏸️ Paused</h1><p>Press P to resume. The sunbeam waits for no pigeon… except now.</p>';
    ov.classList.remove('hidden');
  } else ov.classList.add('hidden');
}
function renderPanel(hl) {
  var u = S.current;
  var card = $('unit-card'), fc = $('forecast');
  if (S.over) {
    card.innerHTML = '<h2>' + (S.won ? '🏆 Garden saved!' : '🥀 Garden lost') + '</h2>' +
      '<div class="sub">Score ' + S.score + ' · seed ' + SEED + ' · share this run with ?seed=' + SEED + '</div>';
  } else if (u) {
    var t = TYPES[u.type];
    card.innerHTML = '<h2>' + u.face + ' ' + u.name + (u.boss ? ' 👑' : '') + '</h2>' +
      '<div class="sub">HP ' + u.hp + '/' + u.maxHp + ' · move ' + u.move + ' · range ' +
      u.range[0] + (u.range[1] > u.range[0] ? '–' + u.range[1] : '') + ' · dmg ' + u.dmg +
      (inSun(u.x) ? ' · <b>☀️ IN SUNBEAM</b>' : ' · 🌑 in shadow') + '<br>' + t.blurb +
      (u.side === 'garden' && t.ability
        ? '<br>Ability: <b>' + t.ability + '</b>' + (u.cd > 0 ? ' (ready in ' + u.cd + ')' :
          u.type === 'catapult' && !inSun(u.x) ? ' (needs a sunbeam tile!)' : ' — READY (A)')
        : '') + '</div>';
  }
  /* forecast: pinned (shot), hovered enemy, or cursor enemy */
  var target = S.forecastPin;
  if (!target && u && u.side === 'garden') {
    var hx = S.hover ? S.hover.x : S.cursor.x, hy = S.hover ? S.hover.y : S.cursor.y;
    var cand = unitAt(hx, hy);
    if (cand && cand.side === 'pigeon' && canAttack(u, cand)) target = cand;
  }
  if (target && u && target.alive) {
    var mode = S.mode === 'ability' && u.type === 'catapult' ? 'mega' : 'normal';
    var f = forecast(u, target, mode);
    fc.innerHTML = '<h3>Damage forecast</h3><div class="big">' + u.face + ' → ' + target.face +
      ' ' + f.dmg + ' dmg ' + (f.lethal ? '<span class="lethal">LETHAL!</span>' : '') + '</div>' +
      '<div class="math">' + f.lines.join(' · ') +
      (f.splash ? '<br>🍅 splash ' + f.splash + ' to pigeons beside the target' : '') +
      '<br>' + target.name + ' HP ' + target.hp + ' → ' + Math.max(0, target.hp - f.dmg) + '</div>';
  } else {
    fc.innerHTML = '<h3>Damage forecast</h3><div class="math">Hover a <span class="k-red">red pigeon</span> ' +
      'to preview exact damage — sunbeam, shadow and flowerpot cover included. ' +
      'Blue tiles move, red pigeons attack. End the turn in sunlight when you can: ' +
      'it heals +2 and your next hit lands +3 harder.</div>';
  }
  /* buttons */
  var mine = u && u.side === 'garden' && !S.over && !TEST;
  $('btn-ability').disabled = !mine || !abilityReady(u);
  $('btn-ability').textContent = mine && TYPES[u.type].ability
    ? TYPES[u.type].ability + ' (A)' + (u.cd > 0 ? ' · ' + u.cd : '') : 'Ability (A)';
  $('btn-ability').className = S.mode === 'ability' ? 'armed' : '';
  $('btn-bee').disabled = !mine || u.type !== 'beekeeper' || u.beeCd > 0;
  $('btn-wait').disabled = !mine;
  $('btn-mute').textContent = S.muted ? 'Unmute (M)' : 'Mute (M)';
  $('log').innerHTML = S.log.slice(-6).map(function (m) { return '<div>' + m + '</div>'; }).join('');
}

/* ---------------- input ---------------- */
function playerAct(x, y) {
  var u = S.current;
  if (!u || u.side !== 'garden' || S.over || S.paused || TEST) return;
  var clicked = unitAt(x, y);
  if (S.mode === 'ability') {
    if (u.type === 'catapult' || u.type === 'bee') {
      if (clicked && clicked.side === 'pigeon') {
        var d = manhattan(u, clicked), r = u.type === 'bee' ? [1, 1] : u.range;
        if (d >= r[0] && d <= r[1]) { useAbility(u, clicked); endTurn(); return; }
      }
    } else if (u.type === 'beekeeper') {
      if (clicked && clicked.side === 'garden' && manhattan(u, clicked) <= 3) {
        useAbility(u, clicked); endTurn(); return;
      }
    }
    S.mode = 'move'; render(); return;
  }
  if (clicked && clicked.side === 'pigeon' && canAttack(u, clicked)) {
    doAttack(u, clicked); endTurn(); return;
  }
  if (!u.moved && !clicked && !blocked(x, y)) {
    var reach = reachable(u).dist;
    if (reach[key(x, y)] > 0) {
      u.x = x; u.y = y; u.moved = true;
      blip(440, 0.07, 'sine');
      log(u.face + ' ' + u.name + ' moves' + (inSun(x) ? ' into the ☀️ sunbeam!' : '.'));
      if (attackTargets(u).length === 0 && !abilityReady(u)) { endTurn(); return; }
      render(); return;
    }
  }
  render();
}
function pressAbility() {
  var u = S.current;
  if (!u || u.side !== 'garden' || S.over || TEST) return;
  if (!abilityReady(u)) {
    log(u.type === 'catapult' && !inSun(u.x)
      ? '☀️ Mega Tomato needs a sunbeam tile — move into the light first!'
      : '⏳ ' + TYPES[u.type].ability + ' is recharging (' + u.cd + ' rounds).');
    render(); return;
  }
  if (u.type === 'maya' || u.type === 'scarecrow') { useAbility(u); endTurn(); return; }
  S.mode = S.mode === 'ability' ? 'move' : 'ability';
  log(S.mode === 'ability'
    ? '🎯 Choose a target for ' + TYPES[u.type].ability + ' (purple).'
    : 'Ability cancelled.');
  render();
}
document.addEventListener('DOMContentLoaded', function () {
  $('board').addEventListener('click', function (ev) {
    var tile = ev.target.closest('.tile');
    if (tile) { S.cursor = { x:+tile.dataset.x, y:+tile.dataset.y }; playerAct(+tile.dataset.x, +tile.dataset.y); }
  });
  $('board').addEventListener('mousemove', function (ev) {
    var tile = ev.target.closest('.tile');
    if (tile) {
      var nx = +tile.dataset.x, ny = +tile.dataset.y;
      if (!S.hover || S.hover.x !== nx || S.hover.y !== ny) { S.hover = { x:nx, y:ny }; renderPanel(highlights()); }
    }
  });
  $('btn-ability').addEventListener('click', pressAbility);
  $('btn-bee').addEventListener('click', function () {
    var u = S.current;
    if (u && u.side === 'garden' && summonBee(u)) render();
  });
  $('btn-wait').addEventListener('click', function () {
    if (S.current && S.current.side === 'garden') { log('⏸️ ' + S.current.name + ' waits.'); endTurn(); }
  });
  $('btn-pause').addEventListener('click', togglePause);
  $('btn-mute').addEventListener('click', function () { S.muted = !S.muted; render(); });
  $('btn-restart').addEventListener('click', function () { location.reload(); });
  document.addEventListener('keydown', function (ev) {
    var k = ev.key.toLowerCase();
    if (k === 'p') { togglePause(); return; }
    if (k === 'm') { S.muted = !S.muted; render(); return; }
    if (S.paused || S.over || TEST) return;
    var dx = 0, dy = 0;
    /* arrows + W/S/D/Q move the cursor (A is reserved for Ability) */
    if (k === 'arrowleft' || k === 'q') dx = -1;
    else if (k === 'arrowright' || k === 'd') dx = 1;
    else if (k === 'arrowup' || k === 'w') dy = -1;
    else if (k === 'arrowdown' || k === 's') dy = 1;
    if (dx || dy) {
      S.cursor.x = clamp(S.cursor.x + dx, 0, W - 1);
      S.cursor.y = clamp(S.cursor.y + dy, 0, H - 1);
      ev.preventDefault(); render(); return;
    }
    if (k === 'enter') { playerAct(S.cursor.x, S.cursor.y); }
    else if (k === 'a') pressAbility();
    else if (k === 'b') { var u = S.current; if (u && u.side === 'garden' && summonBee(u)) render(); }
    else if (k === ' ') {
      ev.preventDefault();
      if (S.current && S.current.side === 'garden') { log('⏸️ ' + S.current.name + ' waits.'); endTurn(); }
    }
  });
  boot();
});
function togglePause() {
  if (S.over) return;
  S.paused = !S.paused;
  if (!S.paused) pump(); else { clearTimeout(pumpTimer); render(); }
}

/* ---------------- screenshot states (?shot=1..4) ---------------- */
function place(type, x, y, hp) {
  var u = S.units.filter(function (g) { return g.type === type && g.alive; })[0];
  if (!u) { u = makeUnit(type, x, y); S.units.push(u); }
  u.x = x; u.y = y; if (hp) u.hp = hp;
  return u;
}
function setupShot(n) {
  S.banner = ''; S.fx = [];
  if (n === 1) {           /* sunbeam shot: Maya in the light, forecast pinned */
    startLevel(0, null); S.sunX = 3; S.round = 3;
    var maya = place('maya', 4, 3), pecker = place('pecker', 6, 3, 9);
    place('scarecrow', 3, 2); place('catapult', 3, 5); place('beekeeper', 2, 4);
    place('spitter', 8, 1); place('thief', 8, 5);
    S.current = maya; S.queue = [maya].concat(S.units.filter(function (u) { return u.alive && u !== maya; }));
    S.forecastPin = pecker;
    S.banner = '☀️ SUNBEAM SHOT!'; S.bannerSub = 'Maya in the light: +3 damage — position against the sun IS the tactics';
    log('☀️ Maya stands in the sunbeam: her spray will land +3 harder.');
  } else if (n === 2) {    /* seed heist splash */
    startLevel(1, null); S.sunX = 5; S.round = 4;
    var cat = place('catapult', 6, 3), thief = place('thief', 8, 3, 7);
    thief.carrying = true;
    place('pecker', 8, 2, 10); place('pecker', 8, 4, 12);
    place('maya', 4, 2); place('scarecrow', 5, 4); place('beekeeper', 4, 5);
    var bee = makeUnit('bee', 7, 2); S.units.push(bee);
    S.current = cat; S.queue = [cat].concat(S.units.filter(function (u) { return u.alive && u !== cat; }));
    S.forecastPin = thief; S.mode = 'ability';
    addFx(8, 3, '🍅💦 SPLASH!', 'big'); addFx(8, 2, '-6', 'dmg'); addFx(8, 4, '-6', 'dmg');
    S.banner = '🌰 SEED HEIST!'; S.bannerSub = 'Mega Tomato from the sunbeam — splash stops the thief AND his escort';
    log('🌰 The thief has the seeds! Catapult in sunlight: Mega Tomato ready.');
  } else if (n === 3) {    /* king pigeon boss */
    startLevel(2, null); S.sunX = 2; S.round = 2;
    var king = place('king', 8, 3, 41);
    place('tank', 7, 1, 30); place('spitter', 9, 3);
    var scare = place('scarecrow', 3, 3);
    place('maya', 2, 2); place('catapult', 2, 5); place('beekeeper', 3, 5);
    var bee2 = makeUnit('bee', 4, 4); S.units.push(bee2);
    S.current = scare; S.queue = [scare].concat(S.units.filter(function (u) { return u.alive && u !== scare; }));
    S.banner = '👑 THE KING PIGEON'; S.bannerSub = '58 HP boss — at half health he summons the flock. Taunt him, burn him in sunlight';
    log('👑 King Pigeon struts onto the final rooftop. Scarecrow, taunt him!');
  } else if (n === 4) {    /* final blow */
    startLevel(2, null); S.sunX = 6; S.round = 9; S.score = 1450;
    var maya4 = place('maya', 7, 3, 18), king4 = place('king', 8, 3, 6);
    king4.phase2 = true;
    place('scarecrow', 6, 4, 12); place('catapult', 5, 5); place('beekeeper', 6, 2);
    var bee4 = makeUnit('bee', 8, 2); S.units.push(bee4);
    S.current = maya4; S.queue = [maya4].concat(S.units.filter(function (u) { return u.alive && u !== maya4; }));
    S.forecastPin = king4;
    addFx(8, 3, '-9 LETHAL!', 'big'); addFx(7, 3, '☀️+3', 'heal');
    S.banner = '💥 FINAL BLOW!'; S.bannerSub = 'Sunbeam spray: 6 + 3 = 9 — the King falls, the garden blooms';
    log('💥 Maya in the sunbeam lines up the final spray on the King!');
  }
  render();
}

/* ---------------- boot + playtest harness ---------------- */
window.__errors = [];
window.addEventListener('error', function (e) { window.__errors.push(String(e.message || e)); });
function boot() {
  newGame();
  if (SHOT >= 1 && SHOT <= 4) { setupShot(SHOT); return; }
  if (TEST === 'bot' || TEST === 'lose') {
    var guard = 0;
    while (!S.over && guard++ < 400) pump();
    render();
    var result = { test:TEST, seed:SEED, won:S.won, over:S.over, level:S.level + 1,
      rounds:S.round, score:S.score, kills:S.kills, sunKills:S.sunKills,
      gardenHp:S.gardenHp, seedsStolen:S.seedsStolen,
      gardenersAlive:alive('garden').length, pigeonsAlive:alive('pigeon').length,
      errors:window.__errors };
    var el = $('test-result');
    el.textContent = 'TEST-RESULT ' + JSON.stringify(result);
    el.classList.remove('hidden');
    document.title = 'TEST ' + TEST + ' won=' + S.won + ' level=' + result.level;
    return;
  }
  render();
  pump();
}
