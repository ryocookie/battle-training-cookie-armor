// cookie-armor v3: precomputed Dijkstra fields to objectives (hello), focus fire
// with lead, front-armor facing, scouts take side sites, heavies take centre.
const FP = 65536, FULL = 4096;
let rules, map, side, W, H, pass, fields = [], centreField = null, enemyField = null;
const unitState = new Map();
const memory = new Map();
let curTick = 0;

function dist(ax, ay, bx, by) { return Math.hypot(bx - ax, by - ay); }
function angleTo(ax, ay, bx, by) { return Math.round(Math.atan2(by - ay, bx - ax) / (2 * Math.PI) * FULL) & (FULL - 1); }
function angDiff(a, b) { let d = (b - a) & (FULL - 1); return d > FULL / 2 ? d - FULL : d; }
function clampGoal(g) {
  return [Math.max(FP, Math.min((W << 16) - FP, g[0])), Math.max(FP, Math.min((H << 16) - FP, g[1]))];
}
function passableAt(x, y) {
  const tx = Math.floor(x / FP), ty = Math.floor(y / FP);
  return tx >= 0 && ty >= 0 && tx < W && ty < H && pass[ty * W + tx] === 1;
}

// BFS distance field from a goal tile, hello-time only
function makeField(gx, gy) {
  gx = Math.max(0, Math.min(W - 1, gx)); gy = Math.max(0, Math.min(H - 1, gy));
  if (!pass[gy * W + gx]) {
    outer: for (let r = 1; r <= 8; r++)
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const x = gx + dx, y = gy + dy;
        if (x >= 0 && y >= 0 && x < W && y < H && pass[y * W + x]) { gx = x; gy = y; break outer; }
      }
  }
  const d = new Int32Array(W * H).fill(-1);
  const q = new Int32Array(W * H);
  let head = 0, tail = 0;
  const gi = gy * W + gx;
  d[gi] = 0; q[tail++] = gi;
  while (head < tail) {
    const cur = q[head++];
    const cx = cur % W, cy = (cur / W) | 0, cd = d[cur] + 1;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const i = y * W + x;
      if (!pass[i] || d[i] !== -1) continue;
      if (dx && dy && (!pass[cy * W + x] || !pass[y * W + cx])) continue;
      d[i] = cd; q[tail++] = i;
    }
  }
  return { d, gx, gy };
}

// waypoint by walking the field gradient a few steps
function fieldWaypoint(field, u) {
  let tx = Math.floor(u.x / FP), ty = Math.floor(u.y / FP);
  for (let step = 0; step < 3; step++) {
    let best = field.d[ty * W + tx] === -1 ? 1e9 : field.d[ty * W + tx], bx = tx, by = ty;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = tx + dx, y = ty + dy;
      if (x < 0 || y < 0 || x >= W || y >= H || !pass[y * W + x]) continue;
      const fd = field.d[y * W + x]; if (fd !== -1 && fd < best) { best = fd; bx = x; by = y; }
    }
    if (bx === tx && by === ty) break;
    tx = bx; ty = by;
  }
  return [tx * FP + FP / 2, ty * FP + FP / 2];
}

function steerTo(u, spec, wp, order, slow) {
  const want = angleTo(u.x, u.y, wp[0], wp[1]);
  const d = angDiff(u.heading, want);
  order.steer = Math.max(-FP, Math.min(FP, Math.round(d / Math.max(1, spec.turnRate) * FP)));
  const ad = Math.abs(d);
  order.throttle = ad > 700 ? Math.round(FP * 0.15) : ad > 350 ? Math.round(FP * 0.55) : FP;
  if (slow) order.throttle = Math.min(order.throttle, Math.round(FP * 0.35));
}

// drive to goal: use a precomputed field when given, else direct steering with obstacle fan
function drive(u, spec, goal, order, slow, field) {
  let st = unitState.get(u.id);
  if (!st) { st = { lastX: u.x, lastY: u.y, stuck: 0, backUntil: 0, backSteer: FP }; unitState.set(u.id, st); }
  if (dist(u.x, u.y, st.lastX, st.lastY) < FP * 0.02) st.stuck++; else st.stuck = 0;
  st.lastX = u.x; st.lastY = u.y;
  if (st.stuck > 25) { st.backUntil = curTick + 14; st.backSteer = (u.id & 1) ? FP : -FP; st.stuck = 0; }
  if (curTick < st.backUntil) { order.throttle = -Math.round(FP * 0.7); order.steer = st.backSteer; return; }
  if (u.blocked) { order.throttle = -FP; order.steer = FP; return; }
  const g = clampGoal(goal);
  if (field && dist(u.x, u.y, g[0], g[1]) > FP * 2.5) {
    steerTo(u, spec, fieldWaypoint(field, u), order, slow);
    return;
  }
  // direct with fan avoidance
  let want = angleTo(u.x, u.y, g[0], g[1]);
  for (const off of [0, 341, -341, 683, -683, 1024, -1024]) {
    const a = (want + off) & (FULL - 1);
    const rad = a / FULL * 2 * Math.PI;
    if (passableAt(u.x + Math.cos(rad) * FP * 1.6, u.y + Math.sin(rad) * FP * 1.6)) { want = a; break; }
  }
  const d = angDiff(u.heading, want);
  order.steer = Math.max(-FP, Math.min(FP, Math.round(d / Math.max(1, spec.turnRate) * FP)));
  const ad = Math.abs(d);
  order.throttle = ad > 700 ? Math.round(FP * 0.15) : ad > 350 ? Math.round(FP * 0.55) : FP;
  if (slow) order.throttle = Math.min(order.throttle, Math.round(FP * 0.35));
}

