"use strict";
/* Rooftop Garden Tactics — sunbeams are your artillery.
   Turn-based tactics: gardeners vs the pigeon flock. The sunbeam
   column sweeps the roof one tile per round; stand in it for +3
   damage and healing, while pigeons pecking from shadow hit softer.
   Static files, no network. ?seed=<n> shares a run, ?shot=1..4
   renders deterministic screenshot states, ?test=bot|lose playtests. */
const W = 10, H = 7;
const params = new URLSearchParams(location.search);
const SHOT = params.get("shot");
const TEST = params.get("test");
let seed = parseInt(params.get("seed") || "20261214", 10) || 20261214;
function rng() { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
const $ = (s) => document.querySelector(s);
const key = (x, y) => x + "," + y;
const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const inB = (x, y) => x >= 0 && y >= 0 && x < W && y < H;

/* ---------- audio: tiny WebAudio blips, no assets ---------- */
let audio = null, muted = false;
function blip(f, d, type) {
  if (muted || SHOT || TEST) return;
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = type || "sine"; o.frequency.value = f;
    g.gain.setValueAtTime(0.12, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + (d || 0.12));
    o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + (d || 0.12));
  } catch (e) { /* audio is decoration */ }
}
const sfx = { move: () => blip(520, .08), hit: () => blip(180, .16, "square"), heal: () => blip(880, .18), sun: () => blip(1175, .2, "triangle"), die: () => blip(90, .3, "sawtooth"), win: () => { blip(659, .15); setTimeout(() => blip(880, .25), 130); } };

/* ---------- unit kinds ---------- */
const KINDS = {
  sprayer:  { side: "player", face: "🧑‍🌾", name: "Maya", role: "Sprayer", hp: 20, move: 4, rmin: 1, rmax: 3, dmg: 5, speed: 8, ability: "Pressure Jet: 2 dmg + push 1 tile (range 3)" },
  scarecrow:{ side: "player", face: "🌾", name: "Scarecrow", role: "Tank · Taunt", hp: 32, move: 3, rmin: 1, rmax: 1, dmg: 5, speed: 5, ability: "Taunt: pigeons within 3 must attack Scarecrow" },
  catapult: { side: "player", face: "🍅", name: "Tomato Catapult", role: "AoE artillery", hp: 16, move: 3, rmin: 2, rmax: 4, dmg: 4, speed: 6, ability: "Mega Tomato: 7 dmg splash — only from a SUNBEAM tile" },
  beekeeper:{ side: "player", face: "🐝", name: "Beekeeper", role: "Healer · Summon", hp: 18, move: 4, rmin: 1, rmax: 2, dmg: 3, speed: 7, ability: "Honey Heal: +8 HP to an ally (range 3)" },
  bee:      { side: "player", face: "🐝", name: "Guard Bee", role: "Summon", hp: 7, move: 5, rmin: 1, rmax: 1, dmg: 4, speed: 10, ability: "Sting!" },
  pigeon:   { side: "enemy", face: "🕊️", name: "Pigeon", role: "Pecker", hp: 12, move: 4, rmin: 1, rmax: 1, dmg: 4, speed: 7, ability: "Peck" },
  spitter:  { side: "enemy", face: "🕊️", name: "Seed Spitter", role: "Ranged", hp: 10, move: 3, rmin: 2, rmax: 3, dmg: 3, speed: 6, ability: "Spits seeds" },
  thief:    { side: "enemy", face: "🕊️", name: "Seed Thief", role: "Steals seeds!", hp: 11, move: 5, rmin: 1, rmax: 1, dmg: 2, speed: 9, ability: "Grabs the seed pile, then flees east" },
  fat:      { side: "enemy", face: "🦤", name: "Fat Pigeon", role: "Tank", hp: 28, move: 2, rmin: 1, rmax: 1, dmg: 6, speed: 3, ability: "Body slam" },
  king:     { side: "enemy", face: "👑", name: "KING PIGEON", role: "BOSS", hp: 44, move: 3, rmin: 1, rmax: 2, dmg: 6, speed: 6, ability: "Royal Screech; at half HP summons the flock" },
};
let uid = 0;
function makeUnit(kind, x, y) {
  const k = KINDS[kind];
  return { id: ++uid, kind, side: k.side, face: k.face, name: k.name, role: k.role,
    x, y, hp: k.hp, maxhp: k.hp, move: k.move, rmin: k.rmin, rmax: k.rmax,
    dmg: k.dmg, speed: k.speed, ability: k.ability, alive: true, escaped: false,
    carrying: false, taunted: 0, phase2: false, summoned: false };
}

/* ---------- levels: terrain P=pot(cover,blocked) W=puddle(slow)
   H=beehive(blocked) S=seed pile G=garden bed(blocked) ---------- */
const LEVELS = [
  { name: "Level 1 · First Feathers", garden: 20, sunStart: 3,
    objective: "Defeat every pigeon before they wreck the garden (Garden HP). Stand in the SUNBEAM for +3 damage!",
    map: ["..........","..P....P..","....WW....",".G..S...P.","....WW....","..P....P..",".........."],
    players: [["sprayer",1,3],["scarecrow",2,2],["catapult",0,5],["beekeeper",1,1]],
    enemies: [["pigeon",7,1],["pigeon",8,3],["pigeon",7,5],["thief",9,3]] },
  { name: "Level 2 · The Seed Heist", garden: 22, sunStart: 1,
    objective: "Seed Thieves will grab the seed pile and flee east — each theft costs Garden HP. Splash them with tomatoes!",
    map: ["..P....W..","....P.....",".W....P.H.",".G..S.....","....P..W..","..W....P..",".....P...."],
    players: [["sprayer",1,3],["scarecrow",2,4],["catapult",0,1],["beekeeper",1,5]],
    enemies: [["pigeon",7,0],["spitter",9,2],["thief",8,3],["fat",7,5],["pigeon",9,6],["thief",9,4]] },
  { name: "Level 3 · King Pigeon", garden: 26, sunStart: 5,
    objective: "THE KING has come for the whole roof. Drop him below half HP and he calls the flock — finish him in the sunbeam!",
    map: ["....P.....",".W....P...","....WW..H.",".G..S...P.","....WW....","..P....W..",".....P...."],
    players: [["sprayer",1,2],["scarecrow",2,3],["catapult",0,5],["beekeeper",1,4]],
    enemies: [["king",8,3],["fat",7,1],["spitter",9,5],["pigeon",7,5],["thief",9,0]] },
];

