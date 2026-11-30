// 作成者: aidasquid (via Claude Code) / 作成日: 2026-11-30
// 説明: linkage-maker の画面の確かめ。ヘッドレスの Chrome を開発者の窓口(CDP)で動かし、
//       左ドラッグで棒が出る・つながる・Shift で辺を張る・右ドラッグでつまむ・Ctrl+左クリックで反転・ホイールクリックで辺が消える・
//       Ctrl+Z / Ctrl+Y・保存のメニュー(Ctrl+G)・例外が無い、を見る。
//       使い方: node check-view.mjs <Chrome のプロファイルのフォルダー> [絵の出力先.png]
//       (プロファイルは使い回す。始めに、このページの保存の鍵だけを空にする)
"use strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const prof = process.argv[2];
const out = process.argv[3] || "";
if (!prof) { console.log("使い方: node check-view.mjs <Chrome のプロファイルのフォルダー> [絵.png]"); process.exit(2); }
const KEY = "linkage-maker.v1.repo";
let bad = 0;
const ok = (n, c, x = "") => { console.log(`${c ? "ok  " : "FAIL"} ${n}${c ? "" : ` ${x}`}`); if (!c) bad++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try { fs.rmSync(path.join(prof, "DevToolsActivePort")); } catch { /* 無ければよい */ }
const chrome = spawn("google-chrome", ["--headless=new", `--user-data-dir=${prof}`, "--no-first-run", "--disable-background-networking",
  "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--remote-debugging-port=0", "--window-size=1200,800", "about:blank"], { stdio: "ignore" });
try {
  let portFile = null;
  for (let i = 0; i < 100 && !portFile; i++) { await sleep(100); try { portFile = fs.readFileSync(path.join(prof, "DevToolsActivePort"), "utf8"); } catch { /* 待つ */ } }
  const dport = portFile.split("\n")[0];
  await sleep(300);
  const tabs = await (await fetch(`http://127.0.0.1:${dport}/json`)).json();
  const ws = new WebSocket(tabs.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r, rej) => { ws.onopen = r; ws.onerror = () => rej(new Error("WebSocket がつながらない")); });
  let n = 0; const wait = new Map(); const thrown = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && wait.has(d.id)) { wait.get(d.id)(d.result ?? d); wait.delete(d.id); }
    if (d.method === "Runtime.exceptionThrown") thrown.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
  };
  const cdp = (method, params = {}) => new Promise((r, rej) => { const id = ++n; wait.set(id, r); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => rej(new Error(`CDP が返らない: ${method}`)), 10000).unref(); });
  const ev = async (expr) => (await cdp("Runtime.evaluate", { expression: expr, returnByValue: true })).result?.value;
  const BTN = { left: 1, right: 2, middle: 4 }, CTRL = 2, SHIFT = 8;
  const mouse = (type, x, y, button, buttons, modifiers = 0) => cdp("Input.dispatchMouseEvent", { type, x, y, button, buttons, modifiers, clickCount: type === "mouseMoved" ? 0 : 1 });
  // (x0,y0) から (x1,y1) へ、ボタンを押したまま動かす。
  const dragTo = async (x0, y0, x1, y1, button, modifiers = 0) => {
    await mouse("mouseMoved", x0, y0, "none", 0, modifiers);
    await mouse("mousePressed", x0, y0, button, BTN[button], modifiers);
    for (let i = 1; i <= 5; i++) await mouse("mouseMoved", x0 + (x1 - x0) * i / 5, y0 + (y1 - y0) * i / 5, button, BTN[button], modifiers);
    await mouse("mouseReleased", x1, y1, button, 0, modifiers);
    await sleep(200);
  };
  const click = async (x, y, button) => { await mouse("mouseMoved", x, y, "none", 0); await mouse("mousePressed", x, y, button, BTN[button]); await mouse("mouseReleased", x, y, button, 0); await sleep(200); };
  const ctrl = async (key, code) => {
    await cdp("Input.dispatchKeyEvent", { type: "keyDown", key, code, modifiers: CTRL });
    await cdp("Input.dispatchKeyEvent", { type: "keyUp", key, code, modifiers: CTRL });
    await sleep(300);
  };
  const counts = () => ev(`polyDebug.sim.nodes.length + "," + polyDebug.sim.rods.length`);
  const at = (id) => ev(`polyDebug.screen(${id})`);
  const url = pathToFileURL(path.join(here, "index.html")).href;

  await cdp("Page.enable"); await cdp("Runtime.enable");
  await cdp("Page.navigate", { url });
  await sleep(1000);
  await ev(`localStorage.removeItem(${JSON.stringify(KEY)}); 1`);   // 前の確かめの保存を空にしてから、開き直す
  await cdp("Page.navigate", { url: url + "#" }); await cdp("Page.reload");
  await sleep(1500);
  ok("始めは頂点2・辺1", (await counts()) === "2,1", await counts());

  // 棒を出す
  let p = await at(1);
  await dragTo(p.x, p.y, p.x + 40, p.y - 160, "left");
  ok("頂点1から何も無い所へ左ドラッグで棒が出る(頂点3・辺2)", (await counts()) === "3,2", await counts());
  p = await at(2);
  await dragTo(p.x, p.y, p.x - 30, p.y - 160, "left");
  ok("頂点2から左ドラッグで棒が出る(頂点4・辺3)", (await counts()) === "4,3", await counts());
  ok("出した棒は長さ1", (await ev(`polyDebug.maxRodError()`)) < 0.01);
  await dragTo(80, 400, 80, 300, "right");
  ok("何も無い所の右ドラッグでは、何も起きない", (await counts()) === "4,3", await counts());

  // Ctrl+左クリックで反転(頂点3は隣が頂点1だけなので、頂点1の向こう側へ写る)
  const f0 = await at(3), c1 = await at(1);
  await mouse("mouseMoved", f0.x, f0.y, "none", 0, CTRL);
  await mouse("mousePressed", f0.x, f0.y, "left", BTN.left, CTRL);
  await mouse("mouseReleased", f0.x, f0.y, "left", 0, CTRL);
  await sleep(200);
  const f1 = await at(3);
  // 遠近と、見る点がゆっくり動く分で、画面の上では点対称から少しずれる(実測で約25ピクセル)。
  ok("Ctrl+左クリックで、頂点が隣の向こう側へ写る", Math.hypot(f1.x - (2 * c1.x - f0.x), f1.y - (2 * c1.y - f0.y)) < 50 &&(await counts()) === "4,3", JSON.stringify([f0, f1, c1]));
  ok("反転の後も棒は長さ1", (await ev(`polyDebug.maxRodError()`)) < 0.01);
  await ctrl("z", "KeyZ");
  const f2 = await at(3);
  ok("反転は Ctrl+Z で戻せる", Math.hypot(f2.x - f0.x, f2.y - f0.y) < 25);

  // 左ドラッグでまとめる
  let a = await at(3), b = await at(4);
  await dragTo(a.x, a.y, b.x, b.y, "left");
  await sleep(2500);
  ok("頂点から頂点へ左ドラッグで、1つにまとまる(三角形: 頂点3・辺3)", (await counts()) === "3,3", await counts());
  ok("まとめた後も棒は長さ1", (await ev(`polyDebug.maxRodError()`)) < 0.01);
  a = await at(1);
  await dragTo(a.x, a.y, 100, 100, "left");
  ok("相手のいない所で離すと、つながずに棒が出る(頂点4・辺4)", (await counts()) === "4,4", await counts());
  await ctrl("z", "KeyZ");
  ok("出した棒を Ctrl+Z で戻す(頂点3・辺3)", (await counts()) === "3,3", await counts());

  // 右ドラッグで頂点をつまんで動かす(棒は出ない・つながらない・長さは保つ)
  a = await at(2);
  await dragTo(a.x, a.y, a.x + 120, a.y + 90, "right");
  await sleep(600);
  b = await at(2);
  ok("右ドラッグで、頂点が動く", Math.hypot(b.x - a.x, b.y - a.y) > 30 && (await counts()) === "3,3", JSON.stringify([a, b, await counts()]));
  ok("つまんだ後も棒は長さ1", (await ev(`polyDebug.maxRodError()`)) < 0.01);
  await ctrl("z", "KeyZ");
  await sleep(300);

  // 頂点を動かさずに左クリックすると、ピン止め。三角形の自由度は 0 と出る。Ctrl+Z で外れる。
  a = await at(2);
  await click(a.x, a.y, "left");
  await sleep(400);
  const hudText = await ev(`document.getElementById('counts').textContent`);
  ok("左クリックで、頂点がピン止めになる", (await ev(`polyDebug.pinned(2)`)) === true && (await counts()) === "3,3", hudText);
  ok("自由度とピンの数が画面に出る(三角形は 0)", /自由度 0/.test(hudText) && /ピン 1/.test(hudText) && (await ev(`polyDebug.dof()`)) === 0, hudText);
  // 画面の位置は、カメラが形の中心を追うので動く。空間の位置で比べる。
  const where = `(function(){var n=polyDebug.sim.nodes.filter(function(k){return k.id===2})[0];return [n.x,n.y,n.z]})()`;
  const w0 = await ev(where), c0 = await at(1);
  await dragTo(c0.x, c0.y, c0.x + 100, c0.y - 80, "right");
  await sleep(500);
  const w1 = await ev(where), c1b = await at(1);
  ok("ピン止めの頂点は、ほかをつまんで引いても動かない", Math.hypot(w1[0] - w0[0], w1[1] - w0[1], w1[2] - w0[2]) < 1e-6 && Math.hypot(c1b.x - c0.x, c1b.y - c0.y) > 20 && (await ev(`polyDebug.maxRodError()`)) < 0.01, JSON.stringify([w0, w1, c0, c1b]));
  await ctrl("z", "KeyZ");
  await ctrl("z", "KeyZ");
  await sleep(300);
  ok("Ctrl+Z で、ピン止めが外れる", (await ev(`polyDebug.pinned(2)`)) === false);

  // まとめると辺が重なる組(共通の隣を持つ2頂点。ここでは、どちらも頂点1の隣)は、間に辺が足されて光る
  a = await at(1);
  await dragTo(a.x, a.y, a.x + 150, a.y + 120, "left");
  ok("三角形の頂点1から棒を出す(頂点4・辺4)", (await counts()) === "4,4", await counts());
  const tipId = await ev(`polyDebug.sim.nodes[polyDebug.sim.nodes.length - 1].id`);
  const other = await ev(`polyDebug.sim.nodes.map((n) => n.id).find((id) => id !== 1 && id !== ${tipId})`);
  a = await at(tipId); b = await at(other);
  await dragTo(a.x, a.y, b.x, b.y, "left");
  ok("共通の隣(頂点1)を持つ2頂点をつなぐと、まとまらずに辺が足される(頂点4・辺5)", (await counts()) === "4,5", await counts());
  ok("足された辺が光っている", (await ev(`polyDebug.flashing()`)) === 1);
  await sleep(2500);
  ok("足された辺も長さ1に落ち着く", (await ev(`polyDebug.maxRodError()`)) < 0.01);
  await ctrl("z", "KeyZ"); await ctrl("z", "KeyZ");
  ok("2手戻して三角形に(頂点3・辺3)", (await counts()) === "3,3", await counts());

  // 戻す・やり直す
  await ctrl("z", "KeyZ");
  ok("Ctrl+Z で、まとめる前に戻る(頂点4・辺3)", (await counts()) === "4,3", await counts());
  await ctrl("y", "KeyY");
  ok("Ctrl+Y で、やり直す(頂点3・辺3)", (await counts()) === "3,3", await counts());
  await ctrl("z", "KeyZ");
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "r", code: "KeyR" });
  await cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "r", code: "KeyR" });
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "z", code: "KeyZ" });
  await cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "z", code: "KeyZ" });
  await sleep(200);
  ok("R と、Ctrl なしの Z では何も起きない", (await counts()) === "4,3", await counts());

  // Shift+左ドラッグで辺を張る
  a = await at(3); b = await at(4);
  await dragTo(a.x, a.y, b.x, b.y, "left", SHIFT);
  await sleep(2500);
  ok("Shift+左ドラッグで、辺が張られる(四角形: 頂点4・辺4)", (await counts()) === "4,4", await counts());
  ok("張った後も棒は長さ1", (await ev(`polyDebug.maxRodError()`)) < 0.01);
  a = await at(3); b = await at(4);
  await dragTo(a.x, a.y, b.x, b.y, "left", SHIFT);
  ok("同じ2頂点に、2本目の辺は張れない", (await counts()) === "4,4", await counts());

  // ホイールクリックで辺を消す
  a = await at(3); b = await at(4);
  await click((a.x + b.x) / 2, (a.y + b.y) / 2, "middle");
  ok("辺の上のホイールクリックで、辺が消える(頂点4・辺3)", (await counts()) === "4,3", await counts());
  await click(60, 300, "middle");
  ok("何も無い所のホイールクリックでは、何も消えない", (await counts()) === "4,3", await counts());

  // 回す
  const before = await at(1);
  await dragTo(1000, 150, 800, 270, "left");
  await sleep(300);
  const after = await at(1);
  ok("何も無い所の左ドラッグで回る", Math.hypot(after.x - before.x, after.y - before.y) > 10);
  ok("回しても形は変わらない", (await counts()) === "4,3");

  // 拡大した時も、見えている球の端でつかめる(当たりが球の見た目より小さいと、外れて「回す」になる)
  await cdp("Input.dispatchMouseEvent", { type: "mouseWheel", x: 600, y: 400, deltaX: 0, deltaY: -1000 });
  await sleep(1500);
  p = await at(1);
  const rad = await ev(`polyDebug.radius(1)`);
  ok("拡大すると、球は18ピクセルより大きく見える", rad > 20, String(rad));
  await dragTo(p.x + rad * 0.9, p.y, p.x + rad * 0.9 + 150, p.y + 20, "left");
  ok("球の端(半径の9割の所)からのドラッグで、棒が出る(「回す」に取られない。頂点5・辺4)", (await counts()) === "5,4", await counts());
  await ctrl("z", "KeyZ");
  await cdp("Input.dispatchMouseEvent", { type: "mouseWheel", x: 600, y: 400, deltaX: 0, deltaY: 1000 });
  await sleep(500);

  // 保存のメニュー
  ok("始めはメニューが隠れている", await ev(`document.getElementById("menu").hidden`));
  await ctrl("g", "KeyG");
  ok("Ctrl+G でメニューが出る", !(await ev(`document.getElementById("menu").hidden`)));
  await ev(`document.getElementById("save-name").value = "コの字"; document.getElementById("save-form").requestSubmit(); 1`);
  await sleep(200);
  ok("保存すると、一覧に1件出る", (await ev(`document.querySelectorAll("#saves .save").length`)) === 1);
  ok("localStorage に、形が入っている", (await ev(`JSON.parse(localStorage.getItem(${JSON.stringify(KEY)})).commits[0].name`)) === "コの字");
  p = await at(3);
  await dragTo(p.x, p.y, p.x - 150, p.y - 60, "left");
  ok("保存の後に棒を足す(頂点5・辺4)", (await counts()) === "5,4", await counts());
  await ev(`document.getElementById("save-form").requestSubmit(); 1`);
  await sleep(200);
  ok("2件目は、1件目の下にぶら下がる", (await ev(`(() => { const c = polyDebug.repo().commits; return c.length === 2 && c[1].parent === c[0].id && polyDebug.repo().head === c[1].id; })()`)));
  await ev(`document.querySelector("#saves .save .save-btns button").click(); 1`);
  await sleep(300);
  ok("「この形にする」で、1件目の形に戻る(頂点4・辺3)", (await counts()) === "4,3", await counts());
  await ctrl("z", "KeyZ");
  ok("形を戻したのも、Ctrl+Z で戻せる(頂点5・辺4)", (await counts()) === "5,4", await counts());

  // 開き直しても残る
  await cdp("Page.reload");
  await sleep(1500);
  await ctrl("g", "KeyG");
  ok("開き直しても、保存が2件残っている", (await ev(`document.querySelectorAll("#saves .save").length`)) === 2);
  if (out) { const r = await cdp("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(out, Buffer.from(r.data, "base64")); }

  // 保存を消す(1回目は確かめの表示、2回目で消える)
  await ev(`document.querySelectorAll("#saves .save .save-btns button")[1].click(); 1`);
  ok("「消す」の1回目では消えない", (await ev(`document.querySelectorAll("#saves .save").length`)) === 2);
  await ev(`document.querySelectorAll("#saves .save .save-btns button")[1].click(); 1`);
  ok("2回目で消える", (await ev(`document.querySelectorAll("#saves .save").length`)) === 1);
  ok("localStorage からも消え、鍵は1つだけ", (await ev(`JSON.parse(localStorage.getItem(${JSON.stringify(KEY)})).commits.length + "," + Object.keys(localStorage).filter((k) => k.startsWith("linkage-maker")).length`)) === "1,1");
  await ctrl("g", "KeyG");
  ok("Ctrl+G でメニューが隠れる", await ev(`document.getElementById("menu").hidden`));

  ok("ページに例外が無い", thrown.length === 0, thrown.join(" / "));
  ws.close();
} catch (e) { ok("確かめの途中で止まった", false, e.message); } finally { chrome.kill(); }
console.log(bad ? `落ちた ${bad} 件` : "全部通った");
process.exit(bad ? 1 : 0);
