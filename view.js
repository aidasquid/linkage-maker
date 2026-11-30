// 作成者: aidasquid (via Claude Code) / 作成日: 2026-11-30
// 説明: リンケージメーカーの画面と操作。three.js で棒と頂点を描き、
//       マウスとキーの操作を sim.js の命令(棒を出す・つなぐ・辺を張る・辺を消す)に変える。
//       保存した形は、このブラウザーの localStorage の1つの鍵に置く(外への通信は無い)。
//       ページの最上位に変数を置かないよう、全体を1つの関数で包む(window.top などと重ならないように)。
(function () {
  'use strict';
  var S = window.PolySim;

  // 見た目と操作の数値は1か所にまとめる(暫定)。
  var UI = {
    rodRadius: 0.03, nodeRadius: 0.075,
    pickPx: 18,        // 頂点を押したとみなす、画面上の近さの下限(ピクセル。遠くて球が小さく見える時)
    pickScale: 1.4,    // 当たりの半径は、見えている球の半径のこの倍(つかんだ時に 1.35 倍に見えるため)
    pickPad: 6,        // さらに足す余白(ピクセル)
    rodPickPx: 10,     // 辺を押したとみなす、画面上の近さ(ピクセル)
    dragPx: 6,         // これより動いたら、クリックではなくドラッグ
    rotSpeed: 0.006,   // 1ピクセルで回る角度(ラジアン)
    zoomMin: 2, zoomMax: 30,
    undoMax: 300, dofMs: 200,      // 戻せる手の数
    flashMs: 1000,     // 足された辺が光ってから消えるまでの長さ(ミリ秒)
    storeKey: 'linkage-maker.v1.repo'   // 保存した形の置き場(localStorage の鍵は、この1つだけ)
  };

  var canvas = document.getElementById('view');
  var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  var scene = new THREE.Scene();
  scene.background = new THREE.Color(0x14181f);
  var camera = new THREE.PerspectiveCamera(45, 1, 0.05, 200);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x30384a, 1.6));
  var sun = new THREE.DirectionalLight(0xffffff, 1.8);
  scene.add(sun);

  // カメラは、向き(四元数)・見る点・距離で持つ(角度2つで持つと、真上・真下で回せなくなる)。
  var camQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.35, 0.5, 0, 'YXZ'));
  var camTarget = new THREE.Vector3();
  var camDist = 5;

  var rodGeo = new THREE.CylinderGeometry(UI.rodRadius, UI.rodRadius, 1, 14);
  var nodeGeo = new THREE.SphereGeometry(UI.nodeRadius, 20, 14);
  var rodMat = new THREE.MeshStandardMaterial({ color: 0xc9a66b, roughness: 0.6 });
  var rodHoverMat = new THREE.MeshStandardMaterial({ color: 0xff8a7a, roughness: 0.6 });
  var newRodMat = new THREE.MeshStandardMaterial({ color: 0x7dffa8, roughness: 0.5, emissive: 0x1f8a45 });   // 足されたばかりの辺(色は毎コマ決める)
  var flashColor = new THREE.Color(0x7dffa8), flashGlow = new THREE.Color(0x1f8a45);
  var nodeMat = new THREE.MeshStandardMaterial({ color: 0xe8e4da, roughness: 0.4 });
  var hoverMat = new THREE.MeshStandardMaterial({ color: 0x8fd3ff, roughness: 0.4 });
  var heldMat = new THREE.MeshStandardMaterial({ color: 0xffc23d, roughness: 0.3, emissive: 0x553300 });
  var pinMat = new THREE.MeshStandardMaterial({ color: 0xff6b5e, roughness: 0.5, emissive: 0x4a1410 });   // ピン止めの頂点
  var ghostMat =new THREE.MeshStandardMaterial({ color: 0x8fd3ff, transparent: true, opacity: 0.55 });
  var pullMat = new THREE.MeshStandardMaterial({ color: 0xffc23d, transparent: true, opacity: 0.5 });

  var rodMeshes = [], nodeMeshes = [], pullMeshes = [];
  var ghost = new THREE.Mesh(rodGeo, ghostMat); ghost.visible = false; scene.add(ghost);
  var ghostTip = new THREE.Mesh(nodeGeo, ghostMat); ghostTip.visible = false; scene.add(ghostTip);
  var wire = new THREE.Mesh(rodGeo, pullMat); wire.visible = false; scene.add(wire);   // つなぐドラッグの線

  var sim = S.create(); S.seed(sim);
  var undo = [], redo = [];
  var hover = 0;           // カーソルの下の頂点の id(0 は無し)
  var hoverRod = null;     // カーソルの下の辺 {a, b}(無ければ null)
  var cursor = { x: -1, y: -1 };
  var msgText = '', msgUntil = 0;

  function say(text) { msgText = text; msgUntil = performance.now() + 3500; }

  // --- 戻す・やり直す ---
  // 形を変える前に呼ぶ。新しい手を打ったら、やり直しの列は捨てる。
  function pushUndo(snap) {
    undo.push(snap || S.snapshot(sim)); if (undo.length > UI.undoMax) undo.shift();
    redo.length = 0;
  }
  function doUndo() {
    if (!undo.length) { say('戻せる手がありません'); return; }
    redo.push(S.snapshot(sim)); S.restore(sim, undo.pop()); say('1手戻しました(残り ' + undo.length + ')');
  }
  function doRedo() {
    if (!redo.length) { say('やり直せる手がありません'); return; }
    undo.push(S.snapshot(sim)); S.restore(sim, redo.pop()); say('1手やり直しました(残り ' + redo.length + ')');
  }

  var UP = new THREE.Vector3(0, 1, 0);
  var va = new THREE.Vector3(), vb = new THREE.Vector3(), vd = new THREE.Vector3();
  // 棒の形(縦に長さ1の円柱)を、a から b へ渡す。
  function placeRod(mesh, a, b) {
    vd.subVectors(b, a);
    var len = vd.length();
    mesh.position.addVectors(a, b).multiplyScalar(0.5);
    mesh.scale.set(1, Math.max(len, 1e-4), 1);
    mesh.quaternion.setFromUnitVectors(UP, vd.normalize());
  }
  function fit(list, count, geo, mat) {
    while (list.length < count) { var m = new THREE.Mesh(geo, mat); scene.add(m); list.push(m); }
    for (var i = 0; i < list.length; i++) list[i].visible = i < count;
  }

  function resize() {
    var w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize); resize();

  function placeCamera() {
    camera.quaternion.copy(camQ);
    camera.position.set(0, 0, camDist).applyQuaternion(camQ).add(camTarget);
    camera.updateMatrixWorld();
    sun.position.set(2, 3, 4).applyQuaternion(camQ).add(camTarget);
  }

  // 頂点の、画面上の位置(ピクセル)。カメラの後ろなら null。
  var proj = new THREE.Vector3();
  function toScreen(n) {
    proj.set(n.x, n.y, n.z).project(camera);
    if (proj.z > 1) return null;
    return { x: (proj.x * 0.5 + 0.5) * window.innerWidth, y: (-proj.y * 0.5 + 0.5) * window.innerHeight };
  }
  // 頂点の球が、画面の上で何ピクセルの半径に見えるか(窓の高さと、カメラからの奥行きで変わる)。
  var camFwd = new THREE.Vector3(), toNode = new THREE.Vector3();
  function screenRadius(n) {
    camFwd.set(0, 0, -1).applyQuaternion(camQ);
    var depth = toNode.set(n.x, n.y, n.z).sub(camera.position).dot(camFwd);
    if (depth <= 0.01) return 0;
    return UI.nodeRadius * window.innerHeight / (2 * depth * Math.tan(camera.fov * Math.PI / 360));
  }
  // 頂点の当たりの半径(ピクセル): 見えている球より一回り大きく(つかんだ時の大きさ+余白)、小さく見える時も pickPx は取る。
  function pickRadius(n) { return Math.max(UI.pickPx, screenRadius(n) * UI.pickScale + UI.pickPad); }
  // 画面の点 (px,py) にある頂点の id。無ければ 0。except は除く頂点。
  // 当たりが重なる時は、中心に近い割合(離れ÷当たりの半径)が小さい方を取る。
  function pick(px, py, except) {
    var best = 0, bestScore = 1;
    for (var i = 0; i < sim.nodes.length; i++) {
      var n = sim.nodes[i];
      if (n.id === except) continue;
      var p = toScreen(n); if (!p) continue;
      var score = Math.hypot(p.x - px, p.y - py) / pickRadius(n);
      if (score < bestScore) { bestScore = score; best = n.id; }
    }
    return best;
  }
  // 画面の点 (px,py) に一番近い辺。近い物が無ければ null。
  function pickRod(px, py) {
    var best = null, bestD = UI.rodPickPx;
    for (var i = 0; i < sim.rods.length; i++) {
      var p = toScreen(S.node(sim, sim.rods[i].a)), q = toScreen(S.node(sim, sim.rods[i].b));
      if (!p || !q) continue;
      var ex = q.x - p.x, ey = q.y - p.y, len2 = ex * ex + ey * ey;
      var t = len2 > 0 ? Math.max(0, Math.min(1, ((px - p.x) * ex + (py - p.y) * ey) / len2)) : 0;
      var d = Math.hypot(p.x + ex * t - px, p.y + ey * t - py);
      if (d < bestD) { bestD = d; best = sim.rods[i]; }
    }
    return best;
  }

  // 頂点 from を通り、カメラを向いた面の上で、画面の点 (px,py) が指す所(from から見た位置)。
  var ray = new THREE.Raycaster(), plane = new THREE.Plane(), hit = new THREE.Vector3(), ndc = new THREE.Vector2();
  function offsetOnScreenPlane(from, px, py) {
    var n = S.node(sim, from);
    if (!n) return null;
    va.set(n.x, n.y, n.z);
    vb.set(0, 0, 1).applyQuaternion(camQ);            // カメラの手前向き(面の法線)
    plane.setFromNormalAndCoplanarPoint(vb, va);
    ndc.set(px / window.innerWidth * 2 - 1, -(py / window.innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    if (!ray.ray.intersectPlane(plane, hit)) return null;
    hit.sub(va);
    if (hit.length() < 1e-6) return null;
    return hit.clone();
  }

  // --- マウスの操作 ---
  // drag.kind: 'orbit' 回す / 'grab' 右ドラッグで頂点をつまんで動かす / 'flip' Ctrl+左クリックで頂点を反転 / 'join' 頂点から左ドラッグ(頂点の上で離せばつなぐ、何も無い所なら棒を出す)
  var drag = null;
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  canvas.addEventListener('mousedown', function (e) { if (e.button === 1) e.preventDefault(); });   // ホイールクリックの自動スクロールを止める
  canvas.addEventListener('pointerdown', function (e) {
    canvas.setPointerCapture(e.pointerId);
    var id = pick(e.clientX, e.clientY, 0);
    if (e.button === 2) {
      // 右ドラッグ: 頂点をつまんで動かす。押した時の形を、戻す用に取っておく。
      if (!id) { say('つまむ頂点の上から、右ドラッグしてください'); return; }
      drag = { kind: 'grab', from: id, snap: S.snapshot(sim) };
    } else if (e.button === 0) {
      // Ctrl+左クリック: 頂点を、隣の頂点たちの反対側へ写す(鏡写しの、もう片方の形へ)。離した時に、動いていなければ写す。
      if (e.ctrlKey) {
        if (id) drag = { kind: 'flip', from: id };
        else say('反転する頂点の上で、Ctrl+左クリックしてください');
      }
      else drag = { kind: id ? 'join' : 'orbit', from: id, off: null, target: 0, shift: e.shiftKey };
    } else if (e.button === 1) {
      e.preventDefault();
      var r = pickRod(e.clientX, e.clientY);
      if (!r) { say('消す辺の上で、ホイールクリックしてください'); return; }
      var snap = S.snapshot(sim);
      var why = S.removeRod(sim, r.a, r.b);
      if (why) say(why); else { pushUndo(snap); say('辺を1本消しました'); }
    }
    if (drag) { drag.x0 = drag.lx = e.clientX; drag.y0 = drag.ly = e.clientY; drag.moved = false; }
  });
  canvas.addEventListener('pointermove', function (e) {
    cursor.x = e.clientX; cursor.y = e.clientY;
    if (!drag) return;
    if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > UI.dragPx) drag.moved = true;
    var mx = e.clientX - drag.lx, my = e.clientY - drag.ly;   // 前の位置からの動き(自分で数える)
    drag.lx = e.clientX; drag.ly = e.clientY;
    if (drag.kind === 'orbit' && drag.moved) {
      // 今の画面の横軸・縦軸のまわりへ、少しずつ回す。
      var qy = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -mx * UI.rotSpeed);
      var qx = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -my * UI.rotSpeed);
      camQ.multiply(qy).multiply(qx).normalize();
    } else if (drag.kind === 'join') {
      drag.off = drag.moved ? offsetOnScreenPlane(drag.from, e.clientX, e.clientY) : null;
      drag.target = drag.moved ? pick(e.clientX, e.clientY, drag.from) : 0; drag.shift = e.shiftKey;
    } else if (drag.kind === 'grab' && drag.moved) {
      // 行き先は、その頂点を通り画面と平行な面の上で、カーソルが指す所(奥行きは、回してから動かす)。
      var gn = S.node(sim, drag.from), go = offsetOnScreenPlane(drag.from, e.clientX, e.clientY);
      if (gn && go) sim.grab = { id: drag.from, x: gn.x + go.x, y: gn.y + go.y, z: gn.z + go.z };
    }
  });
  canvas.addEventListener('pointerup', function (e) {
    var d = drag; drag = null;
    sim.grab = null;
    if (d && d.kind === 'grab') { if (d.moved) pushUndo(d.snap); return; }
    if (d && d.kind === 'flip') {
      if (d.moved) return;   // ドラッグになったら、何もしない
      var before = S.snapshot(sim);
      var no = S.flip(sim, d.from);
      if (no) say(no); else { pushUndo(before); say('頂点を反対側へ写しました'); }
      return;
    }
    // 頂点を、動かさずに左クリック: ピン止めを付け外す。
    if (d && d.kind === 'join' && !d.moved) {
      var beforePin = S.snapshot(sim);
      var pinned = S.togglePin(sim, d.from);
      pushUndo(beforePin);
      say(pinned ? '頂点をピン止めしました(もう一度クリックで外す)' : 'ピン止めを外しました');
      return;
    }
    if (!d || !d.moved) return;
    if (d.kind === 'join') {
      var to = pick(e.clientX, e.clientY, d.from);
      // 何も無い所で離したら、その向きへ棒を出す。頂点の上で離したら、つなぐ。
      if (!to) {
        var off = offsetOnScreenPlane(d.from, e.clientX, e.clientY);
        if (off) { pushUndo(); S.sprout(sim, d.from, off.x, off.y, off.z); }
        return;
      }
      var snap = S.snapshot(sim);
      // ふつうは2つの頂点を1つにまとめる。Shift を押していたら、2つの頂点の間に辺を張る。
      var why = e.shiftKey ? S.link(sim, d.from, to) : S.weld(sim, d.from, to);
      if (why) say(why); else { pushUndo(snap); if (e.shiftKey) flash(d.from, to); }
    }
  });
  canvas.addEventListener('pointercancel', function () { drag = null; sim.grab = null; });
  canvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    camDist = Math.min(UI.zoomMax, Math.max(UI.zoomMin, camDist * Math.exp(e.deltaY * 0.001)));
  }, { passive: false });

  window.addEventListener('keydown', function (e) {
    if (!(e.ctrlKey || e.metaKey)) return;
    var k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); doUndo(); }
    else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); doRedo(); }
    else if (k === 'g') { e.preventDefault(); toggleMenu(); }
  });

  // 足されたばかりの辺を、しばらく光らせる(どこに辺が増えたかを見せる)。鍵は「小さい id:大きい id」。
  var flashes = {};
  function rodKey(a, b) { return a < b ? a + ':' + b : b + ':' + a; }
  function flash(a, b) { flashes[rodKey(a, b)] = performance.now() + UI.flashMs; }
  // その辺の光り具合(1 = 足された瞬間、0 = 光っていない)。
  function flashOf(r, now) {
    var until = flashes[rodKey(r.a, r.b)];
    if (!until) return 0;
    if (now >= until) { delete flashes[rodKey(r.a, r.b)]; return 0; }
    return (until - now) / UI.flashMs;
  }

  function readEvents() {
    for (var i = 0; i < sim.events.length; i++) {
      var ev = sim.events[i];
      if (ev.type === 'gaveup') say('届きませんでした(あと ' + ev.gap.toFixed(2) + ')。形が固くて曲がりません');
      else if (ev.type === 'double') say('同じ2頂点を結ぶ辺が2本になるので、つなぐのをやめました');
      else if (ev.type === 'linked') { flash(ev.a, ev.b); say('まとめると辺が重なるので、2つの頂点の間に辺を足しました(緑に光っている辺)'); }
    }
    sim.events.length = 0;
  }

  // --- 保存した形(git のように、親をたどれる保存の列) ---
  // 置き場の形: { head: 今の元になった保存の番号, next: 次の番号, commits: [{id, parent, name, at, v, e, snap}] }
  var menuEl = document.getElementById('menu'), listEl = document.getElementById('saves');
  var nameEl = document.getElementById('save-name'), storeNoteEl = document.getElementById('store-note');
  var repo = { head: 0, next: 1, commits: [] };
  var storeOk = true;
  function loadRepo() {
    try {
      var text = window.localStorage.getItem(UI.storeKey);
      if (text) { var o = JSON.parse(text); if (o && Array.isArray(o.commits)) repo = o; }
    } catch (err) { storeOk = false; }
  }
  function saveRepo() {
    try { window.localStorage.setItem(UI.storeKey, JSON.stringify(repo)); storeOk = true; return true; }
    catch (err) { storeOk = false; return false; }
  }
  function commitOf(id) {
    for (var i = 0; i < repo.commits.length; i++) if (repo.commits[i].id === id) return repo.commits[i];
    return null;
  }
  function depthOf(c) { var d = 0, p = commitOf(c.parent); while (p && d < 50) { d++; p = commitOf(p.parent); } return d; }
  function commitNow() {
    var c = {
      id: repo.next++, parent: commitOf(repo.head) ? repo.head : 0,
      name: nameEl.value.trim() || ('頂点' + sim.nodes.length + '・辺' + sim.rods.length),
      at: new Date().toISOString(), v: sim.nodes.length, e: sim.rods.length, snap: S.snapshot(sim)
    };
    repo.commits.push(c); repo.head = c.id;
    if (saveRepo()) { nameEl.value = ''; say('「' + c.name + '」を保存しました'); }
    else { repo.commits.pop(); repo.next--; say('保存できませんでした(この窓では localStorage が使えないか、いっぱいです)'); }
    drawMenu();
  }
  function checkout(id) {
    var c = commitOf(id); if (!c) return;
    pushUndo(); S.restore(sim, c.snap); repo.head = id; saveRepo();
    say('「' + c.name + '」の形にしました(Ctrl+Z で戻せます)'); drawMenu();
  }
  function removeCommit(id) {
    repo.commits = repo.commits.filter(function (c) { return c.id !== id; });
    if (repo.head === id) repo.head = 0;
    saveRepo(); drawMenu();
  }
  function button(text, fn) {
    var b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.addEventListener('click', fn); return b;
  }
  // 親の下に子を、字下げして並べる(親が消えた保存は、根として並べる)。
  function drawMenu() {
    listEl.textContent = '';
    storeNoteEl.textContent = storeOk ? '' : 'この窓では localStorage が使えません。保存は、窓を閉じると消えます。';
    if (!repo.commits.length) { var p = document.createElement('p'); p.textContent = 'まだ保存がありません。'; listEl.appendChild(p); return; }
    var order = [];
    (function walk(parent) {
      repo.commits.forEach(function (c) {
        var root = !commitOf(c.parent);
        if ((parent === 0 && root) || (parent !== 0 && c.parent === parent)) { order.push(c); walk(c.id); }
      });
    })(0);
    order.forEach(function (c) {
      var row = document.createElement('div'); row.className = 'save' + (c.id === repo.head ? ' head' : '');
      row.style.marginLeft = Math.min(depthOf(c), 8) * 16 + 'px';
      var label = document.createElement('div'); label.className = 'save-name';
      label.textContent = (c.id === repo.head ? '● ' : '') + c.name;
      var meta = document.createElement('div'); meta.className = 'save-meta';
      var t = new Date(c.at);
      meta.textContent = '#' + c.id + '  頂点 ' + c.v + '・辺 ' + c.e + '  ' + t.toLocaleString('ja-JP');
      var del = button('消す', function () {
        // 1回目は確かめの表示に変え、2回目で消す(確認の窓は出さない)。
        if (del.dataset.sure) removeCommit(c.id); else { del.dataset.sure = '1'; del.textContent = '本当に消す'; }
      });
      var btns = document.createElement('div'); btns.className = 'save-btns';
      btns.appendChild(button('この形にする', function () { checkout(c.id); })); btns.appendChild(del);
      row.appendChild(label); row.appendChild(meta); row.appendChild(btns); listEl.appendChild(row);
    });
  }
  function toggleMenu() {
    menuEl.hidden = !menuEl.hidden;
    if (!menuEl.hidden) { drawMenu(); nameEl.focus(); } else { nameEl.blur(); }
  }
  document.getElementById('save-form').addEventListener('submit', function (e) { e.preventDefault(); commitNow(); });
  loadRepo();

  // --- 1コマ ---
  var dofNow = 0, dofAt = 0;
  var countsEl = document.getElementById('counts'), msgEl = document.getElementById('msg');
  var last = performance.now(), acc = 0, frames = 0;
  function frame(now) {
    acc += Math.min(0.1, (now - last) / 1000); last = now;
    var steps = 0;
    while (acc >= 1 / 60 && steps < 4) { S.step(sim, 1 / 60); acc -= 1 / 60; steps++; }
    readEvents();

    // 見る点は、全部の頂点の真ん中へ、ゆっくり寄せる。
    va.set(0, 0, 0);
    for (var i = 0; i < sim.nodes.length; i++) { va.x += sim.nodes[i].x; va.y += sim.nodes[i].y; va.z += sim.nodes[i].z; }
    if (sim.nodes.length) va.multiplyScalar(1 / sim.nodes.length);
    camTarget.lerp(va, 0.05);
    placeCamera();

    // カーソルの下の物(形が動くので、毎コマ調べる)。頂点が先、無ければ辺。
    hover = drag ? (drag.kind === 'join' ? drag.target : 0) : pick(cursor.x, cursor.y, 0);
    hoverRod = (drag || hover) ? null : pickRod(cursor.x, cursor.y);

    fit(rodMeshes, sim.rods.length, rodGeo, rodMat);
    for (i = 0; i < sim.rods.length; i++) {
      var a = S.node(sim, sim.rods[i].a), b = S.node(sim, sim.rods[i].b);
      placeRod(rodMeshes[i], va.set(a.x, a.y, a.z), vb.set(b.x, b.y, b.z));
      var fl = flashOf(sim.rods[i], now);
      rodMeshes[i].material = sim.rods[i] === hoverRod ? rodHoverMat : (fl > 0 ? newRodMat : (sim.rods[i].trial !== undefined ? pullMat : rodMat));
      // 足されたばかりの辺は、緑に光らせ、色と太さをなめらかに元へ戻す(材料は1つを使い回す。同時に光る辺は、ほぼ同じ時刻に足された物)。
      if (fl > 0) {
        newRodMat.color.copy(rodMat.color).lerp(flashColor, fl);
        newRodMat.emissive.copy(flashGlow).multiplyScalar(fl);
        rodMeshes[i].scale.x = rodMeshes[i].scale.z = 1 + 0.5 * fl;
      }
    }
    var from = drag && drag.kind !== 'orbit' ? drag.from : 0;
    fit(nodeMeshes, sim.nodes.length, nodeGeo, nodeMat);
    for (i = 0; i < sim.nodes.length; i++) {
      var n = sim.nodes[i], m = nodeMeshes[i];
      m.position.set(n.x, n.y, n.z);
      m.material = n.id === from ? heldMat : (n.id === hover ? hoverMat : (n.pin ? pinMat : nodeMat));
      m.scale.setScalar(n.id === from ? 1.35 : (n.id === hover ? 1.2 : 1));
    }
    fit(pullMeshes, sim.welds.length, rodGeo, pullMat);
    for (i = 0; i < sim.welds.length; i++) {
      var wa = S.node(sim, sim.welds[i].a), wb = S.node(sim, sim.welds[i].b);
      placeRod(pullMeshes[i], va.set(wa.x, wa.y, wa.z), vb.set(wb.x, wb.y, wb.z));
      pullMeshes[i].scale.x = pullMeshes[i].scale.z = 0.4;
    }
    // 左ドラッグ中で、相手の頂点の上にいない時: 出る棒の予告(長さ1)。
    var f = from ? S.node(sim, from) : null;
    var showGhost = !!(f && drag.kind === 'join' && drag.off && !drag.target);
    ghost.visible = ghostTip.visible = showGhost;
    if (showGhost) {
      va.set(f.x, f.y, f.z); vb.copy(drag.off).normalize().add(va);
      placeRod(ghost, va, vb); ghostTip.position.copy(vb);
    }
    // 左ドラッグ中: 始点からカーソル(相手の頂点の上なら、その頂点)への線。
    var tn = f && drag.kind === 'join' && drag.target ? S.node(sim, drag.target) : null;
    var showWire = !!tn;
    wire.visible = showWire;
    if (showWire) {
      va.set(f.x, f.y, f.z); vb.set(tn.x, tn.y, tn.z);
      placeRod(wire, va, vb); wire.scale.x = wire.scale.z = 0.4;
    }

    // 自由度は、行列の階数を数えるので、毎コマではなく 0.2 秒ごとに数え直す。
    if (now >= dofAt) { dofNow = S.dof(sim); dofAt = now + UI.dofMs; }
    var pins = 0;
    for (i = 0; i < sim.nodes.length; i++) if (sim.nodes[i].pin) pins++;
    countsEl.textContent = '頂点 ' + sim.nodes.length + '  辺 ' + sim.rods.length + '  自由度 ' + dofNow + (pins ? '  ピン ' + pins : '');
    var hint = '';
    if (drag && drag.kind === 'join' && drag.moved && !drag.target) hint = '離すと、この向きへ棒を出します';
    else if (drag && drag.kind === 'grab') hint = 'つまんで動かしています(棒の長さは変わりません)';
    else if (drag && drag.kind === 'join' && drag.moved) hint = drag.shift ? '離した頂点との間に、辺を張ります' : '離した頂点と、1つにまとめます(Shift で、辺を張る)';
    msgEl.textContent = now < msgUntil ? msgText : hint;
    renderer.render(scene, camera);
    frames++; document.body.dataset.frames = frames;   // 確かめ用: 描いたコマの数
    requestAnimationFrame(frame);
  }

  // 確かめ用の窓口(check-view.mjs が読む): 今の形と、頂点の画面上の位置。
  window.polyDebug = {
    sim: sim,
    screen: function (id) { var n = S.node(sim, id); return n ? toScreen(n) : null; },
    maxRodError: function () { return S.maxRodError(sim); },
    radius: function (id) { var n = S.node(sim, id); return n ? screenRadius(n) : 0; },
    undoCount: function () { return undo.length; },
    dof: function () { return S.dof(sim); },
    pinned: function (id) { var n = S.node(sim, id); return !!(n && n.pin); },
    flashing: function () { return Object.keys(flashes).length; },
    repo: function () { return repo; }
  };

  // 確認用: #demo を付けて開くと、画面と同じ命令で四面体を組む(見た目の確かめに使う)。
  if (location.hash === '#demo') {
    var c = S.sprout(sim, 1, 0.5, 0.9, 0), d = S.sprout(sim, 2, -0.4, 0.9, 0.1);
    S.weld(sim, c, d);
    var t1 = S.sprout(sim, 1, 0, 0.3, 1), t2 = S.sprout(sim, 2, 0, 0.3, 1), t3 = S.sprout(sim, c, 0, 0.1, 1);
    S.weld(sim, t1, t2); S.weld(sim, t1, t3);
  }
  requestAnimationFrame(frame);
})();
