// 作成者: aidasquid (via Claude Code) / 作成日: 2026-11-30
// 説明: linkage-maker の sim.js の試験(node check-sim.js)。画面は使わない。
//       画面と同じ操作(棒を出す・末端をつなぐ)だけで形を組み、棒の長さと数を確かめる。
'use strict';
var S = require('./sim.js');
var fails = 0;
function ok(cond, name) {
  console.log((cond ? 'ok   ' : 'FAIL ') + name);
  if (!cond) fails++;
}
function run(s, sec) { for (var i = 0; i < sec * 60; i++) S.step(s, 1 / 60); }
function dist(s, a, b) {
  var n = S.node(s, a), m = S.node(s, b);
  return Math.sqrt((m.x - n.x) * (m.x - n.x) + (m.y - n.y) * (m.y - n.y) + (m.z - n.z) * (m.z - n.z));
}

// 1. 始めの1本
var s = S.create(); S.seed(s);
ok(s.nodes.length === 2 && s.rods.length === 1, '始めは頂点2・棒1');

// 2. 棒を出すと、長さ1で、どの向きの長さを渡しても同じ
var c = S.sprout(s, 1, 0, 5, 0);
ok(Math.abs(dist(s, 1, c) - 1) < 1e-9, '出した棒の長さは1');

// 3. 同じ棒の両端はつなげない
ok(S.weld(s, 1, 2) !== '', '同じ棒の両端は断る');

// 4. 三角形: 1-2 と 1-c があり、2 から1本出して c につなぐ
var d = S.sprout(s, 2, 0.3, 1, 0.2);
ok(S.weld(s, c, d) === '', '末端同士のつなぎを受ける');
run(s, 6);
ok(s.nodes.length === 3 && s.rods.length === 3, '三角形は頂点3・棒3');
ok(S.maxRodError(s) < 0.01, '三角形の棒は全部長さ1(ずれ ' + S.maxRodError(s).toFixed(4) + ')');

// 5. 四面体: 3つの頂点から1本ずつ出して、3つの先を1つにつなぐ
var ids = s.nodes.map(function (n) { return n.id; });
var tips = ids.map(function (id, i) { return S.sprout(s, id, 0.1 * i, 0.2, 1); });
S.weld(s, tips[0], tips[1]);
S.weld(s, tips[0], tips[2]);
run(s, 10);
ok(s.nodes.length === 4 && s.rods.length === 6, '四面体は頂点4・棒6(頂点 ' + s.nodes.length + '・棒 ' + s.rods.length + ')');
ok(S.maxRodError(s) < 0.01, '四面体の棒は全部長さ1(ずれ ' + S.maxRodError(s).toFixed(4) + ')');
ok(s.welds.length === 0, '引き寄せは残っていない');

// 6. 届かないつなぎは、あきらめる: 四面体に、もう1つ四面体を貼った形の、両方のとがった先
var base = s.nodes.slice(0, 3).map(function (n) { return n.id; });
var apex1 = s.nodes[3].id;
var t2 = base.map(function (id) { return S.sprout(s, id, 0, 0, -1); });
S.weld(s, t2[0], t2[1]); S.weld(s, t2[0], t2[2]);
run(s, 10);
ok(s.nodes.length === 5 && s.rods.length === 9, '双三角錐は頂点5・棒9(頂点 ' + s.nodes.length + '・棒 ' + s.rods.length + ')');
var apex2 = s.nodes[s.nodes.length - 1].id;
s.events = [];
ok(S.weld(s, apex1, apex2) === '' && s.rods.length === 10 && s.events.some(function (e) { return e.type === 'linked'; }), '双三角錐の先同士は、まとめると辺が重なるので、間に辺を張る方に変わる');
run(s, 6);
ok(s.rods.length === 9 && s.nodes.length === 5, 'その辺は長さ1になれず(離れは約1.63)、外れる');

