// iFácil Gestão — service worker (PWA) v3
// Guarda os arquivos do sistema no celular para abrir rápido e como app.
// Os dados continuam no Supabase — nada aqui é cacheado do banco.
//
// Correção v3 (2026-12-20): a versão anterior guardava app.js no cache
// e nunca buscava o arquivo novo — por isso a correção do Financeiro
// subia no GitHub mas não chegava no app instalado. Agora app.js,
// index.html, config.js e style.css são sempre buscados na rede primeiro
// (network-first) e só usam o cache se não houver internet. Logo, ícones
// e manifesto continuam em cache.
const CACHE = "ifacil-gestao-v3";
const ESTATICOS = [
  "/logo.jpg",
  "/icon-192.png",
  "/icon-512.png",
  "/manifest.webmanifest"
];
const REDE_PRIMEIRO = ["/", "/index.html", "/app.js", "/config.js", "/style.css"];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(ESTATICOS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  // Nunca passa pelo cache: login e dados do Supabase sempre vão à rede.
  if (url.hostname.includes("supabase.co") || url.pathname.includes("/auth/")) return;
  if (e.request.method !== "GET") return;

  const caminho = url.pathname === "/" ? "/" : url.pathname;
  const redePrimeiro = REDE_PRIMEIRO.some((p) => caminho === p || caminho.endsWith(p));

  if (redePrimeiro) {
    // Rede primeiro: busca o arquivo novo; se falhar (sem internet),
    // usa o que está guardado.
    e.respondWith(
      fetch(e.request).then((r) => {
        const copia = r.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copia));
        return r;
      }).catch(() => caches.match(e.request))
    );
    return;
  }

  // Arquivos estáticos (logo, ícones): pode usar o cache.
  e.respondWith(
    caches.match(e.request).then((resp) => resp || fetch(e.request).then((r) => {
      const copia = r.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copia));
      return r;
    }))
  );
});
