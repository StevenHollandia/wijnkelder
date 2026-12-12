/* Bart's Cellar — back-updienst op Cloudflare
 *
 * De telefoon is de hoofdopslag. Deze Worker bewaart alleen een kopie, zodat de kelder
 * op een nieuwe telefoon terug te halen is met de keldercode (bv. ABCD-EFGH-JKLM).
 *
 * Opslag (KV-binding KELDER), per keldercode:
 *   k:<code>:kelder            laatste stand (JSON, foto's als verwijzing "foto:<hash>")
 *   k:<code>:dag:<JJJJ-MM-DD>  stand aan het eind van die dag, 92 dagen bewaard
 *   k:<code>:maand:<JJJJ-MM>   stand aan het eind van die maand, blijft staan
 *   k:<code>:voorleeg:<tijd>   stand vlak voor "Alles verwijderen", 92 dagen bewaard
 *   k:<code>:foto:<sha256>     etiketfoto (data-URL), één keer per foto
 *
 * API (alles onder /api/):
 *   GET  /api/status
 *   GET  /api/k/<code>/kelder[?versie=dag:JJJJ-MM-DD|maand:JJJJ-MM|voorleeg:<tijd>]
 *   PUT  /api/k/<code>/kelder        body: {versie, datum, wijnen[], geschiedenis[], wensen[], fotos[]}
 *   GET  /api/k/<code>/versies
 *   GET  /api/k/<code>/foto/<hash>
 *   PUT  /api/k/<code>/foto/<hash>   body: data-URL van de foto
 * Alle andere adressen zijn de app zelf (statische bestanden).
 */

const CODE = /^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/;
const HASH = /^[0-9a-f]{64}$/;
const VERSIE = /^(dag:\d{4}-\d{2}-\d{2}|maand:\d{4}-\d{2}|voorleeg:[0-9T:.Z-]+)$/;
const MAX_KELDER = 20 * 1024 * 1024;   // ruim onder de KV-grens van 25 MiB
const MAX_FOTO = 3 * 1024 * 1024;
const DAG_TTL = 92 * 24 * 3600;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await api(request, env, url);
      } catch (e) {
        return json({ ok: false, fout: 'Interne fout: ' + (e && e.message || e) }, 500);
      }
    }
    // De app: "/" is index.html; de rest komt rechtstreeks uit de statische bestanden
    if (url.pathname === '/') {
      return env.ASSETS.fetch(new Request(new URL('/index.html', url), request));
    }
    return env.ASSETS.fetch(request);
  },
};

async function api(request, env, url) {
  const delen = url.pathname.split('/').filter(Boolean); // ['api', 'k', code, ...]
  if (delen[1] === 'status' && delen.length === 2) {
    return json({ ok: true, tijd: new Date().toISOString() });
  }
  if (delen[1] !== 'k' || !CODE.test(delen[2] || '')) return json({ ok: false, fout: 'Onbekend adres' }, 404);
  const code = delen[2];
  const soort = delen[3];
  const m = request.method;

  if (soort === 'kelder' && delen.length === 4) {
    if (m === 'GET') return haalKelder(env, code, url.searchParams.get('versie'));
    if (m === 'PUT') return bewaarKelder(request, env, code);
  }
  if (soort === 'versies' && delen.length === 4 && m === 'GET') return versies(env, code);
  if (soort === 'foto' && delen.length === 5 && HASH.test(delen[4])) {
    const sleutel = `k:${code}:foto:${delen[4]}`;
    if (m === 'GET') {
      const v = await env.KELDER.get(sleutel);
      return v === null ? json({ ok: false, fout: 'Foto niet gevonden' }, 404) : tekst(v);
    }
    if (m === 'PUT') {
      const body = await leesBody(request, MAX_FOTO);
      if (body === null) return json({ ok: false, fout: 'Foto te groot' }, 413);
      if (!body.startsWith('data:image/')) return json({ ok: false, fout: 'Geen foto' }, 400);
      await env.KELDER.put(sleutel, body);
      return json({ ok: true });
    }
  }
  return json({ ok: false, fout: 'Onbekend adres' }, 404);
}

