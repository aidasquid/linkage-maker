// 作成者: aidasquid (via Claude Code) / 作成日: 2026-11-30
// 説明: リンケージメーカーの PWA の確かめ。試しのサーバー(127.0.0.1:18473、この確かめの間だけ)でページを配り、
//       ヘッドレスの Chrome で、控えの係(sw.js)が登録される・一覧のファイルが全部控えに入る・控えの名前が1つだけ・
//       サーバーを止めても開き直せる(オフライン)・manifest が読める、を見る。
//       使い方: node check-pwa.mjs <Chrome のプロファイルのフォルダー>
//       (check-view.mjs とは別の、空のフォルダーを渡す。控えが残るため。
//        Chrome には --password-store=basic を付ける。無いと、鍵束が開いていない機械で、http の読み込みが始まらない)
"use strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const prof = process.argv[2];
if (!prof) { console.log("使い方: node check-pwa.mjs <Chrome のプロファイルのフォルダー>"); process.exit(2); }
let bad = 0;
const ok = (n, c, x = "") => { console.log(`${c ? "ok  " : "FAIL"} ${n}${c ? "" : ` ${x}`}`); if (!c) bad++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 試しのサーバー: このフォルダーの、決まった名前のファイルだけを配る(一覧に無い名前は 404)。
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml", ".png": "image/png" };
const SERVE = ["index.html", "sim.js", "view.js", "sw.js", "manifest.webmanifest", "vendor/three.iife.min.js",
  "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png"];
const server = http.createServer((req, res) => {
  let name = decodeURIComponent(new URL(req.url, "http://127.0.0.1:18473").pathname).replace(/^\/app\//, "");
  if (process.env.CHECK_PWA_LOG) console.log("  配る:", req.url);
  if (name === "") name = "index.html";
  if (!SERVE.includes(name)) { res.writeHead(404); res.end("not found"); return; }
  res.writeHead(200, { "content-type": TYPES[path.extname(name)], "cache-control": "no-store" });
  res.end(fs.readFileSync(path.join(here, name)));
});
await new Promise((r) => server.listen(18473, "127.0.0.1", r));
const PAGE = "http://127.0.0.1:18473/app/";   // GitHub Pages と同じく、下の階層に置いた形で試す

try { fs.rmSync(path.join(prof, "DevToolsActivePort")); } catch { /* 無ければよい */ }
const chrome = spawn("google-chrome", ["--headless=new", `--user-data-dir=${prof}`, "--no-first-run", "--disable-background-networking", "--password-store=basic",
  "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--remote-debugging-port=0", "--window-size=1200,800", "about:blank"], { stdio: "ignore" });
let serverUp = true;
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
  const cdp = (method, params = {}) => new Promise((r, rej) => { const id = ++n; wait.set(id, r); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => rej(new Error(`CDP が返らない: ${method}`)), 15000); });
  const ev = async (expr) => (await cdp("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result?.value;

  await cdp("Page.enable"); await cdp("Runtime.enable");
  await cdp("Page.navigate", { url: PAGE });
  await sleep(1500);
  ok("ページが開く(頂点2・辺1)", (await ev(`polyDebug.sim.nodes.length + "," + polyDebug.sim.rods.length`)) === "2,1");
  ok("控えの係が動き出す", (await ev(`navigator.serviceWorker.ready.then((r) => !!r.active)`)) === true);
  await sleep(1000);
  const names = await ev(`caches.keys().then((k) => k.join(","))`);
  ok("控えの名前は1つだけ", names === "linkage-maker-v1", names);
  const cached = await ev(`caches.open("linkage-maker-v1").then((c) => c.keys()).then((k) => k.map((r) => new URL(r.url).pathname.replace("/app/", "")).sort().join(","))`);
  const want = ["", ...SERVE.filter((f) => f !== "sw.js")].sort().join(",");
  ok("一覧のファイルが全部、控えに入る", cached === want, cached);
  const mf = await ev(`fetch("manifest.webmanifest").then((r) => r.json()).then((m) => m.name + "|" + m.start_url + "|" + m.icons.length)`);
  ok("manifest が読める", mf === "リンケージメーカー|./|4", mf);

  // サーバーを止めて、開き直す(オフライン)
  await new Promise((r) => { server.close(r); server.closeAllConnections(); });
  serverUp = false;
  await cdp("Page.reload");
  await sleep(2000);
  ok("サーバーを止めても、控えから開ける", (await ev(`typeof polyDebug === "object" && polyDebug.sim.nodes.length + "," + polyDebug.sim.rods.length`)) === "2,1");
  ok("止めた後も、控えの名前は1つだけ", (await ev(`caches.keys().then((k) => k.join(","))`)) === "linkage-maker-v1");
  ok("ページに例外が無い", thrown.length === 0, thrown.join(" / "));
  ws.close();
} catch (e) { ok("確かめの途中で止まった", false, e.message); } finally { chrome.kill(); if (serverUp) server.close(); }
console.log(bad ? `落ちた ${bad} 件` : "全部通った");
process.exit(bad ? 1 : 0);