/* ---------- state ---------- */
let S = null;
function newCampaign() {
  S = { level: 0, score: 0, kills: 0, sunHits: 0, totalRounds: 0, over: false, won: false };
  loadLevel(0);
}
function loadLevel(i) {
  const L = LEVELS[i];
  S.level = i; S.round = 1; S.garden = L.garden; S.gardenMax = L.garden;
  S.sunStart = L.sunStart; S.terrain = L.map; S.log = [];
  S.units = [];
  for (const [k, x, y] of L.players) S.units.push(makeUnit(k, x, y));
  for (const [k, x, y] of L.enemies) S.units.push(makeUnit(k, x, y));
  S.phase = "play"; S.paused = false; S.mode = "attack"; S.hover = null;
  S.cursor = { x: 1, y: 3 }; S.floats = []; S.beeUsed = false;
  log("☀️ " + L.name + " — the sunbeam sweeps east each round.");
  startRound();
}
function sunCols(round) { const a = (S.sunStart + (round || S.round) - 1) % W; return [a, (a + 1) % W]; }
const inSun = (u) => sunCols().includes(u.x);
const terrAt = (x, y) => S.terrain[y][x];
const blocked = (x, y) => "PHG".includes(terrAt(x, y));
const unitAt = (x, y) => S.units.find(u => u.alive && !u.escaped && u.x === x && u.y === y);
const active = () => S.units.find(u => u.id === S.activeId);
function log(m) { S.log.unshift(m); S.log = S.log.slice(0, 6); }

/* ---------- movement: BFS with terrain costs ---------- */
function reachable(u) {
  const cost = { [key(u.x, u.y)]: 0 }, prev = {}, q = [[u.x, u.y]];
  while (q.length) {
    const [x, y] = q.shift(), c = cost[key(x, y)];
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nx = x + dx, ny = y + dy;
      if (!inB(nx, ny) || blocked(nx, ny)) continue;
      const occ = unitAt(nx, ny);
      if (occ && occ.id !== u.id) continue;
      const nc = c + (terrAt(nx, ny) === "W" ? 2 : 1);
      if (nc > u.move) continue;
      if (cost[key(nx, ny)] === undefined || nc < cost[key(nx, ny)]) {
        cost[key(nx, ny)] = nc; prev[key(nx, ny)] = key(x, y); q.push([nx, ny]);
      }
    }
  }
  return { cost, prev };
}
function pathTo(u, tx, ty) { // full-board BFS ignoring move cap, for AI
  const prev = { [key(u.x, u.y)]: null }, q = [[u.x, u.y]];
  while (q.length) {
    const [x, y] = q.shift();
    if (x === tx && y === ty) break;
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nx = x + dx, ny = y + dy;
      if (!inB(nx, ny) || prev[key(nx, ny)] !== undefined) continue;
      if (blocked(nx, ny) && !(nx === tx && ny === ty)) continue;
      const occ = unitAt(nx, ny);
      if (occ && occ.id !== u.id && !(nx === tx && ny === ty)) continue;
      prev[key(nx, ny)] = key(x, y); q.push([nx, ny]);
    }
  }
  if (prev[key(tx, ty)] === undefined) return null;
  const path = []; let cur = key(tx, ty);
  while (cur) { const [x, y] = cur.split(",").map(Number); path.unshift({ x, y }); cur = prev[cur]; }
  return path;
}
function moveAlong(u, path) {
  let budget = u.move;
  for (let i = 1; i < path.length; i++) {
    const step = path[i], c = terrAt(step.x, step.y) === "W" ? 2 : 1;
    if (c > budget || unitAt(step.x, step.y)) break;
    budget -= c; u.x = step.x; u.y = step.y;
    if (u.side === "enemy") checkSeed(u);
    if (u.carrying && u.x === W - 1) { escapeThief(u); break; }
  }
}
function seedTile() {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (terrAt(x, y) === "S") return { x, y };
  return null;
}
function checkSeed(u) {
  const s = seedTile();
  if (u.kind === "thief" && !u.carrying && s && u.x === s.x && u.y === s.y) {
    u.carrying = true; S.garden -= 4;
    log("💰 Seed Thief grabbed the seeds! Garden −4 HP — stop it fleeing east!");
    addFloat(u, "💰 −4🌱", "sunf"); sfx.hit();
  }
}
function escapeThief(u) {
  u.escaped = true; u.alive = false; S.garden -= 4;
  log("🕊️ The thief escaped with your seeds! Garden −4 HP.");
}