// 7. 四角形は固くない: 4本の輪は、つぶしても棒の長さは1のまま
var q = S.create(); S.seed(q);
var p3 = S.sprout(q, 2, 0, 1, 0), p4 = S.sprout(q, p3, -1, 0.2, 0), p5 = S.sprout(q, p4, 0, -1, 0.1);
S.weld(q, p5, 1); run(q, 8);
ok(q.nodes.length === 4 && q.rods.length === 4, '四角形は頂点4・棒4');
ok(S.maxRodError(q) < 0.01, '四角形の棒は全部長さ1');

// 8. 元に戻す
var snap = S.snapshot(q);
S.sprout(q, 1, 0, 0, 1);
S.restore(q, snap);
ok(q.nodes.length === 4 && q.rods.length === 4, '写しから戻せる');

// 9. 同じ2頂点を結ぶ辺が2本になるつなぎは断る: 1-2 と 1-c がある時の、2 と c
var u = S.create(); S.seed(u);
var uc = S.sprout(u, 1, 0, 1, 0);
ok(S.weld(u, 2, uc) === '' && u.events.some(function (e) { return e.type === 'linked' && e.a === 2 && e.b === uc; }), 'まとめると辺が重なるつなぎは、間に辺を張る方に変わり、知らせが出る');
ok(u.nodes.length === 3 && u.rods.length === 3 && u.welds.length === 0, '頂点はまとまらず、辺が1本増える');

// 10. 辺を張る: 2 と c の間に張られて三角形になる
ok(S.link(u, 2, uc) !== '' && S.link(u, 1, 2) !== '', 'もう辺のある2頂点には張れない');
run(u, 6);
ok(u.nodes.length === 3 && u.rods.length === 3, '張ると三角形(頂点3・辺3)');
ok(S.maxRodError(u) < 0.01 && u.rods.every(function (r) { return r.trial === undefined; }), '張った辺は長さ1になり、ふつうの辺になる');

// 11. 長さ1になれない辺は、あきらめて外す: 双三角錐の両方の先(離れは約1.63)
s.events = [];
ok(S.link(s, apex1, apex2) === '', '先同士に張るのは、いったん受ける');
run(s, 6);
ok(s.rods.length === 9 && s.events.some(function (e) { return e.type === 'gaveup'; }), '長さ1になれない辺は外れる(辺 ' + s.rods.length + ')');
run(s, 4);
ok(S.maxRodError(s) < 0.01, '外れた後、棒は長さ1に戻る(ずれ ' + S.maxRodError(s).toFixed(4) + ')');

// 11b. 届かないつなぎは、あきらめる: 四面体を面で5つ連ねた形の、両端の先(共通の隣が無く、形は固い)
function addTetra(st, f, opp) {   // 面 f(頂点3つ)の、opp と反対の側に四面体を足す
  var p = f.map(function (id) { return S.node(st, id); }), o = S.node(st, opp);
  var dx = (p[0].x + p[1].x + p[2].x) / 3 - o.x, dy = (p[0].y + p[1].y + p[2].y) / 3 - o.y, dz = (p[0].z + p[1].z + p[2].z) / 3 - o.z;
  var t = f.map(function (id) { return S.sprout(st, id, dx, dy, dz); });
  S.weld(st, t[0], t[1]); S.weld(st, t[0], t[2]);
  run(st, 8);
  return t[0];
}
var x3 = addTetra(s, [base[1], base[2], apex2], base[0]);
var x4 = addTetra(s, [base[2], apex2, x3], base[1]);
var x5 = addTetra(s, [apex2, x3, x4], base[2]);
ok(s.nodes.length === 8 && s.rods.length === 18 && S.maxRodError(s) < 0.01, '四面体5つの連なりは頂点8・辺18(頂点 ' + s.nodes.length + '・辺 ' + s.rods.length + ')');
s.events = [];
ok(S.weld(s, apex1, x5) === '', '両端の先同士のつなぎは、いったん受ける');
run(s, 6);
ok(s.events.some(function (e) { return e.type === 'gaveup'; }) && s.nodes.length === 8, '固い形の両端は届かず、あきらめる');
run(s, 4);
ok(S.maxRodError(s) < 0.01, 'あきらめた後も、棒は長さ1に戻る(ずれ ' + S.maxRodError(s).toFixed(4) + ')');

