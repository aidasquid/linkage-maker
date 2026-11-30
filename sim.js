// 作成者: aidasquid (via Claude Code) / 作成日: 2026-11-30
// 説明: リンケージメーカーの、棒と継ぎ目の規則。
//       three.js を使わないので、ブラウザーでも node でも読める(試験は check-sim.js)。
//       頂点(継ぎ目)と、長さ1の棒だけを持つ。つなぐ時は、2つの頂点を少しずつ引き寄せ、
//       重なったら1つにまとめる。棒はいつも長さ1に戻される。外への通信は無い。
(function (root) {
  'use strict';

  // 数値は1か所にまとめる(暫定。遊んでから決める)。
  var CFG = {
    rodLen: 1,          // 棒の長さ
    iter: 16,           // 1歩の中で、棒の長さを直す回数
    damping: 0.90,      // 1歩ごとに速さへ掛ける値(小さいほど早く止まる)
    maxSpeed: 4,        // 1秒に動ける長さの上限(つないだ瞬間に暴れないように)
    repelRange: 0.9,    // つながっていない頂点同士が、これより近いと押し合う
    repelForce: 6,      // 押し合う強さ
    rodRepelRange: 0.3, // 端を共有しない棒同士が、これより近いと押し合う(正四面体の向かい合う辺でも 0.71 離れている)
    rodRepelForce: 12,  // 棒同士が押し合う強さ
    weldPull: 0.25,     // 引き寄せ中の2頂点を、1回の直しで詰める割合
    weldDone: 0.03,     // これより近づいたら、1つの頂点にまとめる
    weldGiveUp: 4,      // この秒数たっても重ならなければ、あきらめる
    rankEps: 1e-6,      // 自由度を数える時、これより小さい成分は 0 とみなす
    grabPull: 0.3,     // つままれた頂点を、1回の直しで行き先へ寄せる割合
    trialPull: 0.15,    // 張ったばかりの棒を詰める強さ(ふつうの棒を1として)
    trialDone: 0.01     // 張った棒の長さが、1からこれ以内になったら、ふつうの棒にする
  };

  function create() {
    var s = {
      nodes: [],     // {id, x, y, z, vx, vy, vz}
      rods: [],      // {a, b}  頂点の id の組
      welds: [],     // {a, b, t}  引き寄せ中の組(t は経った秒)
      grab: null,    // {id, x, y, z}  つままれている頂点と、その行き先(写しには入れない)
      nextId: 1,
      events: []     // 画面に知らせる出来事(view が読んで空にする)
    };
    return s;
  }

  function node(s, id) {
    for (var i = 0; i < s.nodes.length; i++) if (s.nodes[i].id === id) return s.nodes[i];
    return null;
  }

  function addNode(s, x, y, z) {
    var n = { id: s.nextId++, x: x, y: y, z: z, vx: 0, vy: 0, vz: 0 };
    s.nodes.push(n);
    return n.id;
  }

  function hasRod(s, a, b) {
    for (var i = 0; i < s.rods.length; i++) {
      var r = s.rods[i];
      if ((r.a === a && r.b === b) || (r.a === b && r.b === a)) return true;
    }
    return false;
  }

  function addRod(s, a, b) {
    if (a === b || hasRod(s, a, b)) return false;
    s.rods.push({ a: a, b: b });
    return true;
  }

  // 頂点 from から、向き (dx,dy,dz) へ長さ1の棒を出す。新しい頂点の id を返す。
  function sprout(s, from, dx, dy, dz) {
    var n = node(s, from);
    var len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (!n || len < 1e-9) return 0;
    var k = CFG.rodLen / len;
    var id = addNode(s, n.x + dx * k, n.y + dy * k, n.z + dz * k);
    addRod(s, from, id);
    return id;
  }

  // a と b をまとめると、同じ2頂点を結ぶ棒が2本になるか(a とも b ともつながる頂点があるか)。
  function wouldDouble(s, a, b) {
    for (var i = 0; i < s.nodes.length; i++) {
      var c = s.nodes[i].id;
      if (c !== a && c !== b && hasRod(s, a, c) && hasRod(s, b, c)) return true;
    }
    return false;
  }

  // 2つの頂点をつなぎ始める(引き寄せて、重なったらまとめる)。
  // 断る時は理由の文字列を、受けた時は '' を返す。
  function weld(s, a, b) {
    if (a === b) return '同じ頂点です';
    if (!node(s, a) || !node(s, b)) return '頂点がありません';
    if (hasRod(s, a, b)) return '同じ棒の両端はつなげません';
    // まとめると同じ辺が2本になる組は、まとめずに、間へ辺を1本張る(画面には 'linked' で知らせる)。
    if (wouldDouble(s, a, b)) {
      var why = link(s, a, b);
      if (!why) s.events.push({ type: 'linked', a: a, b: b });
      return why;
    }
    for (var i = 0; i < s.welds.length; i++) {
      var w = s.welds[i];
      if ((w.a === a && w.b === b) || (w.a === b && w.b === a)) return 'もう引き寄せています';
    }
    s.welds.push({ a: a, b: b, t: 0 });
    return '';
  }

  // 2つの頂点の間に、新しい棒を張る(頂点はまとめない)。張った棒は、長さ1になるまで「試し」で、
  // 形が固くて長さ1になれなければ、あきらめて外す。断る時は理由の文字列を返す。
  function link(s, a, b) {
    if (a === b) return '同じ頂点です';
    if (!node(s, a) || !node(s, b)) return '頂点がありません';
    if (hasRod(s, a, b)) return 'その2頂点には、もう辺があります';
    s.rods.push({ a: a, b: b, trial: 0 });
    return '';
  }

  // 頂点を、隣の頂点たちが張る点・線・面の反対側へ写す(鏡写しの、もう片方の形にする)。
  // 隣が1つなら点の向こう、2つなら線の向こう、3つ以上なら始めの2つの向きが張る面の向こう。
  // 隣が面に乗っていれば、棒の長さは変わらない。乗っていなければ、後は棒の直しに任せる。
  function flip(s, id) {
    var p = node(s, id);
    if (!p) return '頂点がありません';
    var nb = [], i;
    for (i = 0; i < s.rods.length; i++) {
      if (s.rods[i].a === id) nb.push(node(s, s.rods[i].b));
      else if (s.rods[i].b === id) nb.push(node(s, s.rods[i].a));
    }
    if (!nb.length) return '隣の頂点がありません';
    var o = nb[0], basis = [];
    for (i = 1; i < nb.length && basis.length < 2; i++) {
      var v = [nb[i].x - o.x, nb[i].y - o.y, nb[i].z - o.z];
      for (var j = 0; j < basis.length; j++) {
        var dot = v[0] * basis[j][0] + v[1] * basis[j][1] + v[2] * basis[j][2];
        v[0] -= dot * basis[j][0]; v[1] -= dot * basis[j][1]; v[2] -= dot * basis[j][2];
      }
      var len = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
      if (len > 0.05) basis.push([v[0] / len, v[1] / len, v[2] / len]);
    }
    // 足(隣が張る所へ下ろした点)を求め、その向こうへ同じだけ進む。
    var w = [p.x - o.x, p.y - o.y, p.z - o.z], foot = [o.x, o.y, o.z];
    for (i = 0; i < basis.length; i++) {
      var d = w[0] * basis[i][0] + w[1] * basis[i][1] + w[2] * basis[i][2];
      foot[0] += d * basis[i][0]; foot[1] += d * basis[i][1]; foot[2] += d * basis[i][2];
    }
    var moved = Math.sqrt(Math.pow(foot[0] - p.x, 2) + Math.pow(foot[1] - p.y, 2) + Math.pow(foot[2] - p.z, 2));
    if (moved < 1e-3) return '隣の頂点と同じ面の上にあるので、反転しても変わりません';
    p.x = 2 * foot[0] - p.x; p.y = 2 * foot[1] - p.y; p.z = 2 * foot[2] - p.z;
    p.vx = p.vy = p.vz = 0;
    return '';
  }

  // 頂点のピン止めを付け外す。ピン止めの頂点は、棒にも押し合いにも動かされない(つまめば動く)。
  function togglePin(s, id) {
    var n = node(s, id);
    if (!n) return false;
    if (n.pin) delete n.pin; else { n.pin = true; n.vx = n.vy = n.vz = 0; }
    return !!n.pin;
  }

  // 行列(行の配列)の階数。大きい成分を軸に選ぶ掃き出しで数える。
  function rank(rows, cols) {
    var r = 0, i, j, c;
    for (c = 0; c < cols && r < rows.length; c++) {
      var best = r, bv = Math.abs(rows[r][c]);
      for (i = r + 1; i < rows.length; i++) if (Math.abs(rows[i][c]) > bv) { bv = Math.abs(rows[i][c]); best = i; }
      if (bv < CFG.rankEps) continue;
      var t = rows[r]; rows[r] = rows[best]; rows[best] = t;
      for (i = r + 1; i < rows.length; i++) {
        var f = rows[i][c] / rows[r][c];
        if (f !== 0) for (j = c; j < cols; j++) rows[i][j] -= f * rows[r][j];
      }
      r++;
    }
    return r;
  }

  // 形の中に残っている自由度(全体の移動・回転は数えない)。
  // 棒1本が「両端の動きの差は、棒の向きには出ない」という式を1つ出す。ピン止めでない頂点の動き(3つずつ)から、
  // 式の階数を引くと、動ける向きの数になる。そこから、形を変えない動き(全体の移動・回転のうち、ピン止めを動かさない物)を引く。
  // 今の位置での、ごく小さな動きの数え方なので、平らにつぶれた形などの特別な位置では、多めに出る事がある。
  function dof(s) {
    var N = s.nodes.length, col = {}, free = 0, i, row;
    for (i = 0; i < N; i++) if (!s.nodes[i].pin) col[s.nodes[i].id] = free++;
    var R = [];
    for (i = 0; i < s.rods.length; i++) {
      var a = node(s, s.rods[i].a), b = node(s, s.rods[i].b);
      row = new Array(3 * free).fill(0);
      var dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      if (col[a.id] !== undefined) { row[3 * col[a.id]] = -dx; row[3 * col[a.id] + 1] = -dy; row[3 * col[a.id] + 2] = -dz; }
      if (col[b.id] !== undefined) { row[3 * col[b.id]] = dx; row[3 * col[b.id] + 1] = dy; row[3 * col[b.id] + 2] = dz; }
      R.push(row);
    }
    var motions = 3 * free - rank(R, 3 * free);
    // 全体の移動3つ・回転3つが、各頂点に与える動き(行は頂点の x・y・z、列は6つの動き)。
    function rigidRows(pinnedOnly) {
      var out = [];
      for (var k = 0; k < N; k++) {
        var p = s.nodes[k];
        if (pinnedOnly && !p.pin) continue;
        out.push([1, 0, 0, 0, p.z, -p.y], [0, 1, 0, -p.z, 0, p.x], [0, 0, 1, p.y, -p.x, 0]);
      }
      return out;
    }
    var trivial = rank(rigidRows(false), 6) - rank(rigidRows(true), 6);
    return Math.max(0, motions - trivial);
  }

  // 棒を1本外す。どの棒ともつながらなくなった頂点は消す。最後の1本は外さない(棒を出す所が無くなるため)。
  function removeRod(s, a, b) {
    if (!hasRod(s, a, b)) return '辺がありません';
    if (s.rods.length <= 1) return '最後の1本は消せません';
    s.rods = s.rods.filter(function (r) { return !((r.a === a && r.b === b) || (r.a === b && r.b === a)); });
    var used = {};
    for (var i = 0; i < s.rods.length; i++) { used[s.rods[i].a] = 1; used[s.rods[i].b] = 1; }
    s.nodes = s.nodes.filter(function (n) { return used[n.id]; });
    s.welds = s.welds.filter(function (w) { return used[w.a] && used[w.b]; });
    return '';
  }

  // b を a にまとめる(a が残る)。重なった棒は1本にする。
  function merge(s, a, b) {
    var na = node(s, a), nb = node(s, b);
    // 片方だけピン止めなら、その位置に残す。どちらかがピン止めなら、まとめた頂点もピン止め。
    if (na.pin && !nb.pin) { /* a の位置のまま */ }
    else if (nb.pin && !na.pin) { na.x = nb.x; na.y = nb.y; na.z = nb.z; na.pin = true; }
    else { na.x = (na.x + nb.x) / 2; na.y = (na.y + nb.y) / 2; na.z = (na.z + nb.z) / 2; }
    na.vx = (na.vx + nb.vx) / 2; na.vy = (na.vy + nb.vy) / 2; na.vz = (na.vz + nb.vz) / 2;
    var kept = [], dropped = 0, i;
    for (i = 0; i < s.rods.length; i++) {
      var r = s.rods[i];
      var ra = r.a === b ? a : r.a, rb = r.b === b ? a : r.b;
      if (ra === rb) { dropped++; continue; }
      var dup = false;
      for (var j = 0; j < kept.length; j++) {
        if ((kept[j].a === ra && kept[j].b === rb) || (kept[j].a === rb && kept[j].b === ra)) { dup = true; break; }
      }
      if (dup) { dropped++; continue; }
      kept.push({ a: ra, b: rb });
    }
    s.rods = kept;
    s.nodes = s.nodes.filter(function (n) { return n.id !== b; });
    // ほかの引き寄せの相手も、残る方へ付け替える。
    var welds = [];
    for (i = 0; i < s.welds.length; i++) {
      var w = s.welds[i];
      var wa = w.a === b ? a : w.a, wb = w.b === b ? a : w.b;
      if (wa === wb || hasRod(s, wa, wb)) continue;
      welds.push({ a: wa, b: wb, t: w.t });
    }
    s.welds = welds;
    s.events.push({ type: 'merged', kept: a, gone: b, dropped: dropped });
  }

  // a と b が、引き寄せ中の組か。
  function linkedWeld(s, a, b) {
    for (var i = 0; i < s.welds.length; i++) {
      var w = s.welds[i];
      if ((w.a === a && w.b === b) || (w.a === b && w.b === a)) return true;
    }
    return false;
  }

  // 線分 p1-q1 と p2-q2 の、いちばん近い点の位置(それぞれ 0〜1)を out に入れる。
  function closest(p1, q1, p2, q2, out) {
    var d1x = q1.x - p1.x, d1y = q1.y - p1.y, d1z = q1.z - p1.z;
    var d2x = q2.x - p2.x, d2y = q2.y - p2.y, d2z = q2.z - p2.z;
    var rx = p1.x - p2.x, ry = p1.y - p2.y, rz = p1.z - p2.z;
    var a = d1x * d1x + d1y * d1y + d1z * d1z, e = d2x * d2x + d2y * d2y + d2z * d2z;
    var f = d2x * rx + d2y * ry + d2z * rz, c = d1x * rx + d1y * ry + d1z * rz;
    var b = d1x * d2x + d1y * d2y + d1z * d2z;
    var den = a * e - b * b, u = 0, v;
    if (a < 1e-12 || e < 1e-12) { out[0] = 0; out[1] = 0; return; }
    if (den > 1e-12) u = Math.max(0, Math.min(1, (b * f - c * e) / den));
    else u = 0.5;   // 平行な時は、真ん中から測る
    v = (b * u + f) / e;
    if (v < 0) { v = 0; u = Math.max(0, Math.min(1, -c / a)); }
    else if (v > 1) { v = 1; u = Math.max(0, Math.min(1, (b - c) / a)); }
    out[0] = u; out[1] = v;
  }

  // dt 秒だけ進める。
  function step(s, dt) {
    var i, j, n, m, dx, dy, dz, d, k, wn, wm;
    var N = s.nodes.length;
    var old = new Array(N);
    var index = {};
    for (i = 0; i < N; i++) index[s.nodes[i].id] = i;

    // つながっている組(棒と、引き寄せ中)は押し合わない。
    var linked = {};
    for (i = 0; i < s.rods.length; i++) {
      linked[s.rods[i].a + ':' + s.rods[i].b] = 1; linked[s.rods[i].b + ':' + s.rods[i].a] = 1;
    }
    for (i = 0; i < s.welds.length; i++) {
      linked[s.welds[i].a + ':' + s.welds[i].b] = 1; linked[s.welds[i].b + ':' + s.welds[i].a] = 1;
    }

    // 近すぎる頂点同士の押し合い(たたまれた形を、ふくらませる)。
    for (i = 0; i < N; i++) {
      n = s.nodes[i];
      for (j = i + 1; j < N; j++) {
        m = s.nodes[j];
        if (linked[n.id + ':' + m.id]) continue;
        dx = m.x - n.x; dy = m.y - n.y; dz = m.z - n.z;
        d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d >= CFG.repelRange) continue;
        if (d < 1e-6) { dx = 1e-3 * (i - j); dy = 1e-3; dz = 0; d = Math.sqrt(dx * dx + dy * dy); }
        k = CFG.repelForce * (CFG.repelRange - d) / d * dt;
        n.vx -= dx * k; n.vy -= dy * k; n.vz -= dz * k;
        m.vx += dx * k; m.vy += dy * k; m.vz += dz * k;
      }
    }

    // 近すぎる棒同士の押し合い(たたまれる時に、辺が重なったり、すり抜けたりしにくくする)。
    // 端を共有する棒・引き寄せ中の頂点を持つ組・張ったばかりの棒は除く(つなぐ動きを邪魔しないため)。
    var R = s.rods.length, cp = [0, 0];
    for (i = 0; i < R; i++) {
      var r1 = s.rods[i];
      if (r1.trial !== undefined) continue;
      for (j = i + 1; j < R; j++) {
        var r2 = s.rods[j];
        if (r2.trial !== undefined) continue;
        if (r1.a === r2.a || r1.a === r2.b || r1.b === r2.a || r1.b === r2.b) continue;
        if (s.welds.length && (linkedWeld(s, r1.a, r2.a) || linkedWeld(s, r1.a, r2.b) || linkedWeld(s, r1.b, r2.a) || linkedWeld(s, r1.b, r2.b))) continue;
        var p1 = s.nodes[index[r1.a]], q1 = s.nodes[index[r1.b]], p2 = s.nodes[index[r2.a]], q2 = s.nodes[index[r2.b]];
        closest(p1, q1, p2, q2, cp);
        var u = cp[0], v = cp[1];
        dx = (p2.x + (q2.x - p2.x) * v) - (p1.x + (q1.x - p1.x) * u);
        dy = (p2.y + (q2.y - p2.y) * v) - (p1.y + (q1.y - p1.y) * u);
        dz = (p2.z + (q2.z - p2.z) * v) - (p1.z + (q1.z - p1.z) * u);
        d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d >= CFG.rodRepelRange) continue;
        if (d < 1e-6) {
          // ちょうど交わっている時は、2本のどちらにも直角な向きへ押す。
          var ax = q1.x - p1.x, ay = q1.y - p1.y, az = q1.z - p1.z, bx = q2.x - p2.x, by = q2.y - p2.y, bz = q2.z - p2.z;
          dx = ay * bz - az * by; dy = az * bx - ax * bz; dz = ax * by - ay * bx;
          d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (d < 1e-9) { dx = 0; dy = 1; dz = 0; d = 1; }
          dx *= 1e-3 / d; dy *= 1e-3 / d; dz *= 1e-3 / d; d = 1e-3;
        }
        k = CFG.rodRepelForce * (CFG.rodRepelRange - d) / d * dt;
        // いちばん近い点に近い端ほど、強く押す。
        p1.vx -= dx * k * (1 - u); p1.vy -= dy * k * (1 - u); p1.vz -= dz * k * (1 - u);
        q1.vx -= dx * k * u; q1.vy -= dy * k * u; q1.vz -= dz * k * u;
        p2.vx += dx * k * (1 - v); p2.vy += dy * k * (1 - v); p2.vz += dz * k * (1 - v);
        q2.vx += dx * k * v; q2.vy += dy * k * v; q2.vz += dz * k * v;
      }
    }

    // 速さを弱め、上限で切って、仮に動かす。
    for (i = 0; i < N; i++) {
      n = s.nodes[i];
      n.vx *= CFG.damping; n.vy *= CFG.damping; n.vz *= CFG.damping;
      if (n.pin) { n.vx = 0; n.vy = 0; n.vz = 0; }   // ピン止めの頂点は、押されても動かない
      var sp = Math.sqrt(n.vx * n.vx + n.vy * n.vy + n.vz * n.vz);
      if (sp > CFG.maxSpeed) { k = CFG.maxSpeed / sp; n.vx *= k; n.vy *= k; n.vz *= k; }
      old[i] = [n.x, n.y, n.z];
      n.x += n.vx * dt; n.y += n.vy * dt; n.z += n.vz * dt;
    }

    // つままれている頂点(無ければ null)。
    var held = s.grab && index[s.grab.id] !== undefined ? s.nodes[index[s.grab.id]] : null;

    // 棒を長さ1に戻す。引き寄せ中の組は、少しずつ詰める。
    for (var it = 0; it < CFG.iter; it++) {
      // つままれている頂点を、行き先へ寄せる。その後で棒を直すので、棒の長さが勝ち、届かない所へは行かない。
      if (held) {
        held.x += (s.grab.x - held.x) * CFG.grabPull; held.y += (s.grab.y - held.y) * CFG.grabPull; held.z += (s.grab.z - held.z) * CFG.grabPull;
      }
      for (i = 0; i < s.welds.length; i++) {
        n = s.nodes[index[s.welds[i].a]]; m = s.nodes[index[s.welds[i].b]];
        dx = m.x - n.x; dy = m.y - n.y; dz = m.z - n.z;
        // ピン止めの頂点は動かさず、相手だけを動かす(重みが 0)。
        wn = (n.pin && n !== held) ? 0 : 1; wm = (m.pin && m !== held) ? 0 : 1;
        if (wn + wm === 0) continue;
        k = CFG.weldPull / CFG.iter;
        n.x += dx * k * wn / (wn + wm); n.y += dy * k * wn / (wn + wm); n.z += dz * k * wn / (wn + wm);
        m.x -= dx * k * wm / (wn + wm); m.y -= dy * k * wm / (wn + wm); m.z -= dz * k * wm / (wn + wm);
      }
      for (i = 0; i < s.rods.length; i++) {
        n = s.nodes[index[s.rods[i].a]]; m = s.nodes[index[s.rods[i].b]];
        dx = m.x - n.x; dy = m.y - n.y; dz = m.z - n.z;
        d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < 1e-9) { dx = 1; dy = 0; dz = 0; d = 1; }
        wn = (n.pin && n !== held) ? 0 : 1; wm = (m.pin && m !== held) ? 0 : 1;
        if (wn + wm === 0) continue;
        k = (d - CFG.rodLen) / d;
        if (s.rods[i].trial !== undefined) k *= CFG.trialPull;   // 張ったばかりの棒は、ゆっくり詰める
        n.x += dx * k * wn / (wn + wm); n.y += dy * k * wn / (wn + wm); n.z += dz * k * wn / (wn + wm);
        m.x -= dx * k * wm / (wn + wm); m.y -= dy * k * wm / (wn + wm); m.z -= dz * k * wm / (wn + wm);
      }
    }

    // 動いた分から、速さを作り直す。
    for (i = 0; i < N; i++) {
      n = s.nodes[i];
      n.vx = (n.x - old[i][0]) / dt; n.vy = (n.y - old[i][1]) / dt; n.vz = (n.z - old[i][2]) / dt;
    }

    // 張ったばかりの棒の結末: 長さ1になったらふつうの棒に、時間切れなら外す。
    for (i = 0; i < s.rods.length; i++) {
      var r = s.rods[i];
      if (r.trial === undefined) continue;
      n = s.nodes[index[r.a]]; m = s.nodes[index[r.b]];
      dx = m.x - n.x; dy = m.y - n.y; dz = m.z - n.z;
      d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      r.trial += dt;
      if (Math.abs(d - CFG.rodLen) < CFG.trialDone) { delete r.trial; }
      else if (r.trial > CFG.weldGiveUp) {
        s.rods.splice(i, 1); i--;
        s.events.push({ type: 'gaveup', a: r.a, b: r.b, gap: Math.abs(d - CFG.rodLen) });
      }
    }

    // 引き寄せの結末: 重なったらまとめる、時間切れならあきらめる。
    var w, done = null;
    for (i = 0; i < s.welds.length; i++) {
      w = s.welds[i]; w.t += dt;
      n = node(s, w.a); m = node(s, w.b);
      dx = m.x - n.x; dy = m.y - n.y; dz = m.z - n.z;
      d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d < CFG.weldDone) { done = w; break; }
      if (w.t > CFG.weldGiveUp) {
        s.welds.splice(i, 1);
        s.events.push({ type: 'gaveup', a: w.a, b: w.b, gap: d });
        i--;
      }
    }
    if (done) {
      s.welds = s.welds.filter(function (x) { return x !== done; });
      // 引き寄せている間に形が変わり、まとめると同じ辺が2本になる時は、まとめない。
      // もう辺があればやめ、共通の隣ができていれば、間へ辺を張る方に切り替える。
      if (hasRod(s, done.a, done.b)) s.events.push({ type: 'double', a: done.a, b: done.b });
      else if (wouldDouble(s, done.a, done.b)) { link(s, done.a, done.b); s.events.push({ type: 'linked', a: done.a, b: done.b }); }
      else merge(s, done.a, done.b);   // 1歩に1組だけ(番号がずれるので)
    }
  }

  // 棒の長さの、1からの一番大きなずれ。
  function maxRodError(s) {
    var e = 0;
    for (var i = 0; i < s.rods.length; i++) {
      var n = node(s, s.rods[i].a), m = node(s, s.rods[i].b);
      var d = Math.sqrt((m.x - n.x) * (m.x - n.x) + (m.y - n.y) * (m.y - n.y) + (m.z - n.z) * (m.z - n.z));
      e = Math.max(e, Math.abs(d - CFG.rodLen));
    }
    return e;
  }

  // 元に戻す用の写し。
  function snapshot(s) {
    return JSON.stringify({ nodes: s.nodes, rods: s.rods, welds: s.welds, nextId: s.nextId });
  }
  function restore(s, text) {
    var o = JSON.parse(text);
    s.nodes = o.nodes; s.rods = o.rods; s.welds = o.welds; s.nextId = o.nextId; s.events = [];
  }

  // 始めの1本。
  function seed(s) {
    var a = addNode(s, -0.5, 0, 0), b = addNode(s, 0.5, 0, 0);
    addRod(s, a, b);
  }

  var api = {
    CFG: CFG, create: create, node: node, addNode: addNode, addRod: addRod, hasRod: hasRod,
    sprout: sprout, weld: weld, link: link, removeRod: removeRod, flip: flip, togglePin: togglePin, dof: dof, step: step, maxRodError: maxRodError,
    snapshot: snapshot, restore: restore, seed: seed
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PolySim = api;
})(typeof window !== 'undefined' ? window : this);
