// Service worker – pokladna funguje i bez internetu (EET se pak dopošle).
const CACHE = 'pokladna-v1.4.0';
const SOUBORY = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "icons/icon-192.png",
  "icons/maskable-192.png",
  "icons/maskable-512.png",
  "icons/apple-touch-icon.png",
  "icons/icon-512.png",
  "js/app.js",
  "js/db.js",
  "js/epson.js",
  "js/eet.js",
  "js/printer.js",
  "js/uctenka.js",
  "vendor/eet/builtin/index.js",
  "vendor/eet/builtin/struct-validator.js",
  "vendor/eet/builtin/validate.js",
  "vendor/eet/client.js",
  "vendor/eet/core/base64.js",
  "vendor/eet/core/brand.js",
  "vendor/eet/core/build-request.js",
  "vendor/eet/core/bytes.js",
  "vendor/eet/core/crypto-adapters.js",
  "vendor/eet/core/generate.js",
  "vendor/eet/core/http.js",
  "vendor/eet/core/namespaces.js",
  "vendor/eet/core/parse-response.js",
  "vendor/eet/core/patterns.js",
  "vendor/eet/core/sign.js",
  "vendor/eet/core/webcrypto.js",
  "vendor/eet/core/xml/c14n.js",
  "vendor/eet/core/xml/index.js",
  "vendor/eet/core/xml/model.js",
  "vendor/eet/core/xml/parse.js",
  "vendor/eet/error.js",
  "vendor/eet/index.js",
  "vendor/eet/pkcs12/der.js",
  "vendor/eet/pkcs12/des.js",
  "vendor/eet/pkcs12/errors.js",
  "vendor/eet/pkcs12/index.js",
  "vendor/eet/pkcs12/kdf.js",
  "vendor/eet/pkcs12/parse.js",
  "vendor/eet/pkcs12/rc2.js",
  "vendor/eet/result.js",
  "vendor/eet/transport/transport.js",
  "vendor/eet/type.js",
  "vendor/eet/types/client.js",
  "vendor/eet/types/errors.js",
  "vendor/eet/types/header.js",
  "vendor/eet/types/receipt.js",
  "vendor/eet/types/result.js",
  "vendor/eet/types/signer.js",
  "vendor/eet/types/verifier.js",
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SOUBORY)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // EET a vše ostatní jde přímo do sítě
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