/* ---------- combat math (shared by forecast + resolution) ---------- */
function coverBonus(def) { // adjacent flowerpot = cover
  for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]])
    if (inB(def.x + dx, def.y + dy) && terrAt(def.x + dx, def.y + dy) === "P") return 2;
  return 0;
}
function forecast(att, def, baseOverride) {
  let dmg = baseOverride !== undefined ? baseOverride : att.dmg;
  const notes = [];
  if (att.side === "player" && inSun(att)) { dmg += 3; notes.push("☀️ sunbeam +3"); }
  if (att.side === "enemy" && !inSun(att)) { dmg -= 2; notes.push("🌥️ shadow pigeon −2"); }
  if (att.side === "enemy" && inSun(att)) { dmg += 1; notes.push("☀️ sun-warmed +1"); }
  const cov = coverBonus(def);
  if (cov) { dmg -= cov; notes.push("🪴 pot cover −2"); }
  dmg = Math.max(1, dmg);
  return { dmg, notes, lethal: dmg >= def.hp, crit: dmg + 2 };
}
function addFloat(u, text, cls) { S.floats.push({ x: u.x, y: u.y, text, cls: cls || "", t: Date.now() }); }
function dealDamage(att, def, baseOverride, label) {
  const f = forecast(att, def, baseOverride);
  let dmg = f.dmg;
  const crit = rng() < 0.1;
  if (crit) dmg += 2;
  def.hp -= dmg;
  if (att.side === "player" && inSun(att)) { S.sunHits++; S.score += 5; }
  addFloat(def, (crit ? "CRIT " : "") + "−" + dmg, att.side === "player" && inSun(att) ? "sunf" : "");
  log((label || att.name) + " hits " + def.name + " for " + dmg + (f.notes.length ? " (" + f.notes.join(", ") + ")" : "") + (crit ? " CRIT!" : ""));
  sfx.hit();
  if (def.hp <= 0) killUnit(att, def);
  else if (def.kind === "king" && !def.phase2 && def.hp <= def.maxhp / 2) kingPhase2(def);
  return dmg;
}
function killUnit(att, def) {
  def.hp = 0; def.alive = false; sfx.die();
  addFloat(def, "💨 KO!", "heal");
  if (def.side === "enemy") {
    S.kills++; const pts = def.kind === "king" ? 300 : def.kind === "fat" ? 60 : 40;
    S.score += pts;
    log("💨 " + def.name + " defeated! +" + pts + " pts" + (def.carrying ? " — seeds recovered! 🌱" : ""));
    if (def.carrying) { S.garden = Math.min(S.gardenMax, S.garden + 4); }
  } else log("😵 " + def.name + " is down! The pigeons cheer (coo).");
}
function kingPhase2(king) {
  king.phase2 = true; king.dmg += 2;
  log("👑 KING PIGEON is furious — PHASE 2! He summons the flock! (+2 dmg)");
  sfx.die();
  let spawned = 0;
  for (const [x, y] of [[9,1],[9,5],[8,0],[8,6]]) {
    if (spawned >= 2) break;
    if (!blocked(x, y) && !unitAt(x, y)) { const p = makeUnit("pigeon", x, y); S.units.push(p); S.queue.push(p.id); spawned++; }
  }
}
function splash(att, cx, cy, base) {
  const hit = [];
  for (const u of S.units) {
    if (!u.alive || u.escaped || u.side !== "enemy") continue;
    if (Math.abs(u.x - cx) + Math.abs(u.y - cy) <= 1) hit.push(u);
  }
  for (const u of hit) if (u.alive) dealDamage(att, u, u.x === cx && u.y === cy ? base : Math.ceil(base / 2), "🍅 Tomato splash");
  return hit.length;
}

/* ---------- turn engine ---------- */
function startRound() {
  S.queue = S.units.filter(u => u.alive && !u.escaped)
    .sort((a, b) => b.speed - a.speed || a.id - b.id).map(u => u.id);
  S.doneIds = new Set();
  log("— Round " + S.round + " · ☀️ sunbeam on columns " + sunCols().map(c => c + 1).join("–") + " —");
  nextTurn();
}
function nextTurn() {
  if (checkEnd()) return;
  while (S.queue.length) {
    const id = S.queue.shift();
    const u = S.units.find(x => x.id === id);
    if (!u || !u.alive || u.escaped) continue;
    S.activeId = id; S.hasMoved = false; S.hasActed = false; S.mode = "attack"; S.hover = null;
    if (u.side === "player" && inSun(u) && u.hp < u.maxhp) {
      u.hp = Math.min(u.maxhp, u.hp + 2); addFloat(u, "☀️ +2", "heal");
      log("☀️ " + u.name + " soaks up the sunbeam: +2 HP."); sfx.sun();
    }
    if (u.taunted > 0) u.taunted--;
    render();
    if (u.side === "enemy") {
      if (TEST || SHOT) { enemyAct(u); finishTurn(u); }
      else setTimeout(() => { if (!S.paused && S.phase === "play") { enemyAct(u); finishTurn(u); } }, 750);
    }
    return;
  }
  S.round++; S.totalRounds++;
  startRound();
}
function finishTurn(u) {
  S.doneIds.add(u.id);
  render();
  if (!checkEnd()) nextTurn();
}
function checkEnd() {
  if (S.phase !== "play") return true;
  const players = S.units.filter(u => u.side === "player" && u.alive);
  const enemies = S.units.filter(u => u.side === "enemy" && u.alive && !u.escaped);
  if (S.garden <= 0 || players.length === 0) {
    S.phase = "lost"; S.over = true; S.won = false;
    log(S.garden <= 0 ? "🥀 The garden is wrecked…" : "😵 Every gardener is down…");
    render(); return true;
  }
  if (enemies.length === 0) {
    const bonus = S.garden * 10 + Math.max(0, 120 - S.round * 10);
    S.score += bonus;
    log("🎉 Roof cleared! Garden bonus +" + bonus + " pts.");
    sfx.win();
    if (S.level >= LEVELS.length - 1) { S.phase = "won"; S.over = true; S.won = true; }
    else S.phase = "levelwon";
    render(); return true;
  }
  return false;
}

