/* 客服工作台 静态资源缓存 Service Worker
 * 目的：GitHub Pages 托管在境外，国内直连慢/易超时。核心目标是「打开秒开、切页秒开」。
 *
 * 2026-10-31 性能改造（v3）：
 *   - 【关键】页面 HTML 也纳入缓存：network-with-timeout（1.8s）→ 超时立刻回退本地缓存。
 *     网络快时永远是最新版；网络慢时秒出上次版本，不再干等近 1MB 的 index.html。
 *   - 同源 JS/CSS/JSON：stale-while-revalidate（先返回缓存，后台更新）。app.js 等带 ?v= 版本号，
 *     发布新版本 URL 就变，天然不会读到旧代码。
 *   - vendor 库：cache-first；但不再预缓存 xlsx（861KB，导出时才用，改成用时再拉）。
 *   - images/：stale-while-revalidate（缓存名固定，升级不清空）。
 */
const VERSION = 'kefu-sw-v11';
const LIB_CACHE = VERSION + '-lib';
/* ⚠️ 2026-11-18 切换后端后新增：页面缓存名带上 BUILD。
   原来缓存名只有 VERSION，一旦网络慢（>1.8s 超时）就会回退到「指向旧 Supabase 的旧 HTML」，
   表现就是花色素材 / 极氧花色速查 / 质检统计「读取失败」——而且请求根本没到新后端。
   现在只要换 BUILD，旧 HTML 缓存全部作废，永远不会再被回退出来。 */
const BUILD = '20261223i';
const PAGE_CACHE = VERSION + '-page-' + BUILD;
const IMG_CACHE = 'kefu-sw-img-v1';   // 固定名：升级 SW 不清空已缓存花色图
const META_CACHE = 'kefu-sw-meta';    // 记录上一次的 BUILD，用来判断「这是升级」还是「第一次安装」
const IMG_MAX_ENTRIES = 800;
const HTML_TIMEOUT = 1800;             // HTML 等网络的上限，超时就用缓存

/* 2026-12-07 质检页「网页似乎有问题」根因：客服网络到 Cloudflare 抖动，且该子页
   首次打开无精确缓存（?v= 精确匹配），SW 只能给 503 纯文本 → 浏览器显示 Chrome 错误页。
   增强：无精确缓存时 ① 网络上限 8s（原来无限等）② 失败回退任意 ?v= 的旧缓存 ③ 再没有
   就返回「自动重试页」（3 秒自动刷新），不再让客服看到冷冰冰的错误页。 */
const RETRY_HTML = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
  + '<meta name="viewport" content="width=device-width,initial-scale=1">'
  + '<title>网络波动 · 自动重试中</title><style>'
  + 'body{font-family:system-ui,"Segoe UI","Microsoft YaHei",sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#f6f7f9;color:#333}'
  + '.box{text-align:center}.ico{font-size:52px}h2{font-size:18px;margin:12px 0 6px}p{font-size:13px;color:#888;margin:4px 0 18px}'
  + 'button{background:#10B981;color:#fff;border:none;border-radius:8px;padding:10px 26px;font-size:14px;cursor:pointer}'
  + '</style></head><body><div class="box"><div class="ico">📶</div>'
  + '<h2>网络波动，页面没加载出来</h2>'
  + '<p>通常是网络瞬时不稳定，<b id="cd">3</b> 秒后自动重试</p>'
  + '<button onclick="location.reload()">立即重试</button></div>'
  + '<scr' + 'ipt>var n=3;var t=setInterval(function(){n--;document.getElementById("cd").textContent=n;'
  + 'if(n<=0){clearInterval(t);location.reload();}},1000);</scr' + 'ipt></body></html>';

// 安装时只预热「小体积 + 必需」的库；xlsx(861KB) 改为用到时再下载
const LIB_ASSETS = [
  './vendor/supabase.min.js?v=2',
  './vendor/qrcode.min.js'
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(LIB_CACHE);
    await Promise.all(LIB_ASSETS.map(async (u) => {
      try {
        const r = await fetch(u, { cache: 'reload' });
        if (r && r.ok) await c.put(u, r.clone());
      } catch (err) { /* 首次网络差，后续 fetch 时再补 */ }
    }));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // 先看上一版 BUILD：有记录才算「升级」，第一次安装不打扰用户
    let prevBuild = '';
    try {
      const mk = await caches.open(META_CACHE);
      const r = await mk.match('/__build__');
      if (r) prevBuild = (await r.text()) || '';
    } catch (err) {}

    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== LIB_CACHE && k !== PAGE_CACHE && k !== IMG_CACHE && k !== META_CACHE).map(k => caches.delete(k)));
    await self.clients.claim();

    try {
      const mk = await caches.open(META_CACHE);
      await mk.put('/__build__', new Response(BUILD));
    } catch (err) {}

    /* ★2026-12-13：新版激活后通知所有已打开的页面（含未受控的），
       页面收到后自己刷新一次 → 茹姐不用挨个教人按 Ctrl+F5。 */
    if (prevBuild && prevBuild !== BUILD) {
      try {
        const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        list.forEach(c => { try { c.postMessage({ type: 'WB_UPDATED', build: BUILD }); } catch (err) {} });
      } catch (err) {}
    }
  })());
});

