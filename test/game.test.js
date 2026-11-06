// Invariants from CLAUDE.md. If these pass, the chain rule does not need checking by hand.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
require("../game.js");
require("../goals.js");
const G = globalThis.NWGame;
const GOALS = globalThis.NWGoals;

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Builds like a player and counts moves: each placed building and each belt is one move.
function builder() {
  const world = G.newWorld();
  const b = {
    world,
    board: world.root,
    actions: 0,
    row: 0,
    put(type, props) {
      b.actions++;
      const m = G.addMachine(
        world,
        b.board,
        Object.assign({ type, x: b.col || 0, y: b.row }, props)
      );
      b.row += G.machineSize(world, m).h + 1;
      return m.id;
    },
    link(from, to, port) {
      b.actions++;
      const r = G.connect(world, b.board, from, to, port || 0);
      assert.ok(!r.error, r.error);
    },
    source(color, cuts) {
      let id = b.put("source", { color });
      for (let i = 0; i < cuts.length; i++) {
        const c = b.put("cut", { half: cuts[i] });
        b.link(id, c);
        id = c;
      }
      return id;
    },
    over(top, bottom, x, y) {
      const p = b.put("stack", { pos: { x, y } });
      b.link(top, p, 0);
      b.link(bottom, p, 1);
      return p;
    },
    join(first, second, dir) {
      const j = b.put("join", { dir });
      b.link(first, j, 0);
      b.link(second, j, 1);
      return j;
    },
    module(ids) {
      b.actions++;
      const r = G.compress(world, b.board, ids);
      assert.ok(!r.error, r.error);
      return r;
    },
    instance(defId) {
      return b.put("module", { defId });
    },
  };
  return b;
}

// Runs the simulation until n blocks arrive and returns what arrived.
function run(world, board, n, maxTicks) {
  const sim = G.createSim();
  G.syncSim(sim, world, board);
  const got = [];
  for (let t = 0; t < (maxTicks || 20000) && got.length < n; t++) {
    G.stepSim(sim, world, []).forEach((e) => got.push(e.block));
  }
  return got;
}

function deliver(b, end) {
  const sink = b.put("goal", {});
  b.link(end, sink);
  const got = run(b.world, b.board, 3);
  assert.strictEqual(got.length, 3, "nothing reached the goal");
  return { block: got[0], sink };
}

function goalBlock(id) {
  const g = GOALS.find((x) => x.id === id);
  return G.blockFromRows(g.rows, g.scale);
}

// The design example: a red sheet with a blue quarter in the top right corner.
function cornerBlock() {
  return G.blockFromRows(["31", "33"], 4);
}

function isPowerOfTwo(n) {
  return n >= 1 && (n & (n - 1)) === 0;
}

// A base of the most common colour and one smallest block per differing field: the worst path, but always possible.
function buildNaive(goal) {
  const target = G.block(G.blockFromRows(goal.rows, goal.scale));
  const counts = {};
  target.cells.forEach((c) => (counts[c] = (counts[c] || 0) + 1));
  const base = Number(Object.keys(counts).sort((a, c) => counts[c] - counts[a])[0]);
  const b = builder();
  const cuts = [];
  for (let w = G.SHEET; w > target.w; w /= 2) cuts.push("L");
  for (let h = G.SHEET; h > target.h; h /= 2) cuts.push("T");
  const row = () =>
    target.w > G.SHEET
      ? b.join(b.source(base, cuts), b.source(base, cuts), "H")
      : b.source(base, cuts);
  let end = target.h > G.SHEET ? b.join(row(), row(), "V") : row();
  const side = G.MIN_SIDE;
  for (let y = 0; y < target.h / side; y++) {
    for (let x = 0; x < target.w / side; x++) {
      const c = target.cells[y * side * target.w + x * side];
      if (c !== base) {
        const cell = b.source(c, ["L", "L", "T", "T"]);
        end = b.over(cell, end, x, y);
      }
    }
  }
  return { b, end, target };
}

test("every cut, stack and join gives a valid block, sides are powers of two within the limits", () => {
  const rnd = mulberry32(7);
  const pool = [1, 2, 3, 4, 5].map(G.sheet);
  for (let i = 0; i < 20000; i++) {
    const a = pool[Math.floor(rnd() * pool.length)];
    const c = pool[Math.floor(rnd() * pool.length)];
    const kind = rnd();
    let id;
    if (kind < 0.4) id = G.cut(a, G.HALVES[Math.floor(rnd() * 4)]);
    else if (kind < 0.7) id = G.overlay(a, c, Math.floor(rnd() * 8), Math.floor(rnd() * 8));
    else id = G.join(a, c, rnd() < 0.5 ? "H" : "V");
    const blk = G.block(id);
    assert.ok(id > 0);
    assert.ok(isPowerOfTwo(blk.w) && isPowerOfTwo(blk.h), blk.key);
    assert.ok(Math.min(blk.w, blk.h) >= G.MIN_SIDE, blk.key);
    assert.ok(Math.max(blk.w, blk.h) <= G.MAX_SIDE, blk.key);
    assert.strictEqual(blk.cells.length, blk.w * blk.h);
    if (pool.length < 400 && pool.indexOf(id) < 0) pool.push(id);
  }
});