/* ---------- player actions ---------- */
function playerMove(u, x, y) {
  if (S.hasMoved || S.hasActed) return false;
  const { cost } = reachable(u);
  if (cost[key(x, y)] === undefined || (x === u.x && y === u.y)) return false;
  u.x = x; u.y = y; S.hasMoved = true; sfx.move();
  log("🚶 " + u.name + " moves" + (inSun(u) ? " into the ☀️ SUNBEAM (+3 dmg!)" : "") + ".");
  render(); return true;
}
function canAttack(u, def) {
  const d = dist(u, def);
  return def.alive && !def.escaped && def.side !== u.side && d >= u.rmin && d <= u.rmax;
}
function playerAttack(u, def) {
  if (S.hasActed || !canAttack(u, def)) return false;
  S.hasActed = true;
  if (u.kind === "catapult") { log("🍅 Tomato away!"); splash(u, def.x, def.y, u.dmg); }
  else dealDamage(u, def);
  render();
  if (!checkEnd()) { if (TEST || SHOT) finishTurn(u); else setTimeout(() => finishTurn(u), 450); }
  return true;
}
function playerAbility(u, target) {
  if (S.hasActed) return false;
  if (u.kind === "scarecrow") {
    S.hasActed = true; let n = 0;
    for (const e of S.units) if (e.side === "enemy" && e.alive && dist(u, e) <= 3) { e.taunted = 2; n++; }
    log("🌾 Scarecrow TAUNTS! " + n + " pigeon(s) must attack the straw man.");
    addFloat(u, "🌾 TAUNT!", "sunf"); sfx.sun();
  } else if (u.kind === "sprayer" && target && canAttack(u, target)) {
    S.hasActed = true;
    dealDamage(u, target, 2, "💦 Pressure Jet");
    if (target.alive) {
      const dx = Math.sign(target.x - u.x), dy = Math.sign(target.y - u.y);
      const nx = target.x + dx, ny = target.y + dy;
      if (inB(nx, ny) && !blocked(nx, ny) && !unitAt(nx, ny)) { target.x = nx; target.y = ny; log("💦 " + target.name + " is pushed back!"); }
    }
  } else if (u.kind === "catapult" && target && canAttack(u, target)) {
    if (!inSun(u)) { log("🍅 Mega Tomato needs a ☀️ SUNBEAM tile — move into the light first!"); render(); return false; }
    S.hasActed = true; log("☀️🍅 SUN-RIPENED MEGA TOMATO!");
    splash(u, target.x, target.y, 7);
  } else if (u.kind === "beekeeper" && target && target.side === "player" && target.alive && dist(u, target) <= 3) {
    S.hasActed = true;
    const amt = Math.min(8 + (inSun(u) ? 3 : 0), target.maxhp - target.hp);
    target.hp += amt; addFloat(target, "🍯 +" + amt, "heal"); sfx.heal();
    log("🍯 Beekeeper heals " + target.name + " for " + amt + " HP.");
  } else return false;
  S.mode = "attack"; render();
  if (!checkEnd()) { if (TEST || SHOT) finishTurn(u); else setTimeout(() => finishTurn(u), 450); }
  return true;
}
function summonBee(u) {
  if (S.hasActed || S.beeUsed || u.kind !== "beekeeper") return false;
  for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
    const x = u.x + dx, y = u.y + dy;
    if (inB(x, y) && !blocked(x, y) && !unitAt(x, y)) {
      const bee = makeUnit("bee", x, y); S.units.push(bee); S.queue.unshift(bee.id);
      S.beeUsed = true; S.hasActed = true;
      log("🐝 A Guard Bee joins the fight — it acts next!");
      addFloat(bee, "🐝 BZZT!", "heal"); sfx.heal();
      render();
      if (!checkEnd()) { if (TEST || SHOT) finishTurn(u); else setTimeout(() => finishTurn(u), 450); }
      return true;
    }
  }
  log("🐝 No free tile beside the Beekeeper for a bee.");
  render(); return false;
}
function playerWait(u) {
  log("⏳ " + u.name + " waits" + (inSun(u) ? " in the sunbeam ☀️" : "") + ".");
  finishTurn(u);
}

/* ---------- enemy AI ---------- */
function enemyTarget(u) {
  const players = S.units.filter(p => p.side === "player" && p.alive);
  if (!players.length) return null;
  if (u.taunted > 0) {
    const sc = players.find(p => p.kind === "scarecrow");
    if (sc) return sc;
  }
  if (u.kind === "thief" && !u.carrying) return null; // goes for seeds
  if (u.kind === "thief" && u.carrying) return null;  // flees
  // prefer weakest reachable-ish player, scarecrow draws aggro up close
  return players.sort((a, b) => (dist(u, a) + a.hp * 0.4) - (dist(u, b) + b.hp * 0.4))[0];
}
function enemyAct(u) {
  if (!u.alive || u.escaped || S.phase !== "play") return;
  let goal = null;
  if (u.kind === "thief" && u.carrying) goal = { x: W - 1, y: u.y };
  else if (u.kind === "thief" && !u.carrying) goal = seedTile();
  const target = enemyTarget(u);
  if (!goal && target) {
    // best tile: in attack range of target, prefer sunbeam (pigeons like sun too)
    let best = null, bestScore = 1e9;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (blocked(x, y)) continue;
      const occ = unitAt(x, y); if (occ && occ.id !== u.id) continue;
      const d = Math.abs(x - target.x) + Math.abs(y - target.y);
      if (d < u.rmin || d > u.rmax) continue;
      const path = pathTo(u, x, y); if (!path) continue;
      const steps = path.length - 1;
      const score = steps - (sunCols().includes(x) ? 1.5 : 0);
      if (score < bestScore) { bestScore = score; best = { x, y, path }; }
    }
    if (best) { moveAlong(u, best.path); }
    else {
      const path = pathTo(u, target.x, target.y);
      if (path) moveAlong(u, path.slice(0, -1).concat([]));
    }
  } else if (goal) {
    const path = pathTo(u, goal.x, goal.y);
    if (path) moveAlong(u, path);
    if (u.escaped) return;
  }
  if (target && target.alive && canAttack(u, target)) {
    dealDamage(u, target, undefined, u.kind === "king" ? "👑 Royal Screech" : u.name);
  } else if (u.kind === "king" && target && dist(u, target) <= 3 && rng() < 0.5) {
    // screech at the garden when it cannot reach a gardener
    S.garden -= 2; log("👑 King Pigeon screeches at the flowerbeds! Garden −2 HP.");
    addFloat(u, "📣 −2🌱", "sunf");
  }
  render();
}