// 12. 辺を消す
var ud = S.sprout(u, 1, 0, 0, 1);
ok(S.removeRod(u, 1, ud) === '' && u.rods.length === 3 && u.nodes.length === 3, 'ぶら下がった辺を消すと、先の頂点も消える');
ok(S.removeRod(u, 1, 2) === '' && u.rods.length === 2 && u.nodes.length === 3, '三角形の辺を消しても、頂点は残る');
var one = S.create(); S.seed(one);
ok(S.removeRod(one, 1, 2) !== '' && one.rods.length === 1, '最後の1本は消せない');

// 13. 棒同士の押し合い: 端を共有しない2本が、十字に 0.05 だけ離れて重なりかけている時、0.3 近くまで離れる
function rodGap(st) {   // 4頂点で2本の時の、棒の真ん中同士の離れ
  var n = st.nodes;
  return Math.sqrt(Math.pow((n[0].x + n[1].x - n[2].x - n[3].x) / 2, 2) + Math.pow((n[0].y + n[1].y - n[2].y - n[3].y) / 2, 2) + Math.pow((n[0].z + n[1].z - n[2].z - n[3].z) / 2, 2));
}
var x = S.create(); S.seed(x);
var xa = S.addNode(x, 0, -0.5, 0.05), xb = S.addNode(x, 0, 0.5, 0.05);
S.addRod(x, xa, xb);
run(x, 5);
ok(rodGap(x) > 0.25 && S.maxRodError(x) < 0.01, '近すぎる棒同士は押し合って離れる(離れ ' + rodGap(x).toFixed(3) + ')');
var y = S.create(); S.seed(y);
var ya = S.addNode(y, 0, -0.5, 0), yb = S.addNode(y, 0, 0.5, 0);
S.addRod(y, ya, yb);
run(y, 5);
ok(rodGap(y) > 0.25, 'ちょうど交わった棒同士も離れる(離れ ' + rodGap(y).toFixed(3) + ')');

// 14. 反転: 正四面体の先を、底の三角形の反対側へ写す
var t = S.create(); S.seed(t);
var tc = S.addNode(t, 0, Math.sqrt(3) / 2, 0), td = S.addNode(t, 0, Math.sqrt(3) / 6, Math.sqrt(2 / 3));
S.addRod(t, 1, tc); S.addRod(t, 2, tc); S.addRod(t, 1, td); S.addRod(t, 2, td); S.addRod(t, tc, td);
ok(S.flip(t, td) === '' && Math.abs(S.node(t, td).z + Math.sqrt(2 / 3)) < 1e-9 && S.maxRodError(t) < 1e-9, '四面体の先を反転すると、底の反対側へ写り、棒の長さは変わらない');
var t1 = S.create(); S.seed(t1);
var te = S.sprout(t1, 1, 0, 1, 0);
ok(S.flip(t1, te) === '' && Math.abs(S.node(t1, te).y + 1) < 1e-9 && S.maxRodError(t1) < 1e-9, '隣が1つの頂点は、隣の向こう側へ写る');
var t2n = S.addNode(t1, 0, 0, 0); S.addRod(t1, 1, t2n); S.addRod(t1, 2, t2n);
ok(S.flip(t1, t2n) !== '', '隣と同じ線の上の頂点は、反転を断る');