test("a block at the smallest size passes a cut uncut, the other axis still cuts", () => {
  const bit = G.blockFromRows(["1"], G.MIN_SIDE);
  assert.strictEqual(G.cut(bit, "L"), bit);
  const tall = G.blockFromRows(["1", "1"], G.MIN_SIDE);
  assert.strictEqual(G.cut(tall, "R"), tall);
  assert.strictEqual(G.block(G.cut(tall, "T")).h, G.MIN_SIDE);
});

test("join: two blocks side by side or one above the other, twice as long", () => {
  const red = G.sheet(3);
  const blue = G.sheet(1);
  assert.strictEqual(
    G.join(G.cut(red, "L"), G.cut(blue, "L"), "H"),
    G.blockFromRows(["31", "31"], 4)
  );
  assert.strictEqual(
    G.join(G.cut(red, "T"), G.cut(blue, "T"), "V"),
    G.blockFromRows(["33", "11"], 4)
  );
  const wide = G.block(G.join(red, blue, "H"));
  assert.deepStrictEqual([wide.w, wide.h], [16, 8]);
});

test("join: a smaller block leaves room empty, and a Stack can fill it", () => {
  const quarter = G.cut(G.cut(G.sheet(2), "L"), "T");
  const holed = G.join(G.sheet(1), quarter, "H");
  assert.strictEqual(holed, G.blockFromRows(["112.", "11.."], 4));
  const base = G.join(G.sheet(3), G.sheet(3), "H");
  assert.strictEqual(G.overlay(holed, base, 0, 0), G.blockFromRows(["1123", "1133"], 4));
});

test("join: past the largest size the first block passes through", () => {
  const wide = G.join(G.sheet(1), G.sheet(2), "H");
  assert.strictEqual(G.join(wide, G.sheet(3), "H"), wide);
  const big = G.join(wide, wide, "V");
  assert.deepStrictEqual([G.block(big).w, G.block(big).h], [16, 16]);
  assert.strictEqual(G.join(big, big, "V"), big);
});

test("a join survives copy and paste and keeps its direction", () => {
  const b = builder();
  const j = b.join(b.put("source", { color: 1 }), b.put("source", { color: 2 }), "V");
  const ids = b.board.machines.map((m) => m.id);
  const pasted = G.paste(b.world, b.board, G.copyMachines(b.world, b.board, ids), 40, 0, null);
  const copy = pasted.ids[pasted.ids.length - 1];
  const evals = G.evalBoard(b.world, b.board, []);
  assert.strictEqual(evals.get(copy), evals.get(j));
  assert.strictEqual(G.block(evals.get(copy)).h, 16);
});

test("design example: a red sheet with a blue quarter takes 5 machines", () => {
  const b = builder();
  const red = b.source(3, []);
  const quarter = b.source(1, ["L", "T"]);
  const end = b.over(quarter, red, 1, 0);
  const res = deliver(b, end);
  assert.strictEqual(res.block, cornerBlock());
  assert.strictEqual(G.chainCount(b.world, b.board, res.sink), 5);
});

test("all twelve goals can be built from the four buildings alone", () => {
  assert.strictEqual(GOALS.length, 12);
  const report = [];
  GOALS.forEach((goal) => {
    const { b, end, target } = buildNaive(goal);
    const res = deliver(b, end);
    assert.strictEqual(res.block, target.id, goal.id);
    report.push(goal.id + "=" + G.chainCount(b.world, b.board, res.sink));
  });
  console.log("Cell by cell, machines: " + report.join(", "));
});

function randomTree(b, rnd, depth) {
  if (depth === 0 || rnd() < 0.2) return b.put("source", { color: 1 + Math.floor(rnd() * 5) });
  const kind = rnd();
  if (kind < 0.5) {
    const c = b.put("cut", { half: G.HALVES[Math.floor(rnd() * 4)] });
    b.link(randomTree(b, rnd, depth - 1), c);
    return c;
  }
  if (kind < 0.7) {
    return b.join(
      randomTree(b, rnd, depth - 1),
      randomTree(b, rnd, depth - 1),
      rnd() < 0.5 ? "H" : "V"
    );
  }
  const p = b.put("stack", { pos: { x: Math.floor(rnd() * 8), y: Math.floor(rnd() * 8) } });
  b.link(randomTree(b, rnd, depth - 1), p, 0);
  b.link(randomTree(b, rnd, depth - 1), p, 1);
  return p;
}

test("chain rule: every tree delivers exactly one block per tick once settled", () => {
  for (let seed = 1; seed <= 60; seed++) {
    const rnd = mulberry32(seed);
    const b = builder();
    const end = randomTree(b, rnd, 7);
    const sink = b.put("goal", {});
    b.link(end, sink);
    const sim = G.createSim();
    G.syncSim(sim, b.world, b.board);
    const expected = G.evalBoard(b.world, b.board, []).get(end);
    // Warm-up: long enough for every belt to fill.
    let warm = 0;
    b.board.links.forEach((l) => (warm += sim.belts.get(l.id).items.length));
    for (let t = 0; t < warm + 50; t++) G.stepSim(sim, b.world, []);
    for (let t = 0; t < 300; t++) {
      const ev = G.stepSim(sim, b.world, []);
      assert.strictEqual(ev.length, 1, "seed " + seed + " tick " + t);
      assert.strictEqual(ev[0].block, expected, "seed " + seed);
    }
  }
});