/* ---------- input ---------- */
function clickTile(x, y) {
  if (S.phase !== "play" || S.paused) return;
  const u = active();
  if (!u || u.side !== "player") return;
  S.cursor = { x, y };
  const clicked = unitAt(x, y);
  if (S.mode === "ability") {
    if (clicked && playerAbility(u, clicked)) return;
    if (u.kind === "scarecrow") { playerAbility(u, null); return; }
    log("🎯 Pick a valid target for " + u.name + "'s ability (Esc to cancel).");
    render(); return;
  }
  if (clicked && clicked.side === "enemy" && canAttack(u, clicked) && !S.hasActed) { playerAttack(u, clicked); return; }
  if (!S.hasMoved && !S.hasActed && playerMove(u, x, y)) return;
  if (clicked && clicked.side === "enemy") {
    S.hover = clicked.id;
    log("🎯 " + clicked.name + " is out of " + u.name + "'s range (" + u.rmin + "–" + u.rmax + ") — move closer, ideally into ☀️.");
  }
  render();
}
document.addEventListener("keydown", (e) => {
  if (!S) return;
  const k = e.key.toLowerCase();
  if (k === "m") { muted = !muted; render(); return; }
  if (k === "p") { S.paused = !S.paused; render(); return; }
  if (S.phase !== "play" || S.paused) return;
  const u = active(); if (!u || u.side !== "player") return;
  const moves = { arrowup: [0,-1], w: [0,-1], arrowdown: [0,1], s: [0,1], arrowleft: [-1,0], a: null, arrowright: [1,0], d: [1,0] };
  if (k === "a") { toggleAbility(); return; }
  if (moves[k]) { S.cursor.x = Math.max(0, Math.min(W - 1, S.cursor.x + moves[k][0])); S.cursor.y = Math.max(0, Math.min(H - 1, S.cursor.y + moves[k][1])); const c = unitAt(S.cursor.x, S.cursor.y); S.hover = c && c.side === "enemy" ? c.id : null; render(); e.preventDefault(); return; }
  if (k === "enter") clickTile(S.cursor.x, S.cursor.y);
  if (k === " ") { playerWait(u); e.preventDefault(); }
  if (k === "escape") { S.mode = "attack"; render(); }
  if (k === "b") summonBee(u);
});
function toggleAbility() {
  const u = active(); if (!u || u.side !== "player" || S.hasActed) return;
  if (u.kind === "scarecrow") { playerAbility(u, null); return; }
  S.mode = S.mode === "ability" ? "attack" : "ability";
  log(S.mode === "ability" ? "✨ " + u.ability + " — click a target." : "↩️ Back to normal attack.");
  render();
}

