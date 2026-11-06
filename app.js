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
  // From this many pixels per tile you are close: frames open and you work on the machines inside.
  // Below it you are far: a frame is one box, and dragging over the board draws a new frame.
  var NEAR_P = 18;
  var MIN_FRAME_DRAG = 6;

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
    camera: { x: 2, y: 0, z: 1 },
    // Where you are working: the main board, then the frames you are inside of, by the machine that
    // stands for each frame. The camera and the mouse's rx, ry are in main board tiles; wx, wy are in
    // the tiles of this board.
    stack: [],
    // One view per opened copy of a frame: its inputs, its belts and what each of its machines makes.
    views: new Map(),
    stamp: 0,
    frameNo: 0,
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
    mouse: { sx: 0, sy: 0, rx: 0, ry: 0, wx: 0, wy: 0 },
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
    return S.camera;
  }
  function isNear() {
    return TILE * S.camera.z >= NEAR_P;
  }
  function offset() {
    var o = { x: 0, y: 0 };
    S.stack.forEach(function (f) {
      if (f.m) {
        o.x += f.m.x;
        o.y += f.m.y;
      }
    });
    return o;
  }

  function ensureView(key, defId, board, ctx) {
    var v = S.views.get(key);
    if (!v) {
      v = { key: key, defId: defId, sim: G.createSim(), evals: new Map(), stamp: -1, seen: 0 };
      S.views.set(key, v);
    }
    v.board = board;
    v.ctx = ctx;
    if (v.stamp !== S.stamp) {
      G.syncSim(v.sim, S.world, board, ctx);
      v.evals = G.evalBoard(S.world, board, ctx);
      v.stamp = S.stamp;
    }
    return v;
  }

  function rootView() {
    return ensureView("", null, S.world.root, []);
  }

  function childView(parent, m) {
    var key = parent.key + "/" + m.id;
    var known = S.views.get(key);
    if (known && known.stamp === S.stamp) return known;
    var ctx = G.inputsFor(S.world, parent.board, m.id, parent.evals);
    return ensureView(key, m.defId, S.world.defs[m.defId].board, ctx);
  }

  function currentView() {
    var v = rootView();
    S.stack.forEach(function (f) {
      if (f.m) v = childView(v, f.m);
    });
    return v;
  }

  // Which frames the pointer is inside of. Far away there is only the main board.
  function locate(rx, ry) {
    var path = [];
    if (!isNear()) return path;
    var b = S.world.root;
    var ox = 0;
    var oy = 0;
    for (;;) {
      var inst = frameAt(b, rx - ox, ry - oy);
      if (!inst) return path;
      path.push(inst);
      ox += inst.x;
      oy += inst.y;
      b = S.world.defs[inst.defId].board;
    }
  }

  function frameAt(b, x, y) {
    for (var i = b.machines.length - 1; i >= 0; i--) {
      var m = b.machines[i];
      if (m.type !== "module") continue;
      var r = G.machineRect(S.world, m);
      if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return m;
    }
    return null;
  }

  function sameContext(path) {
    if (path.length !== S.stack.length - 1) return false;
    return path.every(function (m, i) {
      return S.stack[i + 1].m === m;
    });
  }

  // Moving to another board drops the selection, because a selection belongs to one board.
  function setContext(path) {
    if (sameContext(path)) return;
    S.stack = [{ defId: null, m: null }].concat(
      path.map(function (m) {
        return { defId: m.defId, m: m };
      })
    );
    S.selection.clear();
    S.evals = currentView().evals;
    localMouse();
    renderCrumbs();
    renderPalette();
    renderInspector();
  }

  function contextAtMouse() {
    setContext(locate(S.mouse.rx, S.mouse.ry));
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
    G.refitWorld(S.world);
    G.invalidate();
    S.stamp++;
    S.views.forEach(function (v, key) {
      if (v.seen < S.frameNo - 600) S.views.delete(key);
    });
    S.evals = currentView().evals;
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
    S.views.clear();
    S.selection.clear();
    S.stack = [{ defId: null, m: null }];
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
          cam: S.camera,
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
    S.views.clear();
    S.camera = { x: 2, y: 0, z: 1 };
    S.stack = [{ defId: null, m: null }];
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
    return machineOn(board(), wx, wy);
  }

  function machineOn(b, wx, wy) {
    var ms = b.machines;
    for (var i = ms.length - 1; i >= 0; i--) {
      var r = G.machineRect(S.world, ms[i]);
      if (wx >= r.x && wx < r.x + r.w && wy >= r.y && wy < r.y + r.h) return ms[i];
    }
    return null;
  }

  function portAt(wx, wy) {
    return portOn(board(), wx, wy);
  }

  function portOn(b, wx, wy) {
    var ms = b.machines;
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
    currentView().sim.belts.forEach(function (belt) {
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
    S.frameNo++;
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
    var world = S.world;
    var near = isNear();
    var here = offset();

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

    var pulledOff = pulledOffLink();
    var blockT = Math.min(1, S.acc / S.tickMs);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    // One board, and inside it every open frame with its own board.
    function drawBoard(view, ox, oy) {
      view.seen = S.frameNo;
      var ix = view.sim.ix;

      // Belts.
      view.sim.belts.forEach(function (belt) {
        if (belt.link.id === pulledOff || belt.touching) return;
        var from = ix.byId.get(belt.link.from);
        var to = ix.byId.get(belt.link.to);
        var fr = G.machineRect(world, from);
        var tr = G.machineRect(world, to);
        var startY = fr.y + G.outputRow(world, from) + 0.5;
        var endY = tr.y + G.inputRow(world, to, belt.link.port) + 0.5;
        ctx.beginPath();
        ctx.moveTo(px(ox + fr.x + fr.w), py(oy + startY));
        belt.path.forEach(function (t) {
          ctx.lineTo(px(ox + t.x + 0.5), py(oy + t.y + 0.5));
        });
        ctx.lineTo(px(ox + tr.x), py(oy + endY));
        ctx.strokeStyle = "#3b404d";
        ctx.lineWidth = Math.max(2, P * 0.62);
        ctx.stroke();
      });

      // Blocks on belts.
      if (P >= 8) {
        view.sim.belts.forEach(function (belt) {
          if (belt.link.id === pulledOff || belt.touching) return;
          var from = ix.byId.get(belt.link.from);
          var fr = G.machineRect(world, from);
          var startY = fr.y + G.outputRow(world, from) + 0.5;
          for (var i = 0; i < belt.items.length; i++) {
            var id = belt.items[i];
            if (!id) continue;
            var tile = belt.path[i];
            var hx2 = tile.x + 0.5;
            var hy2 = tile.y + 0.5;
            if (belt.moved[i]) {
              var prevX = i > 0 ? belt.path[i - 1].x + 0.5 : fr.x + fr.w;
              var prevY = i > 0 ? belt.path[i - 1].y + 0.5 : startY;
              hx2 = prevX + (hx2 - prevX) * blockT;
              hy2 = prevY + (hy2 - prevY) * blockT;
            }
            hx2 += ox;
            hy2 += oy;
            if (hx2 < left.x - 1 || hx2 > right.x + 1 || hy2 < left.y - 1 || hy2 > right.y + 1)
              continue;
            drawBlock(ctx, id, px(hx2), py(hy2), P * 0.72);
          }
        });
      }

      // Buildings.
      view.board.machines.forEach(function (m) {
        if (m.type === "in" || m.type === "out") return;
        var r = G.machineRect(world, m);
        var rx = ox + r.x;
        var ry = oy + r.y;
        if (rx > right.x || rx + r.w < left.x || ry > right.y || ry + r.h < left.y) return;
        if (m.type === "module" && near) {
          drawOpenFrame(view, m, r, rx, ry);
        } else {
          drawMachine(m, r, px(rx), py(ry), r.w * P, r.h * P, P, view.evals);
        }
      });
    }

    function drawOpenFrame(view, m, r, rx, ry) {
      var x = px(rx);
      var y = py(ry);
      var w = r.w * P;
      var h = r.h * P;
      var product = view.evals.get(m.id) || 0;
      var def = world.defs[m.defId];
      var pad = 4 + 3 * frameDepth(def);
      ctx.fillStyle = "rgba(47,83,84,0.3)";
      roundRect(x - pad, y - pad, w + 2 * pad, h + 2 * pad, 8);
      ctx.fill();
      ctx.lineWidth = S.selection.has(m.id) ? 2.5 : 1.5;
      ctx.strokeStyle = S.selection.has(m.id) ? "#f0d68a" : "rgba(148,205,255,0.4)";
      ctx.stroke();
      drawBoard(childView(view, m), rx, ry);

      // What it exports, above the frame's top edge and above the captions of the frames inside it.
      var captionY = y - pad - 2 - 18 * framesAtTop(def);
      ctx.fillStyle = "#94cdff";
      ctx.textAlign = "left";
      ctx.textBaseline = "bottom";
      ctx.font = "12px system-ui, sans-serif";
      ctx.fillText(frameCaption(m), x, captionY, Math.max(w - 24, 40));
      if (product) drawBlock(ctx, product, x + w - 8, captionY - 8, 16);
      drawDots(m, x, y, w, P);
    }

    drawBoard(rootView(), 0, 0);

    // Tool ghost.
    if (S.tool && !S.drag) {
      var ghost = toolRect();
      var free =
        G.isFree(world, board(), ghost) &&
        (S.tool.type !== "module" || G.canPlaceDef(world, frame().defId, S.tool.defId));
      ctx.fillStyle = free ? "rgba(240,214,138,0.22)" : "rgba(229,35,0,0.28)";
      ctx.strokeStyle = free ? "#f0d68a" : "#e52300";
      ctx.lineWidth = 2;
      roundRect(px(here.x + ghost.x), py(here.y + ghost.y), ghost.w * P, ghost.h * P, 6);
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
      ctx.moveTo(px(here.x + ax), py(here.y + ay));
      ctx.lineTo(S.mouse.sx, S.mouse.sy);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Selection box, and far away the frame it would make.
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
      if (S.drag.framing && S.drag.check) drawFramePreview(S.drag.check, px, py, P);
    }
  }

  function frameDepth(def) {
    return def.board.machines.reduce(function (depth, m) {
      return m.type === "module" ? Math.max(depth, 1 + frameDepth(S.world.defs[m.defId])) : depth;
    }, 0);
  }

  function framesAtTop(def) {
    return def.board.machines.reduce(function (count, m) {
      if (m.type !== "module" || m.y !== 0) return count;
      return Math.max(count, 1 + framesAtTop(S.world.defs[m.defId]));
    }, 0);
  }

  function frameCaption(m) {
    var def = S.world.defs[m.defId];
    return def.name + " · " + machineWord(G.boardCount(S.world, def.board));
  }

  function drawFramePreview(check, px, py, P) {
    var color = check.ok ? "#f0d68a" : "#e52300";
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.font = "13px system-ui, sans-serif";
    if (check.rect) {
      var x = px(check.rect.x);
      var y = py(check.rect.y);
      var w = check.rect.w * P;
      var h = check.rect.h * P;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(x - 2, y - 2, w + 4, h + 4);
      ctx.setLineDash([]);
      var product = check.ok ? S.evals.get(check.root) || 0 : 0;
      if (product) {
        ctx.fillStyle = "rgba(29,32,39,0.75)";
        ctx.fillRect(x, y, w, h);
        drawBlock(ctx, product, x + w / 2, y + h / 2, Math.min(w, h) * 0.8);
      }
      ctx.fillStyle = color;
      var text = check.ok ? (product ? "Exports this" : "Exports once its inputs arrive") : null;
      ctx.fillText(text || check.reason, x, y - 6);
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
  function shownBlock(m, evals) {
    if (m.type !== "goal") return evals.get(m.id) || 0;
    var next = nextGoal();
    return next ? next.block : S.lastDelivered.get(m.id) || 0;
  }

  function drawMachine(m, r, x, y, w, h, P, evals) {
    var selected = S.selection.has(m.id);
    var flash = S.flash.get(m.id) || 0;
    ctx.fillStyle = TYPE_FILL[m.type];
    roundRect(x + 1, y + 1, w - 2, h - 2, Math.max(2, P * 0.2));
    ctx.fill();
    ctx.lineWidth = selected ? 2.5 : 1;
    ctx.strokeStyle = selected ? "#f0d68a" : flash > 0 ? "#7ee2a0" : "rgba(255,255,255,0.18)";
    if (flash > 0) ctx.lineWidth = 3;
    ctx.stroke();

    var product = shownBlock(m, evals);
    var closed = m.type === "module";
    var cx = x + w / 2;
    var cy = closed ? y + h / 2 : y + h / 2 + P * 0.2;
    if (product) {
      drawBlock(ctx, product, cx, cy, closed ? Math.min(w, h) * 0.8 : P * 1.9);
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
      if (m.type === "goal" && nextGoal()) {
        ctx.fillStyle = "rgba(255,255,255,0.85)";
        ctx.fillText(goalCount(nextGoal()) + "/" + nextGoal().need, x + w - P * 0.12, y + P * 0.08);
      }
    }

    if (closed && w > 40) {
      ctx.fillStyle = "#e6e3da";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.font = "11px system-ui, sans-serif";
      ctx.fillText(frameCaption(m), x + 4, y + 3, w - 8);
    }

    drawDots(m, x, y, w, P);
  }

  function drawDots(m, x, y, w, P) {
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

  function toolRect() {
    if (S.tool.type === "module") {
      var def = S.world.defs[S.tool.defId];
      return {
        x: Math.floor(S.mouse.wx - def.w / 2),
        y: Math.floor(S.mouse.wy - def.h / 2),
        w: def.w,
        h: def.h,
      };
    }
    return { x: Math.floor(S.mouse.wx - 1), y: Math.floor(S.mouse.wy - 1), w: 3, h: 3 };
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
    if (S.tool.type === "module" && !G.canPlaceDef(S.world, frame().defId, S.tool.defId)) {
      toast("A module cannot go inside itself.");
      return;
    }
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

  function makeFrame(check) {
    edit(function () {
      var r = G.compress(S.world, board(), check.ids);
      G.autoConnect(S.world, board(), [r.machine.id]);
      S.selection.clear();
      S.selection.add(r.machine.id);
      toast(
        r.reused
          ? "Same as " + r.def.name
          : r.def.name + ": " + machineWord(G.boardCount(S.world, r.def.board))
      );
    });
  }

  function removeFrame(m) {
    edit(function () {
      var res = G.unframe(S.world, board(), m.id);
      S.selection = new Set(res.ids);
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
    contextAtMouse();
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
    localMouse();
  }

  function localMouse() {
    var w = toWorld(S.mouse.sx, S.mouse.sy);
    var o = offset();
    S.mouse.rx = w.x;
    S.mouse.ry = w.y;
    S.mouse.wx = w.x - o.x;
    S.mouse.wy = w.y - o.y;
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
    contextAtMouse();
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
    S.drag = { kind: "box", sx: e.clientX, sy: e.clientY, framing: !isNear(), check: null };
  });

  window.addEventListener("mousemove", function (e) {
    updateMouse(e);
    var d = S.drag;
    if (!d) {
      if (S.tool || !S.selection.size) contextAtMouse();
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
        S.stamp++;
      }
    } else if (d.kind === "box" && d.framing) {
      updateFrameCheck(d);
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
    var b = S.world.root;
    var x = S.mouse.rx;
    var y = S.mouse.ry;
    locate(x, y).forEach(function (m) {
      x -= m.x;
      y -= m.y;
      b = S.world.defs[m.defId].board;
    });
    var port = portOn(b, x, y);
    var cursor = "default";
    if (port) cursor = "pointer";
    else if (machineOn(b, x, y)) cursor = "move";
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

  function machinesInBox(d) {
    var o = offset();
    var a = toWorld(d.sx, d.sy);
    var b = toWorld(S.mouse.sx, S.mouse.sy);
    var x0 = Math.min(a.x, b.x) - o.x;
    var x1 = Math.max(a.x, b.x) - o.x;
    var y0 = Math.min(a.y, b.y) - o.y;
    var y1 = Math.max(a.y, b.y) - o.y;
    return board()
      .machines.filter(function (m) {
        if (m.type === "in" || m.type === "out") return false;
        var r = G.machineRect(S.world, m);
        return r.x < x1 && r.x + r.w > x0 && r.y < y1 && r.y + r.h > y0;
      })
      .map(function (m) {
        return m.id;
      });
  }

  function updateFrameCheck(d) {
    var ids = machinesInBox(d);
    d.check = ids.length ? G.compressCheck(S.world, board(), ids) : null;
  }

  function finishBox(d) {
    if (d.framing) {
      if (Math.hypot(S.mouse.sx - d.sx, S.mouse.sy - d.sy) < MIN_FRAME_DRAG) return;
      updateFrameCheck(d);
      if (!d.check) return;
      if (d.check.ok) makeFrame(d.check);
      else toast(d.check.reason);
      return;
    }
    machinesInBox(d).forEach(function (id) {
      S.selection.add(id);
    });
    renderInspector();
  }

  function rightClick() {
    if (S.tool) {
      setTool(null);
      return;
    }
    contextAtMouse();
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

  canvas.addEventListener(
    "wheel",
    function (e) {
      e.preventDefault();
      updateMouse(e);
      var c = cam();
      var wasNear = isNear();
      var before = toWorld(e.clientX, e.clientY);
      c.z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, c.z * Math.exp(-e.deltaY * 0.0012)));
      var after = toWorld(e.clientX, e.clientY);
      c.x += before.x - after.x;
      c.y += before.y - after.y;
      updateMouse(e);
      if (wasNear !== isNear()) {
        if (S.drag && S.drag.kind === "box") S.drag = null;
        if (!isNear() || !S.selection.size) contextAtMouse();
        renderCrumbs();
      }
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
      }
    } else if (key === "delete" || key === "backspace") {
      deleteSelection();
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
    localMouse();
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
    if (!next) return false;
    var goal = S.world.root.machines.find(function (m) {
      return m.type === "goal";
    });
    var arriving = rootView().evals.get(goal.id);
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
      box.appendChild(el(i === S.stack.length - 1 ? "b" : "span", { text: name }));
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
    } else if (!isNear()) {
      box.appendChild(
        el("span", {
          class: "note",
          text: "Zoomed out: drag around buildings to frame them into a module",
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
      box.appendChild(
        el("div", { class: "empty", text: "Zoom out and frame some buildings to make a module." })
      );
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

  function inspectMany(box, ids) {
    box.appendChild(el("h3", { text: ids.length + " selected" }));
    box.appendChild(el("p", { text: machineWord(G.selectionCount(S.world, board(), ids)) }));
    box.appendChild(
      el("div", { class: "row" }, [
        el("button", { text: "Copy (Ctrl+C)", on: copySelection }),
        el("button", { text: "Delete", on: deleteSelection }),
      ])
    );
  }

  function inspectOne(box, m) {
    box.appendChild(el("h3", { text: machineLabel(m) }));
    var product = shownBlock(m, S.evals);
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
        el("p", {
          class: "muted",
          text: "Zoom in to change what is inside. A change applies to every copy.",
        })
      );
      box.appendChild(
        el("div", { class: "row" }, [
          el("button", {
            text: "Remove frame",
            on: function () {
              removeFrame(m);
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
      count = G.chainCount(S.world, S.world.root, ev.machine);
      S.bestCache.set(ev.machine, count);
    }
    if (st.best === null || count < st.best) st.best = count;
    renderGoals();
    save();
  }

  function tick() {
    var next = nextGoal();
    var root = rootView();
    var events = G.stepSim(root.sim, S.world, root.ctx, next ? next.block : undefined);
    // An open frame on the screen shows its own flow. What reaches the board around it is computed
    // from its inputs, so frames nobody is looking at cost nothing.
    S.views.forEach(function (v) {
      if (v === root || v.seen !== S.frameNo || v.stamp !== S.stamp) return;
      G.stepSim(v.sim, S.world, v.ctx);
    });
    S.flash.forEach(function (v, k) {
      if (v <= 1) S.flash.delete(k);
      else S.flash.set(k, v - 1);
    });
    events.forEach(onDelivered);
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
      S.camera = data.cam || S.camera;
      S.stack = [{ defId: null, m: null }];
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