test("the simulation is deterministic", () => {
  function play() {
    const rnd = mulberry32(42);
    const b = builder();
    const end = randomTree(b, rnd, 6);
    b.link(end, b.put("goal", {}));
    const sim = G.createSim();
    G.syncSim(sim, b.world, b.board);
    const hashes = [];
    for (let t = 0; t < 400; t++) {
      G.stepSim(sim, b.world, []);
      hashes.push(G.simHash(sim));
    }
    return hashes;
  }
  assert.deepStrictEqual(play(), play());
});

test("a pasted copy always fits, even over occupied space", () => {
  const b = builder();
  const ids = [];
  const rnd = mulberry32(3);
  for (let i = 0; i < 40; i++) {
    const x = Math.floor(rnd() * 20);
    const y = Math.floor(rnd() * 20);
    if (G.isFree(b.world, b.board, { x, y, w: 3, h: 3 })) {
      ids.push(G.addMachine(b.world, b.board, { type: "source", color: 1, x, y }).id);
    }
  }
  const clip = G.copyMachines(b.world, b.board, ids);
  for (let i = 0; i < 5; i++) {
    const before = b.board.machines.length;
    const res = G.paste(b.world, b.board, clip, 0, 0, null);
    assert.ok(!res.error);
    assert.strictEqual(b.board.machines.length, before + ids.length);
  }
  const rects = b.board.machines.map((m) => G.machineRect(b.world, m));
  rects.forEach((r, i) => {
    rects.forEach((s, j) => {
      if (i < j) {
        const overlap = r.x < s.x + s.w && s.x < r.x + r.w && r.y < s.y + s.h && s.y < r.y + r.h;
        assert.ok(!overlap, "overlap " + i + "," + j);
      }
    });
  });
});

test("a copied chain keeps its links and works the same", () => {
  const b = builder();
  const red = b.source(3, []);
  const end = b.over(b.source(1, ["L", "T"]), red, 1, 0);
  const ids = b.board.machines.map((m) => m.id);
  const clip = G.copyMachines(b.world, b.board, ids);
  const res = G.paste(b.world, b.board, clip, 0, 0, null);
  const evals = G.evalBoard(b.world, b.board, []);
  const outs = res.ids.map((id) => evals.get(id));
  assert.ok(outs.indexOf(evals.get(end)) >= 0);
  assert.strictEqual(G.boardCount(b.world, b.board), 10);
});

test("a module gives the same block at the same rate as its chain", () => {
  const b = builder();
  const red = b.source(3, []);
  const end = b.over(b.source(1, ["L", "T"]), red, 1, 0);
  const sink = b.put("goal", {});
  b.link(end, sink);
  const ids = b.board.machines.filter((m) => m.type !== "goal").map((m) => m.id);
  const r = b.module(ids);
  const ix = G.indexBoard(b.board);
  assert.strictEqual(ix.out.get(r.machine.id).to, sink, "the module output feeds the goal");
  assert.strictEqual(G.chainCount(b.world, b.board, sink), 5);
  const sim = G.createSim();
  G.syncSim(sim, b.world, b.board);
  for (let t = 0; t < 60; t++) G.stepSim(sim, b.world, []);
  for (let t = 0; t < 50; t++) {
    const ev = G.stepSim(sim, b.world, []);
    assert.strictEqual(ev.length, 1);
    assert.strictEqual(ev[0].block, cornerBlock());
  }
});

test("an open chain input becomes a module input and works for any colour", () => {
  const b = builder();
  const c1 = b.put("cut", { half: "L" });
  const c2 = b.put("cut", { half: "T" });
  b.link(c1, c2);
  const r = b.module([c1, c2]);
  assert.strictEqual(G.inputCount(b.world, r.machine), 1);
  const blue = G.evalModule(b.world, r.def.id, [G.sheet(1)]);
  const red = G.evalModule(b.world, r.def.id, [G.sheet(3)]);
  assert.strictEqual(G.block(blue).w, 4);
  assert.notStrictEqual(blue, red);
  assert.strictEqual(G.boardCount(b.world, r.def.board), 2);
});

test("outside belts move onto module inputs in the same order", () => {
  const b = builder();
  const top = b.source(1, ["L", "T"]);
  const bottom = b.source(3, []);
  const p = b.put("stack", { pos: { x: 1, y: 0 } });
  b.link(top, p, 0);
  b.link(bottom, p, 1);
  const r = b.module([p]);
  const res = deliver(b, r.machine.id);
  assert.strictEqual(res.block, cornerBlock());
});

test("an edit inside a module applies to all instances", () => {
  const b = builder();
  const src = b.put("source", { color: 1 });
  const r = b.module([src]);
  const second = b.instance(r.def.id);
  const before = G.evalBoard(b.world, b.board, []);
  assert.strictEqual(before.get(second), G.sheet(1));
  const inner = r.def.board.machines.find((m) => m.type === "source");
  G.configure(inner, { color: 3 });
  const after = G.evalBoard(b.world, b.board, []);
  assert.strictEqual(after.get(second), G.sheet(3));
  assert.strictEqual(after.get(r.machine.id), G.sheet(3));
  assert.strictEqual(G.instanceCount(b.world, r.def.id), 2);
});

test("deleting an instance keeps the definition", () => {
  const b = builder();
  const r = b.module([b.put("source", { color: 2 })]);
  G.removeMachines(b.board, [r.machine.id]);
  assert.ok(b.world.defs[r.def.id]);
  assert.strictEqual(G.instanceCount(b.world, r.def.id), 0);
});