/* ---------- rendering ---------- */
const SHORT = { sprayer: "Maya", scarecrow: "Scarecrow", catapult: "Catapult", beekeeper: "Beekeeper", bee: "Bee", pigeon: "Pigeon", spitter: "Spitter", thief: "Seed Thief", fat: "Fat Pigeon", king: "👑 KING" };
const TERR = { P: ["🪴", "pot cover"], W: ["💧", "puddle slow"], H: ["🍯", "beehive"], S: ["🌰", "seed pile"], G: ["🌻", "garden"] };
function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;"); }
function render() {
  const u = active();
  const L = LEVELS[S.level];
  const sun = sunCols(), nextSun = sunCols(S.round + 1);
  let moveTiles = {}, atkTiles = new Set(), aoeTiles = new Set();
  if (u && u.side === "player" && S.phase === "play" && !S.hasActed) {
    if (!S.hasMoved) moveTiles = reachable(u).cost;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const d = Math.abs(x - u.x) + Math.abs(y - u.y);
      if (d >= u.rmin && d <= u.rmax) atkTiles.add(key(x, y));
    }
    if (S.hover) {
      const hov = S.units.find(x => x.id === S.hover);
      if (hov && u.kind === "catapult" && canAttack(u, hov))
        for (const [dx, dy] of [[0,0],[1,0],[-1,0],[0,1],[0,-1]])
          if (inB(hov.x + dx, hov.y + dy)) aoeTiles.add(key(hov.x + dx, hov.y + dy));
    }
  }
  let tiles = "";
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const t = terrAt(x, y), cls = ["tile", "roof"];
    if ((x + y) % 2) cls.push("alt");
    if (sun.includes(x)) cls.push("sun"); else if (nextSun.includes(x)) cls.push("sunnext");
    if (t === "W") cls.push("puddle"); if (t === "S") cls.push("seed");
    if (moveTiles[key(x, y)] !== undefined && !(x === u.x && y === u.y)) cls.push("move");
    if (aoeTiles.has(key(x, y))) cls.push("aoe");
    else if (atkTiles.has(key(x, y)) && unitAt(x, y) && unitAt(x, y).side === "enemy") cls.push("atk");
    else if (atkTiles.has(key(x, y))) cls.push("atkall");
    if (S.cursor.x === x && S.cursor.y === y) cls.push("cursor");
    const occ = unitAt(x, y);
    let inner = "";
    if (sun.includes(x) && y === 0) inner += '<span class="sunmark">☀️</span>';
    if (TERR[t] && !occ) inner += '<span class="terr">' + TERR[t][0] + '</span><span class="tlabel">' + TERR[t][1] + "</span>";
    else if (TERR[t] && occ) inner += '<span class="tlabel">' + TERR[t][1] + "</span>";
    if (occ) {
      const pct = Math.max(0, Math.round(100 * occ.hp / occ.maxhp));
      const hcls = pct <= 30 ? "low" : pct <= 60 ? "mid" : "";
      inner += '<div class="unit ' + occ.side + (u && occ.id === u.id ? " active" : "") + (S.doneIds.has(occ.id) ? " done" : "") + '">'
        + (occ.carrying ? '<span class="badge">💰</span>' : occ.taunted > 0 ? '<span class="badge">💢</span>' : "")
        + (inSun(occ) ? '<span class="sunbadge">☀️</span>' : "")
        + '<span class="face"' + (occ.kind === "king" ? ' style="font-size:23px"' : "") + ">" + occ.face + (occ.kind === "king" ? "🕊️" : "") + "</span>"
        + '<span class="uname">' + esc(SHORT[occ.kind] || occ.name) + "</span>"
        + '<div class="hpbar"><div class="hpfill ' + hcls + '" style="width:' + pct + '%"></div></div>'
        + '<span class="hpnum">' + occ.hp + "/" + occ.maxhp + "</span></div>";
    }
    tiles += '<div class="' + cls.join(" ") + '" data-x="' + x + '" data-y="' + y + '">' + inner + "</div>";
  }
  const now = Date.now();
  S.floats = S.floats.filter(f => now - f.t < 1200);
  let floats = "";
  for (const f of S.floats)
    floats += '<div class="float ' + f.cls + '" style="left:' + (10 + f.x * 65) + "px;top:" + (8 + f.y * 65) + 'px">' + esc(f.text) + "</div>";

  const order = S.units.filter(x => x.alive || x.escaped)
    .slice().sort((a, b) => b.speed - a.speed || a.id - b.id)
    .map(x => '<span class="chip ' + x.side + (u && x.id === u.id ? " active" : "") + (S.doneIds.has(x.id) ? " done" : "") + (!x.alive ? " dead" : "") + '"><span class="cf">' + x.face + "</span>" + esc(x.name) + " " + Math.max(0, x.hp) + "♥</span>").join("");

  let forecastHtml = "Hover / tap a pigeon in <b style='color:#c62828'>red range</b> to see the damage forecast. Blue tiles = move range.";
  const hov = S.hover ? S.units.find(x => x.id === S.hover) : null;
  if (u && hov && hov.alive && u.side === "player") {
    if (S.mode === "ability" && u.kind === "beekeeper" && hov.side === "player")
      forecastHtml = "🍯 <b>Honey Heal</b> → " + esc(hov.name) + ": <span class='dmg'>+" + (8 + (inSun(u) ? 3 : 0)) + " HP</span>";
    else if (canAttack(u, hov)) {
      const base = S.mode === "ability" && u.kind === "catapult" ? 7 : S.mode === "ability" && u.kind === "sprayer" ? 2 : undefined;
      const f = forecast(u, hov, base);
      forecastHtml = "🎯 <b>" + esc(u.name) + "</b> → <b>" + esc(hov.name) + "</b> (" + hov.hp + " HP): <span class='dmg'>" + f.dmg + " dmg</span>"
        + (u.kind === "catapult" ? " + splash" : "") + (f.notes.length ? "<br>" + f.notes.join(" · ") : "")
        + "<br>10% crit → " + f.crit + (f.lethal ? " &nbsp;<span class='kill'>💀 LETHAL!</span>" : "");
    } else forecastHtml = "🎯 <b>" + esc(hov.name) + "</b> " + hov.hp + "/" + hov.maxhp + " HP — out of " + esc(u.name) + "'s range (" + u.rmin + "–" + u.rmax + ").";
  }

  const activeHtml = u ? '<span class="big">' + u.face + " " + esc(u.name) + "</span> · " + esc(u.role)
    + '<div class="statrow"><span class="stat">♥ ' + Math.max(0, u.hp) + "/" + u.maxhp + '</span><span class="stat">👟 move ' + u.move + '</span><span class="stat">🎯 range ' + u.rmin + "–" + u.rmax + '</span><span class="stat">⚔️ dmg ' + u.dmg + "</span>"
    + (inSun(u) ? '<span class="stat sunstat">☀️ IN SUNBEAM ' + (u.side === "player" ? "+3 dmg, +2 HP/turn" : "+1 dmg") + "</span>" : '<span class="stat">🌥️ in shadow' + (u.side === "enemy" ? " −2 dmg" : "") + "</span>") + "</div>"
    + '<div style="margin-top:3px">✨ ' + esc(u.ability) + "</div>"
    : "—";

  const isPlayerTurn = u && u.side === "player" && S.phase === "play" && !S.paused;
  let overlay = "";
  if (S.paused) overlay = '<div class="overlay"><div class="card"><h2>⏸️ Paused</h2><p>The pigeons wait. Politely. For now.</p><button onclick="togglePause()">▶ Resume (P)</button></div></div>';
  else if (S.phase === "levelwon") overlay = '<div class="overlay"><div class="card"><h2>🎉 Roof Cleared!</h2><p>' + esc(L.name) + ' is safe. Garden HP ' + S.garden + "/" + S.gardenMax + " · " + S.kills + ' pigeons defeated.</p><div class="score">⭐ Score ' + S.score + "</div><button onclick=\"nextLevel()\">Next roof ▶ " + esc(LEVELS[S.level + 1].name) + "</button></div></div>";
  else if (S.phase === "won") overlay = '<div class="overlay"><div class="card"><h2>👑 ROOFTOP SAVED!</h2><p>The King Pigeon abdicates. The tomatoes ripen in peace, and the sunbeam — your artillery — moves on.</p><div class="score">⭐ Final score ' + S.score + "<br>🕊️ " + S.kills + " pigeons defeated · ☀️ " + S.sunHits + " sunbeam hits · 🌱 Garden " + S.garden + "/" + S.gardenMax + " HP</div><button onclick=\"restart()\">↻ Play again</button></div></div>";
  else if (S.phase === "lost") overlay = '<div class="overlay"><div class="card"><h2>🥀 The Pigeons Win…</h2><p>' + (S.garden <= 0 ? "The garden is wrecked and the seeds are gone." : "Every gardener is down for the count.") + ' The flock coos in triumph.</p><div class="score">⭐ Score ' + S.score + " · reached " + esc(L.name) + '</div><button onclick="restart()">↻ Try again — chase the sunbeam!</button></div></div>';

  $("#app").innerHTML =
    "<header><h1>🌻 Rooftop Garden Tactics</h1><span class='tagline'>☀️ sunbeams are your artillery</span>"
    + "<div class='headstats'><span>" + esc(L.name) + "</span><span>🔄 Round " + S.round + "</span><span class='garden'>🌱 Garden " + Math.max(0, S.garden) + "/" + S.gardenMax + " HP</span><span>⭐ " + S.score + "</span></div></header>"
    + "<main><div id='boardwrap'><div id='sunbanner'>☀️ SUNBEAM cols " + sun.map(c => c + 1).join("–") + ": gardeners +3 dmg &amp; heal · shadow pigeons −2 · sweeps east →</div>"
    + "<div id='board'>" + tiles + floats + "</div>"
    + "<div class='keys'>🖱️ blue = move · red = attack · WASD+Enter · A ability · B bee · Space wait · P pause · M mute" + (muted ? " (muted 🔇)" : "") + "</div></div>"
    + "<aside id='side'>"
    + "<div class='panel'><h2>🎯 Objective</h2><div id='objective'>" + esc(L.objective) + "</div></div>"
    + "<div class='panel'><h2>⏱️ Turn order (initiative)</h2><div id='turnorder'>" + order + "</div></div>"
    + "<div class='panel'><h2>" + (u && u.side === "enemy" ? "🕊️ Enemy turn" : "▶️ Your move") + "</h2><div id='activecard'>" + activeHtml + "</div></div>"
    + "<div class='panel' id='forecast'>" + forecastHtml + "</div>"
    + "<div class='btnrow'>"
    + "<button id='btn-ability' class='" + (S.mode === "ability" ? "armed" : "") + "'" + (isPlayerTurn && !S.hasActed ? "" : " disabled") + ">✨ Ability (A)</button>"
    + (u && u.kind === "beekeeper" ? "<button id='btn-bee' class='secondary'" + (isPlayerTurn && !S.hasActed && !S.beeUsed ? "" : " disabled") + ">🐝 Summon Bee (B)</button>" : "")
    + "<button id='btn-wait' class='secondary'" + (isPlayerTurn ? "" : " disabled") + ">⏳ Wait (Space)</button>"
    + "<button id='btn-pause' class='secondary'>⏸️</button><button id='btn-mute' class='secondary'>" + (muted ? "🔇" : "🔊") + "</button>"
    + "<button id='btn-restart' class='secondary'>↻ Restart</button></div>"
    + "<div class='panel'><h2>📜 Battle log</h2><div id='log'>" + S.log.slice(0, 4).map(m => "<div>" + esc(m) + "</div>").join("") + "</div></div>"
    + "<div class='panel legend'>🪴 pot = cover (−2 dmg, blocked) · 💧 puddle = slow (2 move) · 🍯 beehive blocked · 🌰 seed pile — thieves steal it (−4🌱) · 🔵 move range · 🔴 attack range · 🟠 tomato splash</div>"
    + "</aside></main>" + overlay;

  document.querySelectorAll(".tile").forEach(t => {
    const x = +t.dataset.x, y = +t.dataset.y;
    t.addEventListener("click", () => clickTile(x, y));
    t.addEventListener("mouseenter", () => {
      const occ = unitAt(x, y);
      const newHover = occ ? occ.id : null;
      if (newHover !== S.hover) { S.hover = newHover; S.cursor = { x, y }; render(); }
    });
  });
  const bind = (id, fn) => { const el = $(id); if (el) el.addEventListener("click", fn); };
  bind("#btn-ability", toggleAbility);
  bind("#btn-bee", () => summonBee(active()));
  bind("#btn-wait", () => playerWait(active()));
  bind("#btn-pause", togglePause);
  bind("#btn-mute", () => { muted = !muted; render(); });
  bind("#btn-restart", restart);
}
function togglePause() { S.paused = !S.paused; render(); if (!S.paused) { const u = active(); if (u && u.side === "enemy" && S.phase === "play") setTimeout(() => { enemyAct(u); finishTurn(u); }, 500); } }
function nextLevel() { loadLevel(S.level + 1); render(); }
function restart() { seed = parseInt(params.get("seed") || "20261214", 10) || 20261214; uid = 0; newCampaign(); render(); }
window.togglePause = togglePause; window.nextLevel = nextLevel; window.restart = restart;

