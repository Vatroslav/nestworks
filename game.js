// Nestworks - rules and simulation. No DOM, whole numbers only, deterministic.
(function (root) {
  "use strict";

  var SHEET = 8;
  var MIN_SIDE = 2;
  var MAX_SIDE = 16;
  var HALVES = ["L", "R", "T", "B"];

  // ---------- Blocks ----------
  // A block is a rectangle of cells (sides 2, 4, 8 or 16). A cell is 0 (empty) or a colour 1-5.
  // Blocks are interned: the same content always has the same id.

  var blocks = [null];
  var blockIds = new Map();
  var cutMemo = new Map();
  var overlayMemo = new Map();
  var joinMemo = new Map();
  var moduleMemo = new Map();
  var countMemo = new Map();

  function intern(w, h, cells) {
    var key = w + "x" + h + ":" + cells.join("");
    var id = blockIds.get(key);
    if (id) return id;
    id = blocks.length;
    blocks.push({ id: id, w: w, h: h, cells: cells, key: key });
    blockIds.set(key, id);
    return id;
  }

  function block(id) {
    return blocks[id] || null;
  }

  function sheet(color) {
    var cells = [];
    for (var i = 0; i < SHEET * SHEET; i++) cells.push(color);
    return intern(SHEET, SHEET, cells);
  }

  function blockFromRows(rows, scale) {
    var w = rows[0].length * scale;
    var h = rows.length * scale;
    var cells = [];
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var ch = rows[Math.floor(y / scale)][Math.floor(x / scale)];
        cells.push(ch === "." ? 0 : Number(ch));
      }
    }
    return intern(w, h, cells);
  }

  // Keeps one half. A block already at the smallest size along that axis passes through uncut.
  function cut(id, half) {
    var key = id + half;
    if (cutMemo.has(key)) return cutMemo.get(key);
    var b = blocks[id];
    var vertical = half === "L" || half === "R";
    var result = id;
    if (vertical ? b.w > MIN_SIDE : b.h > MIN_SIDE) {
      var w = vertical ? b.w / 2 : b.w;
      var h = vertical ? b.h : b.h / 2;
      var ox = half === "R" ? b.w / 2 : 0;
      var oy = half === "B" ? b.h / 2 : 0;
      var cells = [];
      for (var y = 0; y < h; y++) {
        for (var x = 0; x < w; x++) cells.push(b.cells[(y + oy) * b.w + x + ox]);
      }
      result = intern(w, h, cells);
    }
    cutMemo.set(key, result);
    return result;
  }

  // Number of slots the smaller block can sit in, per axis.
  function overlaySlots(topId, bottomId) {
    var t = blocks[topId];
    var b = blocks[bottomId];
    return {
      nx: Math.max(t.w, b.w) / Math.min(t.w, b.w),
      ny: Math.max(t.h, b.h) / Math.min(t.h, b.h),
    };
  }

  // Top over bottom. The position is a slot index of the smaller block; if the inputs change size,
  // the index wraps around, so any two blocks always have a result.
  function overlay(topId, bottomId, px, py) {
    var key = topId + "," + bottomId + "," + px + "," + py;
    if (overlayMemo.has(key)) return overlayMemo.get(key);
    var t = blocks[topId];
    var b = blocks[bottomId];
    var W = Math.max(t.w, b.w);
    var H = Math.max(t.h, b.h);
    var s = overlaySlots(topId, bottomId);
    var sx = px % s.nx;
    var sy = py % s.ny;
    var xt = t.w < b.w ? sx * t.w : 0;
    var xb = b.w < t.w ? sx * b.w : 0;
    var yt = t.h < b.h ? sy * t.h : 0;
    var yb = b.h < t.h ? sy * b.h : 0;
    var cells = [];
    var i;
    for (i = 0; i < W * H; i++) cells.push(0);
    var x, y;
    for (y = 0; y < b.h; y++) {
      for (x = 0; x < b.w; x++) cells[(y + yb) * W + x + xb] = b.cells[y * b.w + x];
    }
    for (y = 0; y < t.h; y++) {
      for (x = 0; x < t.w; x++) {
        var c = t.cells[y * t.w + x];
        if (c) cells[(y + yt) * W + x + xt] = c;
      }
    }
    var result = intern(W, H, cells);
    overlayMemo.set(key, result);
    return result;
  }

  // Two blocks side by side (H) or one above the other (V). Each gets a slot as long as the longer
  // of the two, so the sides stay powers of two, and what a smaller block does not fill stays empty.
  // A result that would pass the largest size is not made: the first block passes through.
  function join(firstId, secondId, dir) {
    var key = firstId + "," + secondId + "," + dir;
    if (joinMemo.has(key)) return joinMemo.get(key);
    var a = blocks[firstId];
    var b = blocks[secondId];
    var sideways = dir === "H";
    var slot = sideways ? Math.max(a.w, b.w) : Math.max(a.h, b.h);
    var result = firstId;
    if (slot * 2 <= MAX_SIDE) {
      var W = sideways ? slot * 2 : Math.max(a.w, b.w);
      var H = sideways ? Math.max(a.h, b.h) : slot * 2;
      var cells = [];
      var i;
      for (i = 0; i < W * H; i++) cells.push(0);
      var place = function (blk, ox, oy) {
        for (var y = 0; y < blk.h; y++) {
          for (var x = 0; x < blk.w; x++) cells[(y + oy) * W + x + ox] = blk.cells[y * blk.w + x];
        }
      };
      place(a, 0, 0);
      place(b, sideways ? slot : 0, sideways ? 0 : slot);
      result = intern(W, H, cells);
    }
    joinMemo.set(key, result);
    return result;
  }

  // ---------- World ----------

  function newBoard() {
    return { machines: [], links: [] };
  }

  function newWorld() {
    return { version: 3, nextId: 1, nextModule: 1, root: newBoard(), defs: {} };
  }

  function inputCount(world, m) {
    switch (m.type) {
      case "cut":
      case "goal":
      case "out":
        return 1;
      case "stack":
      case "join":
        return 2;
      case "module":
        return world.defs[m.defId].inputPads.length;
      default:
        return 0;
    }
  }

  function hasOutput(m) {
    return m.type !== "goal" && m.type !== "out";
  }

  // The Goal and a module's inputs and output stay where they belong: no deleting, copying or compressing.
  function isFixed(m) {
    return m.type === "goal" || m.type === "in" || m.type === "out";
  }

  // A module is a frame around its machines, so it is as big as they are. Its inputs and output are
  // dots on the frame's edge, with no size of their own.
  function machineSize(world, m) {
    if (m.type === "in" || m.type === "out") return { w: 0, h: 1 };
    if (m.type === "module") {
      var def = world.defs[m.defId];
      return { w: def.w, h: def.h };
    }
    return { w: 3, h: Math.max(3, 2 * inputCount(world, m) - 1) };
  }

  function inputRow(world, m, port) {
    if (m.type === "out") return 0;
    if (m.type === "module") return world.defs[m.defId].inRows[port];
    var n = inputCount(world, m);
    return n === 1 ? 1 : port * 2;
  }

  function outputRow(world, m) {
    if (m.type === "module") return world.defs[m.defId].outRow;
    return (machineSize(world, m).h - 1) / 2;
  }

  // The belt tile next to an output or an input.
  function outputTile(world, m) {
    return { x: m.x + machineSize(world, m).w, y: m.y + outputRow(world, m) };
  }

  function inputTile(world, m, port) {
    return { x: m.x - 1, y: m.y + inputRow(world, m, port) };
  }

  function makeMachine(world, props) {
    var m = { id: world.nextId++, type: props.type, x: props.x | 0, y: props.y | 0 };
    if (m.type === "source") m.color = props.color || 1;
    if (m.type === "cut") m.half = props.half || "L";
    if (m.type === "stack") m.pos = props.pos ? { x: props.pos.x, y: props.pos.y } : { x: 0, y: 0 };
    if (m.type === "join") m.dir = props.dir || "H";
    if (m.type === "module") m.defId = props.defId;
    if (m.type === "in") m.index = props.index;
    return m;
  }

  function addMachine(world, board, props) {
    var m = makeMachine(world, props);
    board.machines.push(m);
    invalidate();
    return m;
  }

  function configure(m, props) {
    Object.keys(props).forEach(function (k) {
      m[k] = props[k];
    });
    invalidate();
  }

  function indexBoard(board) {
    var byId = new Map();
    var out = new Map();
    var into = new Map();
    board.machines.forEach(function (m) {
      byId.set(m.id, m);
    });
    board.links.forEach(function (l) {
      out.set(l.from, l);
      into.set(l.to + ":" + l.port, l);
    });
    return { byId: byId, out: out, into: into };
  }

  function rectsOverlap(a, b) {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  }

  function machineRect(world, m) {
    var s = machineSize(world, m);
    return { x: m.x, y: m.y, w: s.w, h: s.h };
  }

  function isFree(world, board, rect, ignore) {
    return board.machines.every(function (m) {
      if (ignore && ignore.has(m.id)) return true;
      if (m.type === "in" || m.type === "out") return true;
      return !rectsOverlap(rect, machineRect(world, m));
    });
  }

  // Infinite board: there is always free space below whatever is occupied.
  function findFreeOffset(world, board, rects, ignore) {
    var dy = 0;
    for (;;) {
      var d = dy;
      var ok = rects.every(function (r) {
        return isFree(world, board, { x: r.x, y: r.y + d, w: r.w, h: r.h }, ignore);
      });
      if (ok) return dy;
      dy++;
    }
  }

  function connect(world, board, fromId, toId, port) {
    var ix = indexBoard(board);
    var from = ix.byId.get(fromId);
    var to = ix.byId.get(toId);
    if (!from || !to) return { error: "That building does not exist." };
    if (!hasOutput(from)) return { error: "That building has no output." };
    if (port < 0 || port >= inputCount(world, to))
      return { error: "That building has no such input." };
    var cursor = toId;
    while (cursor !== undefined) {
      if (cursor === fromId) return { error: "A belt cannot loop back." };
      var next = ix.out.get(cursor);
      cursor = next ? next.to : undefined;
    }
    board.links = board.links.filter(function (l) {
      return l.from !== fromId && !(l.to === toId && l.port === port);
    });
    var link = { id: world.nextId++, from: fromId, to: toId, port: port };
    board.links.push(link);
    invalidate();
    return { link: link };
  }

  function disconnect(board, linkId) {
    board.links = board.links.filter(function (l) {
      return l.id !== linkId;
    });
    invalidate();
  }

  function dotsTouch(world, from, to, port) {
    var a = outputTile(world, from);
    var b = inputTile(world, to, port);
    return a.x === b.x + 1 && a.y === b.y;
  }

  // An output touching a free input connects by itself. A belt that is already there stays, so
  // moving a building never breaks a chain. ids are the buildings that just arrived; without them,
  // the whole board.
  function autoConnect(world, board, ids) {
    var made = 0;
    board.machines.forEach(function (from) {
      if (!hasOutput(from)) return;
      board.machines.forEach(function (to) {
        if (from === to) return;
        if (ids && ids.indexOf(from.id) < 0 && ids.indexOf(to.id) < 0) return;
        for (var port = 0; port < inputCount(world, to); port++) {
          if (!dotsTouch(world, from, to, port)) continue;
          var ix = indexBoard(board);
          if (ix.out.has(from.id) || ix.into.has(to.id + ":" + port)) continue;
          if (connect(world, board, from.id, to.id, port).link) made++;
        }
      });
    });
    return made;
  }

  // Saves catch up once: modules become frames, and (from before touching dots connected by
  // themselves) touching dots connect. Modules that are the same become one on every load.
  function upgradeWorld(world) {
    if (world.version < 3) {
      refitWorld(world);
      if (world.version < 2) {
        autoConnect(world, world.root);
        Object.keys(world.defs).forEach(function (id) {
          autoConnect(world, world.defs[id].board);
        });
      }
      world.version = 3;
    }
    while (mergeTwinsOnce(world));
    invalidate();
  }

  function removeMachines(board, ids) {
    var set = new Set();
    board.machines.forEach(function (m) {
      if (ids.indexOf(m.id) >= 0 && !isFixed(m)) set.add(m.id);
    });
    board.machines = board.machines.filter(function (m) {
      return !set.has(m.id);
    });
    board.links = board.links.filter(function (l) {
      return !set.has(l.from) && !set.has(l.to);
    });
    invalidate();
    return set.size;
  }

  // ---------- Evaluation ----------

  function invalidate() {
    moduleMemo.clear();
    countMemo.clear();
  }

  function compute(world, m, inputs, ctx) {
    switch (m.type) {
      case "source":
        return sheet(m.color);
      case "cut":
        return inputs[0] ? cut(inputs[0], m.half) : 0;
      case "stack":
        return inputs[0] && inputs[1] ? overlay(inputs[0], inputs[1], m.pos.x, m.pos.y) : 0;
      case "join":
        return inputs[0] && inputs[1] ? join(inputs[0], inputs[1], m.dir) : 0;
      case "module":
        return inputs.every(Boolean) ? evalModule(world, m.defId, inputs) : 0;
      case "in":
        return (ctx && ctx[m.index]) || 0;
      default:
        return inputs[0] || 0;
    }
  }

  function evalBoard(world, board, ctx) {
    var ix = indexBoard(board);
    var res = new Map();
    function ev(m) {
      if (res.has(m.id)) return res.get(m.id);
      res.set(m.id, 0);
      var inputs = [];
      var n = inputCount(world, m);
      for (var p = 0; p < n; p++) {
        var link = ix.into.get(m.id + ":" + p);
        inputs.push(link ? ev(ix.byId.get(link.from)) : 0);
      }
      var value = compute(world, m, inputs, ctx);
      res.set(m.id, value);
      return value;
    }
    board.machines.forEach(ev);
    return res;
  }

  function evalModule(world, defId, inputs) {
    var key = defId + ":" + inputs.join(",");
    if (moduleMemo.has(key)) return moduleMemo.get(key);
    var def = world.defs[defId];
    var value = evalBoard(world, def.board, inputs).get(def.outPad) || 0;
    moduleMemo.set(key, value);
    return value;
  }

  function inputsFor(world, board, machineId, evals) {
    var ix = indexBoard(board);
    var m = ix.byId.get(machineId);
    var inputs = [];
    for (var p = 0; p < inputCount(world, m); p++) {
      var link = ix.into.get(m.id + ":" + p);
      inputs.push(link ? evals.get(link.from) || 0 : 0);
    }
    return inputs;
  }

  function machineWeight(world, m) {
    if (m.type === "source" || m.type === "cut" || m.type === "stack" || m.type === "join") {
      return 1;
    }
    if (m.type === "module") {
      if (!countMemo.has(m.defId))
        countMemo.set(m.defId, boardCount(world, world.defs[m.defId].board));
      return countMemo.get(m.defId);
    }
    return 0;
  }

  function boardCount(world, board) {
    return board.machines.reduce(function (sum, m) {
      return sum + machineWeight(world, m);
    }, 0);
  }

  function selectionCount(world, board, ids) {
    return board.machines.reduce(function (sum, m) {
      return sum + (ids.indexOf(m.id) >= 0 ? machineWeight(world, m) : 0);
    }, 0);
  }

  // Number of machines in the whole chain feeding this building.
  function chainCount(world, board, machineId) {
    var ix = indexBoard(board);
    function walk(m) {
      var sum = machineWeight(world, m);
      for (var p = 0; p < inputCount(world, m); p++) {
        var link = ix.into.get(m.id + ":" + p);
        if (link) sum += walk(ix.byId.get(link.from));
      }
      return sum;
    }
    return walk(ix.byId.get(machineId));
  }

  function defContains(world, defId, targetId) {
    if (defId === targetId) return true;
    return world.defs[defId].board.machines.some(function (m) {
      return m.type === "module" && defContains(world, m.defId, targetId);
    });
  }

  // A module must never end up inside itself.
  function canPlaceDef(world, hostDefId, defId) {
    return hostDefId === null || hostDefId === undefined || !defContains(world, defId, hostDefId);
  }

  function instanceCount(world, defId) {
    function inBoard(board) {
      return board.machines.filter(function (m) {
        return m.type === "module" && m.defId === defId;
      }).length;
    }
    return Object.keys(world.defs).reduce(function (sum, id) {
      return sum + inBoard(world.defs[id].board);
    }, inBoard(world.root));
  }

  // ---------- Framing into a module ----------

  function unionRect(a, b) {
    if (!a) return { x: b.x, y: b.y, w: b.w, h: b.h };
    var x = Math.min(a.x, b.x);
    var y = Math.min(a.y, b.y);
    return {
      x: x,
      y: y,
      w: Math.max(a.x + a.w, b.x + b.w) - x,
      h: Math.max(a.y + a.h, b.y + b.h) - y,
    };
  }

  // A frame is a rectangle, so whatever else it covers comes along. The Goal never does.
  function compressCheck(world, board, ids) {
    var ix = indexBoard(board);
    var kept = ids.filter(function (id) {
      var m = ix.byId.get(id);
      return m && !isFixed(m);
    });
    if (!kept.length) return { ok: false, reason: "Select at least one machine." };
    var set = new Set(kept);
    var rect = null;
    kept.forEach(function (id) {
      rect = unionRect(rect, machineRect(world, ix.byId.get(id)));
    });
    var goalCovered = false;
    var grew = true;
    function take(m) {
      if (set.has(m.id) || m.type === "in" || m.type === "out") return;
      var r = machineRect(world, m);
      if (!rectsOverlap(rect, r)) return;
      if (isFixed(m)) {
        goalCovered = true;
        return;
      }
      set.add(m.id);
      rect = unionRect(rect, r);
      grew = true;
    }
    while (grew) {
      grew = false;
      board.machines.forEach(take);
    }
    if (goalCovered) return { ok: false, rect: rect, reason: "The Goal stays outside a frame." };
    var all = Array.from(set);
    var roots = all.filter(function (id) {
      var l = ix.out.get(id);
      return !l || !set.has(l.to);
    });
    if (roots.length > 1) {
      return {
        ok: false,
        rect: rect,
        reason: "This frame has " + roots.length + " ends, and a module exports only one.",
      };
    }
    return { ok: true, ids: all, root: roots[0], rect: rect };
  }

  // Puts the machines into a definition without moving them on the board: the module stands exactly
  // around them, and its dots sit on the frame in the rows of what they connect to.
  function fitDef(world, def) {
    var ix = indexBoard(def.board);
    var rect = null;
    var members = def.board.machines.filter(function (m) {
      return m.type !== "in" && m.type !== "out";
    });
    members.forEach(function (m) {
      rect = unionRect(rect, machineRect(world, m));
    });
    var dx = rect ? -rect.x : 0;
    var dy = rect ? -rect.y : 0;
    members.forEach(function (m) {
      m.x += dx;
      m.y += dy;
    });
    def.w = rect ? rect.w : def.w || 3;
    def.h = rect ? rect.h : def.h || 3;

    var used = new Set();
    function freeRow(wanted) {
      var row = Math.max(0, wanted);
      for (var step = 0; ; step++) {
        var below = row + step;
        if (!used.has(below)) return below;
        var above = row - step;
        if (above >= 0 && !used.has(above)) return above;
      }
    }
    def.inRows = def.inputPads.map(function (padId) {
      var pad = ix.byId.get(padId);
      var link = ix.out.get(padId);
      var target = link ? ix.byId.get(link.to) : null;
      var wanted =
        target && target.type !== "out" ? target.y + inputRow(world, target, link.port) : pad.y;
      var row = freeRow(wanted);
      used.add(row);
      pad.x = 0;
      pad.y = row;
      def.h = Math.max(def.h, row + 1);
      return row;
    });
    var outPad = ix.byId.get(def.outPad);
    var last = ix.into.get(def.outPad + ":0");
    var from = last ? ix.byId.get(last.from) : null;
    def.outRow = Math.max(0, from ? from.y + outputRow(world, from) : outPad.y);
    outPad.x = def.w;
    outPad.y = def.outRow;
    def.h = Math.max(def.h, def.outRow + 1);
    return { dx: dx, dy: dy };
  }

  function allBoards(world) {
    return [world.root].concat(
      Object.keys(world.defs).map(function (id) {
        return world.defs[id].board;
      })
    );
  }

  // A frame that stands on something moves down until it is free. Machines stay where they are, and
  // of two frames the later one moves.
  function separate(world, board) {
    var later = new Set();
    board.machines.forEach(function (m) {
      if (m.type === "module") later.add(m.id);
    });
    board.machines.forEach(function (m) {
      if (m.type !== "module") return;
      m.y += findFreeOffset(world, board, [machineRect(world, m)], later);
      later.delete(m.id);
    });
  }

  // After any edit: every definition stands exactly around its machines again. A machine moved past
  // the top or the left edge moves the frame instead, so nothing jumps on the screen.
  function refitWorld(world) {
    var done = new Set();
    function visit(defId) {
      if (done.has(defId)) return;
      done.add(defId);
      var def = world.defs[defId];
      def.board.machines.forEach(function (m) {
        if (m.type === "module") visit(m.defId);
      });
      separate(world, def.board);
      var shift = fitDef(world, def);
      if (!shift.dx && !shift.dy) return;
      allBoards(world).forEach(function (b) {
        b.machines.forEach(function (m) {
          if (m.type !== "module" || m.defId !== defId) return;
          m.x -= shift.dx;
          m.y -= shift.dy;
        });
      });
    }
    Object.keys(world.defs).forEach(visit);
    separate(world, world.root);
  }

  // Two definitions are the same module when the same machines stand in the same places, connected
  // the same way. Ids don't count, so a frame around a pasted chain matches the original's frame.
  function defSignature(def) {
    var labels = new Map();
    def.inputPads.forEach(function (padId, i) {
      labels.set(padId, "in" + i);
    });
    labels.set(def.outPad, "out");
    var members = def.board.machines
      .filter(function (m) {
        return m.type !== "in" && m.type !== "out";
      })
      .sort(function (a, b) {
        return a.y - b.y || a.x - b.x;
      });
    members.forEach(function (m, i) {
      labels.set(m.id, i);
    });
    return JSON.stringify({
      machines: members.map(function (m) {
        return [m.type, m.x, m.y, m.color, m.half, m.pos, m.dir, m.defId];
      }),
      links: def.board.links
        .map(function (l) {
          return [labels.get(l.from), labels.get(l.to), l.port].join(">");
        })
        .sort(),
      inRows: def.inRows,
      outRow: def.outRow,
    });
  }

  // One pass, because a merge can make two modules that contain them the same as well. The older
  // definition stays. Returns whether anything merged.
  function mergeTwinsOnce(world) {
    var first = new Map();
    var merged = false;
    Object.keys(world.defs).forEach(function (id) {
      var signature = defSignature(world.defs[id]);
      if (!first.has(signature)) {
        first.set(signature, id);
        return;
      }
      allBoards(world).forEach(function (b) {
        b.machines.forEach(function (m) {
          if (m.type === "module" && m.defId === id) m.defId = first.get(signature);
        });
      });
      delete world.defs[id];
      merged = true;
    });
    return merged;
  }

  // Takes the frame away: the machines stay where they are, connected as they were.
  function unframe(world, board, instId) {
    var ix = indexBoard(board);
    var inst = ix.byId.get(instId);
    if (!inst || inst.type !== "module") return null;
    var def = world.defs[inst.defId];
    var inner = indexBoard(def.board);
    var map = new Map();
    def.board.machines.forEach(function (c) {
      if (c.type === "in" || c.type === "out") return;
      var m = makeMachine(world, {
        type: c.type,
        x: inst.x + c.x,
        y: inst.y + c.y,
        color: c.color,
        half: c.half,
        pos: c.pos,
        dir: c.dir,
        defId: c.defId,
      });
      board.machines.push(m);
      map.set(c.id, m.id);
    });
    var links = [];
    def.board.links.forEach(function (l) {
      if (map.has(l.from) && map.has(l.to)) {
        links.push({ from: map.get(l.from), to: map.get(l.to), port: l.port });
      }
    });
    def.inputPads.forEach(function (padId, port) {
      var inside = inner.out.get(padId);
      var outside = ix.into.get(inst.id + ":" + port);
      if (inside && outside && map.has(inside.to)) {
        links.push({ from: outside.from, to: map.get(inside.to), port: inside.port });
      }
    });
    var last = inner.into.get(def.outPad + ":0");
    var after = ix.out.get(inst.id);
    if (last && after && map.has(last.from)) {
      links.push({ from: map.get(last.from), to: after.to, port: after.port });
    }
    board.machines = board.machines.filter(function (m) {
      return m.id !== inst.id;
    });
    board.links = board.links.filter(function (l) {
      return l.from !== inst.id && l.to !== inst.id;
    });
    links.forEach(function (l) {
      board.links.push({ id: world.nextId++, from: l.from, to: l.to, port: l.port });
    });
    invalidate();
    return { ids: Array.from(map.values()) };
  }

  function compress(world, board, ids) {
    var check = compressCheck(world, board, ids);
    if (!check.ok) return { error: check.reason };
    var ix = indexBoard(board);
    var set = new Set(check.ids);
    var members = check.ids.map(function (id) {
      return ix.byId.get(id);
    });
    var root = ix.byId.get(check.root);

    var inputs = [];
    members.forEach(function (m) {
      for (var p = 0; p < inputCount(world, m); p++) {
        var link = ix.into.get(m.id + ":" + p);
        if (!link || !set.has(link.from)) {
          inputs.push({ m: m, port: p, ext: link || null, y: m.y + inputRow(world, m, p), x: m.x });
        }
      }
    });
    inputs.sort(function (a, b) {
      return a.y - b.y || a.x - b.x || a.m.id - b.m.id || a.port - b.port;
    });

    var outLink = ix.out.get(root.id) || null;
    var number = world.nextModule++;
    var def = {
      id: "m" + number,
      name: "Module " + number,
      board: newBoard(),
      inputPads: [],
      outPad: 0,
    };

    // Chain members move into the definition and keep their ids.
    def.board.links = board.links.filter(function (l) {
      return set.has(l.from) && set.has(l.to);
    });
    board.links = board.links.filter(function (l) {
      return !set.has(l.from) && !set.has(l.to);
    });
    board.machines = board.machines.filter(function (m) {
      return !set.has(m.id);
    });
    members.forEach(function (m) {
      def.board.machines.push(m);
    });

    inputs.forEach(function (inp, i) {
      var pad = makeMachine(world, { type: "in", index: i, x: 0, y: inp.y });
      def.board.machines.push(pad);
      def.inputPads.push(pad.id);
      def.board.links.push({ id: world.nextId++, from: pad.id, to: inp.m.id, port: inp.port });
    });
    var outPad = makeMachine(world, { type: "out", x: 0, y: 0 });
    def.board.machines.push(outPad);
    def.outPad = outPad.id;
    def.board.links.push({ id: world.nextId++, from: root.id, to: outPad.id, port: 0 });
    world.defs[def.id] = def;
    fitDef(world, def);

    // A frame around the same machines as an existing module is that module, not a new one.
    var signature = defSignature(def);
    var twinId = Object.keys(world.defs).find(function (id) {
      return id !== def.id && defSignature(world.defs[id]) === signature;
    });
    if (twinId) {
      delete world.defs[def.id];
      world.nextModule = number;
      def = world.defs[twinId];
    }

    // The frame stands exactly around the machines, so nothing moves on the board.
    var inst = makeMachine(world, {
      type: "module",
      defId: def.id,
      x: check.rect.x,
      y: check.rect.y,
    });
    board.machines.push(inst);
    inputs.forEach(function (inp, i) {
      if (inp.ext)
        board.links.push({ id: world.nextId++, from: inp.ext.from, to: inst.id, port: i });
    });
    if (outLink)
      board.links.push({ id: world.nextId++, from: inst.id, to: outLink.to, port: outLink.port });
    invalidate();
    return { machine: inst, def: def, reused: !!twinId };
  }

  // ---------- Copying ----------

  function copyMachines(world, board, ids) {
    var ms = board.machines.filter(function (m) {
      return ids.indexOf(m.id) >= 0 && !isFixed(m);
    });
    if (!ms.length) return null;
    var kept = new Set(
      ms.map(function (m) {
        return m.id;
      })
    );
    var minX = Math.min.apply(
      null,
      ms.map(function (m) {
        return m.x;
      })
    );
    var minY = Math.min.apply(
      null,
      ms.map(function (m) {
        return m.y;
      })
    );
    return {
      machines: ms.map(function (m) {
        var c = JSON.parse(JSON.stringify(m));
        c.x -= minX;
        c.y -= minY;
        return c;
      }),
      links: board.links
        .filter(function (l) {
          return kept.has(l.from) && kept.has(l.to);
        })
        .map(function (l) {
          return { from: l.from, to: l.to, port: l.port };
        }),
    };
  }

  function paste(world, board, clip, x, y, hostDefId) {
    var items = clip.machines;
    var blocked = items.some(function (c) {
      return c.type === "module" && !canPlaceDef(world, hostDefId, c.defId);
    });
    if (blocked) return { error: "A module cannot go inside itself." };
    var rects = items.map(function (c) {
      var s = machineSize(world, c);
      return { x: x + c.x, y: y + c.y, w: s.w, h: s.h };
    });
    var dy = findFreeOffset(world, board, rects);
    var map = new Map();
    items.forEach(function (c) {
      var m = makeMachine(world, {
        type: c.type,
        x: x + c.x,
        y: y + c.y + dy,
        color: c.color,
        half: c.half,
        pos: c.pos,
        dir: c.dir,
        defId: c.defId,
      });
      board.machines.push(m);
      map.set(c.id, m.id);
    });
    clip.links.forEach(function (l) {
      if (map.has(l.from) && map.has(l.to)) {
        board.links.push({
          id: world.nextId++,
          from: map.get(l.from),
          to: map.get(l.to),
          port: l.port,
        });
      }
    });
    invalidate();
    return {
      ids: Array.from(map.values()),
    };
  }

  // ---------- Belts ----------

  function routeTiles(sx, sy, ex, ey) {
    var path = [{ x: sx, y: sy }];
    function walk(tx, ty) {
      var c = path[path.length - 1];
      while (c.x !== tx || c.y !== ty) {
        var nx = c.x + Math.sign(tx - c.x);
        var ny = nx === c.x ? c.y + Math.sign(ty - c.y) : c.y;
        c = { x: nx, y: ny };
        path.push(c);
      }
    }
    if (sx <= ex) {
      var midX = Math.floor((sx + ex) / 2);
      walk(midX, sy);
      walk(midX, ey);
      walk(ex, ey);
    } else {
      var midY = sy === ey ? sy + 3 : Math.floor((sy + ey) / 2);
      walk(sx, midY);
      walk(ex, midY);
      walk(ex, ey);
    }
    return path;
  }

  function linkPath(world, ix, link) {
    var from = ix.byId.get(link.from);
    var to = ix.byId.get(link.to);
    var a = outputTile(world, from);
    // Touching dots leave no room for a belt: one slot that is never drawn, however the link got here.
    if (dotsTouch(world, from, to, link.port)) return [a];
    var b = inputTile(world, to, link.port);
    return routeTiles(a.x, a.y, b.x, b.y);
  }

  // ---------- Simulation ----------
  // A belt is a row of slots. Each tick a block moves one slot if the next one is free.
  // A machine takes one block from each input and makes one block. Order runs from the end of
  // the chain to its start, so a full belt flows without gaps: that is the chain rule.

  function createSim() {
    return { tick: 0, belts: new Map(), order: [], ix: null };
  }

  function syncSim(sim, world, board, ctx) {
    var ix = indexBoard(board);
    var belts = new Map();
    var made = evalBoard(world, board, ctx);
    board.links.forEach(function (link) {
      var path = linkPath(world, ix, link);
      var touching = dotsTouch(world, ix.byId.get(link.from), ix.byId.get(link.to), link.port);
      var old = sim.belts.get(link.id);
      if (old && old.path.length === path.length) {
        old.path = path;
        old.link = link;
        old.touching = touching;
        // A belt only carries what its machine makes now, so an edit upstream never leaves
        // old blocks waiting in front of a Goal that will not take them.
        var current = made.get(link.from) || 0;
        for (var i = 0; i < old.items.length; i++) {
          if (old.items[i] !== current) old.items[i] = 0;
        }
        belts.set(link.id, old);
      } else {
        belts.set(link.id, {
          link: link,
          path: path,
          touching: touching,
          items: new Array(path.length).fill(0),
          moved: new Array(path.length).fill(0),
        });
      }
    });
    var order = [];
    var stack = board.machines.filter(function (m) {
      return !ix.out.has(m.id);
    });
    stack.sort(function (a, b) {
      return b.id - a.id;
    });
    while (stack.length) {
      var m = stack.pop();
      order.push(m);
      for (var p = inputCount(world, m) - 1; p >= 0; p--) {
        var link = ix.into.get(m.id + ":" + p);
        if (link) stack.push(ix.byId.get(link.from));
      }
    }
    sim.belts = belts;
    sim.order = order;
    sim.ix = ix;
  }

  function shiftBelt(belt) {
    var items = belt.items;
    var moved = belt.moved;
    moved[0] = 0;
    for (var i = items.length - 1; i > 0; i--) {
      if (!items[i] && items[i - 1]) {
        items[i] = items[i - 1];
        items[i - 1] = 0;
        moved[i] = 1;
      } else {
        moved[i] = 0;
      }
    }
  }

  // goalWants: the only block a Goal takes; anything else waits on its belt. Undefined means it takes all.
  function stepSim(sim, world, ctx, goalWants) {
    var ix = sim.ix;
    var events = [];
    sim.tick++;
    for (var k = 0; k < sim.order.length; k++) {
      var m = sim.order[k];
      var outLink = ix.out.get(m.id);
      var belt = outLink ? sim.belts.get(outLink.id) : null;
      if (belt) shiftBelt(belt);

      var n = inputCount(world, m);
      var inputs = [];
      var ready = true;
      for (var p = 0; p < n; p++) {
        var link = ix.into.get(m.id + ":" + p);
        var inBelt = link ? sim.belts.get(link.id) : null;
        var value = inBelt ? inBelt.items[inBelt.items.length - 1] : 0;
        if (!value) {
          ready = false;
          break;
        }
        inputs.push(value);
      }
      if (!ready) continue;
      if (m.type === "goal" && goalWants !== undefined && inputs[0] !== goalWants) continue;

      if (m.type === "goal" || m.type === "out") {
        consume(ix, sim, m, n);
        if (m.type === "goal") events.push({ machine: m.id, block: inputs[0] });
        continue;
      }
      if (!belt || belt.items[0]) continue;
      var product = compute(world, m, inputs, ctx);
      if (!product) continue;
      consume(ix, sim, m, n);
      belt.items[0] = product;
      belt.moved[0] = 1;
    }
    return events;
  }

  function consume(ix, sim, m, n) {
    for (var p = 0; p < n; p++) {
      var b = sim.belts.get(ix.into.get(m.id + ":" + p).id);
      b.items[b.items.length - 1] = 0;
    }
  }

  // State fingerprint by block content, not by ids.
  function simHash(sim) {
    var parts = ["t" + sim.tick];
    Array.from(sim.belts.keys())
      .sort(function (a, b) {
        return a - b;
      })
      .forEach(function (id) {
        parts.push(
          id +
            "=" +
            sim.belts
              .get(id)
              .items.map(function (v) {
                return v ? blocks[v].key : "-";
              })
              .join("|")
        );
      });
    return parts.join(";");
  }

  root.NWGame = {
    SHEET: SHEET,
    MIN_SIDE: MIN_SIDE,
    MAX_SIDE: MAX_SIDE,
    HALVES: HALVES,
    block: block,
    sheet: sheet,
    blockFromRows: blockFromRows,
    cut: cut,
    overlay: overlay,
    join: join,
    overlaySlots: overlaySlots,
    newWorld: newWorld,
    newBoard: newBoard,
    inputCount: inputCount,
    hasOutput: hasOutput,
    isFixed: isFixed,
    machineSize: machineSize,
    machineRect: machineRect,
    inputRow: inputRow,
    outputRow: outputRow,
    addMachine: addMachine,
    configure: configure,
    indexBoard: indexBoard,
    isFree: isFree,
    findFreeOffset: findFreeOffset,
    connect: connect,
    disconnect: disconnect,
    autoConnect: autoConnect,
    upgradeWorld: upgradeWorld,
    removeMachines: removeMachines,
    invalidate: invalidate,
    evalBoard: evalBoard,
    evalModule: evalModule,
    inputsFor: inputsFor,
    boardCount: boardCount,
    selectionCount: selectionCount,
    chainCount: chainCount,
    canPlaceDef: canPlaceDef,
    instanceCount: instanceCount,
    compressCheck: compressCheck,
    refitWorld: refitWorld,
    unframe: unframe,
    compress: compress,
    copyMachines: copyMachines,
    paste: paste,
    routeTiles: routeTiles,
    createSim: createSim,
    syncSim: syncSim,
    stepSim: stepSim,
    simHash: simHash,
  };
})(typeof window !== "undefined" ? window : globalThis);