test("a selection with two ends cannot compress, and says why", () => {
  const b = builder();
  const a = b.put("source", { color: 1 });
  const c = b.put("source", { color: 2 });
  const check = G.compressCheck(b.world, b.board, [a, c]);
  assert.strictEqual(check.ok, false);
  assert.ok(check.reason.length > 0);
});

test("a belt cannot loop", () => {
  const b = builder();
  const c1 = b.put("cut", { half: "L" });
  const c2 = b.put("cut", { half: "L" });
  b.link(c1, c2);
  assert.ok(G.connect(b.world, b.board, c2, c1, 0).error);
  assert.ok(G.connect(b.world, b.board, c1, c1, 0).error);
});

test("an output feeds one input: a new belt replaces the old one", () => {
  const b = builder();
  const s = b.put("source", { color: 1 });
  const c1 = b.put("cut", { half: "L" });
  const c2 = b.put("cut", { half: "L" });
  b.link(s, c1);
  b.link(s, c2);
  assert.strictEqual(b.board.links.length, 1);
  assert.strictEqual(b.board.links[0].to, c2);
});

function touchingWorld() {
  const world = G.newWorld();
  const board = world.root;
  const put = (type, x, y, props) =>
    G.addMachine(world, board, Object.assign({ type, x, y }, props));
  return { world, board, put };
}

test("buildings put side by side connect by themselves and flow one block per tick", () => {
  const { world, board, put } = touchingWorld();
  put("source", 0, 0, { color: 1 });
  put("cut", 3, 0, { half: "L" });
  const end = put("cut", 6, 0, { half: "T" });
  put("goal", 9, 0);
  assert.strictEqual(G.autoConnect(world, board), 3);
  const expected = G.cut(G.cut(G.sheet(1), "L"), "T");
  assert.strictEqual(G.evalBoard(world, board, []).get(end.id), expected);

  const sim = G.createSim();
  G.syncSim(sim, world, board);
  board.links.forEach((l) => assert.strictEqual(sim.belts.get(l.id).path.length, 1));
  for (let t = 0; t < 20; t++) G.stepSim(sim, world, []);
  for (let t = 0; t < 100; t++) {
    const ev = G.stepSim(sim, world, []);
    assert.strictEqual(ev.length, 1, "tick " + t);
    assert.strictEqual(ev[0].block, expected);
  }
});

test("a belt shrunk until its dots touch becomes a touching link, and a belt again when they part", () => {
  const { world, board, put } = touchingWorld();
  const a = put("source", 0, 0, { color: 1 });
  const cut = put("cut", 8, 0);
  G.connect(world, board, a.id, cut.id, 0);
  const sim = G.createSim();
  const belt = (x) => {
    cut.x = x;
    G.syncSim(sim, world, board);
    return sim.belts.get(board.links[0].id);
  };
  assert.strictEqual(belt(8).touching, false);
  assert.strictEqual(belt(3).touching, true);
  assert.strictEqual(belt(3).path.length, 1);
  assert.strictEqual(board.links.length, 1);
  assert.strictEqual(belt(8).touching, false);
  // One tile of gap is the shortest belt that still shows.
  assert.strictEqual(belt(4).touching, false);
  assert.strictEqual(belt(4).path.length, 1);
  assert.strictEqual(belt(3).touching, true);
});

test("only dots that really touch connect, and a Stack gets the input its dot touches", () => {
  const gap = touchingWorld();
  gap.put("source", 0, 0, { color: 1 });
  gap.put("cut", 4, 0);
  gap.put("cut", 20, 1);
  assert.strictEqual(G.autoConnect(gap.world, gap.board), 0);

  const offset = touchingWorld();
  offset.put("source", 0, 0, { color: 1 });
  offset.put("cut", 3, 1);
  assert.strictEqual(G.autoConnect(offset.world, offset.board), 0);

  const top = touchingWorld();
  top.put("source", 0, 0, { color: 1 });
  top.put("stack", 3, 1);
  G.autoConnect(top.world, top.board);
  assert.strictEqual(top.board.links[0].port, 0);

  const base = touchingWorld();
  base.put("source", 0, 0, { color: 1 });
  base.put("stack", 3, -1);
  G.autoConnect(base.world, base.board);
  assert.strictEqual(base.board.links[0].port, 1);
});

test("touching dots never take over a belt that is already there", () => {
  const taken = touchingWorld();
  const a = taken.put("source", 0, 0, { color: 1 });
  const cut = taken.put("cut", 3, 0);
  const other = taken.put("source", 20, 0, { color: 2 });
  G.connect(taken.world, taken.board, other.id, cut.id, 0);
  assert.strictEqual(G.autoConnect(taken.world, taken.board, [a.id, cut.id]), 0);
  assert.strictEqual(taken.board.links[0].from, other.id);

  const busy = touchingWorld();
  const b = busy.put("source", 0, 0, { color: 1 });
  const next = busy.put("cut", 3, 0);
  const far = busy.put("cut", 20, 8);
  G.connect(busy.world, busy.board, b.id, far.id, 0);
  assert.strictEqual(G.autoConnect(busy.world, busy.board, [b.id, next.id]), 0);
  assert.strictEqual(busy.board.links[0].to, far.id);
});