/* ---------- deterministic screenshot states ---------- */
function place(kind, x, y, hp) {
  const u = S.units.find(v => v.kind === kind && v.alive);
  if (u) { u.x = x; u.y = y; if (hp) u.hp = hp; }
  return u;
}
function shotSetup(n) {
  uid = 0;
  S = { level: 0, score: 0, kills: 0, sunHits: 0, totalRounds: 0, over: false, won: false };
  if (n === 1) {
    loadLevel(0); S.round = 1; // sunbeam columns 4-5
    place("sprayer", 3, 3); place("scarecrow", 2, 2); place("catapult", 1, 5); place("beekeeper", 2, 4);
    const pig = place("pigeon", 6, 3, 9); place("thief", 8, 3);
    S.units.filter(u => u.kind === "pigeon")[1].x = 7; S.units.filter(u => u.kind === "pigeon")[1].y = 1;
    S.units.filter(u => u.kind === "pigeon")[2].x = 7; S.units.filter(u => u.kind === "pigeon")[2].y = 5;
    forceActive("sprayer"); S.hover = pig.id; S.cursor = { x: 6, y: 3 }; S.score = 40;
    S.log = ["☀️ Maya stands in the SUNBEAM: +3 damage!", "🕊️ Pigeons are coming for the seed pile 🌰", "— Round 1 · ☀️ sunbeam on columns 4–5 —"];
  } else if (n === 2) {
    S.level = 1; loadLevel(1); S.round = 3; // sunbeam columns 3-4
    place("catapult", 3, 3); place("sprayer", 2, 2); place("scarecrow", 4, 4); place("beekeeper", 2, 5);
    const thief = place("thief", 6, 3, 8); thief.carrying = true;
    place("fat", 6, 4, 21); place("spitter", 8, 2);
    S.units.filter(u => u.kind === "pigeon")[0].x = 8; S.units.filter(u => u.kind === "pigeon")[0].y = 6;
    S.units.filter(u => u.kind === "thief")[1].x = 9; S.units.filter(u => u.kind === "thief")[1].y = 5;
    S.garden = 18; S.score = 260; S.kills = 5;
    forceActive("catapult"); S.hover = thief.id; S.cursor = { x: 6, y: 3 };
    S.log = ["💰 Seed Thief grabbed the seeds! Garden −4 HP", "🍅 Tomato splash will catch the Fat Pigeon too", "☀️ Catapult is sun-ripened: Mega Tomato ready!"];
  } else if (n === 3) {
    S.level = 2; loadLevel(2); S.round = 4; // sunbeam columns 8-9
    place("scarecrow", 7, 3, 14); place("sprayer", 5, 2, 12); place("catapult", 4, 5); place("beekeeper", 5, 4, 9);
    const king = place("king", 8, 3, 19); king.phase2 = true; king.dmg = 8;
    place("fat", 7, 1, 17); place("spitter", 9, 5); place("pigeon", 9, 1); place("thief", 9, 6, 6);
    S.garden = 16; S.score = 640; S.kills = 11;
    forceActive("scarecrow"); S.hover = king.id; S.cursor = { x: 8, y: 3 };
    S.log = ["👑 KING PIGEON PHASE 2 — he summoned the flock!", "🌾 Scarecrow taunts: pigeons must peck straw", "☀️ The sunbeam is on the King — strike now!"];
  } else {
    S.level = 2; loadLevel(2); S.round = 6; // sunbeam columns 1-2
    place("sprayer", 1, 3, 15); place("scarecrow", 3, 4, 11); place("catapult", 0, 5); place("beekeeper", 2, 2, 13);
    const king = place("king", 4, 3, 7); king.phase2 = true; king.dmg = 8;
    place("fat", 6, 1, 9); place("spitter", 8, 5, 4); place("pigeon", 7, 5, 5); place("thief", 9, 6, 3);
    S.garden = 18; S.score = 1180; S.kills = 16; S.sunHits = 9;
    forceActive("sprayer"); S.hover = king.id; S.cursor = { x: 4, y: 3 };
    S.log = ["👑 The King is reeling — one sunbeam shot ends it!", "☀️ Maya is IN THE SUNBEAM: +3 damage", "🎉 Garden 18/26 HP · score 1180 — finish him!"];
  }
  S.paused = false;
  render();
}
function forceActive(kind) {
  const u = S.units.find(v => v.kind === kind);
  S.activeId = u.id; S.hasMoved = false; S.hasActed = false; S.mode = "attack";
  S.queue = S.units.filter(x => x.alive && x.id !== u.id).map(x => x.id);
  S.doneIds = new Set();
}

