/* Ord for ord – service worker
   Gjer at sida og lyden verkar utan nett.

   VIKTIG: Når du byter ut lydfiler (same filnamn, ny lyd), må du auke LYD_VERSJON
   under, ellers får elevane som alt har lagra lyd på eininga den gamle lyden. */
const LYD_VERSJON = 6;
const SIDE_CACHE = "finnogles-side2";             /* index.html, oppgaver.js, historier.js, sporreord.js, liste.js, ikon */
const LYD_CACHE = "finnogles-lyd-v" + LYD_VERSJON;

const GRUNNFILER = ["./", "index.html", "oppgaver.js", "historier.js", "sporreord.js", "verb.js", "lyd/liste.js", "bokstavlyd/liste.js", "manifest.json",
  "ikon-180.png", "ikon-192.png", "ikon-512.png"];

self.addEventListener("install", e => {
  e.waitUntil(
    caches.open(SIDE_CACHE)
      .then(c => Promise.all(GRUNNFILER.map(f =>
        fetch(f, {cache: "no-cache"}).then(r => { if (r.ok) return c.put(f, r); }).catch(() => {})
      )))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(namn => Promise.all(namn
        .filter(n => (n.startsWith("finnogles-lyd-v") && n !== LYD_CACHE) || n === "finnogles-side" || n === "finnogles-bilder")
        .map(n => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

/* Svar med eit utsnitt (Range) frå ei lagra lydfil – Safari ber om dette */
async function rangeSvar(req, cached) {
  const buf = await cached.arrayBuffer();
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get("range") || "");
  let start = m && m[1] ? parseInt(m[1], 10) : 0;
  let slutt = m && m[2] ? parseInt(m[2], 10) : buf.byteLength - 1;
  if (isNaN(start) || start >= buf.byteLength) start = 0;
  if (isNaN(slutt) || slutt >= buf.byteLength) slutt = buf.byteLength - 1;
  return new Response(buf.slice(start, slutt + 1), {
    status: 206,
    headers: {
      "Content-Type": "audio/mpeg",
      "Content-Range": "bytes " + start + "-" + slutt + "/" + buf.byteLength,
      "Content-Length": String(slutt - start + 1),
      "Accept-Ranges": "bytes"
    }
  });
}

async function lydSvar(req) {
  const cache = await caches.open(LYD_CACHE);
  const url = req.url.split("?")[0];
  const cached = await cache.match(url);
  if (cached) {
    return req.headers.has("range") ? rangeSvar(req, cached) : cached;
  }
  /* Ikkje lagra: hent frå nettet. Berre heile svar (ikkje utsnitt) blir lagra. */
  if (req.headers.has("range")) {
    /* Prøv å hente heile fila og lagre ho, så neste gong går utan nett */
    try {
      const heil = await fetch(url);
      if (heil.ok) {
        cache.put(url, heil.clone());
        return rangeSvar(req, heil);
      }
    } catch (err) {}
    return fetch(req);
  }
  const r = await fetch(req);
  if (r.ok && r.status === 200) cache.put(url, r.clone());
  return r;
}

/* Side og skript: vis lagra kopi med ein gong (rask oppstart), og hent ny versjon i bakgrunnen.
   Første opning etter ei oppdatering viser difor den gamle versjonen; neste opning har den nye.
   Utan lagra kopi (første besøk) blir nettet brukt. */
async function sideSvar(req, e) {
  const cache = await caches.open(SIDE_CACHE);
  const u = new URL(req.url);
  const erStart = /\/(index\.html)?$/.test(u.pathname);
  /* Kvar side får si eiga nøkkel. Berre startsida og mappeadressa deler "index.html". */
  const nokkel = req.mode === "navigate" ? (erStart ? "index.html" : u.pathname) : req;
  const lagra = await cache.match(nokkel, {ignoreSearch: true});
  const hentNy = fetch(req, {cache: "no-cache"}).then(nett => {
    if (nett.ok) cache.put(nokkel, nett.clone());
    return nett;
  });
  if (lagra) {
    e.waitUntil(hentNy.catch(() => {}));
    return lagra;
  }
  return hentNy;
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const sti = url.pathname;
  if (/\/bilder\/[^/]+\.webp$/i.test(sti)) {
    e.respondWith(caches.open("finnogles-bilder2").then(async c => {
      const t = await c.match(sti);
      if (t) return t;
      const r = await fetch(req);
      if (r.ok && r.status === 200) c.put(sti, r.clone());
      return r;
    }));
    return;
  }
  if (/\/lyd\/[0-9a-f@]+\.mp3$/i.test(sti) || /\/(lyd|bokstavlyd)\/[^/]+\.mp3$/i.test(sti)) {
    e.respondWith(lydSvar(req));
  } else if (req.mode === "navigate" || /\.(js|json|png|html)$/i.test(sti) || sti.endsWith("/")) {
    e.respondWith(sideSvar(req, e));
  }
});

/* Skrift (Atkinson Hyperlegible): lagre etter første gang med nett */
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (u.hostname !== "fonts.googleapis.com" && u.hostname !== "fonts.gstatic.com") return;
  e.respondWith(caches.open("finnogles-skrift").then(async c => {
    const t = await c.match(e.request);
    if (t) return t;
    try { const r = await fetch(e.request); if (r.ok || r.type === "opaque") c.put(e.request, r.clone()); return r; }
    catch (err) { return new Response("", {status: 504}); }
  }));
});
