"use strict";

/* ============================================================
   OFF THE MAP — Felix's run
   ------------------------------------------------------------
   Walk into the edge of the map and hold. A squirrel breaks cover,
   Felix goes after it, and the trail takes over.

     ← →   step across to the next track; at a corner, take it
     ↑     jump the log
     ↓     sploot under the branch
     esc   call him back
     touch: swipe the same four directions (fires mid-swipe, no lift
     needed) · the esc chip becomes a tappable ✕

   One life. The run ends, you get three seconds to go again, and if
   you don't he comes trotting back and you're on the map.

   DIFFICULTY is laid out by the clock, not the metre (see "THE TRACK").
   One new thing at a time to begin with, then combinations, then less and
   less time between them, in waves with room to breathe in between.

   HOW THE VIEW WORKS
   The trail is a centreline in world space (x east, z north) of straight
   runs joined by 90-degree arcs. The camera sits behind and above him
   looking along his heading; each frame the track ahead is moved into
   camera space and projected, so it genuinely bends away. Obstacles are
   projected through the same maths as the trail, so what you see is
   exactly the band the collision test uses.
   ============================================================ */

window.Runner = (function () {
  const $ = (s, r = document) => r.querySelector(s);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a, b) => a + Math.random() * (b - a);
  const TAU = Math.PI * 2;
  const TOUCH = matchMedia("(pointer: coarse)");
  const REDUCED = matchMedia("(prefers-reduced-motion: reduce)");
  const buzz = (p) => { if (window.buzz) window.buzz(p); };      // game.js's; Android only

  /* ---------- the view ---------- */

  const FOCAL = 520, CAM_BACK = 62, CAM_HEIGHT = 42;
  const CAM_SWING = 0.115, NEAR = 12, HALF_W = 24, SEE_AHEAD = 560;

  /* ---------- pace ---------- */

  /* Quick to pick up, then a long slow climb that never quite stops. Going by
     the clock means everything below can be laid out in seconds, which is what
     a player feels; at a fixed spacing in metres the same course is a stroll
     at the start and a wall at the end. Tabulated once, both ways round. */
  const SPEED_0 = 128, SPEED_GAIN = 252, SPEED_TAU = 55;
  const vAtT = (t) => SPEED_0 + SPEED_GAIN * (1 - Math.exp(-Math.max(0, t) / SPEED_TAU));
  const sAtT = (t) => (SPEED_0 + SPEED_GAIN) * t - SPEED_GAIN * SPEED_TAU * (1 - Math.exp(-t / SPEED_TAU));
  function timeAt(s) {                 // seconds into the run at this point (Newton: sAtT is smooth and rising)
    if (s <= 0) return 0;
    let t = s / 200;
    for (let i = 0; i < 7; i++) t = Math.max(0, t - (sAtT(t) - s) / vAtT(t));
    return t;
  }
  const speedAt = (s) => vAtT(timeAt(s));

  /* ---------- the moves ---------- */

  const JUMP_MS = 620, JUMP_LIFT = 26;
  const DUCK_MS = 560;
  /* Forgiveness, the thing that makes a runner feel like it's on your side.
     A press that comes a little early is kept and used the moment he can act
     on it; down in mid-air drops him straight into the sploot; up during a
     sploot gets him up and over. All three used to be thrown away, and a
     swallowed press at the log reads as the game's mistake, not yours. */
  const EARLY = 0.20, DROP_S = 0.085;
  const STAND_H = 16, DUCK_H = 7;
  const OB_LINGER = 26;                 // how far past him an obstacle is still drawn

  /* Three tracks along the trail. Between corners, left and right step across
     them, so most things can be gone over, under or round, and which is best
     depends on what's behind it. */
  const LANE = 15;
  const ALL = [1, 1, 1];

  /* What's in the way. y0..y1 is the band it fills, `len` how far it runs
     along the trail, `soft` something he stumbles through rather than into. */
  const KIND = {
    log:     { y0: 0,  y1: 11, why: "clipped a log" },
    roller:  { y0: 0,  y1: 12, why: "flattened by a rolling log" },
    trunk:   { y0: 0,  y1: 60, why: "ran into a fallen tree" },
    branch:  { y0: 13, y1: 34, why: "caught a branch" },
    rock:    { y0: 0,  y1: 60, why: "met a boulder" },
    snowman: { y0: 0,  y1: 60, why: "hugged a snowman" },
    deer:    { y0: 0,  y1: 60, why: "surprised a deer" },
    stream:  { y0: 0,  y1: 2,  why: "went for a swim" },
    pit:     { y0: 0,  y1: 2,  why: "off the edge" },
    puddle:  { y0: 0,  y1: 1.5, soft: "splash!" },
    cone:    { y0: 0,  y1: 6,  soft: "oof!" },
  };

  /* ---------- bones ----------
     Something to want as well as things to avoid. A string of them hangs in
     the arc of a jump, over a log or over nothing at all, so there's a
     reason to jump from the first few metres, and the best line through a
     log is the one that collects the lot. Fill the meter and he gets the
     zoomies: a few seconds flat out, through logs, branches and corners. */
  const BONE_R = 9, ZOOM_AT = 14, ZOOM_S = 4.2, ZOOM_SPEED = 0.55;

  const STEP = 7, CORNER_R = 44;
  const INTRO_MS = 2700, OVER_WAIT_MS = 3000, RECALL_MS = 2600;

  /* Calling him back used to cut him straight to the far distance — he'd be
     filling the screen one frame and a speck on the horizon the next. Now it
     picks up from exactly where he's stood: he carries on a few paces and
     pulls up (still seen from behind), turns, and trots back to you. */
  const RECALL_TURN = 0.34;      // of the recall spent trotting on and turning
  const RECALL_Z_FAR = 168;      // how far up the trail he gets before he turns
  const RECALL_Z_NEAR = 46;      // and how close he ends up
  let recallZ0 = CAM_BACK, recallX0 = null;

  /* ---------- state ---------- */

  let root, svg, Lr = {}, distEl, overBox;
  let W = 0, H = 0, cx = 0, horizonY = 0;
  let raf = 0, lastT = 0, mode = "idle";   // intro | run | over | recall
  let modeT = 0;

  let track = [], corners = [], obstacles = [];
  let endX = 0, endZ = 0, endTh = 0, endS = 0, ci = 0;
  let pS = 0, prevS = 0, speed = SPEED_0;
  let px = 0, pz = 0, pth = 0, camX = 0, camZ = 0, camYaw = 0;
  let jumpT = -1, duckT = -1;
  let dropT = -1, dropFrom = 0, early = null, earlyT = 0;   // see EARLY
  let bones = [], boneN = 0, meter = 0, zoomT = 0, zoomK = 0, graceT = 0;
  let dip = 0, dipV = 0, squash = 0, cardT = -1, lastFlag = 0;
  let lane = 0, laneX = 0, laneV = 0, camLat = 0, slowT = 0;
  let zones = [], bridges = [], hunts = [], hunt = null, zoneNow = "", nightNow = false, startNight = false;
  let wentIn = null, sink = 0;
  let clock = 0, quiet = false;        // quiet: played by the test, nothing drawn or shaken
  let squirrel = { s: 0, off: 0, gone: false };
  let onExit = null, trees = [], marks = [], overTimer = 0;
  const TREE_N = 46, TREE_GAP = 19;      // the woods, either side
  const MARK_N = 110, MARK_GAP = 6.5;    // grass tufts and pebbles streaming past

  /* ---------- helpers ---------- */

  function ns(tag, attrs) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    return el;
  }
  const wrapAngle = (a) => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };
  function wob(i, spread) { const s = Math.sin(i * 12.9898) * 43758.5453; return (s - Math.floor(s)) * spread; }
  const midP = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const lerpP = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const P = (p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`;

  /* ---------- laying track ---------- */

  function addStraight(len) {
    let d = 0;
    while (d < len) {
      endX += Math.sin(endTh) * STEP; endZ += Math.cos(endTh) * STEP;
      endS += STEP; d += STEP;
      track.push({ x: endX, z: endZ, th: endTh, s: endS });
    }
  }
  const addBone = (s, y, x = 0) => bones.push({ s, y, x, got: 0 });
  // the shape of a jump centred here, at the speed he'll be doing by then
  function boneArc(s, x = 0) {
    const len = speedAt(s) * JUMP_MS / 1000;
    for (const u of [0.2, 0.35, 0.5, 0.65, 0.8]) addBone(s + (u - 0.5) * len, JUMP_LIFT * Math.sin(Math.PI * u) + 8, x);
  }

  function addCorner(dir) {
    const arcLen = CORNER_R * (Math.PI / 2);
    const steps = Math.max(6, Math.round(arcLen / STEP));
    const dTh = (dir * (Math.PI / 2)) / steps, dS = arcLen / steps;
    corners.push({ s: endS, dir, taken: false });
    for (let k = 0; k < steps; k++) {
      endTh += dTh;
      endX += Math.sin(endTh) * dS; endZ += Math.cos(endTh) * dS;
      endS += dS;
      track.push({ x: endX, z: endZ, th: endTh, s: endS });
    }
  }

  /* ============================================================
     THE TRACK: what comes next, and when
     ------------------------------------------------------------
     The trail is composed a straight at a time. Each straight is a PATTERN
     (a mixed bag, a slalom, hurdles, a rope bridge, a stretch with nothing
     but bones) made of ROWS, and rows are spaced in SECONDS. The straight is
     then made exactly long enough to hold them, plus time to see the first
     one after a corner and time to set up for the next corner.

     It used to be the other way round: straights shrank as it got harder,
     and obstacles were fitted into what was left. Past 2,200 m nothing did
     fit, so the hard part of the game was an empty zigzag.

     Every row leaves at least one way through, a lane or a move, and the
     times below leave enough to get to it. _sim() plays it to make sure.
     ============================================================ */
  const AFTER_CORNER = 0.78, BEFORE_CORNER = 0.64;
  const level = (t) => 1 + t / 14;                       // climbs for as long as you last
  // harder, easier, harder still: a steady ramp reads as no ramp at all
  const wave = (t) => Math.sin(t / 19 * TAU) * 1.3;
  const rowGap = (L) => Math.max(0.60, 1.24 - 0.052 * L);

  /* Places. Each has its own trees, ground and habits, a dozen or so seconds
     long, never the same one twice running, and in a new order every time. */
  const ZONES = {
    woods: { say: "into the woods", trees: ["fir", "fir", "spruce", "spruce", "fir", "aspen", "aspen", "bush", "rock"], wood: 1 },
    creek: { say: "down by the creek", trees: ["bush", "rock", "aspen", "rock", "bush", "aspen"], wood: 0.8 },
    ridge: { say: "out along the ridge", trees: ["rock"], wood: 0.1 },
    pass:  { say: "up in the snow", trees: ["fir", "spruce", "spruce", "rock"], wood: 0.7 },
  };
  let onlyZone = "";                   // a test can hold it in one place
  function zoneAt(s) {
    if (onlyZone) return onlyZone;
    for (let i = zones.length - 1; i >= 0; i--) if (s >= zones[i].s) return zones[i].kind;
    return "woods";
  }

  const one = () => { const m = [0, 0, 0]; m[(Math.random() * 3) | 0] = 1; return m; };
  const two = (free = (Math.random() * 3) | 0) => { const m = [1, 1, 1]; m[free] = 0; return m; };
  const flip = (m) => m.map((v) => v ? 0 : 1);
  /* The rows. `from` is the second of the run it can first turn up, `need` the
     move it asks for (so two jumps are never too close to land between), and
     the weights say where it belongs. */
  const blocker = (z) => z === "pass" && Math.random() < 0.6 ? "snowman" : "rock";
  const ROWS = [
    { k: "rock",   from: 6,  need: "lane", w: { woods: 3, creek: 4, ridge: 3, pass: 4 }, make: (z) => [[blocker(z), one()]] },
    { k: "log",    from: 8,  need: "jump", w: { woods: 4, creek: 2, ridge: 1, pass: 2 }, make: () => [["log", ALL]] },
    { k: "branch", from: 15, need: "duck", w: { woods: 4, creek: 2, ridge: 0, pass: 3 }, make: () => [["branch", ALL]] },
    { k: "half",   from: 19, need: "lane", w: { woods: 3, creek: 2, ridge: 1, pass: 2 }, make: () => [["log", two(Math.random() < 0.5 ? 0 : 2)]] },
    { k: "puddle", from: 20, need: "lane", w: { woods: 1, creek: 4, ridge: 0, pass: 1 }, make: () => [["puddle", Math.random() < 0.5 ? one() : two()]] },
    { k: "trunk",  from: 26, need: "lane", w: { woods: 3, creek: 1, ridge: 0, pass: 2 }, make: () => [["trunk", two(Math.random() < 0.5 ? 0 : 2)]] },
    { k: "stream", from: 26, need: "jump", w: { woods: 1, creek: 5, ridge: 0, pass: 1 }, make: () => [["stream", ALL]] },
    { k: "pit",    from: 26, need: "lane", w: { woods: 0, creek: 0, ridge: 5, pass: 0 }, make: () => [["pit", Math.random() < 0.45 ? one() : two()]] },
    { k: "rocks",  from: 34, need: "lane", w: { woods: 2, creek: 3, ridge: 3, pass: 3 }, make: (z) => { const m = two(), b = blocker(z); return [[b, m]]; } },
    { k: "deer",   from: 38, need: "lane", w: { woods: 3, creek: 2, ridge: 1, pass: 1 }, make: () => [["deer", one()]] },
    { k: "roller", from: 48, need: "jump", w: { woods: 2, creek: 1, ridge: 3, pass: 2 }, make: () => [["roller", ALL]] },
    // and the combinations, once you know the parts
    { k: "log+rock",    from: 58, need: "jump", w: { woods: 3, creek: 2, ridge: 1, pass: 2 }, make: (z) => [["log", ALL], [blocker(z), one()]] },
    { k: "branch+rock", from: 66, need: "duck", w: { woods: 3, creek: 2, ridge: 0, pass: 3 }, make: (z) => [["branch", ALL], [blocker(z), one()]] },
    { k: "trunk+cone",  from: 74, need: "jump", w: { woods: 3, creek: 2, ridge: 0, pass: 2 }, make: () => { const m = two(Math.random() < 0.5 ? 0 : 2); return [["trunk", m], ["log", flip(m)]]; } },
    { k: "pit+log",     from: 80, need: "jump", w: { woods: 0, creek: 0, ridge: 3, pass: 0 }, make: () => { const m = two(); return [["pit", m], ["log", flip(m)]]; } },
  ];
  let lastRow = "", lastPattern = "";
  function pickRow(t, zone) {
    let pool = ROWS.filter((r) => t >= r.from && r.w[zone] && r.k !== lastRow);
    if (!pool.length) pool = [ROWS[0]];
    // the newest things you've met come up more: that's the stretch for learning them
    const weight = (r) => r.w[zone] * (t - r.from < 14 ? 1.7 : 1);
    let n = Math.random() * pool.reduce((a, r) => a + weight(r), 0);
    const r = pool.find((q) => (n -= weight(q)) <= 0) || pool[0];
    lastRow = r.k;
    return { need: r.need, items: r.make(zone), k: r.k };
  }

  /* Each pattern hands back rows with the seconds since the one before. */
  const PATTERNS = {
    mix(t, zone, L) {
      const n = clamp(Math.round(1 + L * 0.42 + rand(-0.7, 0.7)), 1, 7);
      return Array.from({ length: n }, () => ({ ...pickRow(t, zone), dt: rowGap(L) * rand(0.96, 1.22) }));
    },
    slalom(t, zone, L) {
      const n = clamp(Math.round(2.5 + L * 0.2), 3, 6), out = [];
      let free = (Math.random() * 3) | 0;
      for (let i = 0; i < n; i++) {
        out.push({ need: "lane", items: [[zone === "ridge" ? "pit" : blocker(zone), two(free)]], dt: rowGap(L) * 0.94, trail: free });
        const step = L > 8 && Math.random() < 0.35 ? 2 : 1, dir = Math.random() < 0.5 ? -1 : 1;
        const to = free + dir * step;
        free = to >= 0 && to <= 2 ? to : free === 1 ? 2 : 1;
      }
      return out;
    },
    hurdles(t, zone, L) {
      return Array.from({ length: L > 7 ? 4 : 3 }, () => ({ need: "jump", items: [["log", ALL]], dt: rowGap(L) * 0.9 }));
    },
    limbo(t, zone, L) {
      const n = L > 7 ? 4 : 3;
      return Array.from({ length: n }, (_, i) => i % 2 && L > 5
        ? { need: "jump", items: [["log", ALL]], dt: rowGap(L) }
        : { need: "duck", items: [["branch", ALL]], dt: rowGap(L) });
    },
    // out over nothing on planks, some of them missing
    bridge(t, zone, L) {
      const n = clamp(Math.round(2 + L * 0.3), 3, 6);
      return Object.assign(Array.from({ length: n }, (_, i) => Math.random() < 0.25
        ? { need: "jump", items: [["pit", ALL]], dt: rowGap(L) }
        : { need: "lane", items: [["pit", i % 2 || L < 5 ? one() : two()]], dt: rowGap(L) }), { bridge: true });
    },
    // nothing to dodge: a ribbon of bones that wanders across the tracks
    picnic(t) { return Object.assign([], { ribbon: rand(1.5, 2.3) }); },
    switchback() { return Object.assign([], { short: true }); },
  };
  function pickPattern(t, zone, L) {
    const w = [["mix", 5], ["picnic", t < 14 ? 6 : wave(t) < -0.7 ? 3 : 0.5]];
    if (t > 22) w.push(["slalom", 2], ["switchback", 1.1]);
    if (t > 24 && zone === "woods") w.push(["hurdles", 1.3]);
    if (t > 34 && zone !== "ridge") w.push(["limbo", 1.2]);
    if (t > 26 && zone === "ridge") w.push(["bridge", 4]);
    const pool = w.filter(([k]) => k === "mix" || k !== lastPattern);
    let n = Math.random() * pool.reduce((a, [, x]) => a + x, 0);
    lastPattern = (pool.find(([, x]) => (n -= x) <= 0) || pool[0])[0];
    return lastPattern;
  }

  const lanesX = (m) => [-LANE, 0, LANE].filter((_, i) => m[i]);
  function place(row, s, v) {
    for (const [kind, lanes] of row.items) {
      const len = kind === "stream" ? v * 0.2 : kind === "pit" ? v * (lanes === ALL ? 0.17 : 0.2) : kind === "puddle" ? 15 : 0;
      obstacles.push({ s, kind, lanes, len, side: Math.random() < 0.5 ? -1 : 1, seed: Math.random() * 100, passed: false });
    }
    // bones mark a good way through: over it, under it, or down the open lane
    if (Math.random() < 0.55) {
      const solid = row.items.filter(([k]) => KIND[k].y1 > 40).map(([, m]) => m);
      const open = [0, 1, 2].filter((i) => !solid.some((m) => m[i]));
      const lanes = row.need === "lane" ? open.filter((i) => !row.items.some(([, m]) => m[i])) : open;
      const x = (lanes.length ? lanes[(Math.random() * lanes.length) | 0] : 1) * LANE - LANE;
      if (row.need === "jump") boneArc(s + (row.items[0][0] === "stream" || row.items[0][0] === "pit" ? v * 0.1 : 0), x);
      else for (const d of [-16, 0, 16]) addBone(s + d, row.need === "duck" ? 4 : 8, x);
    }
  }

  function layStraight() {
    const s0 = endS, t = timeAt(s0), v = vAtT(t), zone = zoneAt(s0 + v * AFTER_CORNER);
    const L = Math.max(1, level(t) + wave(t));
    const rows = PATTERNS[pickPattern(t, zone, L)](t, zone, L);
    if (rows.short) {                               // straight into the next corner, and maybe the one after
      for (let i = L > 6 ? 2 : 1; i > 0; i--) { addStraight(v * 0.62); addCorner(Math.random() < 0.5 ? -1 : 1); }
      addStraight(v * 0.62);
      return;
    }
    let at = AFTER_CORNER, was = null;
    const spots = rows.map((r) => {
      let dt = was ? r.dt : 0;
      if (was) {
        if (was.need === "jump" && r.need === "jump") dt = Math.max(dt, 0.78);   // room to land and go again
        if (was.hole) dt += 0.2;                                                 // the far side of it is what counts
        if (r.items[0][0] === "deer") dt += 0.25;                                // he has to finish crossing
      }
      at += dt;
      was = { need: r.need, hole: r.items.some(([k]) => k === "stream" || k === "pit") };
      return at;
    });
    const secs = rows.ribbon ? AFTER_CORNER + rows.ribbon : at + (was && was.hole ? 0.2 : 0);
    addStraight(v * (secs + BEFORE_CORNER));
    rows.forEach((r, i) => place(r, s0 + spots[i] * v, v));
    if (rows.bridge) bridges.push({ s0: s0 + v * (AFTER_CORNER - 0.35), s1: s0 + v * (secs + 0.3) });
    if (rows.ribbon) {
      const phase = Math.random() * TAU, n = Math.round(rows.ribbon * 5);
      for (let i = 0; i < n; i++) {
        const x = clamp(Math.round(Math.sin(phase + i * 0.42) * 1.35), -1, 1) * LANE;
        addBone(s0 + v * (AFTER_CORNER - 0.2) + i * v * 0.2, 8, x);
      }
    }
  }
  /* He comes back for more: three clear straights with the squirrel on them,
     dropping cones. Keep to his track and you gain on him (see updateHunt). */
  function layHunt() {
    const s0 = endS;
    for (let i = 0; i < 3; i++) {
      addStraight(speedAt(endS) * rand(2.9, 3.5));
      if (i < 2) addCorner(Math.random() < 0.5 ? -1 : 1);
    }
    hunts.push({ s0: s0 + 30, s1: endS - speedAt(endS) * 0.5 });
  }

  let nextHunt = 0;
  function extend() {
    // what's behind him is done with
    if (bones.length > 90) bones = bones.filter((b) => b.s > pS - 60);
    if (obstacles.length > 40) obstacles = obstacles.filter((o) => o.s + o.len > pS - 60);
    while (endS < pS + SEE_AHEAD + 800) {
      const t = timeAt(endS), last = zones[zones.length - 1];
      if (t > last.t + last.secs) {
        const pool = Object.keys(ZONES).filter((k) => k !== last.kind && (k !== "ridge" || t > 24));
        zones.push({ s: endS, t, secs: rand(13, 18), kind: pool[(Math.random() * pool.length) | 0] });
      }
      if (t > nextHunt) { layHunt(); nextHunt = timeAt(endS) + rand(34, 50); }
      else layStraight();
      addCorner(Math.random() < 0.5 ? -1 : 1);
    }
  }

  /* The mark to beat, kept on screen while you run. Read once per run —
     localStorage is synchronous and this would otherwise be a per-frame hit. */
  let pbEl = null, pbMark = 0, pbBeaten = false;

  function resetTrack() {
    track = []; corners = []; obstacles = []; bones = []; ci = 0;
    zones = [{ s: 0, t: 0, secs: rand(15, 19), kind: "woods" }]; bridges = []; hunts = []; hunt = null;
    nextHunt = rand(30, 40); lastRow = lastPattern = "";
    endX = endZ = endTh = endS = 0;
    track.push({ x: 0, z: 0, th: 0, s: 0 });
    addStraight(560);                        // the squirrel chase happens here
    extend();
  }

  function trackAt(s) {
    if (s <= 0) {
      const a = track[0];
      return { x: a.x + Math.sin(a.th) * s, z: a.z + Math.cos(a.th) * s, th: a.th };
    }
    let j = clamp(Math.floor(s / STEP), 0, track.length - 2);
    while (j < track.length - 2 && track[j + 1].s < s) j++;
    while (j > 0 && track[j].s > s) j--;
    const a = track[j], b = track[j + 1] || a;
    const t = clamp((s - a.s) / ((b.s - a.s) || 1), 0, 1);
    return {
      x: a.x + (b.x - a.x) * t,
      z: a.z + (b.z - a.z) * t,
      th: a.th + wrapAngle(b.th - a.th) * t,
    };
  }

  /* A corner can be taken from well out once the way to it is clear; with
     something still to get round first, left and right mean step across. */
  function turnReady() {
    const c = corners[ci];
    if (!c || c.taken) return null;
    const far = c.s - pS;
    if (far > speed * 1.15) return null;
    /* early, the keys are still for stepping across if there's any reason to:
       something to get round, a puddle in this track, or him to keep up with */
    if (far > speed * 0.42 && (hunt || obstacles.some((o) => !o.passed && o.s < c.s && (!KIND[o.kind].soft || o.lanes[lane + 1])))) return null;
    return c;
  }

  /* ---------- projection ---------- */

  function project(wx, wz, wy) {
    const dx = wx - camX, dz = wz - camZ;
    const fx = Math.sin(camYaw), fz = Math.cos(camYaw);
    const zc = dx * fx + dz * fz;
    if (zc < NEAR) return null;
    return {
      x: cx + ((dx * fz - dz * fx) / zc) * FOCAL,
      y: horizonY + ((CAM_HEIGHT + dip - (wy || 0)) / zc) * FOCAL,
      s: FOCAL / zc,
    };
  }
  // a point on the trail: this far along, this far across, this high
  function onTrail(s, x, wy) {
    const a = trackAt(s);
    return project(a.x + Math.cos(a.th) * x, a.z - Math.sin(a.th) * x, wy);
  }
  function span(s, wy, x0 = -HALF_W, x1 = HALF_W) {
    const a = trackAt(s);
    const rx = Math.cos(a.th), rz = -Math.sin(a.th);
    return [project(a.x + rx * x0, a.z + rz * x0, wy),
            project(a.x + rx * x1, a.z + rz * x1, wy)];
  }

  /* ---------- stage ---------- */

  /* Felix is a German Shepherd: pale coat, black saddle, big upright ears,
     a bushy tail carried low. The camera is above and behind him, looking
     down the trail over his back. Two earlier versions went wrong in
     opposite directions: drawn tall and narrow he was an upright egg with a
     head on (a penguin, a cat); drawn squat and wide, belly on the ground,
     legs as stubs out the sides, he was a beetle, a little short-legged
     thing. What makes him a shepherd from behind is that he's UP ON HIS
     LEGS: daylight under his belly, the hind legs long (thigh, hock, paw),
     the front legs showing through the gap between them with their feet
     higher up the screen because they're further away. The back narrows to
     the shoulders and widens to two haunches; the saddle is a blanket down
     the middle with pale flanks either side; the head sits beyond the
     shoulders with the ears standing over it; the tail hangs between the
     haunches and stops short of the ground, so the gap stays open.
     Legs are a pale stroke inside an ink one. Drawn far to near: front
     legs, head and ears, then hind legs, body, saddle, collar, tail. */
  const LIMB = (cls, d, pad) => `<g class="rk-leg ${cls}"><path class="rk-limb-o" d="${d}"/><path class="rk-limb-i" d="${d}"/>${pad || ""}</g>`;
  const EAR_L = "M-8.4,-59.6 C-10.4,-66 -12.2,-72.8 -13,-80.2 Q-13,-82.8 -10.6,-81.6 C-7.4,-77 -4.2,-72 -1.4,-67 C-4,-65 -6.4,-62.6 -8.4,-59.6 Z";
  const EAR_R = "M8.4,-59.6 C10.4,-66 12.2,-72.8 13,-80.2 Q13,-82.8 10.6,-81.6 C7.4,-77 4.2,-72 1.4,-67 C4,-65 6.4,-62.6 8.4,-59.6 Z";
  const DOG_RUN = `
    <g class="rk-bob">
      ${LIMB("rk-lf1", "M-4.2,-33 L-4.8,-22 L-4.4,-14.4", `<ellipse class="rk-pad" cx="-4.4" cy="-13.8" rx="2.2" ry="1.3"/>`)}
      ${LIMB("rk-lf2", "M4.2,-33 L4.8,-22 L4.4,-14.4", `<ellipse class="rk-pad" cx="4.4" cy="-13.8" rx="2.2" ry="1.3"/>`)}
      <path class="rk-head" d="M-9,-57 C-9.5,-63 -5.5,-66 0,-66 C5.5,-66 9.5,-63 9,-57 C8.6,-52.5 5,-50 0,-50 C-5,-50 -8.6,-52.5 -9,-57 Z"/>
      <path class="rk-ear rk-ear-l" d="${EAR_L}"/>
      <path class="rk-ear rk-ear-r" d="${EAR_R}"/>
      ${LIMB("rk-lb1", "M-8.4,-25 L-10.4,-9.6 L-8.6,-4.4 L-9.2,0", `<ellipse class="rk-pad" cx="-9.2" cy="0.8" rx="2.7" ry="1.7"/>`)}
      ${LIMB("rk-lb2", "M8.4,-25 L10.4,-9.6 L8.6,-4.4 L9.2,0", `<ellipse class="rk-pad" cx="9.2" cy="0.8" rx="2.7" ry="1.7"/>`)}
      <path class="rk-dog-body" d="M-13,-26 C-15,-32 -13,-41 -8.6,-48 C-6,-52 -3,-53 0,-53 C3,-53 6,-52 8.6,-48
        C13,-41 15,-32 13,-26 C12,-21.4 8,-19.8 5,-21.8 C3,-23.4 -3,-23.4 -5,-21.8 C-8,-19.8 -12,-21.4 -13,-26 Z"/>
      <path class="rk-dog-mantle" d="M-5.8,-49 C-8,-43.4 -8.4,-37.6 -6.8,-33.4 C-3.6,-31.4 3.6,-31.4 6.8,-33.4
        C8.4,-37.6 8,-43.4 5.8,-49 C3.2,-51.2 -3.2,-51.2 -5.8,-49 Z"/>
      <path class="rk-collar" d="M-6.6,-50.8 C-2.6,-49.2 2.6,-49.2 6.6,-50.8"/>
      <g class="rk-tail"><path class="rk-tail-fill" d="M-2.6,-25.4 C-5,-20.4 -4.6,-15.4 -1.6,-11 L-0.6,-12.4 L0.2,-9.8 L1.4,-11.6 L2.8,-10.6
        C4.6,-14.6 4.8,-20 3,-25.4 C1,-26.8 -0.8,-26.8 -2.6,-25.4 Z"/></g>
    </g>`;

  /* the sploot: belly flat, both hind legs stretched straight back at you,
     pads up — the shape every shepherd owner knows */
  const DOG_SPLOOT = `
    <g class="rk-sploot-in"><g transform="scale(0.86,1)">
      <path class="rk-head" d="M-10.5,-32 C-11,-38 -6.5,-41 0,-41 C6.5,-41 11,-38 10.5,-32 C10,-27.5 5.8,-25 0,-25 C-5.8,-25 -10,-27.5 -10.5,-32 Z"/>
      <path class="rk-ear" d="M-9.6,-34.6 C-12,-39.6 -14.4,-44.6 -15.8,-50 Q-16,-52.4 -13.8,-51.6 C-10,-48 -5.8,-44 -2.4,-40.6 C-5,-38.8 -7.4,-36.8 -9.6,-34.6 Z"/>
      <path class="rk-ear" d="M9.6,-34.6 C12,-39.6 14.4,-44.6 15.8,-50 Q16,-52.4 13.8,-51.6 C10,-48 5.8,-44 2.4,-40.6 C5,-38.8 7.4,-36.8 9.6,-34.6 Z"/>
      ${LIMB("", "M-11,-8 L-18,1.5 L-21.5,6.5", `<ellipse class="rk-pad" cx="-22" cy="7.4" rx="3.2" ry="2.1"/>`)}
      ${LIMB("", "M11,-8 L18,1.5 L21.5,6.5", `<ellipse class="rk-pad" cx="22" cy="7.4" rx="3.2" ry="2.1"/>`)}
      <path class="rk-dog-body" d="M-17,-6 C-20,-12 -18,-20 -12.5,-25 C-9,-28 -5,-29 0,-29 C5,-29 9,-28 12.5,-25
        C18,-20 20,-12 17,-6 L14.4,-3 L14.8,-5 L11.4,-2 L11.8,-4 L7.4,-1.8 C4.4,-2 2,-3 0,-4
        C-2,-3 -4.4,-2 -7.4,-1.8 L-11.8,-4 L-11.4,-2 L-14.8,-5 L-14.4,-3 Z"/>
      <path class="rk-dog-mantle" d="M-10,-24.6 C-12.6,-19.6 -12,-15 -8,-12 C-4,-10 4,-10 8,-12 C12,-15 12.6,-19.6 10,-24.6 C6.6,-27.6 -6.6,-27.6 -10,-24.6 Z"/>
      <path class="rk-collar" d="M-7.5,-27.4 C-3,-25.6 3,-25.6 7.5,-27.4"/>
      <path class="rk-tail-fill" d="M-2.6,-8.4 C-5,-3 -4.6,2.6 -1.2,8 L0,6.6 L1,9.2 L2.2,7.4 L3.4,8.2 C4.6,4 4.8,-2 3,-8.4 C1,-9.8 -0.8,-9.8 -2.6,-8.4 Z"/>
    </g></g>`;

  const BONE = "M-5,-2 C-5.6,-5.4 -10,-5.2 -9.8,-2 C-12.4,-1.2 -12.4,2 -9.8,2.6 C-9.6,5.6 -5.6,5.4 -5,2.2 L5,2.2 C5.6,5.4 9.6,5.6 9.8,2.6 C12.4,2 12.4,-1.2 9.8,-2 C10,-5.2 5.6,-5.4 5,-2 Z";

  /* coming back to you: face on — big ears, the shepherd's dark forehead
     stripe and muzzle, tongue out, tail going */
  const DOG_FRONT = `
    <g class="rk-bob">
      <g transform="translate(0,-6)"><g class="rk-front-tail"><path class="rk-tail-fill" d="M7,-24 C14,-27 19,-34 20.5,-42 C18.6,-41 16,-36.5 12.5,-33 C10.5,-30.5 8.6,-28.4 6.6,-27.6 Z"/></g></g>
      ${LIMB("rk-lb1", "M-6.6,-25 L-7.4,0")}
      ${LIMB("rk-lb2", "M6.6,-25 L7.4,0")}
      <path class="rk-dog-body" d="M-12,-18 C-14,-32 -9,-42 0,-42 C9,-42 14,-32 12,-18 C7,-13.4 -7,-13.4 -12,-18 Z"/>
      <path class="rk-dog-mantle" d="M-12.4,-28 C-12.4,-37 -7.4,-42 0,-42 C7.4,-42 12.4,-37 12.4,-28 C9,-34 5,-36 0,-36 C-5,-36 -9,-34 -12.4,-28 Z"/>
      <!-- the head, face and collar ride six units higher, on longer legs -->
      <g transform="translate(0,-6)">
        <path class="rk-face" d="M-11,-51 C-11.4,-58 -6.4,-62 0,-62 C6.4,-62 11.4,-58 11,-51 C10.6,-45 7,-40.5 3.6,-38.6 L-3.6,-38.6 C-7,-40.5 -10.6,-45 -11,-51 Z"/>
        <path class="rk-ear" d="M-10.4,-55 C-12.4,-61 -14,-67 -14.6,-72.8 Q-14.6,-75.2 -12.4,-74.2 C-9,-70.6 -5.8,-66.6 -2.8,-61.8 C-5.6,-60 -8.2,-57.8 -10.4,-55 Z"/>
        <path class="rk-ear" d="M10.4,-55 C12.4,-61 14,-67 14.6,-72.8 Q14.6,-75.2 12.4,-74.2 C9,-70.6 5.8,-66.6 2.8,-61.8 C5.6,-60 8.2,-57.8 10.4,-55 Z"/>
        <path class="rk-ear-in" d="M-9.4,-58.4 C-10.8,-62.6 -12,-66.8 -12.4,-71 C-10,-68.4 -7.6,-65.2 -5.4,-62.2 C-6.8,-61.2 -8.2,-59.8 -9.4,-58.4 Z"/>
        <path class="rk-ear-in" d="M9.4,-58.4 C10.8,-62.6 12,-66.8 12.4,-71 C10,-68.4 7.6,-65.2 5.4,-62.2 C6.8,-61.2 8.2,-59.8 9.4,-58.4 Z"/>
        <path class="rk-dog-mantle" d="M-5,-60.8 C-2,-62.2 2,-62.2 5,-60.8 C3,-58.8 1.4,-56.2 0,-53.2 C-1.4,-56.2 -3,-58.8 -5,-60.8 Z"/>
        <path class="rk-tongue" d="M-2.6,-41.6 C-3,-35.6 3,-35.6 2.6,-41.6 Z"/>
        <path class="rk-mask" d="M-4.6,-49.4 C-5.2,-44.8 -3,-41.2 0,-41.2 C3,-41.2 5.2,-44.8 4.6,-49.4 C2.2,-48.2 -2.2,-48.2 -4.6,-49.4 Z"/>
        <ellipse class="rk-eye-dk" cx="0" cy="-48.6" rx="2.9" ry="2.1"/>
        <ellipse class="rk-nose-hi" cx="-0.9" cy="-49.2" rx="1" ry="0.6"/>
        <circle class="rk-eye-dk" cx="-5" cy="-53.4" r="2.1"/>
        <circle class="rk-eye-dk" cx="5" cy="-53.4" r="2.1"/>
        <circle class="rk-nose-hi" cx="-4.4" cy="-54" r="0.7"/>
        <circle class="rk-nose-hi" cx="5.6" cy="-54" r="0.7"/>
        <path class="rk-collar" d="M-9,-37.4 C-4,-34.4 4,-34.4 9,-37.4"/>
      </g>
    </g>`;

  /* Side on, facing right. The big tail curling up over the back is the
     whole silhouette — without it a small rodent shape reads as anything. */
  const SQUIRREL = `
    <path class="rk-sq-tail" d="M-7,-4 C-19,-7 -26,-21 -18,-32 C-11,-41 0,-38 4,-31
      C-2,-33 -9,-30 -12,-23 C-15,-15 -11,-8 -4,-5 Z"/>
    <path class="rk-ink rk-thin" d="M-5,-2 L-6,3 M3,-2 L4,3 M-1,-2 L-1,3"/>
    <ellipse class="rk-sq-body" cx="0" cy="-9" rx="9" ry="7"/>
    <circle class="rk-sq-body" cx="9" cy="-15" r="5.4"/>
    <path class="rk-sq-body" d="M13,-16 C17,-15 18,-13 13,-11 Z"/>
    <path class="rk-sq-ear" d="M7,-20 C6,-25 11,-25 10.5,-20 Z"/>
    <circle class="rk-sq-eye" cx="11" cy="-16" r="1.15"/>`;

  /* ---------- the woods ----------
     The same brush language as the ski game's firs and the ranges behind
     (alps.js), minus the snow: tiered boughs in a grey wash over an opaque
     base, each with its inked underside, so a stand of them reads as forest
     rather than a row of road signs. Mixed in: aspens (white trunks, round
     crowns), bushes and boulders. Each is drawn fresh as it comes round. */
  const F1 = (n) => n.toFixed(1);
  function brushD(pts, w0) {
    const A = [], B = [];
    for (let k = 0; k < pts.length; k++) {
      const p0 = pts[Math.max(0, k - 1)], p1 = pts[Math.min(pts.length - 1, k + 1)];
      let dx = p1[0] - p0[0], dy = p1[1] - p0[1];
      const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
      const t = k / (pts.length - 1);
      const w = w0 * (0.35 + 0.65 * Math.pow(Math.sin(Math.PI * t), 0.6));
      A.push(F1(pts[k][0] - dy * w / 2) + "," + F1(pts[k][1] + dx * w / 2));
      B.push(F1(pts[k][0] + dy * w / 2) + "," + F1(pts[k][1] - dx * w / 2));
    }
    return "M" + A.join("L") + "L" + B.reverse().join("L") + "Z";
  }
  const polyD = (pts) => "M" + pts.map((q) => F1(q[0]) + "," + F1(q[1])).join("L") + "Z";
  // a soft lumpy outline round an ellipse: an aspen's crown, a bush
  function blobD(cx0, cy0, rx, ry, bumps, rnd) {
    const ph = rnd() * TAU, pts = [];
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * TAU, k = 1 + 0.1 * Math.sin(a * bumps + ph) + 0.04 * Math.sin(a * 13 + ph * 2);
      pts.push([cx0 + Math.cos(a) * rx * k, cy0 + Math.sin(a) * ry * k]);
    }
    return polyD(pts);
  }

  function treeArt(kind, seed) {
    let n = 0;
    const r = () => wob(seed * 0.731 + (n++) * 3.917, 1);
    if (kind === "aspen") {
      const H = 84 + r() * 22, lean = (r() - 0.5) * 4;
      let marks = "";
      for (let k = 0; k < 4; k++) {
        const y = -10 - k * (H * 0.12) - r() * 6, x = lean * (-y / H) + (r() < 0.5 ? -1 : 1);
        marks += brushD([[x - 2.2, y], [x, y - 1], [x + 2.2, y]], 1.6);
      }
      const trunk = polyD([[-3.2, 1], [lean * 0.5 - 2, -H * 0.55], [lean * 0.5 + 2, -H * 0.55], [3.2, 1]]);
      const crown = blobD(lean * 0.6, -H * 0.66, 19 + r() * 6, 24 + r() * 6, 7, r);
      let leaves = "";
      for (let k = 0; k < 6; k++) {
        const x = lean * 0.6 + (r() - 0.5) * 26, y = -H * 0.66 + (r() - 0.5) * 32;
        leaves += `M${F1(x - 3)},${F1(y)} Q${F1(x)},${F1(y + 3)} ${F1(x + 3)},${F1(y)} `;
      }
      return `<path class="rk-tw-base" d="${trunk}"/><path class="rk-tw-line" d="${trunk}"/><path class="rk-tw-ink" d="${marks}"/>`
        + `<path class="rk-tw-base" d="${crown}"/><path class="rk-tw-wash" d="${crown}"/><path class="rk-tw-line" d="${crown}"/>`
        + `<path class="rk-tw-tick" d="${leaves}"/>`;
    }
    if (kind === "bush") {
      const w = 18 + r() * 12, h = 11 + r() * 6;
      const d = blobD(0, -h * 0.75, w, h, 5, r);
      return `<path class="rk-tw-base" d="${d}"/><path class="rk-tw-wash rk-tw-dark" d="${d}"/><path class="rk-tw-line" d="${d}"/>`
        + `<path class="rk-tw-ink" d="${brushD([[-w * 0.8, -1], [0, 1], [w * 0.8, -1]], 2.4)}"/>`;
    }
    if (kind === "rock") {
      const w = 14 + r() * 10, h = 9 + r() * 7;
      const pts = [[-w, 1], [-w * 0.95, -h * 0.5], [-w * 0.5, -h * (0.9 + r() * 0.2)], [w * (r() - 0.5) * 0.4, -h * 1.05],
        [w * 0.55, -h * (0.8 + r() * 0.2)], [w, -h * 0.35], [w * 0.92, 1]];
      let hatch = "";
      for (let k = 0; k < 4; k++) {
        const x = w * (0.3 + k * 0.15), y = -h * (0.15 + r() * 0.35);
        hatch += `M${F1(x)},${F1(y)} L${F1(x - 3)},${F1(y + 5)} `;
      }
      return `<path class="rk-tw-base" d="${polyD(pts)}"/><path class="rk-tw-line rk-tw-heavy" d="${polyD(pts)}"/><path class="rk-tw-tick" d="${hatch}"/>`;
    }
    // a fir: tier by tier, bottom up, so each tier hangs over the top of the one below
    const spruce = kind === "spruce";
    const H = spruce ? 100 + r() * 22 : 82 + r() * 18;
    const tiers = spruce ? 7 : 5, trunk = 10;
    const w0 = (spruce ? 16 : 24) * (0.88 + r() * 0.24), lean = (r() - 0.5) * 3;
    const trunkD = brushD([[0, 1], [lean * 0.1, -trunk - 3]], 5);
    let out = `<path class="rk-tw-ink" d="${trunkD}"/>`;
    let allBough = "", allLine = "";
    for (let k = 0; k < tiers; k++) {
      const f = k / tiers;
      const yb = -trunk - (H - trunk) * f * 0.9;
      const yt = k === tiers - 1 ? -H : yb - (H - trunk) * (spruce ? 0.3 : 0.4);
      const w = w0 * (1 - f * 0.78) * (0.9 + r() * 0.2), droop = 3 + w * 0.14;
      const ax = lean * (-yt / H), cx0 = lean * (-yb / H);
      const tipL = [cx0 - w, yb + droop], tipR = [cx0 + w, yb + droop], midY = yt + (yb - yt) * 0.55;
      const bough = polyD([[ax, yt], [cx0 - w * 0.55, midY], tipL,
        [cx0 - w * 0.6, yb - 1.5], [cx0 - w * 0.25, yb + droop * 0.6], [cx0, yb - 0.5],
        [cx0 + w * 0.25, yb + droop * 0.6], [cx0 + w * 0.6, yb - 1.5], tipR, [cx0 + w * 0.55, midY]]);
      const edge = "M" + F1(tipL[0]) + "," + F1(tipL[1]) + "L" + F1(cx0 - w * 0.55) + "," + F1(midY)
        + "L" + F1(ax) + "," + F1(yt) + "L" + F1(cx0 + w * 0.55) + "," + F1(midY) + "L" + F1(tipR[0]) + "," + F1(tipR[1]);
      const under = brushD([tipL, [cx0 - w * 0.3, yb + droop * 0.5], [cx0, yb + 0.5], [cx0 + w * 0.3, yb + droop * 0.5], tipR], 2.6);
      // the shaded side: a few needle strokes down the right of the bough
      let shade = "";
      for (let j = 0; j < 3; j++) {
        const t = 0.3 + j * 0.22, x = lerp(ax, tipR[0], t) - 2, y = lerp(yt, tipR[1], t) + 2;
        shade += `M${F1(x)},${F1(y)} L${F1(x - 2)},${F1(y + w * 0.25)} `;
      }
      out += `<path class="rk-tw-base" d="${bough}"/><path class="rk-tw-wash" d="${bough}"/>`
        + `<path class="rk-tw-line" d="${edge}"/><path class="rk-tw-tick" d="${shade}"/><path class="rk-tw-ink" d="${under}"/>`;
      allBough += bough; allLine += edge;
    }
    /* Far off, a fir is a few pixels of grey — so it also comes as three
       paths instead of thirty-odd. The scene repaints every frame (the trail
       moves), and most of the wood is far off at any moment. */
    const lo = `<path class="rk-tw-ink" d="${trunkD}"/><path class="rk-tw-base" d="${allBough}"/>`
      + `<path class="rk-tw-wash" d="${allBough}"/><path class="rk-tw-line" d="${allLine}"/>`;
    return { hi: out, lo };
  }

  /* The things that stand in one track, face on, in Felix's own units (he's
     about 30 wide). Solid outlines and the heaviest line in the picture:
     whatever you must not run into has to win against the wood behind it. */
  const STAND = {
    rock: `<path class="st-fill" d="M-30,1 L-32,-19 L-20,-43 L2,-52 L22,-42 L33,-18 L30,1 Z"/>
      <path class="st-shade" d="M2,-52 L22,-42 L33,-18 L30,1 L9,1 L13,-20 Z"/><path class="st-line" d="M-30,1 L-32,-19 L-20,-43 L2,-52 L22,-42 L33,-18 L30,1 Z"/>
      <path class="st-thin" d="M2,-52 L13,-20 L9,1 M-20,-43 L-12,-22 L13,-20 M-32,-19 L-12,-22"/><path class="st-red" d="M-36,3 L36,3"/>`,
    snowman: `<path class="st-thin" d="M-15,-44 L-36,-58 M-30,-54 L-34,-48 M15,-44 L36,-56 M31,-53 L37,-49"/>
      <circle class="st-body" cx="0" cy="-20" r="22"/><circle class="st-body" cx="0" cy="-49" r="15.5"/><circle class="st-body" cx="0" cy="-72" r="11.5"/>
      <path class="st-red" d="M-11,-61 C-4,-57 4,-57 11,-61 M7,-59 L10,-46"/><path class="st-ink" d="M-10,-81 L10,-81 L8,-94 L-8,-94 Z M-14,-82 L14,-82 L14,-79 L-14,-79 Z"/>
      <circle class="st-ink" cx="-4" cy="-74" r="1.6"/><circle class="st-ink" cx="4" cy="-74" r="1.6"/><path class="st-red" d="M0,-71 L6,-69"/>
      <circle class="st-ink" cx="0" cy="-52" r="1.5"/><circle class="st-ink" cx="0" cy="-45" r="1.5"/>`,
    deer: `<path class="st-line" d="M-11,-30 L-12,0 M-5,-28 L-5,0 M5,-28 L5,0 M11,-30 L12,0"/>
      <path class="st-body" d="M-16,-40 C-17,-56 -9,-64 0,-64 C9,-64 17,-56 16,-40 C12,-26 -12,-26 -16,-40 Z"/>
      <path class="st-body" d="M-6,-60 L-7,-80 L7,-80 L6,-60 Z"/><path class="st-body" d="M-8,-88 C-9,-96 9,-96 8,-88 L4.5,-74 L-4.5,-74 Z"/>
      <path class="st-body" d="M-8,-90 C-16,-96 -21,-93 -20,-89 C-17,-86 -12,-86 -8,-87 Z M8,-90 C16,-96 21,-93 20,-89 C17,-86 12,-86 8,-87 Z"/>
      <path class="st-line" d="M-4,-94 C-8,-104 -17,-106 -17,-120 M-11,-104 L-20,-107 M-15,-111 L-9,-117 M4,-94 C8,-104 17,-106 17,-120 M11,-104 L20,-107 M15,-111 L9,-117"/>
      <circle class="st-ink" cx="-4.6" cy="-87" r="1.7"/><circle class="st-ink" cx="4.6" cy="-87" r="1.7"/><ellipse class="st-ink" cx="0" cy="-76" rx="3.4" ry="2.4"/>`,
    cone: `<path class="st-ink" d="M0,-25 C11,-21 14,-9 8,0 L-8,0 C-14,-9 -11,-21 0,-25 Z"/><path class="st-cut" d="M-9,-7 L0,-2 L9,-7 M-10,-13 L0,-8 L10,-13 M-7,-18 L0,-14 L7,-18"/>`,
  };

  /* Is a spot in the woods actually clear of the trail? A tree set off one
     side near a corner can end up standing on the trail after it. */
  function clearOfTrail(wx, wz, s) {
    for (let d = -160; d <= 160; d += STEP) {
      const a = trackAt(s + d);
      if (Math.hypot(a.x - wx, a.z - wz) < HALF_W + 14) return false;
    }
    return true;
  }

  function build() {
    root = document.createElement("div");
    root.id = "runner";
    root.hidden = true;
    root.innerHTML = `
      <div id="rkBack" aria-hidden="true"></div>
      <svg id="rkSvg" aria-hidden="true">
        <rect id="rkSky" x="0" y="0" width="100%" height="100%"/>
        <g id="rkFar"></g>
        <path id="rkTrail" class="rk-trail"/>
        <path id="rkEdgeL" class="rk-edge"/>
        <path id="rkEdgeR" class="rk-edge"/>
        <path id="rkMid" class="rk-lane"/>
        <path id="rkCliff" class="rk-cliff"/><path id="rkPlanks" class="rk-planks"/>
        <path id="rkPebbles" class="rk-pebble"/>
        <path id="rkTuftsFar" class="rk-tuft rk-tuft-far"/>
        <path id="rkTufts" class="rk-tuft"/>
        <g id="rkFlats"></g>
        <g id="rkTrees"></g>
        <g id="rkObs"></g>
        <g id="rkSigns"></g>
        <g id="rkBest1" class="rk-flag" style="display:none"><path class="rk-ink rk-thick" d="M0,0 L0,-58"/><path class="rk-flag-cloth" d="M0,-58 L34,-49 L0,-38 Z"/><text x="0" y="-66" text-anchor="middle">best</text></g>
        <g id="rkBones"></g>
        <g id="rkSquirrel">${SQUIRREL}</g>
        <ellipse id="rkShadow" class="rk-shadow" cx="0" cy="0" rx="15.5" ry="4.2"/>
        <g id="rkDust" class="rk-dust">
          <circle r="4" style="--dx:-16px;--dy:-5px"/><circle r="3.2" style="--dx:15px;--dy:-6px"/>
          <circle r="2.6" style="--dx:-7px;--dy:-10px"/><circle r="3" style="--dx:8px;--dy:-11px"/>
        </g>
        <g id="rkDog">${DOG_RUN}</g>
        <g id="rkDogSploot">${DOG_SPLOOT}</g>
        <g id="rkDogFront">${DOG_FRONT}</g>
        <g id="rkObsNear"></g>
        <path id="rkSnow" class="rk-snow"/>
        <path id="rkShards" class="rk-shards"/>
        <path id="rkRush" class="rk-rush"/>
      </svg>
      <p class="rk-dist"><span id="rkDist">0</span> m</p>
      <p class="rk-pb" id="rkPB" hidden></p>
      <p class="rk-bones" aria-hidden="true"><svg viewBox="-13 -7 26 14"><path d="${BONE}"/></svg><span id="rkBoneN">0</span><i class="rk-meter"><b id="rkMeter"></b></i></p>
      <button class="rk-quit" id="rkQuit" aria-label="Call Felix back and return to the map">esc</button>
      <p class="rk-shout" id="rkShout" hidden></p>
      <p class="rk-tip" id="rkTip" hidden></p>
      <div class="rk-over" id="rkOver" hidden>
        <div class="rk-stamp">
          <p class="rk-over-why" id="rkWhy"></p>
          <p class="rk-over-dist"><span id="rkFinal">0</span> m</p>
          <p class="rk-over-best" id="rkBest"></p>
          <button class="rk-call" id="rkAgain">go again</button>
          <div class="rk-timer"><i id="rkTimerBar"></i></div>
        </div>
      </div>
      <p class="rk-help">← → steer and turn · ↑ jump · ↓ sploot</p>
    `;
    document.body.appendChild(root);

    svg = $("#rkSvg", root);
    Lr = {
      far: $("#rkFar", root), back: $("#rkBack", root), trail: $("#rkTrail", root),
      edgeL: $("#rkEdgeL", root), edgeR: $("#rkEdgeR", root), mid: $("#rkMid", root),
      trees: $("#rkTrees", root), obs: $("#rkObs", root), obsNear: $("#rkObsNear", root), flats: $("#rkFlats", root), signs: $("#rkSigns", root),
      dog: $("#rkDog", root), sploot: $("#rkDogSploot", root), front: $("#rkDogFront", root),
      sq: $("#rkSquirrel", root), shout: $("#rkShout", root), tip: $("#rkTip", root),
      bar: $("#rkTimerBar", root), bones: $("#rkBones", root), boneN: $("#rkBoneN", root), meter: $("#rkMeter", root),
      cliff: $("#rkCliff", root), planks: $("#rkPlanks", root), snow: $("#rkSnow", root),
      flag: $("#rkBest1", root), shards: $("#rkShards", root), rush: $("#rkRush", root),
      shadow: $("#rkShadow", root), dust: $("#rkDust", root),
      tufts: $("#rkTufts", root), tuftsFar: $("#rkTuftsFar", root), pebbles: $("#rkPebbles", root),
      // everything that keeps time with his stride, so it all speeds up together
      legs: root.querySelectorAll(".rk-lf1, .rk-lf2, .rk-lb1, .rk-lb2, .rk-bob, .rk-ear-l, .rk-ear-r"),
    };
    distEl = $("#rkDist", root);
    pbEl = $("#rkPB", root);
    overBox = $("#rkOver", root);

    for (let i = 0; i < TREE_N; i++) {
      const g = ns("g", { class: "rk-tree" });
      Lr.trees.prepend(g);
      trees.push({ el: g, s: 0, side: 1, off: 0, ok: true });
    }
    for (let i = 0; i < 26; i++) Lr.bones.appendChild(ns("path", { class: "rk-bone", d: BONE, style: "display:none" }));
    for (let i = 0; i < MARK_N; i++) marks.push({ s: 0, off: 0, kind: 0 });
    for (let i = 0; i < 4; i++) {
      const g = ns("g", { class: "rk-sign" });
      g.appendChild(ns("path", { d: "M0,0 L0,-46", class: "rk-ink rk-thick" }));
      g.appendChild(ns("path", { d: "M-30,-76 L18,-76 L34,-62 L18,-48 L-30,-48 Z", class: "rk-sign-board" }));
      g.appendChild(ns("path", { d: "M-16,-62 L8,-62 M0,-70 L10,-62 L0,-54", class: "rk-sign-arrow" }));
      g.style.display = "none";
      Lr.signs.appendChild(g);
    }
    // a pool up the trail, and a few for the ones he has just cleared (see draw)
    for (let i = 0; i < 27; i++) {
      const g = ns("g", { class: "rk-obst" });
      g.innerHTML = `
        <g class="ob-log">
          <path class="log-body"/>
          <path class="log-grain"/>
          <path class="log-cap-l"/><path class="log-cap-r"/>
          <path class="log-ring-l"/><path class="log-ring-r"/>
        </g>
        <g class="ob-branch">
          <path class="br-trunk"/>
          <path class="br-limb"/>
          <path class="br-twigs"/>
          <path class="br-fol-base"/><path class="br-fol"/>
        </g>
        <g class="ob-flat"><path class="fl-fill"/><path class="fl-line"/><path class="fl-in"/></g>
        <g class="ob-stand"><g></g><g></g><g></g></g>`;
      g.style.display = "none";
      (i < 15 ? Lr.obs : i < 20 ? Lr.obsNear : Lr.flats).appendChild(g);
    }

    $("#rkQuit", root).addEventListener("click", () => startRecall());
    $("#rkAgain", root).addEventListener("click", () => { clearTimeout(overTimer); reset(); });

    if (TOUCH.matches) {
      // no keyboard here: the footer teaches swipes, and "esc" would be a lie
      $(".rk-help", root).textContent = "swipe ← → steer and turn · ↑ jump · ↓ sploot";
      $("#rkQuit", root).textContent = "✕";
    }
  }

  /* The camera's numbers (FOCAL, CAM_BACK, CAM_HEIGHT) are in pixels, and put
     Felix's feet 352px below the horizon whatever the screen. On anything
     under about 600px tall (a small phone, any phone on its side) that was
     off the bottom: paws missing, or only his ears showing. So a short
     screen gets a page MIN_H tall to draw on, scaled down to fit; the
     picture is the same one, smaller. */
  const MIN_H = 700;
  let farT = 0;
  function measure() {
    const r = root.getBoundingClientRect();
    const w = Math.max(320, Math.round(r.width)), h = Math.max(360, Math.round(r.height));
    const k = h < MIN_H ? MIN_H / h : 1;
    W = Math.round(w * k); H = Math.round(h * k);
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    cx = W / 2; horizonY = H * 0.40;
    // the skyline strip is laid out in the same page units, so it scales too
    Lr.back.style.cssText = k === 1 ? ""
      : `right:auto;bottom:auto;width:${W}px;height:${H}px;transform-origin:0 0;transform:scale(${(1 / k).toFixed(5)})`;
    /* the ranges are the costly part (20-odd ms and half a megabyte of
       markup): once the window has stopped moving, not on every event of a
       drag */
    clearTimeout(farT);
    farT = setTimeout(drawFar, 140);
  }

  /* The skyline is the ski game's own ranges (alps.js), as a strip exactly
     one full turn (2π × FOCAL px) long, so it comes round again when he
     does — and it slides across as the trail bends, which the old static
     zigzag never did. It lives in its own <svg> moved by a CSS transform,
     so turning composites instead of repainting every peak. Until alps.js
     has arrived, the old pencil zigzag stands in. */
  let band = null, bandP = 0, bandK = 1, bandX0 = 0, bandTx = NaN, bandFor = "";
  function drawFar() {
    clearTimeout(farT);
    // same page, same ranges: a second run doesn't draw them again
    if (band && bandFor === W + "x" + H) { placeBand(); return; }
    Lr.far.replaceChildren();
    Lr.back.replaceChildren();
    band = null; bandTx = NaN;
    if (window.Alps && Alps.band) {
      const hs = clamp(H / 900, 0.75, 1.25) * 0.52;
      const extra = Math.ceil((W + 700) / 520) + 1;
      // the far peaks, the nearer range, and a band of forested hills along
      // the horizon itself so the land doesn't stop dead at the skyline
      const b = Alps.band(7919, { chunks: 6, extra, VH: H,
        layers: { far: { hs }, mid: { hs: hs * 0.85 }, near: { hs: hs * 0.95 } } });
      bandK = (TAU * FOCAL) / b.period;
      bandP = TAU * FOCAL;
      const u0 = -2 * b.cw, uw = (2 + 6 + extra) * b.cw, hgt = horizonY + 6;
      bandX0 = u0 * bandK;
      band = ns("svg", {
        class: "rk-band", width: F1(uw * bandK), height: F1(hgt),
        viewBox: `${u0} ${F1(-horizonY / bandK)} ${uw} ${F1(hgt / bandK)}`,
      });
      band.innerHTML = `<g class="sk-alp-far" transform="translate(0,${F1(-H * 0.035 / bandK)})">${b.layers.far}</g>`
        + `<g class="sk-alp-mid">${b.layers.mid}</g><g class="sk-alp-near">${b.layers.near}</g>`;
      Lr.back.appendChild(band);
      bandFor = W + "x" + H;
      placeBand();
      return;
    }
    for (const [depth, cls] of [[0.55, "rk-far rk-far-back"], [1, "rk-far"]]) {
      const peaks = []; let x = -40, i = depth * 100;
      while (x < W + 40) {
        const w = 70 + wob(i, 130), h = (22 + wob(i + 7, 62)) * depth;
        peaks.push(`L${(x + w * 0.45).toFixed(0)},${(horizonY - h).toFixed(0)} L${(x + w).toFixed(0)},${horizonY.toFixed(0)}`);
        x += w; i++;
      }
      Lr.far.appendChild(ns("path", { d: `M-40,${horizonY} ${peaks.join(" ")}`, class: cls }));
    }
    Lr.far.appendChild(ns("path", { d: `M0,${horizonY.toFixed(1)} L${W},${horizonY.toFixed(1)}`, class: "rk-horizon" }));
  }
  // a direction you face is a place on the strip: turn right, it slides left
  function placeBand() {
    if (!band) return;
    let tx = -((camYaw * FOCAL) % bandP);
    if (tx > 0) tx -= bandP;
    tx = Math.round(tx * 2) / 2;
    if (tx === bandTx) return;
    bandTx = tx;
    band.style.transform = `translate3d(${(tx + bandX0).toFixed(1)}px,0,0)`;
  }

  function placeTree(t, s, i) {
    t.s = s;
    const seed = s * 0.37 + i * 7.1;
    const place = ZONES[zoneAt(s)], kinds = place.trees;
    const kind = kinds[Math.floor(wob(seed, kinds.length))];
    const small = kind === "bush" || kind === "rock";
    t.side = wob(seed + 3, 1) < 0.5 ? -1 : 1;
    // most trees crowd the trail's edge; a few stand back to give the wood depth
    const back = wob(seed + 5, 1);
    t.off = HALF_W + (small ? 7 + back * 26 : 12 + back * back * 130);
    const a = trackAt(s), rx = Math.cos(a.th), rz = -Math.sin(a.th);
    t.wx = a.x + rx * t.off * t.side;
    t.wz = a.z + rz * t.off * t.side;
    t.ok = wob(seed + 9, 1) < place.wood && clearOfTrail(t.wx, t.wz, s);
    const art = t.ok ? treeArt(kind, seed) : "";
    // firs come in two levels of detail; everything else is simple already
    t.el.innerHTML = typeof art === "string" ? art
      : `<g class="rk-lod-hi">${art.hi}</g><g class="rk-lod-lo">${art.lo}</g>`;
    t.hi = t.el.querySelector(".rk-lod-hi");
    t.lo = t.el.querySelector(".rk-lod-lo");
    t.near = null;
  }
  // a pebble on the trail, or a tuft of grass along its edges
  function placeMark(m, s, i) {
    m.s = s;
    const r = wob(s * 0.53 + i * 2.7, 1);
    const z = zoneAt(s);
    if (r < (z === "creek" ? 0.6 : z === "pass" ? 0.08 : 0.26)) { m.kind = 1; m.off = (wob(s * 0.91 + i, 2) - 1) * HALF_W * 0.8; }
    else if (z === "ridge" || (z === "pass" && r < 0.7)) { m.kind = 2; }      // bare rock, deep snow: nothing grows
    else { m.kind = 0; m.off = (r < 0.63 ? -1 : 1) * (HALF_W + 1 + wob(s * 0.77 + i, 17)); }
  }

  /* ---------- a run ---------- */

  function reset() {
    resetTrack();
    pS = prevS = 0; speed = 0;
    jumpT = duckT = dropT = -1; early = null;
    boneN = meter = 0; zoomT = zoomK = graceT = 0;
    dip = dipV = squash = 0; cardT = -1; lastFlag = 0;
    lane = laneX = laneV = camLat = slowT = sink = 0; clock = 0; wentIn = null;
    zoneNow = "woods"; nightNow = startNight; root.classList.toggle("rk-night", nightNow);
    shoutT = 0; shards = []; Lr.shards.setAttribute("d", "");
    root.classList.remove("rk-zoom", "rk-hit");
    showBones();
    squirrel = { s: 90, off: 0, gone: false, fade: 1 };
    const a = trackAt(0);
    px = a.x; pz = a.z; pth = a.th;
    camYaw = pth;
    camX = px - Math.sin(camYaw) * CAM_BACK;
    camZ = pz - Math.cos(camYaw) * CAM_BACK;
    trees.forEach((t, i) => placeTree(t, 60 + i * TREE_GAP + wob(i * 1.3, 14), i));
    // farthest first in the DOM, so nearer trees stand in front of farther ones
    trees.slice().sort((a, b) => b.s - a.s).forEach((t) => Lr.trees.appendChild(t.el));
    marks.forEach((m, i) => placeMark(m, -40 + i * MARK_GAP, i));
    Lr.dust.classList.remove("on");
    overBox.hidden = true;
    root.classList.remove("rk-done");
    taught = {}; tipT = 0; Lr.tip.hidden = true;
    distEl.textContent = "0";
    pbMark = best();
    pbBeaten = false;
    pbEl.hidden = pbMark <= 0;                 // "best 0 m" is just noise
    pbEl.textContent = `best ${pbMark} m`;
    pbEl.classList.remove("rk-pb-hit");
    Lr.shout.hidden = false;
    Lr.shout.textContent = "after him!";
    setMode("intro");
    lastT = performance.now();
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(tick);
  }

  function setMode(m) { mode = m; modeT = 0; root.dataset.mode = m; }

  /* ---------- input ---------- */

  function turn(dir) {
    if (mode !== "run") return;
    const c = turnReady();
    if (c && dir === c.dir) { c.taken = true; buzz(10); return; }
    const to = clamp(lane + dir, -1, 1);
    if (to === lane) { laneV += dir * 60; return; }       // already at the edge: a shrug, not a fall
    lane = to; buzz(6);
  }
  function jump() {
    if (mode !== "run") return;
    if (jumpT >= 0 || dropT >= 0) { early = jump; earlyT = EARLY; return; }
    duckT = -1; jumpT = 0; early = null; squash = 0.5; buzz(8);
  }
  function duck() {
    if (mode !== "run") return;
    if (dropT >= 0) return;
    if (jumpT >= 0) { dropFrom = lift(); dropT = 0; jumpT = -1; early = null; buzz(8); return; }
    if (duckT >= 0) { early = duck; earlyT = EARLY; return; }
    duckT = 0; early = null; buzz(8);
  }

  function onKey(e) {
    // leave the browser's own shortcuts alone (Cmd+S, Ctrl+A...)
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    /* Esc is ours while the run is up: the second press ends the game inside
       this very handler, and without preventDefault the same keystroke went on
       to the map, which (no game running any more) opened Contents. A held
       Esc is still one press. */
    if (e.key === "Escape") { e.preventDefault(); if (!e.repeat) startRecall(); return; }
    /* on the "go again" card the jump keys take the offer, after a beat so
       the press that was meant for the log doesn't skip the card */
    if (mode === "over") {
      if (/^Arrow|^Enter$| $|^[wasdWASD]$/.test(e.key)) e.preventDefault();
      if (/^(Enter| |ArrowUp|w|W)$/.test(e.key) && !e.repeat && modeT > 0.6) {
        clearTimeout(overTimer); reset();
      }
      return;
    }
    /* a held key auto-repeats; one press is one action, or holding an arrow
       through a corner turns again at the next one and calls it wrong way */
    if (e.repeat) { if (/^Arrow| $|^[wasdWASD]$/.test(e.key)) e.preventDefault(); return; }
    switch (e.key) {
      case "ArrowLeft": case "a": case "A": turn(-1); break;
      case "ArrowRight": case "d": case "D": turn(1); break;
      case "ArrowUp": case "w": case "W": case " ": jump(); break;
      case "ArrowDown": case "s": case "S": duck(); break;
      default: return;
    }
    e.preventDefault();
  }
  /* Touch: the gesture fires the moment the finger has travelled far enough —
     mid-swipe, finger still down. Waiting for the lift (the old way) added a
     beat of lag that felt unfair at speed. One action per touch; whatever the
     finger does after the swipe registers is ignored until it lifts. */
  let tx = null, ty = null, swiped = false;
  const SWIPE_PX = 28;

  function classifySwipe(dx, dy) {
    if (Math.abs(dx) > Math.abs(dy)) turn(dx > 0 ? 1 : -1);
    else if (dy < 0) jump(); else duck();
  }
  function onTouchStart(e) {
    const t = e.changedTouches[0];
    tx = t.clientX; ty = t.clientY; swiped = false;
  }
  function onTouchMove(e) {
    e.preventDefault();               // no pull-to-refresh, no rubber-banding
    if (tx === null || swiped) return;
    const t = e.changedTouches[0], dx = t.clientX - tx, dy = t.clientY - ty;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_PX) return;
    swiped = true;
    classifySwipe(dx, dy);
  }
  function onTouchEnd(e) {
    // a quick flick can lift before any touchmove crossed the threshold
    if (tx === null || swiped) { tx = ty = null; return; }
    const t = e.changedTouches[0], dx = t.clientX - tx, dy = t.clientY - ty;
    tx = ty = null;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_PX) return;
    classifySwipe(dx, dy);
  }

  /* ---------- frame ---------- */

  const lift = () => dropT >= 0 ? dropFrom * (1 - Math.pow(clamp(dropT / DROP_S, 0, 1), 2)) : jumpT < 0 ? 0
    : JUMP_LIFT * Math.sin(Math.PI * clamp(jumpT / (JUMP_MS / 1000), 0, 1));
  /* A jump or a sploot runs its course whatever happens to the run. They
     used to advance only while running, so catching a branch (always in
     mid-air) left him hanging above his shadow for the whole of the card,
     then dropped him to the ground in one frame when he was called back. */
  function airborne(dt) {
    if (jumpT >= 0) { jumpT += dt; if (jumpT > JUMP_MS / 1000) { jumpT = -1; if (mode !== "recall") touch(); } }
    if (dropT >= 0) { dropT += dt; if (dropT > DROP_S) { dropT = -1; if (mode === "run") duckT = 0; if (mode !== "recall") touch(); } }
    if (duckT >= 0) { duckT += dt; if (duckT > DUCK_MS / 1000) duckT = -1; }
    if (early) {
      earlyT -= dt;
      if (earlyT <= 0 || mode !== "run") early = null;
      else if (jumpT < 0 && dropT < 0 && (duckT < 0 || early === jump)) early();   // up gets him out of a sploot
    }
  }
  // paws down: dust, a give in the legs, and the camera takes the weight
  function touch() { poof(); squash = -1; dipV -= 34; buzz(7); }

  function showBones() {
    Lr.boneN.textContent = boneN;
    Lr.meter.style.transform = `scaleX(${(zoomT > 0 ? zoomT / ZOOM_S : meter / ZOOM_AT).toFixed(3)})`;
  }
  function collect(low, high) {
    for (const b of bones) {
      if (b.got || b.s > pS || b.s <= prevS || Math.abs(b.x - laneX) > 8.5) continue;
      if (b.y + BONE_R < low || b.y - BONE_R > high) continue;
      b.got = modeT; boneN++; buzz(5);
      if (zoomT <= 0 && ++meter >= ZOOM_AT) startZoom("zoomies!");
      if (boneN >= 4 && tipT <= 0 && !quiet && !newest()) say("bones", "fill the bone meter and he gets the zoomies", 3);
      showBones();
    }
  }
  let shoutT = 0, puffT = 0;
  function shout(text, secs) {
    if (quiet) return;
    Lr.shout.textContent = text; Lr.shout.hidden = false; shoutT = secs;
    if (!REDUCED.matches) Lr.shout.animate([{ scale: 0.6, opacity: 0 }, { scale: 1.12, opacity: 1, offset: 0.55 }, { scale: 1, opacity: 1 }], { duration: 260, easing: "ease-out" });
  }

  /* Teach each control the first time it's actually needed, rather than
     dumping the lot on a title card nobody reads. */
  let taught = {}, tipT = 0;
  function say(key, text, secs) {
    if (taught[key]) return;
    taught[key] = true;
    Lr.tip.textContent = text;
    Lr.tip.hidden = false;
    tipT = secs;
  }
  /* Each thing is explained the first time one is on its way, ahead of
     whatever tip is still up: waiting its turn, "jump the log" arrived along
     with the log. */
  const LESSONS = {
    rock:    ["← → to step round", "swipe ← → to step round"],
    snowman: ["← → to step round", "swipe ← → to step round"],
    log:     ["↑ to jump the log", "swipe up to jump the log"],
    branch:  ["↓ to sploot under the branch", "swipe down to sploot under"],
    trunk:   ["too big to jump: go round", "too big to jump: go round"],
    stream:  ["↑ over the water", "swipe up, over the water"],
    pit:     ["mind the gap", "mind the gap"],
    roller:  ["it's rolling! ↑ over it", "it's rolling! swipe up"],
  };
  const newest = () => obstacles.find((o) => !o.passed && LESSONS[o.kind] && !taught[o.kind] && o.s - pS > 40 && o.s - pS < SEE_AHEAD);
  function teach() {
    if (quiet) return;
    const sw = TOUCH.matches ? 1 : 0;   // thumbs get swipe words, not key glyphs
    const o = newest();
    if (o) {
      if (o.kind === "rock") taught.snowman = true;
      if (o.kind === "snowman") taught.rock = true;
      say(o.kind, LESSONS[o.kind][sw], 2.6);
      return;
    }
    if (tipT > 0) return;
    // the whole scheme up front, then each one again when it first matters
    if (!taught.all) {
      say("all", sw ? "swipe ← → to steer and turn\n↑ jump · ↓ sploot" : "← → steer and turn · ↑ jump · ↓ sploot", 4);
    } else if (!taught.corner && turnReady()) {
      say("corner", sw ? "swipe the way the arrow points" : "← → the way the arrow points", 2.6);
    }
  }

  /* ---------- the squirrel, again ---------- */

  function updateHunt(dt) {
    if (!hunt && hunts.length && pS >= hunts[0].s0) {
      hunt = { ...hunts.shift(), lead: 215, lane: Math.random() < 0.5 ? -1 : 1, x: 0, hop: 1.2, drop: 0.9, t: 0 };
      hunt.x = hunt.lane * 60;                    // out of the trees
      shout("it's him!", 1.4); buzz([10, 30, 10]);
    }
    const h = hunt;
    if (!h) return;
    h.t += dt;
    h.x += (h.lane * LANE - h.x) * Math.min(1, dt * 7);
    // on his track you gain on him; off it he pulls away
    const on = Math.abs(h.x - laneX) < 8 && slowT <= 0;
    h.lead = Math.min(260, h.lead + (on ? -31 : 9) * dt - 60 * zoomK * dt);
    if ((h.hop -= dt) <= 0) {
      h.hop = rand(1.0, 1.7);
      h.lane = h.lane ? 0 : Math.random() < 0.5 ? -1 : 1;
    }
    const s = pS + h.lead;
    if ((h.drop -= dt) <= 0) {
      h.drop = rand(0.95, 1.4);
      // only with time to see it, and never on a corner
      if (h.lead > speed * 0.62 && !corners.some((c) => s > c.s - speed * 0.6 && s < c.s + speed * 0.6)) {
        const lanes = [0, 0, 0]; lanes[Math.round(h.x / LANE) + 1 | 0] = 1;
        obstacles.push({ s, kind: "cone", lanes, len: 0, side: 1, seed: h.t, passed: false });
        obstacles.sort((a, b) => a.s - b.s);
      }
    }
    if (h.lead < 17 && on) {
      hunt = null; boneN += 10; startZoom("gotcha!"); showBones();
    } else if (pS > h.s1) { hunt = null; shout("next time…", 1.2); }
  }
  function startZoom(word) {
    meter = 0; zoomT = ZOOM_S;
    root.classList.add("rk-zoom"); shout(word, 1.3); buzz([20, 40, 20, 40, 40]);
  }

  // a puddle, a pine cone: it costs you, it doesn't end you
  function stumble(o) {
    slowT = 0.75; dipV -= 44; squash = -0.8; buzz([18, 30, 18]);
    const lost = Math.min(boneN, 3);
    boneN -= lost; meter = Math.max(0, meter - 3); showBones();
    if (shoutT <= 0) shout(KIND[o.kind].soft, 0.7);
    throwShards(o.kind === "puddle" ? 12 : 6, 380, o.kind === "puddle");
  }

  // is he in it? lane, height, and (for holes) how far along
  function hits(o, x, low, high) {
    const k = KIND[o.kind];
    if (high <= k.y0 || low >= k.y1) return false;
    return o.lanes.some((on, i) => on && Math.abs(x - (i - 1) * LANE) < 8.2);
  }

  function tick(now) {
    const dt = Math.min((now - lastT) / 1000, 0.05);
    lastT = now;
    if (!step(dt)) return;
    draw(dt);
    drawShards(dt); drawRush();
    raf = requestAnimationFrame(tick);
  }

  function step(dt) {
    modeT += dt; clock += dt;
    if (tipT > 0) { tipT -= dt; if (tipT <= 0) Lr.tip.hidden = true; }

    if (mode === "intro") {
      const t = clamp(modeT / (INTRO_MS / 1000), 0, 1);
      speed = SPEED_0 * t * t;                 // he winds up
      pS += speed * dt;
      /* It outruns him straight up the trail and fades into the distance —
         veering off to one side while he carried on made no sense. */
      squirrel.s = pS + lerp(70, 430, t * t);
      squirrel.off = Math.sin(modeT * 5.2) * 7 * (1 - t);
      squirrel.fade = clamp(1 - (t - 0.45) / 0.5, 0, 1);
      if (t >= 1) { squirrel.gone = true; Lr.shout.hidden = true; setMode("run"); }
    } else if (mode === "run") {
      if (zoomT > 0) {
        zoomT -= dt; showBones();
        if ((puffT -= dt) <= 0) { puffT = 0.2; if (jumpT < 0) poof(); }
        if (zoomT <= 0) { root.classList.remove("rk-zoom"); graceT = 1.1; }
      } else if (graceT > 0) graceT -= dt;
      const wild = zoomT > 0 || graceT > 0;       // nothing stops him, and a beat after to find your feet
      zoomK += ((zoomT > 0 ? 1 : 0) - zoomK) * Math.min(1, dt * 5);
      if (slowT > 0) slowT -= dt;
      const want = speedAt(pS) * (1 + ZOOM_SPEED * zoomK) * (slowT > 0 ? 0.72 : 1);
      speed += (want - speed) * Math.min(1, dt * 9);
      prevS = pS; pS += speed * dt;
      extend();
      airborne(dt);

      teach();
      updateHunt(dt);
      const zn = zoneAt(pS);
      if (zn !== zoneNow) { zoneNow = zn; if (shoutT <= 0 && !hunt) shout(ZONES[zn].say, 1.5); }
      // day into night and back, a long minute at a time
      const dark = startNight !== (Math.floor(timeAt(pS) / 62) % 2 === 1);
      if (dark !== nightNow) { nightNow = dark; root.classList.toggle("rk-night", dark); }

      const c = corners[ci];
      if (c && wild && !c.taken && pS > c.s - 10) c.taken = true;
      if (c) { if (c.taken) ci++; else if (pS > c.s + 12) finish("missed the turn"); }

      if (mode === "run") {
        const low = lift(), high = low + (duckT >= 0 ? DUCK_H : STAND_H);
        collect(low, high);
        for (const o of obstacles) {
          if (o.s > pS) break;
          if (o.passed) continue;
          if (o.s + o.len <= prevS) { o.passed = true; continue; }
          if (!hits(o, laneX, low, high)) { if (!o.len) o.passed = true; continue; }
          o.passed = true;
          if (KIND[o.kind].soft) { if (!wild) stumble(o); continue; }
          if (wild) { if (!o.len) { o.burst = true; throwShards(12, 620); buzz(22); dipV -= 26; } continue; }
          o.hit = true;
          wentIn = o.kind === "pit" || o.kind === "stream" ? o : null;
          finish(KIND[o.kind].why);
          if (o.kind === "stream") throwShards(20, 520, true);
          break;
        }
      }
      const metresNow = Math.floor(pS / 4);
      if (distEl.textContent !== String(metresNow)) distEl.textContent = metresNow;
      const flag = Math.floor(metresNow / 250);
      if (flag > lastFlag) { lastFlag = flag; if (shoutT <= 0) { shout(`${flag * 250} m!`, 1.1); buzz(12); } }
      if (pbMark > 0 && !pbBeaten && metresNow > pbMark) {
        pbBeaten = true;                        // once, not every frame
        shout("new best!", 1.4); buzz([12, 40, 24]);
        pbEl.textContent = "new best!";
        pbEl.classList.add("rk-pb-hit");
      }
    } else if (mode === "over") {
      airborne(dt);
      zoomK += (0 - zoomK) * Math.min(1, dt * 5);
      if (hunt) { hunt.t += dt; hunt.lead += 230 * dt; if (hunt.lead > SEE_AHEAD) hunt = null; }   // and he's away
      if (cardT >= 0) { cardT -= dt; if (cardT < 0) showCard(); }
    } else if (mode === "recall") {
      airborne(dt);
      const t = clamp(modeT / (RECALL_MS / 1000), 0, 1);
      if (t >= 1) { quit(); return false; }
    }

    if (shoutT > 0 && mode !== "recall") { shoutT -= dt; if (shoutT <= 0) Lr.shout.hidden = true; }
    squash += (0 - squash) * Math.min(1, dt * 11);
    if (!REDUCED.matches) {           // a spring under the camera, only ever a nudge
      dipV += (-dip * 420 - dipV * 26) * dt; dip += dipV * dt;
    }
    if (mode !== "recall") {
      /* across the tracks on a spring: quick off the mark, no wobble. In the
         snow there's less to push against. */
      const k = zoneNow === "pass" ? 210 : 420, damp = zoneNow === "pass" ? 23 : 36;
      laneV += ((lane * LANE - laneX) * k - laneV * damp) * dt;
      laneX += laneV * dt;
      camLat += (laneX * 0.6 - camLat) * Math.min(1, dt * 7);
      const camBack = CAM_BACK + 13 * zoomK;
      const a = trackAt(pS), rx = Math.cos(a.th), rz = -Math.sin(a.th);
      px = a.x + rx * laneX; pz = a.z + rz * laneX; pth = a.th;
      camYaw += wrapAngle(pth - camYaw) * Math.min(1, dt / CAM_SWING);
      camX = a.x + rx * camLat - Math.sin(camYaw) * camBack;
      camZ = a.z + rz * camLat - Math.cos(camYaw) * camBack;
    }
    return true;
  }

  /* A careful player: looks at the next few rows, picks the track that leaves
     the best way on, and presses the same four things you do. */
  let botT = 0;
  function botKey() {
    if (clock < botT) botT = 0;            // a new run
    if (mode !== "run" || clock - botT < 0.1) return;
    const press = (f, ...a) => { botT = clock; f(...a); };
    const rows = [];
    for (const o of obstacles) {
      if (o.s + o.len <= pS || o.s - pS > speed * 1.7) continue;
      const r = rows[rows.length - 1];
      if (r && Math.abs(r.s - o.s) < 3) r.all.push(o); else rows.push({ s: o.s, len: o.len, all: [o] });
    }
    const c = turnReady();
    if (c && (!rows.length || rows[0].s > c.s || c.s - pS < speed * 0.3)) { press(turn, c.dir); return; }
    if (!rows.length) return;
    // what each track asks of you at a row: 0 nothing, 1 a jump, 2 a sploot, 9 no way
    const ask = (r, l) => {
      let need = 0;
      for (const o of r.all) if (o.lanes[l + 1]) {
        const k = KIND[o.kind], n = k.y0 > 0 ? 2 : k.y1 > 20 ? 9 : 1;
        need = need && need !== n ? 9 : Math.max(need, n);
      }
      return need;
    };
    const cost = (i, from, was) => {
      if (i >= Math.min(rows.length, 4)) return [0, from];
      let best = [1e9, from];
      for (const l of [-1, 0, 1]) {
        const a = ask(rows[i], l);
        if (a === 9) continue;
        // two jumps too close to land between: better to have gone round one of them
        const cramped = i && a === 1 && was === 1 && (rows[i].s - rows[i - 1].s) / speed < 0.74 ? 6 : 0;
        const v = (a ? 0.8 : 0) + cramped + Math.abs(l - from) * 0.5 + cost(i + 1, l, a)[0];
        if (v < best[0]) best = [v, l];
      }
      return best;
    };
    const go = cost(0, lane)[1], r = rows[0], secs = (r.s - pS) / speed;
    // still over the last one? step across once you're past it
    // (not a change of heart right on top of something this track can deal with)
    if (go !== lane && (secs > 0.4 || ask(r, lane) === 9) && !(c && Math.sign(go - lane) === c.dir)) { press(turn, Math.sign(go - lane)); return; }
    const a = ask(r, lane);
    if (a === 1 && secs < (r.len ? 0.13 : 0.27) && jumpT < 0) press(jump);
    else if (a === 2 && secs < 0.16 && duckT < 0) press(duck);
  }

  function poof() {
    if (quiet) return;
    const g = project(px, pz, 0);
    if (!g) return;
    Lr.dust.setAttribute("transform", `translate(${P(g)}) scale(${(g.s * 0.24).toFixed(3)})`);
    Lr.dust.classList.remove("on");
    void Lr.dust.getBoundingClientRect();    // restart the puff
    Lr.dust.classList.add("on");
  }

  /* ---------- drawing ---------- */

  /* a quad that's thick at one end and thin at the other */
  function taper(a, b, wa, wb) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    return `M${(a.x + nx * wa).toFixed(1)},${(a.y + ny * wa).toFixed(1)}` +
           ` L${(b.x + nx * wb).toFixed(1)},${(b.y + ny * wb).toFixed(1)}` +
           ` L${(b.x - nx * wb).toFixed(1)},${(b.y - ny * wb).toFixed(1)}` +
           ` L${(a.x - nx * wa).toFixed(1)},${(a.y - ny * wa).toFixed(1)} Z`;
  }
  /* an ellipse as a path, so it can sit at any angle without a transform */
  function ovalPath(c, ux, uy, vx, vy) {
    const k = 0.5523;
    const p = (sx, sy) => `${(c.x + ux * sx + vx * sy).toFixed(1)},${(c.y + uy * sx + vy * sy).toFixed(1)}`;
    return `M${p(0, 1)} C${p(k, 1)},${p(1, k)},${p(1, 0)}` +
           ` C${p(1, -k)},${p(k, -1)},${p(0, -1)}` +
           ` C${p(-k, -1)},${p(-1, -k)},${p(-1, 0)}` +
           ` C${p(-1, k)},${p(-k, 1)},${p(0, 1)} Z`;
  }

  // how far across the trail its tracks reach
  function reach(m) {
    const a = m.indexOf(1), b = m.lastIndexOf(1);
    return [a === 0 ? -HALF_W : (a - 1) * LANE - 7, b === 2 ? HALF_W : (b - 1) * LANE + 7];
  }
  const GROUP = { log: ".ob-log", roller: ".ob-log", trunk: ".ob-log", branch: ".ob-branch",
                  stream: ".ob-flat", pit: ".ob-flat", puddle: ".ob-flat" };
  function drawObstacle(el, o) {
    // looked up once: this was a dozen searches per obstacle per frame
    const part = el._part || (el._part = {});
    const q = (c) => part[c] || (part[c] = el.querySelector(c));
    const group = GROUP[o.kind] || ".ob-stand";
    if (el._kind !== o.kind) {
      el._kind = o.kind;
      for (const g of [".ob-log", ".ob-branch", ".ob-flat", ".ob-stand"]) q(g).style.display = g === group ? "" : "none";
      el.setAttribute("class", "rk-obst rk-obst-" + o.kind);
      if (group === ".ob-stand") for (const g of q(".ob-stand").children) g.innerHTML = STAND[o.kind];
    }
    /* A roller is coming to meet him: drawn a third further off than it is,
       closing to exactly where it is as he gets there. So it looks and feels
       faster, and the timing of everything round it is untouched. */
    const s = o.kind === "roller" ? o.s + Math.max(0, o.s - pS) * 0.34 : o.s;

    if (group === ".ob-stand") {
      let seen = false;
      const gs = q(".ob-stand").children;
      for (let i = 0; i < 3; i++) {
        let x = (i - 1) * LANE, y = 0, lean = 0;
        if (o.lanes[i] && o.kind === "deer") {
          // bounds out of the trees, lands in its track, and freezes there staring at you
          const u = clamp((speed * 1.35 - (o.s - pS)) / (speed * 0.7), 0, 1);
          x = lerp(o.side * 62, x, u); y = u < 1 ? Math.abs(Math.sin(u * Math.PI * 3)) * 9 : 0; lean = u < 1 ? -o.side * 7 : 0;
        }
        const p = o.lanes[i] ? onTrail(s, x, y) : null;
        gs[i].style.display = p ? "" : "none";
        if (!p) continue;
        seen = true;
        gs[i].setAttribute("transform", `translate(${P(p)}) scale(${(p.s * 0.24 * (wob(o.seed + i, 1) < 0.5 && o.kind === "rock" ? -1 : 1)).toFixed(3)},${(p.s * 0.24).toFixed(3)})${lean ? ` rotate(${lean})` : ""}`);
      }
      el.style.display = seen ? "" : "none";
      return seen;
    }

    if (group === ".ob-flat") return drawFlat(el, o, q);

    const k = KIND[o.kind], band = { y0: k.y0, y1: o.kind === "trunk" ? 23 : k.y1 };
    const [x0, x1] = o.kind === "branch" ? [-HALF_W, HALF_W] : reach(o.lanes);
    const [bl, br] = span(s, band.y0, x0, x1);
    const [tl, tr] = span(s, band.y1, x0, x1);
    if (!bl || !br || !tl || !tr) { el.style.display = "none"; return false; }
    el.style.display = "";
    const isLog = group === ".ob-log";

    // the log's axis runs across the trail; "up" is the band's own height
    const A = midP(bl, tl), B = midP(br, tr);       // the two ends
    const upx = (tl.x - bl.x) / 2, upy = (tl.y - bl.y) / 2;
    const alongLen = Math.hypot(B.x - A.x, B.y - A.y) || 1;
    const ax = (B.x - A.x) / alongLen, ay = (B.y - A.y) / alongLen;

    if (isLog) {
      // trunk body, with the top bowed so it reads round rather than boxy
      const midTop = { x: (tl.x + tr.x) / 2 + upx * 0.22, y: (tl.y + tr.y) / 2 + upy * 0.22 };
      q(".log-body").setAttribute("d",
        `M${P(bl)} L${P(br)} L${P(tr)} Q${P(midTop)} ${P(tl)} Z`);
      // sawn ends: the single clearest signal that this is a log
      const capW = Math.max(2.2, alongLen * 0.055);
      q(".log-cap-l").setAttribute("d", ovalPath(A, ax * capW, ay * capW, upx, upy));
      q(".log-cap-r").setAttribute("d", ovalPath(B, ax * capW, ay * capW, upx, upy));
      q(".log-ring-l").setAttribute("d", ovalPath(A, ax * capW * 0.5, ay * capW * 0.5, upx * 0.5, upy * 0.5));
      q(".log-ring-r").setAttribute("d", ovalPath(B, ax * capW * 0.5, ay * capW * 0.5, upx * 0.5, upy * 0.5));
      // bark grain running the length
      let g = "";
      for (const [f0, f1, h0] of [[0.16, 0.42, 0.34], [0.52, 0.78, -0.22], [0.3, 0.62, -0.62]]) {
        // on a rolling one the grain comes over the top and down the front
        const h = o.kind === "roller" ? 0.9 - ((clock * 2.6 + h0 + 1) % 1.8) : h0;
        const s0 = lerpP(A, B, f0), s1 = lerpP(A, B, f1);
        g += `M${(s0.x + upx * h).toFixed(1)},${(s0.y + upy * h).toFixed(1)}` +
             ` L${(s1.x + upx * h).toFixed(1)},${(s1.y + upy * h).toFixed(1)} `;
      }
      q(".log-grain").setAttribute("d", g);
      q(".log-grain").setAttribute("stroke-width", Math.max(0.8, alongLen * 0.012).toFixed(1));
    } else {
      // the limb comes in off a tree at one side and thins as it reaches over
      const side = (Math.floor(o.s) % 2) ? 1 : -1;
      const root = side > 0 ? lerpP(A, B, 1.08) : lerpP(A, B, -0.08);
      const tip  = side > 0 ? lerpP(A, B, -0.04) : lerpP(A, B, 1.04);
      const thick = Math.max(2, Math.hypot(upx, upy) * 0.28);

      // a sagging spine, sampled so the taper curves instead of kinking
      const spine = [];
      for (let i = 0; i <= 7; i++) {
        const t = i / 7, p = lerpP(root, tip, t), sag = Math.sin(Math.PI * t) * 0.26;
        spine.push({ x: p.x - upx * sag, y: p.y - upy * sag });
      }
      const L2 = [], R2 = [];
      for (let i = 0; i < spine.length; i++) {
        const t = i / (spine.length - 1);
        const w = lerp(thick, thick * 0.26, t);
        const a2 = spine[Math.max(0, i - 1)], b2 = spine[Math.min(spine.length - 1, i + 1)];
        const dx = b2.x - a2.x, dy = b2.y - a2.y, len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len, ny = dx / len;
        L2.push({ x: spine[i].x + nx * w, y: spine[i].y + ny * w });
        R2.push({ x: spine[i].x - nx * w, y: spine[i].y - ny * w });
      }
      q(".br-limb").setAttribute("d",
        `M${L2.map(P).join(" L")} L${R2.reverse().map(P).join(" L")} Z`);

      /* The tree it grows from, standing just off the trail on that side —
         without one the limb floated, a plank in mid-air. */
      const [gl, gr] = span(o.s, 0), [ul, ur] = span(o.s, KIND.branch.y1 + 16);
      if (gl && gr && ul && ur) {
        const f = side > 0 ? 1.12 : -0.12;
        const foot = lerpP(gl, gr, f), top = lerpP(ul, ur, f);
        q(".br-trunk").setAttribute("d", taper(foot, top, thick * 1.5, thick * 0.9));
      } else q(".br-trunk").setAttribute("d", "");

      // twigs reaching up and out along the limb, each ending in a clump of leaves
      let tw = "", fol = "";
      const twigs = [[0.22, -0.5, 1.0], [0.42, 0.45, 0.8], [0.62, -0.35, 0.9], [0.84, 0.5, 0.7]];
      for (const [f, lean, len] of twigs) {
        const i = Math.round(f * (spine.length - 1));
        const from = spine[i];
        const to = {
          x: from.x + upx * 0.55 * len + ax * lean * alongLen * 0.08,
          y: from.y + upy * 0.55 * len + ay * lean * alongLen * 0.08,
        };
        tw += `M${P(from)} L${P(to)} `;
        const r = Math.hypot(upx, upy) * 0.34 * len;
        fol += ovalPath(to, ax * r * 1.4, ay * r * 1.4, upx / Math.hypot(upx, upy) * r, upy / Math.hypot(upx, upy) * r) + " ";
      }
      // and a couple of clumps hanging off the underside near the tip
      for (const f of [0.7, 0.92]) {
        const p = spine[Math.round(f * (spine.length - 1))];
        const r = Math.hypot(upx, upy) * 0.22;
        fol += ovalPath({ x: p.x - upx * 0.18, y: p.y - upy * 0.18 }, ax * r * 1.5, ay * r * 1.5, upx / Math.hypot(upx, upy) * r, upy / Math.hypot(upx, upy) * r) + " ";
      }
      q(".br-twigs").setAttribute("d", tw);
      q(".br-twigs").setAttribute("stroke-width", Math.max(1, thick * 0.4).toFixed(1));
      q(".br-fol-base").setAttribute("d", fol);
      q(".br-fol").setAttribute("d", fol);
    }
    return true;
  }

  /* Water, holes and puddles: a shape lying on the trail, its edges wandering
     a little, seen in the same perspective as everything else. */
  function drawFlat(el, o, q) {
    let [x0, x1] = reach(o.lanes);
    if (o.kind === "stream") { x0 = -HALF_W - 85; x1 = HALF_W + 85; }
    if (o.kind === "puddle") { x0 += 2; x1 -= 2; }
    const n = o.kind === "stream" ? 14 : 7, near = [], far = [], amp = o.kind === "puddle" ? 0 : 3.2;
    const s0 = Math.max(o.s, pS - CAM_BACK + NEAR + 6), s1 = o.s + o.len;
    if (s1 <= s0 + 1) { el.style.display = "none"; return false; }
    for (let i = 0; i <= n; i++) {
      const u = i / n, x = lerp(x0, x1, u), bow = o.kind === "puddle" ? Math.sin(u * Math.PI) : 1;
      const mid = (s0 + s1) / 2, h = (s1 - s0) / 2;
      const a = onTrail(mid - h * bow + (wob(o.seed + i, 2) - 1) * amp, x, 0), b = onTrail(mid + h * bow + (wob(o.seed + i + 40, 2) - 1) * amp, x, 0);
      if (a && b) { near.push(a); far.push(b); }
    }
    if (near.length < 2) { el.style.display = "none"; return false; }
    el.style.display = "";
    const J = (a) => a.map(P).join(" L"), d = `M${J(near)} L${J(far.slice().reverse())} Z`;
    q(".fl-fill").setAttribute("d", d);
    q(".fl-line").setAttribute("d", d);
    let g = "";
    if (o.kind === "pit") {
      // the drop: the far lip's face, falling into shade
      for (let i = 0; i < far.length; i++) {
        const u = i / (far.length - 1), x = lerp(x0, x1, u), b = onTrail(s1, x, -15 - wob(o.seed + i, 7));
        if (b) g += `M${P(far[i])} L${P(b)} `;
      }
    } else {
      for (let i = 0; i < (o.kind === "stream" ? 11 : 2); i++) {
        const u = (wob(o.seed + i * 3, 1) + (o.kind === "stream" ? clock * 0.12 : 0)) % 1, x = lerp(x0 + 4, x1 - 9, u);
        const at = s0 + (s1 - s0) * (0.22 + wob(o.seed + i * 7, 0.56)), a = onTrail(at, x, 0), b = onTrail(at, x + (o.kind === "stream" ? 9 : 5), 0);
        if (a && b) g += `M${P(a)} L${P(b)} `;
      }
    }
    q(".fl-in").setAttribute("d", g);
    return true;
  }

  /* The ground of each place, beyond the trail itself: the ridge falls away
     either side, its bridges are planks and rope, the pass has snow coming
     down across the whole picture. */
  let snowK = 0;
  function drawPlace(dt) {
    let cliff = "", planks = "";
    for (let d = -40; d < 340; d += 13) {
      const at = Math.ceil((pS + d) / 13) * 13, br = bridges.find((b) => at > b.s0 && at < b.s1);
      if (br) {
        const l = onTrail(at, -HALF_W, 0), r = onTrail(at, HALF_W, 0);
        if (l && r && !obstacles.some((o) => o.kind === "pit" && at > o.s - 2 && at < o.s + o.len + 2)) planks += `M${P(l)} L${P(r)} `;
        if (at % 39 === 0) for (const x of [-HALF_W - 1, HALF_W + 1]) {
          const a = onTrail(at, x, 0), b = onTrail(at, x, 13), c = onTrail(at + 19.5, x, 8.5), e = onTrail(at + 39, x, 13);
          if (a && b && c && e) planks += `M${P(a)} L${P(b)} Q${P(c)} ${P(e)} `;
        }
      }
      if (br || zoneAt(at) === "ridge") for (const sd of [-1, 1]) {
        const x = sd * (HALF_W + 1.5), a = onTrail(at, x, 0), b = onTrail(at + 3, x + sd * wob(at + sd, 7), -13 - wob(at * 1.7 + sd, 26));
        if (a && b) cliff += `M${P(a)} L${P(b)} `;
      }
    }
    Lr.cliff.setAttribute("d", cliff);
    Lr.planks.setAttribute("d", planks);

    snowK += ((zoneNow === "pass" && mode !== "recall" ? 1 : 0) - snowK) * Math.min(1, dt * 1.6);
    if (snowK < 0.02 || REDUCED.matches) { if (Lr.snow.style.opacity !== "0") { Lr.snow.style.opacity = "0"; Lr.snow.setAttribute("d", ""); } return; }
    let sn = "";
    for (let i = 0; i < 70; i++) {
      const z = 0.4 + wob(i, 1), x = (wob(i * 3.1, 1) * W * 1.2 + Math.sin(clock * 0.9 + i) * 26 * z - laneX * 3 * z + W) % (W * 1.1) - W * 0.05;
      const y = (wob(i * 7.7, 1) * H + clock * (70 + 120 * z)) % (H + 20) - 10;
      // flakes, not streaks: streaks were rain. The nearest few get their arms.
      sn += i % 6 ? `M${F1(x)},${F1(y)} h0.1` : `M${F1(x - 4)},${F1(y)} h8 M${F1(x - 2)},${F1(y - 3.5)} l4,7 M${F1(x + 2)},${F1(y - 3.5)} l-4,7`;
    }
    Lr.snow.setAttribute("d", sn);
    Lr.snow.style.opacity = (snowK * 0.75).toFixed(2);
  }

  function drawBones() {
    const els = Lr.bones.children;
    let k = 0;
    for (const b of bones) {
      const ahead = b.s - pS;
      if (ahead > 330 || k >= els.length) break;
      let p, grow = 1, fade = clamp((330 - ahead) / 90, 0, 1);
      if (b.got) {                               // caught: a quick swell, up and gone
        const t = (modeT - b.got) / 0.26;
        if (t > 1 || t < 0) continue;
        p = project(px, pz, b.y + 16 * t); grow = 1 + t * 0.4; fade = 1 - t;
      } else {
        if (ahead < 0) continue;
        p = onTrail(b.s, b.x, b.y);
      }
      if (!p) continue;
      const el = els[k++];
      el.style.display = "";
      el.setAttribute("transform", `translate(${P(p)}) scale(${(p.s * 0.25 * grow).toFixed(3)}) rotate(${(-18 + Math.sin(modeT * 4 + b.s) * 12).toFixed(1)})`);
      el.style.opacity = fade.toFixed(2);
      el.classList.toggle("rk-got", !!b.got);
    }
    for (; k < els.length; k++) els[k].style.display = "none";
  }

  // your best, planted beside the trail where you left it
  function drawFlag() {
    const s = pbMark * 4, ahead = s - pS;
    let p = null;
    if (pbMark >= 60 && ahead > -40 && ahead < SEE_AHEAD) {
      const a = trackAt(s), off = HALF_W + 7;
      p = project(a.x + Math.cos(a.th) * off, a.z - Math.sin(a.th) * off, 0);
    }
    Lr.flag.style.display = p ? "" : "none";
    if (p) Lr.flag.setAttribute("transform", `translate(${P(p)}) scale(${(p.s * 0.34).toFixed(3)})`);
  }

  /* Splinters off anything he goes through, and the knock when he hits
     something for real. One path for the lot, thrown in screen space. */
  let shards = [];
  function throwShards(n, up, wet) {
    const g = project(px, pz, 10);
    if (!g || quiet || REDUCED.matches) return;
    for (let i = 0; i < n; i++) shards.push({ x: g.x + rand(-50, 50), y: g.y + rand(-14, 14), vx: rand(-420, 420), vy: -rand(0.4, 1) * up,
      a: rand(0, 6), w: rand(-14, 14), l: rand(7, 20), h: rand(2.5, 6), t: 0, wet });
  }
  function drawShards(dt) {
    if (!shards.length) { if (shards.on) { shards.on = false; Lr.shards.setAttribute("d", ""); } return; }
    let d = "";
    for (const q of shards) {
      q.t += dt; q.vy += 1500 * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.a += q.w * dt;
      if (q.wet) { const r = q.h * 0.9; d += `M${F1(q.x - r)},${F1(q.y)}a${F1(r)},${F1(r)} 0 1,0 ${F1(2 * r)},0a${F1(r)},${F1(r)} 0 1,0 ${F1(-2 * r)},0`; continue; }
      const c = Math.cos(q.a), n = Math.sin(q.a), X = (u, v) => `${F1(q.x + u * c - v * n)},${F1(q.y + u * n + v * c)}`;
      d += `M${X(-q.l, -q.h)}L${X(q.l, -q.h * 0.6)}L${X(q.l * 0.8, q.h)}L${X(-q.l, q.h)}Z`;
    }
    shards = shards.filter((q) => q.t < 0.8 && q.y < H + 30);
    shards.on = true;
    Lr.shards.setAttribute("d", d);
  }
  // the edges of the picture streaking past, only with the zoomies
  function drawRush() {
    if (zoomK < 0.03 || REDUCED.matches) { if (Lr.rush.style.opacity !== "0") { Lr.rush.style.opacity = "0"; } return; }
    let d = "";
    const R = Math.hypot(W, H) / 2;
    for (let i = 0; i < 18; i++) {
      const a = i / 18 * TAU + wob(i, 0.25), t = (modeT * (1.7 + wob(i + 3, 0.9)) + wob(i + 9, 1)) % 1;
      const r0 = R * (0.62 + t * 0.55), r1 = r0 + R * (0.06 + t * 0.16), c = Math.cos(a), n = Math.sin(a) * 0.85;
      d += `M${F1(cx + c * r0)},${F1(H * 0.52 + n * r0)}L${F1(cx + c * r1)},${F1(H * 0.52 + n * r1)}`;
    }
    Lr.rush.setAttribute("d", d);
    Lr.rush.style.opacity = (zoomK * 0.55).toFixed(2);
  }

  function draw(dt = 0) {
    const pts = (arr) => arr.map(P).join(" L");

    const left = [], right = [], mid = [];
    for (let d = -44; d < SEE_AHEAD; d += d < 220 ? STEP : STEP * 2) {
      const [l, r] = span(pS + d, 0);
      if (l && r) { left.push(l); right.push(r); }
      const a = trackAt(pS + d), m = project(a.x, a.z, 0);
      if (m) mid.push(m);
    }
    if (left.length > 1) {
      Lr.trail.setAttribute("d", `M${pts(left)} L${pts(right.slice().reverse())} Z`);
      Lr.edgeL.setAttribute("d", `M${pts(left)}`);
      Lr.edgeR.setAttribute("d", `M${pts(right)}`);
    }
    Lr.mid.setAttribute("d", mid.length > 1 ? `M${pts(mid)}` : "");

    /* An obstacle used to vanish in the frame Felix reached it: a log four
       hundred pixels wide at his feet, gone, and after a crash the thing he
       hit wasn't in the picture. Now it carries on towards the camera for a
       moment, drawn over him (it's nearer than he is) and thinning out as
       it goes, so it leaves the frame rather than blinking off. */
    const obEls = Lr.obs.children, nearEls = Lr.obsNear.children;
    let ni = 0;
    const up = [], flat = [];
    for (const o of obstacles) {
      const ahead = o.s + o.len - pS;
      if (o.s - pS > SEE_AHEAD) break;                 // laid in order: nothing nearer after this
      /* Water and holes lie under everything, and stay until they've gone off
         the bottom of the picture. In with the rest, a stream was painted over
         the trees in front of it and blinked out as he landed. */
      if (o.len) { if (ahead > -(CAM_BACK - NEAR) && flat.length < Lr.flats.children.length) flat.push(o); continue; }
      if (ahead <= -OB_LINGER || o.burst) continue;
      if (ahead >= 0) { if (up.length < obEls.length) up.push(o); }
      else if (ni < nearEls.length && drawObstacle(nearEls[ni], o)) {
        nearEls[ni].style.opacity = o.hit ? "" : (1 + ahead / OB_LINGER).toFixed(2);
        ni++;
      }
    }
    let fi = 0;
    for (let k = flat.length - 1; k >= 0; k--) {
      const el = Lr.flats.children[fi];
      if (!drawObstacle(el, flat[k])) continue;
      el.style.opacity = clamp((SEE_AHEAD - (flat[k].s - pS)) / 90, 0, 1).toFixed(2);
      fi++;
    }
    for (; fi < Lr.flats.children.length; fi++) Lr.flats.children[fi].style.display = "none";
    // farthest first, so the near ones stand in front of the far ones
    let oi = 0;
    for (let k = up.length - 1; k >= 0; k--) {
      const el = obEls[oi];
      if (!drawObstacle(el, up[k])) continue;
      el.style.opacity = clamp((SEE_AHEAD - (up[k].s - pS)) / 90, 0, 1).toFixed(2);
      oi++;
    }
    for (; oi < obEls.length; oi++) obEls[oi].style.display = "none";
    for (; ni < nearEls.length; ni++) nearEls[ni].style.display = "none";
    drawPlace(dt);

    const sEls = Lr.signs.children;
    let si = 0;
    for (let k = ci; k < corners.length && si < sEls.length; k++) {
      const c = corners[k], ahead = c.s - pS;
      if (ahead < -30 || ahead > SEE_AHEAD) continue;
      const a = trackAt(c.s), rx = Math.cos(a.th), rz = -Math.sin(a.th);
      const off = (HALF_W + 15) * -c.dir;
      const p = project(a.x + rx * off, a.z + rz * off, 0);
      const el = sEls[si];
      if (!p) { el.style.display = "none"; continue; }
      el.style.display = "";
      el.setAttribute("transform", `translate(${P(p)}) scale(${(p.s * 0.4).toFixed(3)})`);
      el.children[1].setAttribute("transform", c.dir < 0 ? "scale(-1,1)" : "");
      el.children[2].setAttribute("transform", c.dir < 0 ? "scale(-1,1)" : "");
      el.classList.toggle("rk-sign-live", k === ci && !!turnReady());
      si++;
    }
    for (; si < sEls.length; si++) sEls[si].style.display = "none";

    placeBand();
    drawBones();
    drawFlag();

    for (let i = 0; i < trees.length; i++) {
      const t = trees[i];
      if (t.s < pS - 30) { placeTree(t, t.s + TREE_N * TREE_GAP, i); Lr.trees.prepend(t.el); }
      const p = t.ok && project(t.wx, t.wz, 0);
      if (!p) { t.el.style.display = "none"; continue; }
      t.el.style.display = "";
      const k = p.s * 0.32;
      t.el.setAttribute("transform", `translate(${P(p)}) scale(${k.toFixed(3)})`);
      t.el.style.opacity = clamp(p.s * 1.6, 0, 1).toFixed(2);
      const near = k > 0.55;
      if (t.hi && near !== t.near) {
        t.near = near;
        t.hi.style.display = near ? "" : "none";
        t.lo.style.display = near ? "none" : "";
      }
    }

    // grass and pebbles: near ones heavier, far ones fainter
    let tn = "", tf = "", pb = "";
    for (let i = 0; i < marks.length; i++) {
      const m = marks[i];
      if (m.s < pS - 50) placeMark(m, m.s + MARK_N * MARK_GAP, i);
      const ahead = m.s - pS;
      if (ahead > 320 || m.kind === 2) continue;
      const a = trackAt(m.s);
      const p = project(a.x + Math.cos(a.th) * m.off, a.z - Math.sin(a.th) * m.off, 0);
      if (!p) continue;
      const k = p.s * 0.42;
      if (m.kind) { pb += ovalPath(p, 2.4 * k, 0, 0, 1.1 * k) + " "; continue; }
      const tuft = `M${F1(p.x - 3 * k)},${F1(p.y)}L${F1(p.x - 5.5 * k)},${F1(p.y - 6.5 * k)}`
        + `M${F1(p.x)},${F1(p.y)}L${F1(p.x + 0.6 * k)},${F1(p.y - 8.5 * k)}`
        + `M${F1(p.x + 3 * k)},${F1(p.y)}L${F1(p.x + 5.6 * k)},${F1(p.y - 5.6 * k)}`;
      if (ahead < 110) tn += tuft; else tf += tuft;
    }
    Lr.tufts.setAttribute("d", tn);
    Lr.tuftsFar.setAttribute("d", tf);
    Lr.pebbles.setAttribute("d", pb);

    // the squirrel: at the start, and whenever he comes back for more
    if ((mode === "intro" && !squirrel.gone) || (hunt && (mode === "run" || mode === "over"))) {
      const p = hunt ? onTrail(pS + hunt.lead, hunt.x, Math.abs(Math.sin(hunt.t * 11)) * 3.5) : onTrail(squirrel.s, squirrel.off, 0);
      if (p) {
        Lr.sq.style.display = "";
        Lr.sq.setAttribute("transform", `translate(${P(p)}) scale(${(p.s * 0.3).toFixed(3)})`);
        Lr.sq.style.opacity = (hunt || squirrel.fade == null ? 1 : squirrel.fade).toFixed(2);
      } else Lr.sq.style.display = "none";
    } else Lr.sq.style.display = "none";

    // Felix — running, splooted, or coming back
    const ducking = duckT >= 0;
    const recalling = mode === "recall";
    const rT = recalling ? clamp(modeT / (RECALL_MS / 1000), 0, 1) : 0;
    const goingOn = recalling && rT < RECALL_TURN;   // still seen from behind

    Lr.dog.style.display = (recalling ? goingOn : !ducking) ? "" : "none";
    Lr.sploot.style.display = !recalling && ducking ? "" : "none";
    Lr.front.style.display = recalling && !goingOn ? "" : "none";

    if (recalling) {
      let zc, ease;
      if (goingOn) {
        // pulls up as he goes, so the turn lands on a decelerating beat
        const k = rT / RECALL_TURN;
        ease = 1 - Math.pow(1 - k, 2);
        zc = lerp(recallZ0, RECALL_Z_FAR, ease);
      } else {
        const k = (rT - RECALL_TURN) / (1 - RECALL_TURN);
        ease = 1 - Math.pow(1 - k, 2.2);
        zc = lerp(RECALL_Z_FAR, RECALL_Z_NEAR, ease);
      }
      /* on the trail at that distance — the screen's middle is only the
         trail's middle on a straight, and on a bend he trotted home across
         the grass */
      const tr = trackAt(pS + zc - CAM_BACK), on = project(tr.x, tr.z, 0);
      const mid = on ? on.x : cx;
      const x = goingOn ? lerp(recallX0, mid, ease) : mid;
      const s = FOCAL / zc, gy = horizonY + (CAM_HEIGHT / zc) * FOCAL;
      // called back in mid-air (esc during a jump), he comes down first
      (goingOn ? Lr.dog : Lr.front).setAttribute("transform",
        `translate(${x.toFixed(1)},${(gy - lift() * s).toFixed(1)}) scale(${(s * 0.24).toFixed(3)})`);
      Lr.shadow.setAttribute("transform", `translate(${x.toFixed(1)},${gy.toFixed(1)}) scale(${(s * 0.24).toFixed(3)})`);
      Lr.shadow.style.opacity = "";
      setCadence(goingOn ? 230 : 150);
    } else {
      const shown = ducking ? Lr.sploot : Lr.dog;
      /* Gone in: carried on into the middle of it first, then down. A hole
         swallows him (smaller and fainter, away from you); a stream leaves him
         stood in it up to the hocks. */
      let into = 0, gone = 0;
      if (wentIn) {
        into = clamp(modeT / 0.2, 0, 1); gone = wentIn.kind === "pit" ? clamp((modeT - 0.08) / 0.42, 0, 1) : 0;
        sink = wentIn.kind === "pit" ? gone * 16 : into * 2.6;
      }
      shown.style.opacity = gone ? (1 - gone * gone).toFixed(2) : "";
      const at = wentIn ? onTrail(lerp(pS, wentIn.s + wentIn.len * 0.55, into), laneX, lift() - sink) : null;
      const pd = at || project(px, pz, lift()), gd = project(px, pz, 0);
      // stretches as he springs, gives as he lands
      const k = pd ? pd.s * 0.24 * (1 - gone * 0.6) : 0, sq = REDUCED.matches ? 0 : squash;
      if (pd) shown.setAttribute("transform", `translate(${P(pd)}) scale(${(k * (1 - 0.09 * sq)).toFixed(3)},${(k * (1 + 0.12 * sq)).toFixed(3)}) rotate(${clamp(laneV * 0.085, -12, 12).toFixed(1)})`);
      else shown.style.display = "none";
      // his shadow stays on the ground, shrinking and fading as he leaves it
      if (gd) {
        const up = lift() / JUMP_LIFT;
        Lr.shadow.setAttribute("transform", `translate(${P(gd)}) scale(${(gd.s * 0.24 * (1 - up * 0.3)).toFixed(3)})`);
        Lr.shadow.style.opacity = wentIn ? "0" : (1 - up * 0.55).toFixed(2);
      }
      setCadence(clamp(330 - (speed - SPEED_0) * 0.55, zoomT > 0 ? 125 : 165, 330));
    }
  }

  /* Legs speed up by PLAYBACK RATE, never by rewriting the CSS duration:
     a new duration keeps the elapsed time, so every 1 ms change jumped the
     stride to a new phase — a visible stutter several times a second while
     he speeds up. A rate change carries on from where the stride is. Re-
     applied every so often too, for legs that only just appeared (a pose
     swap starts a fresh animation at rate 1). */
  let cadRate = 1, cadTick = 0;
  function setCadence(ms) {
    const rate = 320 / ms;                      // 320 ms is the CSS default
    if (++cadTick % 20 && Math.abs(rate - cadRate) < 0.015) return;
    cadRate = rate;
    for (const el of Lr.legs) for (const a of el.getAnimations()) {
      if (a.updatePlaybackRate) a.updatePlaybackRate(rate); else a.playbackRate = rate;
    }
  }

  /* ---------- ending ---------- */

  function finish(why) {
    if (mode !== "run") return;
    setMode("over");
    root.classList.add("rk-done");
    root.classList.remove("rk-zoom");
    early = null; Lr.shout.hidden = true; shoutT = 0; Lr.tip.hidden = true; tipT = 0;
    dipV -= 95; buzz([50, 40, 20]);
    if (/log|branch|snowman|tree/.test(why)) throwShards(8, 480);
    // a beat to see what happened before the card covers it
    cardT = REDUCED.matches ? 0.1 : 0.45;

    const { metres, best, isBest } = bank();

    $("#rkWhy", root).textContent = why;
    $("#rkFinal", root).textContent = metres;
    $("#rkBest", root).textContent = (isBest && metres > 0 ? "a new best" : `best ${best} m`) + (boneN ? ` · ${boneN} bone${boneN > 1 ? "s" : ""}` : "");
  }

  function bank() {
    const metres = Math.floor(pS / 4);
    let best = 0;
    try { best = parseInt(localStorage.getItem("fieldnotes-run-best") || "0", 10) || 0; } catch (_) {}
    const isBest = metres > best;
    if (isBest) { best = metres; try { localStorage.setItem("fieldnotes-run-best", String(best)); } catch (_) {} }
    if (typeof window.onRunFinished === "function") window.onRunFinished(best);
    return { metres, best, isBest };
  }

  function showCard() {
    overBox.hidden = false;
    Lr.bar.style.animation = "none";
    void Lr.bar.offsetWidth;
    Lr.bar.style.animation = `rk-drain ${OVER_WAIT_MS}ms linear forwards`;

    overTimer = setTimeout(() => startRecall(), OVER_WAIT_MS);
  }

  /* he comes trotting back to you, then the map */
  function startRecall() {
    clearTimeout(overTimer);
    if (mode === "recall") { quit(); return; }   // esc again skips the walk-back
    overBox.hidden = true;
    const fell = wentIn && wentIn.kind === "pit";
    if (fell) obstacles = obstacles.filter((o) => o !== wentIn);
    wentIn = null; sink = 0; hunt = null; Lr.dog.style.opacity = Lr.sploot.style.opacity = "";
    if (mode === "run") bank();         // walked away from a new best: it still counts
    cardT = -1; early = null; dip = dipV = squash = 0; zoomT = zoomK = graceT = 0;
    tipT = 0; Lr.tip.hidden = true;
    root.classList.remove("rk-zoom");
    root.classList.remove("rk-done");   // it freezes his legs for the card; he trots back
    duckT = -1;                         // and gets up, if he was down
    Lr.shout.hidden = false;
    Lr.shout.textContent = "Felix! here, boy!";
    /* Take the baton from wherever he actually is — mid-corner he won't be
       centred, and starting anywhere else is the jump we're avoiding. */
    const here = project(px, pz, lift());
    recallX0 = here ? here.x : cx;
    recallZ0 = here ? FOCAL / here.s : CAM_BACK;
    setMode("recall");
    if (fell) modeT = RECALL_TURN * RECALL_MS / 1000;       // already up the trail, and on his way
    if (raf === 0) { lastT = performance.now(); raf = requestAnimationFrame(tick); }
  }

  function quit() {
    cancelAnimationFrame(raf); raf = 0;
    clearTimeout(overTimer);
    clearTimeout(farT);
    mode = "idle";
    overBox.hidden = true;
    Lr.shout.hidden = true;
    root.hidden = true;
    removeEventListener("keydown", onKey, true);
    root.removeEventListener("touchstart", onTouchStart);
    root.removeEventListener("touchmove", onTouchMove);
    root.removeEventListener("touchend", onTouchEnd);
    removeEventListener("resize", measure);
    document.body.classList.remove("running-game");
    if (onExit) onExit();
  }

  function start(opts) {
    if (!root) build();
    onlyZone = "";
    onExit = (opts && opts.onExit) || null;
    // the map at night runs into a trail at night (the palette is in CSS)
    startNight = !!(opts && opts.night);
    root.hidden = false;
    document.body.classList.add("running-game");
    measure();
    drawFar();
    addEventListener("keydown", onKey, true);
    root.addEventListener("touchstart", onTouchStart, { passive: true });
    /* passive:false so preventDefault actually blocks the browser's own
       pan/pull-to-refresh — a down-swipe must only ever mean sploot */
    root.addEventListener("touchmove", onTouchMove, { passive: false });
    root.addEventListener("touchend", onTouchEnd, { passive: true });
    addEventListener("resize", measure);
    if (!window.Alps) {
      let sc = document.querySelector("script[data-alps]");
      if (!sc) {
        sc = document.createElement("script");
        sc.src = "alps.js" + (window.BUILD || ""); sc.async = true; sc.dataset.alps = "1";
        document.head.appendChild(sc);
      }
      sc.addEventListener("load", () => { if (root && !root.hidden) drawFar(); }, { once: true });
    }
    reset();
  }

  function best() {
    try { return parseInt(localStorage.getItem("fieldnotes-run-best") || "0", 10) || 0; }
    catch (_) { return 0; }
  }

  return {
    start, best, KEEPSAKE_AT: 250,
    _dbg: () => ({ mode, modeT, pS, t: timeAt(pS), speed, corners, obstacles, ci, turnReady: !!turnReady(), lane, laneX, jumpT, duckT, dropT,
                   bones, boneN, meter, zoomT, zone: zoneNow, hunt, zones, bridges, slowT }),
    _zoom: () => { meter = ZOOM_AT - 1; bones.push({ s: pS + 6, y: 8, x: laneX, got: 0 }); bones.sort((a, b) => a.s - b.s); },
    _botKey: () => botKey(),
    _quietly(fn) { quiet = true; try { return fn(); } finally { quiet = false; } },
    /* Skip ahead: lay the track as if he'd run this far already. For looking
       at a place without having to get there. */
    _from(t, only) { onlyZone = only || ""; reset(); const to = sAtT(t); while (pS < to) { pS = Math.min(to, endS - 200); extend(); }
      while (corners[ci] && corners[ci].s < pS + 40) ci++;
      obstacles = obstacles.filter((o) => o.s > pS + 200); bones = bones.filter((b) => b.s > pS);
      trees.forEach((q, i) => placeTree(q, pS + 60 + i * TREE_GAP, i)); marks.forEach((m, i) => placeMark(m, pS - 40 + i * MARK_GAP, i));
      hunts = hunts.filter((h) => h.s0 > pS + 60);
      prevS = pS; speed = speedAt(pS); squirrel.gone = true; Lr.shout.hidden = true; setMode("run"); return pS; },
    /* Play a run with no pictures, as fast as the machine goes: how far a
       player who never misses gets, and what stopped them. If anything ever
       does, a stretch was laid that can't be got through. */
    _sim(seconds, from = 0) {
      const at = root.hidden; quiet = true;
      try {
        if (from) this._from(from); else { reset(); setMode("run"); pS = 0; }
        cancelAnimationFrame(raf); raf = 0;
        const seen = {}; let n = 0; const s0 = pS, t0 = timeAt(pS);
        for (let i = 0; i < seconds * 60 && mode === "run"; i++) {
          botKey(); step(1 / 60);
          for (const o of obstacles) if (o.passed && !o.counted) { o.counted = 1; n++; seen[o.kind] = (seen[o.kind] || 0) + 1; }
        }
        const last = obstacles.filter((o) => o.s > pS - 500 && o.s < pS + 20).map((o) => [o.kind, o.lanes.join(""), Math.round(o.s - pS)]);
        return { ok: mode === "run", why: mode === "run" ? "" : $("#rkWhy", root).textContent, t: Math.round(timeAt(pS)), metres: Math.floor(pS / 4),
                 perMin: Math.round(n / Math.max(1, clock) * 60), cornersPerMin: Math.round(ci / Math.max(1, clock) * 60), seen, bones: boneN,
                 zones: zones.map((z) => z.kind), last, lane, laneX: Math.round(laneX) };
      } finally { quiet = false; root.hidden = at; mode = "idle"; }
    },
  };
})();