// 15. つまむ: 四角形の1頂点を引くと、棒の長さを保ったまま、頂点が行き先に届く
var g = S.create(); S.seed(g);
var g3 = S.addNode(g, 0.5, 1, 0), g4 = S.addNode(g, -0.5, 1, 0);
S.addRod(g, 2, g3); S.addRod(g, g3, g4); S.addRod(g, g4, 1);
g.grab = { id: g3, x: 0.8, y: 0.3, z: 0 };
run(g, 3);
var gp = S.node(g, g3);
ok(Math.hypot(gp.x - 0.8, gp.y - 0.3, gp.z) < 0.05 && S.maxRodError(g) < 0.02, 'つまんで引くと、頂点が行き先に届き、棒の長さは保たれる(ずれ ' + S.maxRodError(g).toFixed(4) + ')');
// 届かない所(棒1本の先を、2離れた所)へ引いても、棒は伸びず、全体がついていく
var g2 = S.create(); S.seed(g2);
g2.grab = { id: 2, x: 3, y: 0, z: 0 };
run(g2, 3);
ok(S.maxRodError(g2) < 0.02 && Math.abs(S.node(g2, 2).x - 3) < 0.05, '棒1本をつまんで遠くへ引くと、伸びずに全体が動く(ずれ ' + S.maxRodError(g2).toFixed(4) + ')');
g2.grab = null; run(g2, 2);
ok(S.maxRodError(g2) < 0.001, '離した後、棒は長さ1');
ok(S.snapshot(g).indexOf('grab') < 0, '写しには、つまんでいる事を入れない');

// 16. 自由度: 棒1本 0、くの字 1、三角形 0、平らな四角形 2、正四面体 0
function shape(pts, rods) {
  var st = S.create();
  var ids = pts.map(function (p) { return S.addNode(st, p[0], p[1], p[2]); });
  rods.forEach(function (r) { S.addRod(st, ids[r[0]], ids[r[1]]); });
  return { s: st, ids: ids };
}
var h3 = Math.sqrt(3) / 2;
ok(S.dof(shape([[0, 0, 0], [1, 0, 0]], [[0, 1]]).s) === 0, '棒1本の自由度は 0');
ok(S.dof(shape([[0, 0, 0], [1, 0, 0], [1.5, h3, 0]], [[0, 1], [1, 2]]).s) === 1, 'くの字(棒2本)の自由度は 1');
ok(S.dof(shape([[0, 0, 0], [1, 0, 0], [0.5, h3, 0]], [[0, 1], [1, 2], [2, 0]]).s) === 0, '三角形の自由度は 0');
var sq = shape([[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], [[0, 1], [1, 2], [2, 3], [3, 0]]);
ok(S.dof(sq.s) === 2, '四角形の自由度は 2(つぶれと折れ)。出た値 ' + S.dof(sq.s));
ok(S.dof(t) === 0, '正四面体の自由度は 0');
var cube = shape([[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
  [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]);
ok(S.dof(cube.s) === 6, '立方体の骨組みの自由度は 6。出た値 ' + S.dof(cube.s));

// 17. ピン止め: 自由度の数え方と、動かない事
ok(S.togglePin(sq.s, sq.ids[0]) === true && S.dof(sq.s) === 2, '四角形の1頂点をピン止めしても、形の自由度は 2 のまま');
S.togglePin(sq.s, sq.ids[1]); S.togglePin(sq.s, sq.ids[2]);
ok(S.dof(sq.s) === 1, '四角形の3頂点をピン止めすると、残りは 1(残る1頂点が、2つの隣を結ぶ線のまわりに回る)。出た値 ' + S.dof(sq.s));
var pr = S.create(); S.seed(pr);
S.togglePin(pr, 1);
pr.grab = { id: 2, x: 0.5, y: 3, z: 0 };
run(pr, 3);
ok(Math.abs(S.node(pr, 1).x + 0.5) < 1e-9 && Math.abs(S.node(pr, 1).y) < 1e-9 && S.maxRodError(pr) < 0.02, 'ピン止めの頂点は動かず、つまんだ頂点はそのまわりを回る(ずれ ' + S.maxRodError(pr).toFixed(4) + ')');
pr.grab = null;
ok(S.snapshot(pr).indexOf('"pin":true') > 0 && S.togglePin(pr, 1) === false && S.snapshot(pr).indexOf('pin') < 0, 'ピン止めは写しに入り、外すと消える');

console.log(fails === 0 ? '全部通った' : fails + ' 件失敗');
process.exit(fails === 0 ? 0 : 1);