test("a belt pulled off touching dots stays off until one of the buildings arrives again", () => {
  const { world, board, put } = touchingWorld();
  const a = put("source", 0, 0, { color: 1 });
  const cut = put("cut", 3, 0);
  const elsewhere = put("source", 20, 0, { color: 2 });
  G.autoConnect(world, board, [cut.id]);
  G.disconnect(board, board.links[0].id);
  assert.strictEqual(G.autoConnect(world, board, [elsewhere.id]), 0);
  assert.strictEqual(G.autoConnect(world, board, [a.id]), 1);
});

test("an older save connects its touching dots once, on every board", () => {
  const { world, board, put } = touchingWorld();
  put("source", 0, 0, { color: 1 });
  put("cut", 3, 0);
  const inner = put("source", 20, 0, { color: 2 });
  const def = G.compress(world, board, [inner.id]).def;
  const spare = G.addMachine(world, def.board, { type: "source", color: 2, x: 0, y: 10 });
  const next = G.addMachine(world, def.board, { type: "cut", x: 3, y: 10 });
  world.version = 1;
  board.links = [];
  G.upgradeWorld(world);
  assert.strictEqual(world.version, 3);
  assert.strictEqual(board.links.length, 1);
  assert.ok(def.board.links.some((l) => l.from === spare.id && l.to === next.id));

  G.disconnect(board, board.links[0].id);
  G.upgradeWorld(world);
  assert.strictEqual(board.links.length, 0);
});

function touchingChain(put, x, y) {
  const source = put("source", x, y, { color: 1 });
  const cut = put("cut", x + 3, y, { half: "L" });
  const last = put("cut", x + 6, y, { half: "T" });
  return [source.id, cut.id, last.id];
}

test("a frame stands exactly around its machines, and nothing moves on the board", () => {
  const { world, board, put } = touchingWorld();
  const ids = touchingChain(put, 10, 5);
  G.autoConnect(world, board);
  const r = G.compress(world, board, ids);
  assert.deepStrictEqual(G.machineRect(world, r.machine), { x: 10, y: 5, w: 9, h: 3 });
  const inner = r.def.board.machines.filter((m) => m.type !== "in" && m.type !== "out");
  assert.deepStrictEqual(
    inner.map((m) => [r.machine.x + m.x, r.machine.y + m.y]),
    [
      [10, 5],
      [13, 5],
      [16, 5],
    ]
  );
  assert.strictEqual(r.def.outRow, 1);
  assert.deepStrictEqual(r.def.inRows, []);
});

test("a frame's dots sit in the rows of what they connect to, each in its own row", () => {
  const { world, board, put } = touchingWorld();
  const stack = put("stack", 4, 2);
  const single = G.compress(world, board, [stack.id]);
  assert.deepStrictEqual(single.def.inRows, [0, 2]);
  assert.strictEqual(single.def.outRow, 1);

  const other = touchingWorld();
  const cut = other.put("cut", 0, 0);
  const late = other.put("stack", 6, -1);
  G.connect(other.world, other.board, cut.id, late.id, 0);
  const both = G.compress(other.world, other.board, [cut.id, late.id]);
  assert.strictEqual(both.def.inRows.length, 2);
  assert.notStrictEqual(both.def.inRows[0], both.def.inRows[1]);
});

test("a frame takes along whatever it covers, but never the Goal", () => {
  const { world, board, put } = touchingWorld();
  const a = put("source", 0, 0, { color: 1 });
  const c = put("cut", 0, 8);
  const between = put("cut", 2, 4);
  G.connect(world, board, a.id, between.id, 0);
  G.connect(world, board, between.id, c.id, 0);
  const check = G.compressCheck(world, board, [a.id, c.id]);
  assert.ok(check.ok, check.reason);
  assert.strictEqual(check.ids.length, 3);

  const near = touchingWorld();
  const p = near.put("source", 0, 0, { color: 1 });
  const q = near.put("cut", 0, 8);
  G.connect(near.world, near.board, p.id, q.id, 0);
  near.put("goal", 1, 4);
  const blocked = G.compressCheck(near.world, near.board, [p.id, q.id]);
  assert.strictEqual(blocked.ok, false);
  assert.ok(blocked.reason.indexOf("Goal") >= 0);
});

test("copies of a frame share one definition and each takes its real size", () => {
  const { world, board, put } = touchingWorld();
  const ids = touchingChain(put, 0, 0);
  G.autoConnect(world, board);
  const r = G.compress(world, board, ids);
  const clip = G.copyMachines(world, board, [r.machine.id]);
  const pasted = G.paste(world, board, clip, 0, 0, null);
  const copy = board.machines.find((m) => m.id === pasted.ids[0]);
  assert.strictEqual(copy.defId, r.def.id);
  assert.deepStrictEqual(G.machineRect(world, copy), { x: 0, y: 3, w: 9, h: 3 });
  const inner = r.def.board.machines.find((m) => m.type === "source");
  G.configure(inner, { color: 3 });
  const evals = G.evalBoard(world, board, []);
  assert.strictEqual(evals.get(copy.id), evals.get(r.machine.id));
  assert.strictEqual(G.block(evals.get(copy.id)).cells[0], 3);
});