/* ---------- playtest bots (?test=bot greedy player, ?test=lose idle) ---------- */
function botTurn(u) {
  const enemies = S.units.filter(e => e.side === "enemy" && e.alive && !e.escaped);
  if (!enemies.length) { playerWait(u); return; }
  if (u.kind === "beekeeper") {
    const hurt = S.units.filter(p => p.side === "player" && p.alive && p.hp <= p.maxhp - 6 && dist(u, p) <= 3)[0];
    if (hurt && playerAbility(u, hurt)) return;
    if (!S.beeUsed && summonBee(u)) return;
  }
  if (u.kind === "scarecrow" && enemies.some(e => dist(u, e) <= 3) && rng() < 0.5) { playerAbility(u, null); return; }
  // move: best reachable tile = in range of an enemy, in sunbeam, not puddle
  const { cost } = reachable(u);
  let best = null, bestScore = -1e9;
  for (const k in cost) {
    const [x, y] = k.split(",").map(Number);
    const probe = { x, y };
    const inRange = enemies.some(e => { const d = dist(probe, e); return d >= u.rmin && d <= u.rmax; });
    const nearest = Math.min(...enemies.map(e => dist(probe, e)));
    let score = (inRange ? 100 : 0) - nearest * 4 + (sunCols().includes(x) ? 18 : 0) - (terrAt(x, y) === "W" ? 6 : 0);
    if (u.kind === "catapult" && enemies.some(e => dist(probe, e) < 2)) score -= 30;
    if (score > bestScore) { bestScore = score; best = { x, y }; }
  }
  if (best && (best.x !== u.x || best.y !== u.y)) playerMove(u, best.x, best.y);
  const targets = enemies.filter(e => e.alive && canAttack(u, e))
    .sort((a, b) => (a.carrying ? -100 : a.hp) - (b.carrying ? -100 : b.hp));
  if (targets.length) {
    if (u.kind === "catapult" && inSun(u)) { if (playerAbility(u, targets[0])) return; }
    if (playerAttack(u, targets[0])) return;
  }
  playerWait(u);
}
function runTest() {
  uid = 0; newCampaign();
  let guard = 0, levelsWon = 0;
  while (guard++ < 4000) {
    if (S.phase === "levelwon") { levelsWon++; nextLevel(); continue; }
    if (S.phase === "won" || S.phase === "lost") break;
    const u = active();
    if (!u) break;
    if (u.side === "player") { if (TEST === "lose") playerWait(u); else botTurn(u); }
    else { /* enemy turns already ran synchronously in nextTurn under TEST */ break; }
  }
  const result = { test: TEST, phase: S.phase, level: S.level + 1, levelsWon, round: S.round,
    score: S.score, kills: S.kills, garden: S.garden, sunHits: S.sunHits, guard };
  document.title = "TEST " + JSON.stringify(result);
  render();
  const div = document.createElement("div");
  div.id = "test-result"; div.textContent = JSON.stringify(result);
  document.body.appendChild(div);
}

/* ---------- boot ---------- */
if (SHOT) shotSetup(parseInt(SHOT, 10) || 1);
else if (TEST) runTest();
else { newCampaign(); render(); }
window.__RGT = { get state() { return S; }, clickTile, botTurn };
