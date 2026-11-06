// Nestworks - drawing and input. All rules live in game.js.
(function () {
  "use strict";

  var G = window.NWGame;
  var GOALS = window.NWGoals;

  var TILE = 32;
  var MIN_ZOOM = 0.15;
  var MAX_ZOOM = 3;
  var SAVE_KEY = "nestworks-save-v2";
  var UNDO_LIMIT = 200;

  // First five colours of the water-sort palette, whose order maximises the spacing of every prefix.
  var COLORS = [null, "#1f5ed9", "#fed454", "#e52300", "#25984d", "#94cdff"];
  var COLOR_NAMES = [null, "Blue", "Yellow", "Red", "Green", "Sky"];
  var HALF_NAMES = { L: "Left", R: "Right", T: "Top", B: "Bottom" };
  var JOIN_NAMES = { H: "Side by side", V: "One above the other" };
  var TYPE_NAMES = {
    source: "Source",
    cut: "Cut",
    stack: "Stack",
    join: "Join",
    goal: "Goal",
    in: "Input",
    out: "Output",
  };
  var TYPE_FILL = {
    source: "#3a4252",
    cut: "#44495c",
    stack: "#4c4563",
    join: "#5a4458",
    goal: "#5a4d35",
    module: "#2f5354",
    in: "#37503b",
    out: "#37503b",
  };

  var canvas = document.getElementById("board");
  var ctx = canvas.getContext("2d");
  var W = 0;
  var H = 0;
  var DPR = 1;

  var S = {
    world: null,
    goals: {},
    stack: [],
    evals: new Map(),
    selection: new Set(),
    tool: null,
    drag: null,
    undo: [],
    redo: [],
    tickMs: 200,
    clip: null,
    keys: new Set(),
    acc: 0,
    last: 0,
    lastDelivered: new Map(),
    flash: new Map(),
    bestCache: new Map(),
    mouse: { sx: 0, sy: 0, wx: 0, wy: 0 },
    resetArmed: false,
  };

  GOALS.forEach(function (g) {
    g.block = G.blockFromRows(g.rows, g.scale);
  });

  // ---------- State helpers ----------

  function frame() {
    return S.stack[S.stack.length - 1];
  }
  function board() {
    var f = frame();
    return f.defId === null ? S.world.root : S.world.defs[f.defId].board;
  }
  function cam() {
    return frame().cam;
  }
  function byId(id) {
    return board().machines.find(function (m) {
      return m.id === id;
    });
  }
  function selectedIds() {
    return Array.from(S.selection);
  }

  function machineWord(n) {
    return n === 1 ? "1 machine" : n + " machines";
  }

  function structureChanged() {
    G.invalidate();
    var f = frame();
    G.syncSim(f.sim, S.world, board(), f.ctx);
    S.evals = G.evalBoard(S.world, board(), f.ctx);
    S.bestCache.clear();
    S.selection.forEach(function (id) {
      if (!byId(id)) S.selection.delete(id);
    });
    renderAll();
    save();
  }

  function pushUndo(snapshot) {
    S.undo.push(snapshot || JSON.stringify(S.world));
    if (S.undo.length > UNDO_LIMIT) S.undo.shift();
    S.redo = [];
  }

  function edit(fn) {
    var snapshot = JSON.stringify(S.world);
    var result = fn();
    if (result === false) return;
    pushUndo(snapshot);
    structureChanged();
  }

  function restore(json) {
    S.world = JSON.parse(json);
    // The screen falls back to the deepest level that still exists.
    while (S.stack.length > 1 && !S.world.defs[frame().defId]) S.stack.pop();
    S.stack.forEach(function (f) {
      f.sim = G.createSim();
    });
    structureChanged();
  }

  function undo() {
    if (!S.undo.length) return;
    S.redo.push(JSON.stringify(S.world));
    restore(S.undo.pop());
  }

  function redo() {
    if (!S.redo.length) return;
    S.undo.push(JSON.stringify(S.world));
    restore(S.redo.pop());
  }

  function save() {
    try {
      localStorage.setItem(
        SAVE_KEY,
        JSON.stringify({
          world: S.world,
          goals: S.goals,
          tickMs: S.tickMs,
          cam: S.stack[0].cam,
          seenHelp: true,
        })
      );
    } catch {
      /* a full or blocked store must never stop the game */
    }
  }

  function load() {
    try {
      var raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      var data = JSON.parse(raw);
      return data && data.world && data.world.root ? data : null;
    } catch {
      return null;
    }
  }

  function newGame() {
    S.world = G.newWorld();
    G.addMachine(S.world, S.world.root, { type: "goal", x: 8, y: -1 });
    S.goals = {};
    S.undo = [];
    S.redo = [];
    S.selection.clear();
    S.tool = null;
    S.lastDelivered.clear();
    S.stack = [{ defId: null, ctx: [], cam: { x: 2, y: 0, z: 1 }, sim: G.createSim() }];
  }

  // ---------- Coordinates ----------

  function toWorld(sx, sy) {
    var c = cam();
    var P = TILE * c.z;
    return { x: (sx - W / 2) / P + c.x, y: (sy - H / 2) / P + c.y };
  }

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = W * DPR;
    canvas.height = H * DPR;
  }

  // ---------- Sprites ----------

  var sprites = new Map();

  function sprite(id) {
    var c = sprites.get(id);
    if (c) return c;
    var b = G.block(id);
    c = document.createElement("canvas");
    c.width = b.w;
    c.height = b.h;
    var g = c.getContext("2d");
    for (var y = 0; y < b.h; y++) {
      for (var x = 0; x < b.w; x++) {
        var v = b.cells[y * b.w + x];
        if (v) {
          g.fillStyle = COLORS[v];
          g.fillRect(x, y, 1, 1);
        }
      }
    }
    sprites.set(id, c);
    return c;
  }

  // Size is the on-screen width of a full 8-cell block, so a cut block looks smaller and a bigger
  // one shrinks to fit.
  function drawBlock(g, id, cx, cy, size) {
    var b = G.block(id);
    var cell = size / Math.max(G.SHEET, b.w, b.h);
    var w = b.w * cell;
    var h = b.h * cell;
    g.imageSmoothingEnabled = false;
    g.drawImage(sprite(id), cx - w / 2, cy - h / 2, w, h);
    g.strokeStyle = "rgba(0,0,0,0.45)";
    g.lineWidth = 1;
    g.strokeRect(cx - w / 2, cy - h / 2, w, h);
  }

  function blockCanvas(id, cssSize) {
    var c = document.createElement("canvas");
    var ratio = Math.min(window.devicePixelRatio || 1, 2);
    c.width = cssSize * ratio;
    c.height = cssSize * ratio;
    c.style.width = cssSize + "px";
    c.style.height = cssSize + "px";
    if (id) {
      var g = c.getContext("2d");
      drawBlock(g, id, c.width / 2, c.height / 2, c.width);
    }
    return c;
  }

  // ---------- Hit tests ----------

  function machineAt(wx, wy) {
    var ms = board().machines;
    for (var i = ms.length - 1; i >= 0; i--) {
      var r = G.machineRect(S.world, ms[i]);
      if (wx >= r.x && wx < r.x + r.w && wy >= r.y && wy < r.y + r.h) return ms[i];
    }
    return null;
  }

  function portAt(wx, wy) {
    var ms = board().machines;
    var limit = 0.55;
    for (var i = ms.length - 1; i >= 0; i--) {
      var m = ms[i];
      var r = G.machineRect(S.world, m);
      if (G.hasOutput(m)) {
        var ox = r.x + r.w;
        var oy = r.y + G.outputRow(S.world, m) + 0.5;
        if (Math.hypot(wx - ox, wy - oy) < limit) return { m: m, kind: "out" };
      }
      var n = G.inputCount(S.world, m);
      for (var p = 0; p < n; p++) {
        var iy = r.y + G.inputRow(S.world, m, p) + 0.5;
        if (Math.hypot(wx - r.x, wy - iy) < limit) return { m: m, kind: "in", port: p };
      }
    }
    return null;
  }

  function linkAt(wx, wy) {
    var found = null;
    frame().sim.belts.forEach(function (belt) {
      if (found || belt.touching) return;
      for (var i = 0; i < belt.path.length; i++) {
        var t = belt.path[i];
        if (Math.hypot(wx - (t.x + 0.5), wy - (t.y + 0.5)) < 0.6) {
          found = belt.link;
          return;
        }
      }
    });
    return found;
  }

  // ---------- Drawing ----------

  function draw() {
    var c = cam();
    var P = TILE * c.z;
    var camX = c.x;
    var camY = c.y;
    function px(t) {
      return (t - camX) * P + W / 2;
    }
    function py(t) {
      return (t - camY) * P + H / 2;
    }
    var left = toWorld(0, 0);
    var right = toWorld(W, H);
    var sim = frame().sim;
    var world = S.world;

    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = "#1d2027";
    ctx.fillRect(0, 0, W, H);

    // Grid: faint dots, heavier every eight tiles.
    if (P >= 14) {
      ctx.fillStyle = "rgba(255,255,255,0.07)";
      for (var gx = Math.floor(left.x); gx <= right.x; gx++) {
        for (var gy = Math.floor(left.y); gy <= right.y; gy++) {
          ctx.fillRect(px(gx) - 1, py(gy) - 1, 2, 2);
        }
      }
    }
    ctx.fillStyle = "rgba(255,255,255,0.13)";
    for (var hx = Math.floor(left.x / 8) * 8; hx <= right.x; hx += 8) {
      for (var hy = Math.floor(left.y / 8) * 8; hy <= right.y; hy += 8) {
        ctx.fillRect(px(hx) - 2, py(hy) - 2, 4, 4);
      }
    }

    // Belts.
    var ix = sim.ix;
    var pulledOff = pulledOffLink();
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    sim.belts.forEach(function (belt) {
      if (belt.link.id === pulledOff || belt.touching) return;
      var from = ix.byId.get(belt.link.from);
      var to = ix.byId.get(belt.link.to);
      var fr = G.machineRect(world, from);
      var tr = G.machineRect(world, to);
      var startY = fr.y + G.outputRow(world, from) + 0.5;
      var endY = tr.y + G.inputRow(world, to, belt.link.port) + 0.5;
      ctx.beginPath();
      ctx.moveTo(px(fr.x + fr.w), py(startY));
      belt.path.forEach(function (t) {
        ctx.lineTo(px(t.x + 0.5), py(t.y + 0.5));
      });
      ctx.lineTo(px(tr.x), py(endY));
      ctx.strokeStyle = "#3b404d";
      ctx.lineWidth = Math.max(2, P * 0.62);
      ctx.stroke();
    });

    // Blocks on belts.
    if (P >= 8) {
      var t = Math.min(1, S.acc / S.tickMs);
      sim.belts.forEach(function (belt) {
        if (belt.link.id === pulledOff || belt.touching) return;
        var from = ix.byId.get(belt.link.from);
        var fr = G.machineRect(world, from);
        var startY = fr.y + G.outputRow(world, from) + 0.5;
        for (var i = 0; i < belt.items.length; i++) {
          var id = belt.items[i];
          if (!id) continue;
          var here = belt.path[i];
          var hx2 = here.x + 0.5;
          var hy2 = here.y + 0.5;
          if (belt.moved[i]) {
            var prevX = i > 0 ? belt.path[i - 1].x + 0.5 : fr.x + fr.w;
            var prevY = i > 0 ? belt.path[i - 1].y + 0.5 : startY;
            hx2 = prevX + (hx2 - prevX) * t;
            hy2 = prevY + (hy2 - prevY) * t;
          }
          if (hx2 < left.x - 1 || hx2 > right.x + 1 || hy2 < left.y - 1 || hy2 > right.y + 1)
            continue;
          drawBlock(ctx, id, px(hx2), py(hy2), P * 0.72);
        }
      });
    }

    // Buildings.
    board().machines.forEach(function (m) {
      var r = G.machineRect(world, m);
      if (r.x > right.x || r.x + r.w < left.x || r.y > right.y || r.y + r.h < left.y) return;
      drawMachine(m, r, px(r.x), py(r.y), r.w * P, r.h * P, P);
    });

    // Tool ghost.
    if (S.tool && !S.drag) {
      var ghost = toolRect();
      var free = G.isFree(world, board(), ghost);
      ctx.fillStyle = free ? "rgba(240,214,138,0.22)" : "rgba(229,35,0,0.28)";
      ctx.strokeStyle = free ? "#f0d68a" : "#e52300";
      ctx.lineWidth = 2;
      roundRect(px(ghost.x), py(ghost.y), ghost.w * P, ghost.h * P, 6);
      ctx.fill();
      ctx.stroke();
    }

    // Belt being dragged.
    if (S.drag && S.drag.kind === "link") {
      var port = S.drag.port;
      var pr = G.machineRect(world, port.m);
      var ax = port.kind === "out" ? pr.x + pr.w : pr.x;
      var ay =
        pr.y +
        (port.kind === "out" ? G.outputRow(world, port.m) : G.inputRow(world, port.m, port.port)) +
        0.5;
      ctx.strokeStyle = "#f0d68a";
      ctx.lineWidth = Math.max(2, P * 0.14);
      ctx.setLineDash([P * 0.3, P * 0.25]);
      ctx.beginPath();
      ctx.moveTo(px(ax), py(ay));
      ctx.lineTo(S.mouse.sx, S.mouse.sy);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Selection box.
    if (S.drag && S.drag.kind === "box") {
      ctx.fillStyle = "rgba(148,205,255,0.14)";
      ctx.strokeStyle = "#94cdff";
      ctx.lineWidth = 1;
      var bx = Math.min(S.drag.sx, S.mouse.sx);
      var by = Math.min(S.drag.sy, S.mouse.sy);
      var bw = Math.abs(S.mouse.sx - S.drag.sx);
      var bh = Math.abs(S.mouse.sy - S.drag.sy);
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeRect(bx, by, bw, bh);
    }
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function machineLabel(m) {
    if (m.type === "module") return S.world.defs[m.defId].name;
    if (m.type === "in") return "Input " + (m.index + 1);
    return TYPE_NAMES[m.type];
  }

  // What a building shows: the block it makes. The Goal shows the block it is asking for.
  function shownBlock(m) {
    if (m.type !== "goal") return S.evals.get(m.id) || 0;
    var next = nextGoal();
    return next ? next.block : S.lastDelivered.get(m.id) || 0;
  }

  function drawMachine(m, r, x, y, w, h, P) {
    var selected = S.selection.has(m.id);
    var flash = S.flash.get(m.id) || 0;
    ctx.fillStyle = TYPE_FILL[m.type];
    roundRect(x + 1, y + 1, w - 2, h - 2, Math.max(2, P * 0.2));
    ctx.fill();
    ctx.lineWidth = selected ? 2.5 : 1;
    ctx.strokeStyle = selected ? "#f0d68a" : flash > 0 ? "#7ee2a0" : "rgba(255,255,255,0.18)";
    if (flash > 0) ctx.lineWidth = 3;
    ctx.stroke();

    var product = shownBlock(m);
    var cx = x + w / 2;
    var cy = y + h / 2 + P * 0.2;
    if (product) {
      drawBlock(ctx, product, cx, cy, P * 1.9);
    } else {
      ctx.strokeStyle = "rgba(255,255,255,0.2)";
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(cx - P * 0.6, cy - P * 0.6, P * 1.2, P * 1.2);
      ctx.setLineDash([]);
    }

    if (P >= 18) {
      ctx.fillStyle = "#e6e3da";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.font = Math.round(P * 0.36) + "px system-ui, sans-serif";
      var label = machineLabel(m);
      ctx.fillText(label, x + P * 0.14, y + P * 0.08, w - P * 0.28);
    }

    if (P >= 18) {
      ctx.textAlign = "right";
      ctx.textBaseline = "top";
      ctx.font = Math.round(P * 0.32) + "px system-ui, sans-serif";
      if (m.type === "cut") {
        ctx.fillStyle = "rgba(255,255,255,0.8)";
        drawHalfGlyph(x + w - P * 0.5, y + P * 0.12, P * 0.36, m.half);
      }
      if (m.type === "join") drawJoinGlyph(x + w - P * 0.5, y + P * 0.12, P * 0.36, m.dir);
      if (m.type === "module") {
        ctx.fillStyle = "rgba(255,255,255,0.75)";
        ctx.textBaseline = "bottom";
        ctx.fillText(
          String(G.boardCount(S.world, S.world.defs[m.defId].board)),
          x + w - P * 0.12,
          y + h - P * 0.04
        );
      }
      if (m.type === "goal" && nextGoal()) {
        ctx.fillStyle = "rgba(255,255,255,0.85)";
        ctx.fillText(goalCount(nextGoal()) + "/" + nextGoal().need, x + w - P * 0.12, y + P * 0.08);
      }
    }

    // Dots.
    var dot = Math.max(2.5, P * 0.17);
    var linking = S.drag && S.drag.kind === "link";
    var hp = S.hoverPort && S.hoverPort.m.id === m.id ? S.hoverPort : null;
    if (G.hasOutput(m)) {
      var big = hp && hp.kind === "out";
      circle(x + w, y + (G.outputRow(S.world, m) + 0.5) * P, big ? dot * 1.5 : dot, "#f0d68a");
    }
    var n = G.inputCount(S.world, m);
    for (var p = 0; p < n; p++) {
      var iy = y + (G.inputRow(S.world, m, p) + 0.5) * P;
      var bigIn = hp && hp.kind === "in" && hp.port === p;
      circle(x, iy, bigIn ? dot * 1.5 : dot, linking ? "#ffffff" : "#94cdff");
      var portLabel = P >= 18 ? inputLabel(m, p) : null;
      if (portLabel) {
        ctx.fillStyle = "rgba(255,255,255,0.75)";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.font = Math.round(P * 0.28) + "px system-ui, sans-serif";
        ctx.fillText(portLabel, x + dot + 2, iy + (p === 0 ? P * 0.34 : -P * 0.34));
      }
    }
  }

  function inputLabel(m, port) {
    if (m.type === "stack") return port === 0 ? "top" : "base";
    if (m.type !== "join") return null;
    if (m.dir === "H") return port === 0 ? "left" : "right";
    return port === 0 ? "top" : "bottom";
  }

  function drawJoinGlyph(x, y, s, dir) {
    ctx.strokeStyle = "rgba(255,255,255,0.8)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, s, s);
    ctx.beginPath();
    ctx.moveTo(dir === "H" ? x + s / 2 : x, dir === "H" ? y : y + s / 2);
    ctx.lineTo(dir === "H" ? x + s / 2 : x + s, dir === "H" ? y + s : y + s / 2);
    ctx.stroke();
  }

  function drawHalfGlyph(x, y, s, half) {
    ctx.strokeStyle = "rgba(255,255,255,0.8)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, s, s);
    var hx = half === "R" ? x + s / 2 : x;
    var hy = half === "B" ? y + s / 2 : y;
    var hw = half === "L" || half === "R" ? s / 2 : s;
    var hh = half === "T" || half === "B" ? s / 2 : s;
    ctx.fillRect(hx, hy, hw, hh);
  }

  function circle(x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.5)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // ---------- Tools ----------

  function toolInputs(tool) {
    return tool.type === "module"
      ? S.world.defs[tool.defId].inputPads.length
      : tool.type === "stack" || tool.type === "join"
        ? 2
        : 1;
  }

  function toolRect() {
    var h = Math.max(3, 2 * toolInputs(S.tool) - 1);
    return {
      x: Math.floor(S.mouse.wx - 1),
      y: Math.floor(S.mouse.wy - (h - 1) / 2),
      w: 3,
      h: h,
    };
  }

  function setTool(tool) {
    var same =
      S.tool &&
      tool &&
      S.tool.type === tool.type &&
      S.tool.color === tool.color &&
      S.tool.defId === tool.defId;
    S.tool = same ? null : tool;
    renderPalette();
  }

  function placeTool() {
    var r = toolRect();
    if (!G.isFree(S.world, board(), r)) return;
    edit(function () {
      var props = Object.assign({}, S.tool, { x: r.x, y: r.y });
      var m = G.addMachine(S.world, board(), props);
      G.autoConnect(S.world, board(), [m.id]);
      S.selection.clear();
    });
  }

  // ---------- Actions ----------

  function deleteSelection() {
    var ids = selectedIds();
    if (!ids.length) return;
    edit(function () {
      if (!G.removeMachines(board(), ids)) {
        toast("That one stays on the board.");
        return false;
      }
      S.selection.clear();
    });
  }

  function compressSelection() {
    var check = G.compressCheck(S.world, board(), selectedIds());
    if (!check.ok) {
      toast(check.reason);
      return;
    }
    edit(function () {
      var r = G.compress(S.world, board(), selectedIds());
      G.autoConnect(S.world, board(), [r.machine.id]);
      S.selection.clear();
      S.selection.add(r.machine.id);
      toast(r.def.name + ": " + machineWord(G.boardCount(S.world, r.def.board)));
    });
  }

  function copySelection() {
    var clip = G.copyMachines(S.world, board(), selectedIds());
    if (clip) {
      S.clip = clip;
      toast("Copied");
    }
  }

  function pasteClip() {
    if (!S.clip) return;
    edit(function () {
      var at = { x: Math.floor(S.mouse.wx), y: Math.floor(S.mouse.wy) };
      var res = G.paste(S.world, board(), S.clip, at.x, at.y, frame().defId);
      if (res.error) {
        toast(res.error);
        return false;
      }
      G.autoConnect(S.world, board(), res.ids);
      S.selection = new Set(res.ids);
    });
  }

  function enterModule(m) {
    var inputs = G.inputsFor(S.world, board(), m.id, S.evals);
    S.selection.clear();
    S.tool = null;
    S.stack.push({
      defId: m.defId,
      ctx: inputs,
      cam: fitCamera(S.world.defs[m.defId].board),
      sim: G.createSim(),
    });
    structureChanged();
  }

  function exitTo(level) {
    if (level < 0 || level >= S.stack.length - 1) return;
    S.stack.length = level + 1;
    S.selection.clear();
    S.tool = null;
    structureChanged();
  }

  function fitCamera(b) {
    var minX = Infinity;
    var minY = Infinity;
    var maxX = -Infinity;
    var maxY = -Infinity;
    b.machines.forEach(function (m) {
      var r = G.machineRect(S.world, m);
      minX = Math.min(minX, r.x);
      minY = Math.min(minY, r.y);
      maxX = Math.max(maxX, r.x + r.w);
      maxY = Math.max(maxY, r.y + r.h);
    });
    if (!b.machines.length) return { x: 0, y: 0, z: 1 };
    var z = Math.min(
      1,
      (W - 500) / (TILE * (maxX - minX + 4)),
      (H - 200) / (TILE * (maxY - minY + 4))
    );
    return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, z: Math.max(MIN_ZOOM, z) };
  }

  function samePort(a, b) {
    return !!a && !!b && a.m.id === b.m.id && a.kind === b.kind && a.port === b.port;
  }

  function linkOnPort(port) {
    var ix = G.indexBoard(board());
    return (
      (port.kind === "out" ? ix.out.get(port.m.id) : ix.into.get(port.m.id + ":" + port.port)) ||
      null
    );
  }

  // Dragging from a dot pulls its belt off: it stays hidden while the pointer is away from the dot,
  // and the release decides what happens to it.
  function pulledOffLink() {
    var d = S.drag;
    return d && d.kind === "link" && d.away && d.existing ? d.existing.id : null;
  }

  function finishLink(d, e) {
    var here = portAt(S.mouse.wx, S.mouse.wy);
    if (samePort(here, d.port)) return;
    var body = machineAt(S.mouse.wx, S.mouse.wy);
    // Released on empty board: the belt is gone. Over a panel or a building it can't connect to, nothing changes.
    if (!here && !body) {
      if (d.existing && e.target === canvas) {
        edit(function () {
          G.disconnect(board(), d.existing.id);
        });
      }
      return;
    }
    var target =
      here && here.kind !== d.port.kind ? here : body ? targetOnBody(d.port, body) : null;
    if (target && target.m.id !== d.port.m.id) linkFrom(d.port, target);
  }

  function linkFrom(port, target) {
    var from;
    var to;
    var toPort;
    if (port.kind === "out") {
      from = port.m;
      if (target.kind === "in") {
        to = target.m;
        toPort = target.port;
      }
    } else {
      to = port.m;
      toPort = port.port;
      if (target.kind === "out") from = target.m;
    }
    if (!from || !to) return;
    edit(function () {
      var res = G.connect(S.world, board(), from.id, to.id, toPort);
      if (res.error) {
        toast(res.error);
        return false;
      }
    });
  }

  // Dropping on a building's body picks the nearest free input, so aiming at the dot is not required.
  function targetOnBody(port, m) {
    if (port.kind === "in")
      return G.hasOutput(m) && m.id !== port.m.id ? { m: m, kind: "out" } : null;
    var n = G.inputCount(S.world, m);
    if (!n || m.id === port.m.id) return null;
    var ix = G.indexBoard(board());
    var best = null;
    var bestScore = Infinity;
    for (var p = 0; p < n; p++) {
      var row = m.y + G.inputRow(S.world, m, p) + 0.5;
      var score = Math.abs(S.mouse.wy - row) + (ix.into.has(m.id + ":" + p) ? 100 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = p;
      }
    }
    return { m: m, kind: "in", port: best };
  }

  function cycleCut(m) {
    edit(function () {
      var i = G.HALVES.indexOf(m.half);
      G.configure(m, { half: G.HALVES[(i + 1) % 4] });
    });
  }

  function flipJoin(m) {
    edit(function () {
      G.configure(m, { dir: m.dir === "H" ? "V" : "H" });
    });
  }

  function moveStackTop(dx, dy) {
    var m = onlySelected();
    if (!m || m.type !== "stack") return false;
    var inputs = G.inputsFor(S.world, board(), m.id, S.evals);
    if (!inputs[0] || !inputs[1]) return false;
    var s = G.overlaySlots(inputs[0], inputs[1]);
    edit(function () {
      G.configure(m, {
        pos: { x: ((m.pos.x % s.nx) + dx + s.nx) % s.nx, y: ((m.pos.y % s.ny) + dy + s.ny) % s.ny },
      });
    });
    return true;
  }

  function onlySelected() {
    if (S.selection.size !== 1) return null;
    return byId(selectedIds()[0]) || null;
  }

  // ---------- Mouse ----------

  function updateMouse(e) {
    S.mouse.sx = e.clientX;
    S.mouse.sy = e.clientY;
    var w = toWorld(e.clientX, e.clientY);
    S.mouse.wx = w.x;
    S.mouse.wy = w.y;
  }

  canvas.addEventListener("contextmenu", function (e) {
    e.preventDefault();
  });

  canvas.addEventListener("mousedown", function (e) {
    updateMouse(e);
    if (e.button === 1 || e.button === 2) {
      S.drag = {
        kind: "pan",
        button: e.button,
        sx: e.clientX,
        sy: e.clientY,
        ox: e.clientX,
        oy: e.clientY,
        moved: false,
      };
      return;
    }
    if (e.button !== 0) return;
    var port = portAt(S.mouse.wx, S.mouse.wy);
    var m = machineAt(S.mouse.wx, S.mouse.wy);
    // A held tool never blocks existing buildings: grabbing a dot or a building drops the tool.
    if (S.tool && !port && !m) {
      placeTool();
      return;
    }
    if (S.tool) setTool(null);
    if (port) {
      S.drag = { kind: "link", port: port, existing: linkOnPort(port), away: false };
      return;
    }
    if (m) {
      if (e.shiftKey) {
        if (S.selection.has(m.id)) S.selection.delete(m.id);
        else S.selection.add(m.id);
      } else if (!S.selection.has(m.id)) {
        S.selection.clear();
        S.selection.add(m.id);
      }
      renderInspector();
      var orig = new Map();
      S.selection.forEach(function (id) {
        var s = byId(id);
        if (s) orig.set(id, { x: s.x, y: s.y });
      });
      S.drag = {
        kind: "move",
        clicked: m.id,
        shift: e.shiftKey,
        wx: S.mouse.wx,
        wy: S.mouse.wy,
        orig: orig,
        moved: false,
        snapshot: JSON.stringify(S.world),
      };
      return;
    }
    if (!e.shiftKey) {
      S.selection.clear();
      renderInspector();
    }
    S.drag = { kind: "box", sx: e.clientX, sy: e.clientY };
  });

  window.addEventListener("mousemove", function (e) {
    updateMouse(e);
    var d = S.drag;
    if (!d) {
      updateCursor();
      return;
    }
    if (d.kind === "pan") {
      var c = cam();
      var P = TILE * c.z;
      c.x -= (e.clientX - d.sx) / P;
      c.y -= (e.clientY - d.sy) / P;
      // A hand on a mouse always shakes a little, and that must not turn a right click into a pan.
      if (Math.hypot(e.clientX - d.ox, e.clientY - d.oy) > 4) d.moved = true;
      d.sx = e.clientX;
      d.sy = e.clientY;
      updateMouse(e);
    } else if (d.kind === "link") {
      d.away = !samePort(portAt(S.mouse.wx, S.mouse.wy), d.port);
    } else if (d.kind === "move") {
      var dx = Math.round(S.mouse.wx - d.wx);
      var dy = Math.round(S.mouse.wy - d.wy);
      if (dx !== d.dx || dy !== d.dy) {
        d.dx = dx;
        d.dy = dy;
        if (dx || dy) d.moved = true;
        d.orig.forEach(function (o, id) {
          var m = byId(id);
          m.x = o.x + dx;
          m.y = o.y + dy;
        });
        G.syncSim(frame().sim, S.world, board(), frame().ctx);
      }
    }
  });

  window.addEventListener("mouseup", function (e) {
    updateMouse(e);
    var d = S.drag;
    S.drag = null;
    if (!d) return;
    if (d.kind === "pan") {
      if (d.button === 2 && !d.moved) rightClick();
      save();
    } else if (d.kind === "link") {
      finishLink(d, e);
    } else if (d.kind === "move") {
      finishMove(d);
    } else if (d.kind === "box") {
      finishBox(d);
    }
  });

  function updateCursor() {
    var port = portAt(S.mouse.wx, S.mouse.wy);
    var cursor = "default";
    if (port) cursor = "pointer";
    else if (machineAt(S.mouse.wx, S.mouse.wy)) cursor = "move";
    else if (S.tool) cursor = "crosshair";
    canvas.style.cursor = cursor;
    S.hoverPort = port;
  }

  function finishMove(d) {
    if (!d.moved) {
      if (!d.shift) {
        S.selection.clear();
        S.selection.add(d.clicked);
      }
      renderInspector();
      return;
    }
    var ids = new Set(d.orig.keys());
    var clear = Array.from(ids).every(function (id) {
      return G.isFree(S.world, board(), G.machineRect(S.world, byId(id)), ids);
    });
    if (!clear) {
      d.orig.forEach(function (o, id) {
        var m = byId(id);
        m.x = o.x;
        m.y = o.y;
      });
      toast("Something is already there.");
      structureChanged();
      return;
    }
    G.autoConnect(S.world, board(), Array.from(ids));
    pushUndo(d.snapshot);
    structureChanged();
  }

  function finishBox(d) {
    var a = toWorld(d.sx, d.sy);
    var b = toWorld(S.mouse.sx, S.mouse.sy);
    var x0 = Math.min(a.x, b.x);
    var x1 = Math.max(a.x, b.x);
    var y0 = Math.min(a.y, b.y);
    var y1 = Math.max(a.y, b.y);
    board().machines.forEach(function (m) {
      var r = G.machineRect(S.world, m);
      if (r.x < x1 && r.x + r.w > x0 && r.y < y1 && r.y + r.h > y0) S.selection.add(m.id);
    });
    renderInspector();
  }

  function rightClick() {
    if (S.tool) {
      setTool(null);
      return;
    }
    var m = machineAt(S.mouse.wx, S.mouse.wy);
    if (m) {
      edit(function () {
        if (!G.removeMachines(board(), [m.id])) {
          toast("That one stays on the board.");
          return false;
        }
      });
      return;
    }
    var link = linkAt(S.mouse.wx, S.mouse.wy);
    if (link) {
      edit(function () {
        G.disconnect(board(), link.id);
      });
    }
  }

  canvas.addEventListener("dblclick", function (e) {
    updateMouse(e);
    var m = machineAt(S.mouse.wx, S.mouse.wy);
    if (m && m.type === "module") enterModule(m);
  });

  canvas.addEventListener(
    "wheel",
    function (e) {
      e.preventDefault();
      updateMouse(e);
      var c = cam();
      var before = toWorld(e.clientX, e.clientY);
      c.z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, c.z * Math.exp(-e.deltaY * 0.0012)));
      var after = toWorld(e.clientX, e.clientY);
      c.x += before.x - after.x;
      c.y += before.y - after.y;
      updateMouse(e);
    },
    { passive: false }
  );

  // ---------- Keyboard ----------

  window.addEventListener("keydown", function (e) {
    var tag = e.target && e.target.tagName;
    if (tag === "INPUT" && e.target.type === "text") return;
    var key = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (key === "z" && !e.shiftKey) undo();
      else if (key === "y" || (key === "z" && e.shiftKey)) redo();
      else if (key === "c") copySelection();
      else if (key === "v") pasteClip();
      else return;
      e.preventDefault();
      return;
    }
    if (key === "escape") {
      if (S.drag) S.drag = null;
      else if (!document.getElementById("help").hidden) showHelp(false);
      else if (S.tool) setTool(null);
      else if (S.selection.size) {
        S.selection.clear();
        renderInspector();
      } else exitTo(S.stack.length - 2);
    } else if (key === "delete" || key === "backspace") {
      deleteSelection();
    } else if (key === "m") {
      compressSelection();
    } else if (key === "r") {
      var m = onlySelected();
      if (S.tool && S.tool.type === "cut") {
        S.tool.half = G.HALVES[(G.HALVES.indexOf(S.tool.half) + 1) % 4];
        toast("Cut keeps: " + HALF_NAMES[S.tool.half]);
      } else if (S.tool && S.tool.type === "join") {
        S.tool.dir = S.tool.dir === "H" ? "V" : "H";
        toast("Join: " + JOIN_NAMES[S.tool.dir]);
      } else if (m && m.type === "cut") cycleCut(m);
      else if (m && m.type === "join") flipJoin(m);
    } else if (key === "enter") {
      var s = onlySelected();
      if (s && s.type === "module") enterModule(s);
    } else if (key >= "1" && key <= "5") {
      setTool({ type: "source", color: Number(key) });
    } else if (key === "q") {
      setTool({ type: "cut", half: "L" });
    } else if (key === "e") {
      setTool({ type: "stack" });
    } else if (key === "f") {
      setTool({ type: "join", dir: "H" });
    } else if (key.indexOf("arrow") === 0) {
      var dx = key === "arrowleft" ? -1 : key === "arrowright" ? 1 : 0;
      var dy = key === "arrowup" ? -1 : key === "arrowdown" ? 1 : 0;
      if (moveStackTop(dx, dy)) e.preventDefault();
      else S.keys.add(key);
    } else if ("wasd".indexOf(key) >= 0) {
      S.keys.add(key);
    }
  });

  window.addEventListener("keyup", function (e) {
    S.keys.delete(e.key.toLowerCase());
  });

  window.addEventListener("blur", function () {
    S.keys.clear();
  });

  function panByKeys(dt) {
    if (!S.keys.size) return;
    var c = cam();
    var speed = (dt * 0.024) / c.z;
    if (S.keys.has("a") || S.keys.has("arrowleft")) c.x -= speed;
    if (S.keys.has("d") || S.keys.has("arrowright")) c.x += speed;
    if (S.keys.has("w") || S.keys.has("arrowup")) c.y -= speed;
    if (S.keys.has("s") || S.keys.has("arrowdown")) c.y += speed;
    var w = toWorld(S.mouse.sx, S.mouse.sy);
    S.mouse.wx = w.x;
    S.mouse.wy = w.y;
  }

  // ---------- Panels ----------

  function el(tag, props, children) {
    var n = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      if (k === "class") n.className = props[k];
      else if (k === "text") n.textContent = props[k];
      else if (k === "on") n.addEventListener("click", props[k]);
      else n.setAttribute(k, props[k]);
    });
    (children || []).forEach(function (c) {
      if (c) n.appendChild(c);
    });
    return n;
  }

  function nextGoal() {
    return GOALS.find(function (g) {
      return !goalDone(g);
    });
  }

  function goalCount(g) {
    var st = S.goals[g.id];
    return st ? st.count : 0;
  }

  function goalDone(g) {
    return goalCount(g) >= g.need;
  }

  // True when the belt into the Goal brings something other than the block it is asking for.
  function goalIsWaiting() {
    var next = nextGoal();
    if (!next || frame().defId !== null) return false;
    var goal = S.world.root.machines.find(function (m) {
      return m.type === "goal";
    });
    var arriving = S.evals.get(goal.id);
    return !!arriving && arriving !== next.block;
  }

  var WAITING_TEXT = "The belt into the Goal brings a different block, so it waits.";

  function renderGoals() {
    var box = document.getElementById("goals");
    var top = box.scrollTop;
    box.innerHTML = "";
    box.appendChild(el("h3", { text: "Goals" }));
    var next = nextGoal();
    var nextRow = null;
    GOALS.forEach(function (g) {
      var st = S.goals[g.id] || { count: 0, best: null };
      var done = st.count >= g.need;
      var meta = "";
      if (done) meta = st.best ? "Done, " + machineWord(st.best) : "Done";
      if (g === next) meta = st.count + " / " + g.need;
      var cls = "goal" + (done ? " done" : g === next ? " next" : " later");
      var row = el("div", { class: cls }, [
        blockCanvas(g.block, 48),
        el("div", {}, [
          el("div", { class: "name", text: g.name }),
          el("div", { class: "meta", text: meta }),
        ]),
      ]);
      box.appendChild(row);
      if (g === next) {
        nextRow = row;
        box.appendChild(el("div", { class: "hint", text: g.hint }));
        if (goalIsWaiting())
          box.appendChild(el("div", { class: "hint waiting", text: WAITING_TEXT }));
      }
    });
    if (!next)
      box.appendChild(
        el("div", {
          class: "hint",
          text: "All goals are done. The Goal now takes whatever arrives, and the board is yours.",
        })
      );
    box.scrollTop = top;
    // The list is longer than the screen, so the current goal scrolls into view when it changes.
    if (nextRow && S.shownGoal !== next) nextRow.scrollIntoView({ block: "nearest" });
    S.shownGoal = next;
  }

  function renderCrumbs() {
    var box = document.getElementById("crumbs");
    box.innerHTML = "";
    S.stack.forEach(function (f, i) {
      var name = f.defId === null ? "Main board" : S.world.defs[f.defId].name;
      if (i > 0) box.appendChild(el("span", { class: "sep", text: "›" }));
      if (i === S.stack.length - 1) box.appendChild(el("b", { text: name }));
      else
        box.appendChild(
          el("button", {
            text: name,
            on: function () {
              exitTo(i);
            },
          })
        );
    });
    var f = frame();
    if (f.defId !== null) {
      var n = G.instanceCount(S.world, f.defId);
      box.appendChild(
        el("span", {
          class: "note",
          text: "Edits apply to " + (n === 1 ? "1 copy" : "all " + n + " copies"),
        })
      );
    }
    document.getElementById("btn-undo").disabled = !S.undo.length;
    document.getElementById("btn-redo").disabled = !S.redo.length;
  }

  function renderPalette() {
    var box = document.getElementById("palette");
    box.innerHTML = "";
    var host = frame().defId;
    var t = S.tool || {};

    var sources = el("div", { class: "group" }, [el("span", { class: "label", text: "Source" })]);
    for (var c = 1; c < COLORS.length; c++) {
      (function (color) {
        var b = el("button", {
          class: "swatch" + (t.type === "source" && t.color === color ? " active" : ""),
          title: COLOR_NAMES[color] + " Source (" + color + ")",
          on: function () {
            setTool({ type: "source", color: color });
          },
        });
        b.style.background = COLORS[color];
        sources.appendChild(b);
      })(c);
    }
    box.appendChild(sources);

    function toolButton(label, keyHint, tool) {
      return el(
        "button",
        {
          class: "tool" + (t.type === tool.type ? " active" : ""),
          on: function () {
            setTool(tool);
          },
        },
        [el("span", { text: label }), el("small", { text: keyHint })]
      );
    }

    box.appendChild(
      el("div", { class: "group" }, [
        toolButton("Cut", "Q", { type: "cut", half: "L" }),
        toolButton("Stack", "E", { type: "stack" }),
        toolButton("Join", "F", { type: "join", dir: "H" }),
      ])
    );
    box.appendChild(el("div", { class: "divider" }));

    var ids = Object.keys(S.world.defs).filter(function (id) {
      return G.canPlaceDef(S.world, host, id);
    });
    if (!ids.length) {
      box.appendChild(el("div", { class: "empty", text: "Modules you make show up here." }));
    }
    ids.forEach(function (id) {
      var def = S.world.defs[id];
      var inputs = def.inputPads.length;
      var product = inputs ? 0 : G.evalModule(S.world, id, []);
      var count = machineWord(G.boardCount(S.world, def.board));
      var meta = count + (inputs ? ", " + inputs + (inputs === 1 ? " input" : " inputs") : "");
      box.appendChild(
        el(
          "button",
          {
            class: "module" + (t.type === "module" && t.defId === id ? " active" : ""),
            on: function () {
              setTool({ type: "module", defId: id });
            },
          },
          [blockCanvas(product, 36), el("span", { text: def.name }, [el("small", { text: meta })])]
        )
      );
    });
  }

  function renderInspector() {
    var box = document.getElementById("inspector");
    var ids = selectedIds();
    box.innerHTML = "";
    box.hidden = !ids.length;
    if (!ids.length) return;
    if (ids.length > 1) {
      inspectMany(box, ids);
      return;
    }
    var m = byId(ids[0]);
    if (m) inspectOne(box, m);
  }

  function compressControls(box, ids) {
    var check = G.compressCheck(S.world, board(), ids);
    var row = el("div", { class: "row" }, [
      el("button", { text: "Compress to module (M)", on: compressSelection }),
    ]);
    row.firstChild.disabled = !check.ok;
    box.appendChild(row);
    if (!check.ok) box.appendChild(el("p", { class: "muted", text: check.reason }));
  }

  function inspectMany(box, ids) {
    box.appendChild(el("h3", { text: ids.length + " selected" }));
    box.appendChild(el("p", { text: machineWord(G.selectionCount(S.world, board(), ids)) }));
    compressControls(box, ids);
    box.appendChild(
      el("div", { class: "row" }, [
        el("button", { text: "Copy (Ctrl+C)", on: copySelection }),
        el("button", { text: "Delete", on: deleteSelection }),
      ])
    );
  }

  function inspectOne(box, m) {
    box.appendChild(el("h3", { text: machineLabel(m) }));
    var product = shownBlock(m);
    var inputs = G.inputsFor(S.world, board(), m.id, S.evals);

    if (m.type === "stack" && inputs[0] && inputs[1]) {
      box.appendChild(slotPicker(m, inputs, product));
    } else {
      box.appendChild(el("div", { class: "preview" }, [blockCanvas(product, 128)]));
    }

    if (m.type === "source") {
      var row = el("div", { class: "row" });
      for (var c = 1; c < COLORS.length; c++) {
        (function (color) {
          var b = el("button", {
            class: "swatch" + (m.color === color ? " active" : ""),
            title: COLOR_NAMES[color],
            on: function () {
              edit(function () {
                G.configure(m, { color: color });
              });
            },
          });
          b.style.background = COLORS[color];
          row.appendChild(b);
        })(c);
      }
      box.appendChild(row);
    }

    if (m.type === "cut") {
      box.appendChild(el("p", { class: "muted", text: "Keeps this half (R):" }));
      var halves = el("div", { class: "row" });
      G.HALVES.forEach(function (h) {
        halves.appendChild(
          el("button", {
            class: m.half === h ? "active" : "",
            text: HALF_NAMES[h],
            on: function () {
              edit(function () {
                G.configure(m, { half: h });
              });
            },
          })
        );
      });
      box.appendChild(halves);
      if (inputs[0] && product === inputs[0]) {
        box.appendChild(
          el("p", {
            class: "muted",
            text: "This block is too thin to halve this way, so it passes through.",
          })
        );
      }
    }

    if (m.type === "stack" && !(inputs[0] && inputs[1])) {
      box.appendChild(
        el("p", {
          class: "muted",
          text: "Connect both inputs, then choose the spot here. The upper input goes on top.",
        })
      );
    }

    if (m.type === "join") {
      box.appendChild(el("p", { class: "muted", text: "Puts the two blocks (R):" }));
      var ways = el("div", { class: "row" });
      ["H", "V"].forEach(function (dir) {
        ways.appendChild(
          el("button", {
            class: m.dir === dir ? "active" : "",
            text: JOIN_NAMES[dir],
            on: function () {
              edit(function () {
                G.configure(m, { dir: dir });
              });
            },
          })
        );
      });
      box.appendChild(ways);
      if (!(inputs[0] && inputs[1])) {
        box.appendChild(
          el("p", {
            class: "muted",
            text: "Connect both inputs. The upper input goes first: on the left, or on top.",
          })
        );
      } else if (product === inputs[0]) {
        box.appendChild(
          el("p", {
            class: "muted",
            text: "That would pass the largest size, so the first block passes through.",
          })
        );
      }
    }

    if (m.type === "module") {
      var def = S.world.defs[m.defId];
      var name = el("input", { type: "text", value: def.name, "aria-label": "Module name" });
      name.addEventListener("change", function () {
        var value = name.value.trim();
        if (!value || value === def.name) return;
        edit(function () {
          def.name = value;
        });
      });
      box.appendChild(name);
      var copies = G.instanceCount(S.world, def.id);
      box.appendChild(
        el("p", {
          class: "muted",
          text:
            machineWord(G.boardCount(S.world, def.board)) +
            ", " +
            (copies === 1 ? "1 copy" : copies + " copies"),
        })
      );
      box.appendChild(
        el("div", { class: "row" }, [
          el("button", {
            text: "Go inside (double click)",
            on: function () {
              enterModule(m);
            },
          }),
        ])
      );
    }

    if (m.type === "goal") {
      var count = G.chainCount(S.world, board(), m.id);
      var next = nextGoal();
      var wants = next
        ? "Takes only this block, " + next.need + " times, then asks for the next one."
        : "All goals are done, so it takes whatever arrives.";
      box.appendChild(
        el("p", { class: "muted", text: wants + " Chain: " + machineWord(count) + "." })
      );
      if (goalIsWaiting()) box.appendChild(el("p", { class: "muted", text: WAITING_TEXT }));
    }

    if (m.type === "in") {
      box.appendChild(
        el("p", {
          class: "muted",
          text: product
            ? "What this copy of the module receives. It cannot be deleted."
            : "Nothing is connected to this input on the copy you entered. It cannot be deleted.",
        })
      );
    }

    if (m.type === "out") {
      box.appendChild(
        el("p", { class: "muted", text: "What the module gives out. It cannot be deleted." })
      );
    }

    if (
      m.type === "source" ||
      m.type === "cut" ||
      m.type === "stack" ||
      m.type === "join" ||
      m.type === "module"
    ) {
      compressControls(box, [m.id]);
    }
    if (!G.isFixed(m)) {
      box.appendChild(
        el("div", { class: "row" }, [
          el("button", { text: "Copy (Ctrl+C)", on: copySelection }),
          el("button", { text: "Delete", on: deleteSelection }),
        ])
      );
    }
  }

  function slotPicker(m, inputs, product) {
    var s = G.overlaySlots(inputs[0], inputs[1]);
    var b = G.block(product);
    var unit = Math.floor(160 / Math.max(b.w, b.h));
    var w = b.w * unit;
    var h = b.h * unit;
    var c = document.createElement("canvas");
    var ratio = Math.min(window.devicePixelRatio || 1, 2);
    c.width = w * ratio;
    c.height = h * ratio;
    c.style.width = w + "px";
    c.style.height = h + "px";
    var g = c.getContext("2d");
    g.imageSmoothingEnabled = false;
    g.drawImage(sprite(product), 0, 0, c.width, c.height);
    var wrap = el("div", { class: "slots" }, [c]);
    wrap.style.width = w + "px";
    wrap.style.height = h + "px";
    var sx = m.pos.x % s.nx;
    var sy = m.pos.y % s.ny;
    for (var y = 0; y < s.ny; y++) {
      for (var x = 0; x < s.nx; x++) {
        (function (x, y) {
          var btn = el("button", {
            class: "slot" + (x === sx && y === sy ? " active" : ""),
            title: "Spot " + (x + 1) + ", " + (y + 1),
            on: function () {
              edit(function () {
                G.configure(m, { pos: { x: x, y: y } });
              });
            },
          });
          btn.style.left = (x * w) / s.nx + "px";
          btn.style.top = (y * h) / s.ny + "px";
          btn.style.width = w / s.nx + "px";
          btn.style.height = h / s.ny + "px";
          wrap.appendChild(btn);
        })(x, y);
      }
    }
    return el("div", { class: "preview" }, [wrap]);
  }

  function renderAll() {
    renderCrumbs();
    renderPalette();
    renderInspector();
    renderGoals();
  }

  var toastTimer = 0;
  function toast(text) {
    var t = document.getElementById("toast");
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      t.hidden = true;
    }, 2200);
  }

  function showHelp(on) {
    document.getElementById("help").hidden = !on;
  }

  // ---------- Simulation loop ----------

  function onDelivered(ev) {
    S.lastDelivered.set(ev.machine, ev.block);
    var goal = nextGoal();
    if (!goal) return;
    S.flash.set(ev.machine, 6);
    var st = S.goals[goal.id] || (S.goals[goal.id] = { count: 0, best: null });
    st.count++;
    if (st.count === goal.need) toast("Done: " + goal.name);
    var count = S.bestCache.get(ev.machine);
    if (count === undefined) {
      count = G.chainCount(S.world, board(), ev.machine);
      S.bestCache.set(ev.machine, count);
    }
    if (st.best === null || count < st.best) st.best = count;
    renderGoals();
    save();
  }

  function tick() {
    var f = frame();
    var next = nextGoal();
    var events = G.stepSim(f.sim, S.world, f.ctx, next ? next.block : undefined);
    S.flash.forEach(function (v, k) {
      if (v <= 1) S.flash.delete(k);
      else S.flash.set(k, v - 1);
    });
    if (f.defId === null) events.forEach(onDelivered);
  }

  function loop(now) {
    var dt = Math.min(now - S.last, 250);
    S.last = now;
    panByKeys(dt);
    S.acc += dt;
    while (S.acc >= S.tickMs) {
      S.acc -= S.tickMs;
      tick();
    }
    draw();
    requestAnimationFrame(loop);
  }

  // ---------- Start ----------

  function bindControls() {
    document.getElementById("btn-undo").addEventListener("click", undo);
    document.getElementById("btn-redo").addEventListener("click", redo);
    document.getElementById("btn-help").addEventListener("click", function () {
      showHelp(true);
    });
    document.getElementById("btn-help-close").addEventListener("click", function () {
      showHelp(false);
    });
    var speed = document.getElementById("speed");
    // The slider reads left to right as slow to fast, while a tick length runs the other way.
    speed.value = 440 - S.tickMs;
    speed.addEventListener("input", function () {
      S.tickMs = 440 - Number(speed.value);
      save();
    });
    var reset = document.getElementById("btn-reset");
    var disarm = 0;
    reset.addEventListener("click", function () {
      if (!S.resetArmed) {
        S.resetArmed = true;
        reset.textContent = "Really?";
        disarm = setTimeout(function () {
          S.resetArmed = false;
          reset.textContent = "Start over";
        }, 3000);
        return;
      }
      clearTimeout(disarm);
      S.resetArmed = false;
      reset.textContent = "Start over";
      newGame();
      structureChanged();
      showHelp(true);
    });
  }

  function start() {
    resize();
    window.addEventListener("resize", resize);
    var data = load();
    if (data) {
      S.world = data.world;
      G.upgradeWorld(S.world);
      S.goals = data.goals || {};
      S.tickMs = data.tickMs || 200;
      S.stack = [
        { defId: null, ctx: [], cam: data.cam || { x: 2, y: 0, z: 1 }, sim: G.createSim() },
      ];
    } else {
      newGame();
      showHelp(true);
    }
    bindControls();
    structureChanged();
    S.last = performance.now();
    requestAnimationFrame(loop);
    // Debug handle for checking state and timing from the console.
    S.debug = { draw: draw, tick: tick };
    window.NW = S;
  }

  start();
})();