test("a frame around the same machines as an existing module is that module", () => {
  const { world, board, put } = touchingWorld();
  const chainA = touchingChain(put, 0, 0);
  const chainB = touchingChain(put, 0, 10);
  G.autoConnect(world, board);
  const first = G.compress(world, board, chainA);
  const second = G.compress(world, board, chainB);
  assert.strictEqual(second.def.id, first.def.id);
  assert.strictEqual(second.reused, true);
  assert.deepStrictEqual(Object.keys(world.defs), [first.def.id]);
  assert.deepStrictEqual(G.machineRect(world, second.machine), { x: 0, y: 10, w: 9, h: 3 });
  assert.strictEqual(G.instanceCount(world, first.def.id), 2);
  const next = G.compress(world, board, [put("cut", 0, 20).id]);
  assert.strictEqual(next.def.name, "Module 2");
});

test("a frame made again after Remove frame is the same module", () => {
  const { world, board, put } = touchingWorld();
  const chain = touchingChain(put, 0, 0);
  G.autoConnect(world, board);
  const first = G.compress(world, board, chain);
  const back = G.unframe(world, board, first.machine.id);
  const again = G.compress(world, board, back.ids);
  assert.strictEqual(again.def.id, first.def.id);
  assert.strictEqual(Object.keys(world.defs).length, 1);
});

test("the same block by another way, or the same machines elsewhere, stays its own module", () => {
  const { world, board, put } = touchingWorld();
  const byId = (id) => board.machines.find((m) => m.id === id);
  const chain = touchingChain(put, 0, 0);
  const other = touchingChain(put, 0, 10);
  const colour = touchingChain(put, 0, 20);
  G.autoConnect(world, board);
  const first = G.compress(world, board, chain);
  byId(other[2]).x += 1;
  const moved = G.compress(world, board, other);
  assert.notStrictEqual(moved.def.id, first.def.id);
  G.configure(byId(colour[0]), { color: 2 });
  const recoloured = G.compress(world, board, colour);
  assert.notStrictEqual(recoloured.def.id, first.def.id);
  assert.strictEqual(Object.keys(world.defs).length, 3);
});

test("a save with the same module several times keeps one, also inside other modules", () => {
  const { world, board, put } = touchingWorld();
  const chainA = touchingChain(put, 0, 0);
  const chainB = touchingChain(put, 0, 10);
  G.autoConnect(world, board);
  G.configure(
    board.machines.find((m) => m.id === chainB[0]),
    { color: 2 }
  );
  const a = G.compress(world, board, chainA);
  const b = G.compress(world, board, chainB);
  const outerA = G.compress(world, board, [a.machine.id]);
  const outerB = G.compress(world, board, [b.machine.id]);
  // What a save from before this rule looks like: b and its frame are copies of a and its frame.
  const twin = JSON.parse(JSON.stringify(a.def));
  twin.id = b.def.id;
  twin.name = b.def.name;
  world.defs[b.def.id] = twin;
  G.invalidate();
  const expected = G.evalBoard(world, board, []).get(outerA.machine.id);
  assert.strictEqual(G.evalBoard(world, board, []).get(outerB.machine.id), expected);

  G.upgradeWorld(world);
  assert.deepStrictEqual(Object.keys(world.defs), [a.def.id, outerA.def.id]);
  assert.strictEqual(outerB.machine.defId, outerA.def.id);
  assert.strictEqual(G.instanceCount(world, a.def.id), 1);
  G.invalidate();
  assert.strictEqual(G.evalBoard(world, board, []).get(outerB.machine.id), expected);
});

test("a machine added inside grows every copy, and the copies stay apart", () => {
  const { world, board, put } = touchingWorld();
  const r = G.compress(world, board, [put("source", 0, 0, { color: 1 }).id]);
  const second = G.paste(world, board, G.copyMachines(world, board, [r.machine.id]), 0, 3, null);
  const copy = board.machines.find((m) => m.id === second.ids[0]);
  assert.strictEqual(copy.y, 3);
  G.addMachine(world, r.def.board, { type: "cut", x: 0, y: 3 });
  G.refitWorld(world);
  assert.strictEqual(r.def.h, 6);
  assert.strictEqual(r.machine.y, 0);
  assert.strictEqual(copy.y, 6);
});

test("a machine moved past the frame's top or left edge moves the frame, not the others", () => {
  const { world, board, put } = touchingWorld();
  const ids = touchingChain(put, 10, 5);
  G.autoConnect(world, board);
  const r = G.compress(world, board, ids);
  const members = r.def.board.machines.filter((m) => m.type !== "in" && m.type !== "out");
  const stay = members[2];
  const absolute = () => [r.machine.x + stay.x, r.machine.y + stay.y];
  const before = absolute();
  members[0].x = -4;
  members[0].y = -2;
  G.refitWorld(world);
  assert.deepStrictEqual(absolute(), before);
  assert.deepStrictEqual(G.machineRect(world, r.machine), { x: 6, y: 3, w: 13, h: 5 });
});