function isLib(url) {
  return /\/vendor\/.*\.js(\?|$)/.test(url.pathname + url.search) || /\/vendor\//.test(url.pathname);
}
function isImage(url) {
  if (/\/images\//.test(url.pathname)) return true;
  return /\.(webp|jpe?g|png|gif|svg|avif|ico)$/i.test(url.pathname);
}
function isHtml(req, url) {
  return req.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname.endsWith('/');
}
function isSameOrigin(url) { return url.origin === self.location.origin; }

async function trimCache(cache, maxEntries) {
  try {
    const keys = await cache.keys();
    if (keys.length <= maxEntries) return;
    await Promise.all(keys.slice(0, keys.length - maxEntries).map(k => cache.delete(k)));
  } catch (err) {}
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (!isSameOrigin(url)) return;              // 跨域（supabase/CDN）交给浏览器

  // ── 页面 HTML：网络优先，1.8 秒没回来就用缓存（秒开）
  if (isHtml(req, url)) {
    e.respondWith((async () => {
      const c = await caches.open(PAGE_CACHE);
      const hit = await c.match(req, { ignoreSearch: false });
      const net = fetch(req).then(r => {
        if (r && r.ok) c.put(req, r.clone());
        return r;
      });
      if (!hit) {
        // 2026-12-07 增强：无精确缓存时不再无限等网络
        try {
          const r = await Promise.race([
            net,
            new Promise(res => setTimeout(() => res('__timeout__'), 8000)),
          ]);
          if (r !== '__timeout__') return r;
        } catch (err) { /* 网络失败，落到兜底 */ }
        const loose = await c.match(req, { ignoreSearch: true });   // 任意 ?v= 的旧缓存，总比错误页强
        if (loose) return loose;
        return new Response(RETRY_HTML, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      }
      const timeout = new Promise(res => setTimeout(() => res('__timeout__'), HTML_TIMEOUT));
      const winner = await Promise.race([net.catch(() => '__fail__'), timeout]);
      if (winner === '__timeout__' || winner === '__fail__') return hit;   // 慢/断网 → 立返缓存
      return winner;
    })());
    return;
  }

  // ── vendor 库：缓存优先（命中即返回，后台静默更新）
  if (isLib(url)) {
    e.respondWith((async () => {
      const c = await caches.open(LIB_CACHE);
      const hit = await c.match(req, { ignoreSearch: true });
      if (hit) {
        fetch(req).then(r => { if (r && r.ok) c.put(req, r.clone()); }).catch(() => {});
        return hit;
      }
      try {
        const r = await fetch(req);
        if (r && r.ok) c.put(req, r.clone());
        return r;
      } catch (err) {
        const fb = await c.match(req, { ignoreSearch: true });
        if (fb) return fb;
        return new Response('/* lib unavailable */', { status: 503, headers: { 'Content-Type': 'application/javascript' } });
      }
    })());
    return;
  }

  // ── 图片：stale-while-revalidate
  if (isImage(url)) {
    e.respondWith((async () => {
      const c = await caches.open(IMG_CACHE);
      const hit = await c.match(req);
      if (hit) {
        fetch(req).then(r => { if (r && r.ok) c.put(req, r.clone()); }).catch(() => {});
        return hit;
      }
      try {
        const r = await fetch(req);
        if (r && r.ok) { c.put(req, r.clone()); trimCache(c, IMG_MAX_ENTRIES); }
        return r;
      } catch (err) {
        return new Response('', { status: 504, statusText: 'image unavailable' });
      }
    })());
    return;
  }

  // ── 其它同源静态（js/css/json/img 等）：先给缓存（秒开），后台更新
  e.respondWith((async () => {
    const c = await caches.open(PAGE_CACHE);
    const hit = await c.match(req);
    const net = fetch(req).then(r => { if (r && r.ok) c.put(req, r.clone()); return r; });
    if (hit) { net.catch(() => {}); return hit; }
    try { return await net; } catch (err) { throw err; }
  })());
});
