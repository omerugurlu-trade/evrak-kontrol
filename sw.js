// İnternetsiz açılma: sayfa önce ağdan, ağ yoksa bellekten açılır. Yüklenen belgelere dokunmaz.
const AD = "evrak-d2ea429614", DOSYA = ["./", "baglanti.js", "ekbelge.js", "ithalat.js", "kurallar.js", "manifest.webmanifest", "okuyucu.js", "pdf/LICENSE.txt", "pdf/pdf.js", "pdf/pdf.worker.js", "simge/simge-180.png", "simge/simge-192.png", "simge/simge-512.png", "simge/simge-maske-512.png", "yazi/LICENSE.txt", "yazi/manrope-extra-wght-normal.woff2", "yazi/manrope-latin-ext-wght-normal.woff2", "yazi/manrope-latin-wght-normal.woff2"];
addEventListener("install", e => e.waitUntil(caches.open(AD).then(c => c.addAll(DOSYA.map(f => new Request(f, { cache: "reload" })))).then(() => skipWaiting())));
addEventListener("activate", e => e.waitUntil(caches.keys().then(l => Promise.all(l.filter(k => k.startsWith("evrak-") && k !== AD).map(k => caches.delete(k)))).then(() => clients.claim())));
addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => r.ok ? r : caches.match(e.request, { ignoreSearch: true }).then(b => b || r)).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || (e.request.mode === "navigate" ? caches.match("./") : Response.error()))));
});