test("taking a frame away leaves the machines where they are, connected as they were", () => {
  const b = builder();
  const red = b.source(3, []);
  const end = b.over(b.source(1, ["L", "T"]), red, 1, 0);
  const sink = b.put("goal", {});
  b.link(end, sink);
  const inputSource = b.put("source", { color: 2 });
  const open = b.put("cut", { half: "L" });
  const closing = b.put("cut", { half: "T" });
  b.link(open, closing);
  const chain = b.board.machines.filter((m) => m.type !== "goal").map((m) => m.id);
  const framed = b.module(
    chain.filter((id) => id !== inputSource && id !== open && id !== closing)
  );
  const places = framed.def.board.machines
    .filter((m) => m.type !== "in" && m.type !== "out")
    .map((m) => [framed.machine.x + m.x, framed.machine.y + m.y]);
  const res = G.unframe(b.world, b.board, framed.machine.id);
  assert.strictEqual(res.ids.length, 5);
  const back = b.board.machines.filter((m) => res.ids.indexOf(m.id) >= 0).map((m) => [m.x, m.y]);
  assert.deepStrictEqual(back, places);
  assert.ok(!b.board.machines.some((m) => m.id === framed.machine.id));
  const got = run(b.world, b.board, 3);
  assert.strictEqual(got[0], cornerBlock());
  assert.strictEqual(G.chainCount(b.world, b.board, sink), 5);

  const withInput = b.module([open, closing]);
  b.link(inputSource, withInput.machine.id, 0);
  const expected = G.evalBoard(b.world, b.board, []).get(withInput.machine.id);
  const last = G.unframe(b.world, b.board, withInput.machine.id);
  const evals = G.evalBoard(b.world, b.board, []);
  assert.ok(last.ids.some((id) => evals.get(id) === expected));
});

test("an older save: modules become frames, and a frame that no longer fits moves, not the machines", () => {
  const { world, board, put } = touchingWorld();
  const ids = touchingChain(put, 0, 0);
  G.autoConnect(world, board);
  const r = G.compress(world, board, ids);
  const neighbour = put("cut", 3, 4);
  const expected = G.evalBoard(world, board, []).get(r.machine.id);
  // What an old save looks like: no size, the frame on a small spot, the pads anywhere.
  delete r.def.w;
  delete r.def.h;
  delete r.def.inRows;
  delete r.def.outRow;
  r.def.board.machines.find((m) => m.type === "out").x = 30;
  r.machine.y = 3;
  world.version = 2;
  G.upgradeWorld(world);
  assert.strictEqual(world.version, 3);
  assert.deepStrictEqual([r.def.w, r.def.h], [9, 3]);
  assert.deepStrictEqual([neighbour.x, neighbour.y], [3, 4]);
  assert.ok(G.isFree(world, board, G.machineRect(world, r.machine), new Set([r.machine.id])));
  G.invalidate();
  assert.strictEqual(G.evalBoard(world, board, []).get(r.machine.id), expected);
});

test("a module cannot contain itself, even indirectly", () => {
  const b = builder();
  const inner = b.module([b.put("source", { color: 1 })]);
  const outer = b.module([inner.machine.id]);
  assert.strictEqual(G.canPlaceDef(b.world, inner.def.id, inner.def.id), false);
  assert.strictEqual(G.canPlaceDef(b.world, inner.def.id, outer.def.id), false);
  assert.strictEqual(G.canPlaceDef(b.world, outer.def.id, inner.def.id), true);
  assert.strictEqual(G.canPlaceDef(b.world, null, outer.def.id), true);
});

test("the world survives JSON", () => {
  const b = builder();
  const r = b.module([b.source(1, ["L"])]);
  const copy = JSON.parse(JSON.stringify(b.world));
  const evals = G.evalBoard(copy, copy.root, []);
  assert.strictEqual(G.block(evals.get(r.machine.id)).w, 4);
  G.invalidate();
});

// Plays the whole ladder like a player: one Goal, belts moved to it for each goal, nothing ever deleted.
function playLadder() {
  const b = builder();
  const goal = b.put("goal", {});
  const sim = G.createSim();
  const reached = [];

  function reach(id, end) {
    b.link(end, goal);
    G.syncSim(sim, b.world, b.board);
    const wanted = goalBlock(id);
    const need = GOALS.find((g) => g.id === id).need;
    let got = 0;
    for (let t = 0; t < 5000 && got < need; t++) got += G.stepSim(sim, b.world, [], wanted).length;
    assert.strictEqual(got, need, id + " did not arrive");
    reached.push(id);
  }
  function machinesSince(mark) {
    return b.board.machines.map((m) => m.id).filter((id) => mark.indexOf(id) < 0);
  }

  const red = b.put("source", { color: 3 });
  reach("red-sheet", red);
  const redHalf = b.put("cut", { half: "L" });
  b.link(red, redHalf);
  reach("red-half", redHalf);
  const blue = b.put("source", { color: 1 });
  reach("blue-sheet", blue);
  const flag = b.over(redHalf, blue, 0, 0);
  reach("flag", flag);
  const beforeYellow = b.board.machines.map((m) => m.id);
  const yellow = b.source(2, ["L", "T"]);
  const yellowChain = machinesSince(beforeYellow);
  reach("yellow-quarter", yellow);
  const onFlag = b.over(yellow, flag, 0, 0);
  reach("yellow-on-flag", onFlag);

  // The second Yellow Quarter is a copy of the first: Ctrl+C, Ctrl+V.
  const clip = G.copyMachines(b.world, b.board, yellowChain);
  b.actions += 2;
  const pasted = G.paste(b.world, b.board, clip, 40, 0, null);
  assert.ok(!pasted.error);
  const secondYellow = pasted.ids[pasted.ids.length - 1];
  const corners = b.over(secondYellow, onFlag, 1, 1);
  reach("two-corners", corners);

  let mark = b.board.machines.map((m) => m.id);
  const bit = b.source(1, ["L", "T", "L", "T"]);
  reach("blue-bit", bit);

  const bitModule = b.module(machinesSince(mark));
  mark = b.board.machines.map((m) => m.id).filter((id) => id !== bitModule.machine.id);
  let notch = b.over(bitModule.machine.id, b.source(2, ["L", "T"]), 0, 0);
  notch = b.over(b.instance(bitModule.def.id), notch, 1, 0);
  notch = b.over(b.instance(bitModule.def.id), notch, 0, 1);
  reach("notched-quarter", notch);

  const notchModule = b.module(machinesSince(mark));
  assert.strictEqual(G.boardCount(b.world, notchModule.def.board), 21);
  mark = b.board.machines.map((m) => m.id).filter((id) => id !== notchModule.machine.id);
  let tile = b.over(notchModule.machine.id, b.source(2, []), 0, 0);
  tile = b.over(b.instance(notchModule.def.id), tile, 1, 0);
  tile = b.over(b.instance(notchModule.def.id), tile, 0, 1);
  reach("little-triangle-8", tile);

  const tileModule = b.module(machinesSince(mark));
  const lastRow = b.join(tileModule.machine.id, corners, "H");
  reach("triangle-and-corners", lastRow);
  const topRow = b.join(b.instance(tileModule.def.id), b.instance(tileModule.def.id), "H");
  reach("big-triangle-16", b.join(topRow, lastRow, "V"));

  return { b, goal, reached };
}