async function haalKelder(env, code, versie) {
  let sleutel = `k:${code}:kelder`;
  if (versie) {
    if (!VERSIE.test(versie)) return json({ ok: false, fout: 'Onbekende versie' }, 400);
    sleutel = `k:${code}:${versie}`;
  }
  const v = await env.KELDER.get(sleutel);
  if (v === null) return json({ ok: false, fout: 'Geen kelder gevonden bij deze code' }, 404);
  return tekst(v, 'application/json');
}

async function bewaarKelder(request, env, code) {
  const body = await leesBody(request, MAX_KELDER);
  if (body === null) return json({ ok: false, fout: 'Kelder te groot' }, 413);
  let data;
  try { data = JSON.parse(body); } catch { return json({ ok: false, fout: 'Ongeldige gegevens' }, 400); }
  if (!data || !Array.isArray(data.wijnen)) return json({ ok: false, fout: 'Ongeldige gegevens' }, 400);

  const sleutel = `k:${code}:kelder`;
  const nu = new Date();
  const vandaag = nu.toISOString().slice(0, 10);
  const oud = await env.KELDER.getWithMetadata(sleutel);

  // Vangnet: een lege kelder overschrijft nooit een gevulde, tenzij de app zegt dat het bewust is
  // (Alles verwijderen). Zo kan een nieuwe, lege telefoon de kopie niet per ongeluk wissen.
  if (oud.value !== null && data.wijnen.length === 0 && !data.bewustLeeg && (oud.metadata?.wijnen || 0) > 0) {
    return json({ ok: false, fout: 'Lege kelder niet over een gevulde kopie gezet' }, 409);
  }

  // Bewust leeggemaakt (Alles verwijderen): de gevulde stand nog 92 dagen bewaren
  if (oud.value !== null && data.wijnen.length === 0 && (oud.metadata?.wijnen || 0) > 0) {
    await env.KELDER.put(`k:${code}:voorleeg:${nu.toISOString()}`, oud.value, { expirationTtl: DAG_TTL, metadata: oud.metadata });
  }

  // Bij de eerste opslag van een nieuwe dag: de vorige stand bewaren als dag- en maandversie
  if (oud.value !== null && oud.metadata?.dag && oud.metadata.dag !== vandaag) {
    await env.KELDER.put(`k:${code}:dag:${oud.metadata.dag}`, oud.value, { expirationTtl: DAG_TTL, metadata: oud.metadata });
    if (oud.metadata.dag.slice(0, 7) !== vandaag.slice(0, 7)) {
      await env.KELDER.put(`k:${code}:maand:${oud.metadata.dag.slice(0, 7)}`, oud.value, { metadata: oud.metadata });
    }
  }

  const metadata = { dag: vandaag, wijnen: data.wijnen.length, bijgewerkt: nu.toISOString() };
  await env.KELDER.put(sleutel, body, { metadata });

  // Welke foto's ontbreken nog? Die stuurt de app daarna na.
  const nodig = new Set((Array.isArray(data.fotos) ? data.fotos : []).filter(h => HASH.test(h)));
  const aanwezig = await lijst(env, `k:${code}:foto:`);
  const ontbrekend = [...nodig].filter(h => !aanwezig.has(`k:${code}:foto:${h}`));
  return json({ ok: true, bijgewerkt: metadata.bijgewerkt, ontbrekend });
}

async function versies(env, code) {
  const sleutels = await lijst(env, `k:${code}:`);
  const uit = [];
  for (const s of sleutels) {
    const deel = s.slice(`k:${code}:`.length);
    if (deel.startsWith('dag:') || deel.startsWith('maand:') || deel.startsWith('voorleeg:')) uit.push(deel);
  }
  uit.sort().reverse();
  return json({ ok: true, versies: uit });
}

async function lijst(env, prefix) {
  const uit = new Set();
  let cursor;
  do {
    const r = await env.KELDER.list({ prefix, cursor });
    r.keys.forEach(k => uit.add(k.name));
    cursor = r.list_complete ? undefined : r.cursor;
  } while (cursor);
  return uit;
}

async function leesBody(request, max) {
  const lengte = Number(request.headers.get('content-length') || 0);
  if (lengte > max) return null;
  const t = await request.text();
  return t.length > max ? null : t;
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}
function tekst(t, type = 'text/plain; charset=utf-8') {
  return new Response(t, { headers: { 'content-type': type, 'cache-control': 'no-store' } });
}