function faceEnemy(u, spec, target, order) {
  const d = angDiff(u.heading, angleTo(u.x, u.y, target.x, target.y));
  order.steer = Math.max(-FP, Math.min(FP, Math.round(d / Math.max(1, spec.turnRate) * FP)));
  order.throttle = 0;
}

const DRAFT = ["mbt", "mbt", "mbt"];

globalThis.controller = {
  draft(h) {
    const d = h.draft;
    if (!d) return undefined;
    const cost = DRAFT.reduce((c, k) => c + (d.costs[k] ?? 99), 0);
    return cost <= d.budget && DRAFT.every(k => d.roster.includes(k)) ? DRAFT.slice() : undefined;
  },
  hello(h) {
    rules = h.rules; map = h.map; side = h.side;
    W = map.width; H = map.height;
    pass = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) pass[i] = (rules.terrainSpeed[map.terrain[i]] ?? 0) > 0 ? 1 : 0;
    unitState.clear(); memory.clear();
    // fields to map centre and enemy spawn; objective fields built lazily on first tick
    centreField = makeField(W >> 1, H >> 1);
    fields = (h.objectives || []).map(ob => ({ ob, field: makeField(Math.floor(ob.x / FP), Math.floor(ob.y / FP)) }));
  },
  tick(o) {
    curTick = o.tick;
    for (const c of o.contacts) memory.set(c.id, { c, tick: o.tick });
    for (const [id, m] of memory) if (o.tick - m.tick > 120) memory.delete(id);
    const contacts = o.contacts;
    const remembered = [...memory.values()].filter(m => o.tick - m.tick > 0).map(m => m.c);
    const objs = o.objectives || [];
    const cx = (W << 16) >> 1, cy = (H << 16) >> 1;
    const centre = objs.find(ob => ob.x === cx && ob.y === cy) || null;
    const sideObjs = objs.filter(ob => ob !== centre);
    const fieldFor = (ob) => { const f = fields.find(f => f.ob.x === ob.x && f.ob.y === ob.y); return f ? f.field : centreField; };

    // focus target for heavies: armed first, then weakest
    let focus = null, focusScore = Infinity;
    for (const c of contacts) {
      const threat = c.kind === "mbt" ? 0 : c.kind === "missile" ? 0.05 : c.kind === "artillery" ? 0.1 : c.kind === "apc" ? 0.2 : 0.45;
      const s = c.hpFrac / FP + threat;
      if (s < focusScore) { focusScore = s; focus = c; }
    }

    const alive = o.units.filter(u => u.alive);
    const scouts = alive.filter(u => u.kind === "scout" || u.kind === "drone");
    const heavies = alive.filter(u => u.kind !== "scout" && u.kind !== "drone");

    const scoutGoal = new Map();
    {
      const unheld = sideObjs.filter(ob => !(ob.owner === side && ob.state === "held"));
      const pairs = [];
      for (const s of scouts) for (const ob of unheld) pairs.push([dist(s.x, s.y, ob.x, ob.y), s.id, ob]);
      pairs.sort((a, b) => a[0] - b[0]);
      const usedS = new Set(), usedO = new Set();
      for (const [, sid, ob] of pairs) {
        if (usedS.has(sid) || usedO.has(ob)) continue;
        usedS.add(sid); usedO.add(ob); scoutGoal.set(sid, ob);
      }
    }

    const orders = [];
    for (const u of alive) {
      const spec = rules.units[u.kind];
      const order = { id: u.id };
      const isScout = u.kind === "scout" || u.kind === "drone";
      let nearest = null, nd = Infinity;
      for (const c of contacts) { const d = dist(u.x, u.y, c.x, c.y); if (d < nd) { nd = d; nearest = c; } }
      // target selection: scouts shoot soft targets, heavies focus
      let myTarget = null;
      if (isScout) {
        let bs = Infinity;
        for (const c of contacts) {
          const d = dist(u.x, u.y, c.x, c.y);
          if (d > spec.gun.maxRange) continue;
          const s = (c.kind === "mbt" ? 2 : 0) + c.hpFrac / FP;
          if (s < bs) { bs = s; myTarget = c; }
        }
      } else {
        myTarget = (focus && dist(u.x, u.y, focus.x, focus.y) <= spec.gun.maxRange * 1.15) ? focus : nearest;
      }
      const td = myTarget ? dist(u.x, u.y, myTarget.x, myTarget.y) : Infinity;

      let goal = null, slow = false, face = null, field = null;
      const incoming = (o.incoming || []).find(inc => dist(u.x, u.y, inc.x, inc.y) < FP * 4.5 && inc.ticks < 45);
      if (incoming) {
        const a = Math.atan2(u.y - incoming.y, u.x - incoming.x);
        goal = [u.x + Math.cos(a) * FP * 7, u.y + Math.sin(a) * FP * 7];
      } else if (isScout) {
        if (nearest && nd < FP * 13) {
          const a = Math.atan2(u.y - nearest.y, u.x - nearest.x);
          goal = [u.x + Math.cos(a) * FP * 10, u.y + Math.sin(a) * FP * 10];
        } else if (scoutGoal.has(u.id)) {
          const ob = scoutGoal.get(u.id);
          goal = [ob.x, ob.y]; field = fieldFor(ob);
        } else if (centre && !(centre.owner === side && centre.state === "held")) {
          goal = [centre.x, centre.y + (side === 0 ? -FP * 7 : FP * 7)]; field = centreField;
        } else { goal = [cx, cy]; field = centreField; }
      } else {
        if (nearest && nd <= FP * 26) {
          if (nd > FP * 15) goal = [nearest.x, nearest.y];
          else if (nd < FP * 7) { face = nearest; order.throttle = -Math.round(FP * 0.6); }
          else face = nearest;
          slow = nd < FP * 18;
        } else if (remembered.length) {
          let r = null, rd = Infinity;
          for (const c of remembered) { const d = dist(u.x, u.y, c.x, c.y); if (d < rd) { rd = d; r = c; } }
          goal = [r.x, r.y];
        } else if (centre) {
          const idx = heavies.indexOf(u);
          if (o.tick < 320 && centre.owner !== side) {
            const spawn = map.spawns[side];
            const sx = spawn[0] * FP, sy = spawn[1] * FP;
            goal = [sx + (centre.x - sx) * 0.72, sy + (centre.y - sy) * 0.72 + (idx === 0 ? -FP * 4 : FP * 4)];
          } else goal = [centre.x + (idx === 0 ? -FP * 2 : FP * 2), centre.y];
          field = centreField;
        } else { goal = [cx, cy]; field = centreField; }
      }
      if (o.canMove && face) {
        const keep = order.throttle;
        faceEnemy(u, spec, face, order);
        if (keep !== undefined) order.throttle = keep;
      } else if (o.canMove && goal && dist(u.x, u.y, goal[0], goal[1]) > FP * 0.8) {
        drive(u, spec, goal, order, slow, field);
      }

      if (myTarget && spec.gun.mode === "direct") {
        const flight = Math.max(1, Math.round(td / Math.max(1, spec.gun.shellSpeed)));
        const rad = myTarget.heading / FULL * 2 * Math.PI;
        const tx = myTarget.x + Math.cos(rad) * myTarget.speed * flight;
        const ty = myTarget.y + Math.sin(rad) * myTarget.speed * flight;
        order.aimAt = [Math.round(tx), Math.round(ty)];
        const aimed = Math.abs(angDiff(u.turret, angleTo(u.x, u.y, tx, ty))) <= spec.gun.aimTolerance;
        const canHitAir = spec.gun.antiAir || myTarget.kind !== "drone";
        let allyNear = false;
        if (spec.gun.splash > 0) for (const a of alive) if (a.id !== u.id && dist(a.x, a.y, tx, ty) < FP * 1.6) { allyNear = true; break; }
        if (u.reload === 0 && u.ammo !== 0 && aimed && td <= spec.gun.maxRange && canHitAir && !allyNear) order.fire = true;
        if (spec.gun.lockTicks) order.target = myTarget.id;
      } else if (myTarget && spec.gun.mode === "indirect") {
        if (u.reload === 0 && u.ammo !== 0 && td >= spec.gun.minRange && td <= spec.gun.maxRange) order.fire = [myTarget.x, myTarget.y];
      } else if (nearest && spec.secondary && nd <= spec.secondary.maxRange && u.reload2 === 0) {
        order.fire = true;
      }
      orders.push(order);
    }
    return { units: orders };
  },
};