test("the ladder: every goal in order, and at the end no machine on the board is left over", () => {
  const { b, goal, reached } = playLadder();
  assert.deepStrictEqual(
    reached,
    GOALS.map((g) => g.id)
  );
  const machines = G.boardCount(b.world, b.board);
  assert.strictEqual(G.chainCount(b.world, b.board, goal), machines);
  console.log("The ladder: " + machines + " machines, " + b.actions + " moves.");
});

test("the Goal takes only the block it wants, and the belt waits without losing anything", () => {
  const b = builder();
  const goal = b.put("goal", {});
  const src = b.put("source", { color: 3 });
  b.link(src, goal);
  const sim = G.createSim();
  G.syncSim(sim, b.world, b.board);
  const belt = sim.belts.get(b.board.links[0].id);
  for (let t = 0; t < 200; t++) {
    assert.strictEqual(
      G.stepSim(sim, b.world, [], G.sheet(1)).length,
      0,
      "it took a block it does not want"
    );
  }
  assert.ok(
    belt.items.every((v) => v === G.sheet(3)),
    "the waiting belt should be full"
  );
  assert.strictEqual(
    G.stepSim(sim, b.world, [], G.sheet(3)).length,
    1,
    "the waiting block goes in once it is wanted"
  );
});

test("an edit upstream clears old blocks off the belts, so the Goal is never stuck behind them", () => {
  const b = builder();
  const goal = b.put("goal", {});
  const src = b.put("source", { color: 3 });
  const cut = b.put("cut", { half: "L" });
  b.link(src, cut);
  b.link(cut, goal);
  const sim = G.createSim();
  G.syncSim(sim, b.world, b.board);
  const left = G.cut(G.sheet(3), "L");
  const top = G.cut(G.sheet(3), "T");
  for (let t = 0; t < 100; t++) G.stepSim(sim, b.world, [], top);
  G.configure(
    b.board.machines.find((m) => m.id === cut),
    { half: "T" }
  );
  G.syncSim(sim, b.world, b.board);
  sim.belts.forEach((belt) =>
    assert.ok(belt.items.indexOf(left) < 0, "an old block stayed on a belt")
  );
  let got = 0;
  for (let t = 0; t < 100; t++) got += G.stepSim(sim, b.world, [], top).length;
  assert.ok(got > 0, "the new block never arrived");
});

test("the Goal cannot be deleted, copied or compressed", () => {
  const b = builder();
  const goal = b.put("goal", {});
  const src = b.put("source", { color: 1 });
  b.link(src, goal);
  assert.strictEqual(G.removeMachines(b.board, [goal]), 0);
  assert.ok(b.board.machines.some((m) => m.id === goal));
  assert.strictEqual(G.copyMachines(b.world, b.board, [goal]), null);
  assert.strictEqual(G.compressCheck(b.world, b.board, [goal]).ok, false);
  const r = b.module([src, goal]);
  assert.ok(
    b.board.machines.some((m) => m.id === goal),
    "the Goal stays outside the module"
  );
  assert.strictEqual(G.indexBoard(b.board).out.get(r.machine.id).to, goal);
});

test("big triangle 16x16: modules take a fraction of the moves of building field by field", () => {
  const goal = GOALS.find((g) => g.id === "big-triangle-16");
  const naive = buildNaive(goal);
  const naiveRes = deliver(naive.b, naive.end);
  assert.strictEqual(naiveRes.block, naive.target.id);
  const naiveMachines = G.chainCount(naive.b.world, naive.b.board, naiveRes.sink);
  const { b } = playLadder();
  console.log(
    "Big Triangle: alone field by field " +
      naiveMachines +
      " machines and " +
      naive.b.actions +
      " moves; " +
      "the whole ladder with modules " +
      G.boardCount(b.world, b.board) +
      " machines and " +
      b.actions +
      " moves."
  );
  assert.ok(b.actions * 2 < naive.b.actions, "modules must cut the move count substantially");
});
