// 作成者: aidasquid (via Claude Code) / 作成日: 2026-11-30
// 説明: リンケージメーカーの控えの係(サービスワーカー)。このページのファイルを Cache Storage に控え、
//       オフラインでも開けるようにする。外へは何も送らない。扱うのは、同じ場所(同じオリジン)の GET だけ。
//       - 入れた時: 下の一覧を全部控える。
//       - 開く時: 控えがあればそれを返し、裏で新しい物を取りに行って控えを入れ替える(次に開いた時に新しくなる)。
//                 控えが無ければネットワークから取る。
//       - 版が変わった時: この係が作った古い版の控え(名前が PREFIX で始まり、今の名前と違う物)だけを消す。
//       保存した形(localStorage)には触らない。
'use strict';

var PREFIX = 'linkage-maker-';
var CACHE = PREFIX + 'v1';   // 控える一覧を変えたら、番号を上げる
var FILES = [
  './',
  'index.html',
  'sim.js',
  'view.js',
  'vendor/three.iife.min.js',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (names) {
    return Promise.all(names.map(function (n) {
      // 消すのは、この係の古い版の控えだけ。ほかの名前の控えには触らない。
      return n.indexOf(PREFIX) === 0 && n !== CACHE ? caches.delete(n) : null;
    }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;   // よその場所・書く要求は、素通し
  e.respondWith(caches.open(CACHE).then(function (c) {
    return c.match(req, { ignoreSearch: true }).then(function (hit) {
      var fresh = fetch(req).then(function (res) {
        if (res && res.ok && res.type === 'basic') c.put(req, res.clone());
        return res;
      });
      if (hit) { fresh.catch(function () { /* オフラインなら、控えのまま */ }); return hit; }
      return fresh;
    });
  }));
});
