// iFácil Gestão — service worker (PWA)
// Guarda os arquivos do sistema no celular para abrir rápido e como app.
// Os dados continuam no Supabase — nada aqui é cacheado do banco.
const CACHE = "ifacil-gestao-v2";
const ARQUIVOS = [
  "/",
  "/index.html",
  "/style.css",
  "/app.js",
  "/config.js",
  "/logo.jpg",
  "/icon-192.png",
  "/icon-512.png",
  "/manifest.webmanifest"
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((nomes) => Promise.all(nomes.filter((n) => n !== CACHE).map((n) => caches.delete(n)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  // Nunca passa pelo cache: login e dados do Supabase sempre vão à rede.
  if (url.hostname.includes("supabase.co") || url.pathname.includes("/auth/")) return;
  if (e.request.method !== "GET") return;
  e.respondWith(
    caches.match(e.request).then((resp) => resp || fetch(e.request).then((r) => {
      const copia = r.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copia));
      return r;
    }))
  );
});
