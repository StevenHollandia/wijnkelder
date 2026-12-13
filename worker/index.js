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
 *   k:<code>:inbox:<id>        fles geopend door een meekijker, tot Bart's telefoon hem verwerkt
 *   m:<meekijkcode>            oude meekijkcode (letters): verwijst naar de keldercode, recht "kijken"
 *   t:<toegangscode>           toegang per persoon (zes getallen): {kelder, naam, recht, sinds, laatst}
 *   k:<code>:toegang:<tcode>   lijst van toegangscodes per kelder (waarde leeg)
 *
 * API (alles onder /api/):
 *   GET  /api/status
 *   GET  /api/k/<code>/kelder[?versie=dag:JJJJ-MM-DD|maand:JJJJ-MM|voorleeg:<tijd>]
 *   PUT  /api/k/<code>/kelder        body: {versie, datum, wijnen[], geschiedenis[], wensen[], fotos[]}
 *   GET  /api/k/<code>/versies
 *   GET  /api/k/<code>/foto/<hash>
 *   PUT  /api/k/<code>/foto/<hash>   body: data-URL van de foto
 *   PUT|DELETE /api/k/<code>/meekijk/<meekijkcode>   meekijken aan of uit
 *   GET  /api/k/<code>/inbox          openingen van meekijkers
 *   DELETE /api/k/<code>/inbox/<id>   verwerkt
 *   GET  /api/m/<meekijkcode>/kelder  en  /foto/<hash>   alleen lezen
 *   PUT  /api/m/<meekijkcode>/geopend/<id>   fles geopend (zelfde id = zelfde bericht)
 *   GET  /api/m/<code>/info           recht en naam van deze toegang
 *   PUT  /api/m/<code>/wijziging/<id> wijziging (volledige toegang) of beoordeling (iedereen) naar de inbox
 *   PUT  /api/m/<code>/foto/<hash>    foto bij zo'n wijziging (alleen volledige toegang)
 *   GET  /api/k/<code>/toegang        wie heeft toegang (alleen de eigenaar)
 *   PUT|DELETE /api/k/<code>/toegang/<tcode>   toegang geven/wijzigen of intrekken
 * Alle andere adressen zijn de app zelf (statische bestanden).
 */

// Keldercode: zes getallen (12-47-03-88-26-59) of de oudere vorm met letters (ABCD-EFGH-JKLM). Meekijkcodes hebben letters.
const CODE = /^(?:[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}|\d\d(?:-\d\d){5})$/;
const HASH = /^[0-9a-f]{64}$/;
const VERSIE = /^(dag:\d{4}-\d{2}-\d{2}|maand:\d{4}-\d{2}|voorleeg:[0-9T:.Z-]+)$/;
const MAX_KELDER = 20 * 1024 * 1024;   // ruim onder de KV-grens van 25 MiB
const MAX_FOTO = 3 * 1024 * 1024;
const MAX_BERICHT = 20 * 1024;
const BERICHT_ID = /^[a-z0-9]{8,40}$/;
const DAG_TTL = 92 * 24 * 3600;
const TCODE = /^\d\d(?:-\d\d){5}$/;
const RECHT = ['kijken', 'volledig'];
const SOORT = ['geopend', 'nieuw', 'wijzig', 'aantal', 'verwijder', 'beoordeel'];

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
    // Uitnodiging: de app op het beginscherm moet meteen met de code openen
    const uitn = url.searchParams.get('uitnodiging');
    if (url.pathname === '/manifest.json' && uitn && /^\d{12}$/.test(uitn)) {
      const r = await env.ASSETS.fetch(new Request(new URL('/manifest.json', url)));
      const m = await r.json();
      m.start_url = `./?uitnodiging=${uitn}`;
      return new Response(JSON.stringify(m), { headers: { 'content-type': 'application/manifest+json', 'cache-control': 'no-store' } });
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
  if (delen[1] === 'm' && CODE.test(delen[2] || '')) return meekijker(request, env, delen);
  if (delen[1] !== 'k' || !CODE.test(delen[2] || '')) return json({ ok: false, fout: 'Onbekend adres' }, 404);
  const code = delen[2];
  const soort = delen[3];
  const m = request.method;

  if (soort === 'kelder' && delen.length === 4) {
    if (m === 'GET') return haalKelder(env, code, url.searchParams.get('versie'));
    if (m === 'PUT') return bewaarKelder(request, env, code);
  }
  if (soort === 'versies' && delen.length === 4 && m === 'GET') return versies(env, code);
  if (soort === 'meekijk' && delen.length === 5 && CODE.test(delen[4])) {
    const sleutel = `m:${delen[4]}`;
    const huidig = await env.KELDER.get(sleutel);
    if (m === 'PUT') {
      if (huidig !== null && huidig !== code) return json({ ok: false, fout: 'Code al in gebruik' }, 409);
      if (huidig === null) await env.KELDER.put(sleutel, code);
      return json({ ok: true });
    }
    if (m === 'DELETE') {
      if (huidig === code) await env.KELDER.delete(sleutel);
      return json({ ok: true });
    }
  }
  if (soort === 'toegang' && delen.length === 4 && m === 'GET') {
    const sleutels = await lijst(env, `k:${code}:toegang:`);
    const personen = [];
    for (const s of sleutels) {
      const tcode = s.slice(`k:${code}:toegang:`.length);
      const r = await env.KELDER.get(`t:${tcode}`, 'json');
      if (r && r.kelder === code) personen.push({ code: tcode, naam: r.naam, recht: r.recht, sinds: r.sinds, laatst: r.laatst || null });
    }
    personen.sort((a, b) => String(a.sinds).localeCompare(String(b.sinds)));
    return json({ ok: true, personen });
  }
  if (soort === 'toegang' && delen.length === 5 && TCODE.test(delen[4])) {
    const tcode = delen[4];
    const huidig = await env.KELDER.get(`t:${tcode}`, 'json');
    if (huidig && huidig.kelder !== code) return json({ ok: false, fout: 'Code al in gebruik' }, 409);
    if (m === 'PUT') {
      const body = await leesBody(request, MAX_BERICHT);
      let e = {}; try { e = JSON.parse(body || '{}'); } catch {}
      const r = {
        kelder: code,
        naam: String(e.naam || huidig?.naam || '').trim().slice(0, 40),
        recht: RECHT.includes(e.recht) ? e.recht : (huidig?.recht || 'kijken'),
        sinds: huidig?.sinds || new Date().toISOString(),
        laatst: huidig?.laatst || null,
      };
      await env.KELDER.put(`t:${tcode}`, JSON.stringify(r));
      if (!huidig) await env.KELDER.put(`k:${code}:toegang:${tcode}`, '');
      return json({ ok: true, toegang: { code: tcode, ...r } });
    }
    if (m === 'DELETE') {
      if (huidig) await env.KELDER.delete(`t:${tcode}`);
      await env.KELDER.delete(`k:${code}:toegang:${tcode}`);
      return json({ ok: true });
    }
  }
  if (soort === 'inbox' && delen.length === 4 && m === 'GET') {
    const sleutels = await lijst(env, `k:${code}:inbox:`);
    const berichten = [];
    for (const s of sleutels) {
      const v = await env.KELDER.get(s);
      if (v !== null) { try { berichten.push(JSON.parse(v)); } catch {} }
    }
    berichten.sort((a, b) => String(a.datum).localeCompare(String(b.datum)));
    return json({ ok: true, berichten });
  }
  if (soort === 'inbox' && delen.length === 5 && BERICHT_ID.test(delen[4]) && m === 'DELETE') {
    await env.KELDER.delete(`k:${code}:inbox:${delen[4]}`);
    return json({ ok: true });
  }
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

// Gasten: met een toegangscode (zes getallen, per persoon) of een oude meekijkcode (letters).
// Iedereen mag lezen en een fles openen; met volledige toegang ook wijnen toevoegen, wijzigen en
// verwijderen. Alles wat een gast doet, gaat als bericht naar de inbox van de eigenaar; diens
// telefoon past het toe en blijft zo de enige die de kelder echt wijzigt.
async function meekijker(request, env, delen) {
  let code = null, toegang = null;
  if (TCODE.test(delen[2])) {
    toegang = await env.KELDER.get(`t:${delen[2]}`, 'json');
    code = toegang ? toegang.kelder : null;
  } else {
    code = await env.KELDER.get(`m:${delen[2]}`);
    if (code !== null) toegang = { naam: '', recht: 'kijken', oud: true };
  }
  if (code === null || !CODE.test(code)) return json({ ok: false, fout: 'Meekijkcode onbekend' }, 404);
  const m = request.method;
  const volledig = toegang.recht === 'volledig';
  // Laatste activiteit bijhouden, hooguit eens per zes uur (spaart schrijfacties)
  if (!toegang.oud && (delen[3] === 'kelder' || delen[3] === 'info') && (!toegang.laatst || Date.now() - Date.parse(toegang.laatst) > 6 * 3600e3)) {
    toegang.laatst = new Date().toISOString();
    await env.KELDER.put(`t:${delen[2]}`, JSON.stringify(toegang));
  }
  if (delen[3] === 'info' && delen.length === 4 && m === 'GET') {
    const k = await env.KELDER.getWithMetadata(`k:${code}:kelder`);
    if (k.value === null) return json({ ok: false, fout: 'Geen kelder gevonden bij deze code' }, 404);
    return json({ ok: true, naam: toegang.naam || '', recht: toegang.recht, wijnen: k.metadata?.wijnen || 0 });
  }
  if (delen[3] === 'kelder' && delen.length === 4 && m === 'GET') return haalKelder(env, code, null);
  if (delen[3] === 'foto' && delen.length === 5 && HASH.test(delen[4]) && m === 'PUT') {
    if (!volledig) return json({ ok: false, fout: 'Alleen met volledige toegang' }, 403);
    const body = await leesBody(request, MAX_FOTO);
    if (body === null) return json({ ok: false, fout: 'Foto te groot' }, 413);
    if (!body.startsWith('data:image/')) return json({ ok: false, fout: 'Geen foto' }, 400);
    await env.KELDER.put(`k:${code}:foto:${delen[4]}`, body);
    return json({ ok: true });
  }
  if (delen[3] === 'wijziging' && delen.length === 5 && BERICHT_ID.test(delen[4]) && m === 'PUT') {
    const body = await leesBody(request, MAX_BERICHT);
    if (body === null) return json({ ok: false, fout: 'Bericht te groot' }, 413);
    let e; try { e = JSON.parse(body); } catch { return json({ ok: false, fout: 'Ongeldig bericht' }, 400); }
    if (!e || e.id !== delen[4] || !SOORT.includes(e.soort) || e.soort === 'geopend') return json({ ok: false, fout: 'Ongeldig bericht' }, 400);
    // Beoordelen mag iedereen met toegang (net als een fles openen); de rest alleen met volledige toegang
    if (!volledig && e.soort !== 'beoordeel') return json({ ok: false, fout: 'Alleen met volledige toegang' }, 403);
    const bericht = { ...e, door: toegang.naam || String(e.door || '').slice(0, 40), ontvangen: new Date().toISOString() };
    await env.KELDER.put(`k:${code}:inbox:${bericht.id}`, JSON.stringify(bericht));
    return json({ ok: true });
  }
  if (delen[3] === 'foto' && delen.length === 5 && HASH.test(delen[4]) && m === 'GET') {
    const v = await env.KELDER.get(`k:${code}:foto:${delen[4]}`);
    return v === null ? json({ ok: false, fout: 'Foto niet gevonden' }, 404) : tekst(v);
  }
  if (delen[3] === 'geopend' && delen.length === 5 && BERICHT_ID.test(delen[4]) && m === 'PUT') {
    const body = await leesBody(request, MAX_BERICHT);
    if (body === null) return json({ ok: false, fout: 'Bericht te groot' }, 413);
    let e; try { e = JSON.parse(body); } catch { return json({ ok: false, fout: 'Ongeldig bericht' }, 400); }
    if (!e || e.id !== delen[4] || typeof e.wijnId !== 'string') return json({ ok: false, fout: 'Ongeldig bericht' }, 400);
    const bericht = {
      id: e.id, wijnId: e.wijnId.slice(0, 64),
      datum: isNaN(Date.parse(e.datum)) ? new Date().toISOString() : new Date(e.datum).toISOString(),
      score: Math.max(0, Math.min(5, Math.round((parseFloat(e.score) || 0) * 10) / 10)),
      notitie: String(e.notitie || '').slice(0, 4000),
      gelegenheid: String(e.gelegenheid || '').slice(0, 200),
      door: toegang.naam || String(e.door || '').slice(0, 40),
      personen: Array.isArray(e.personen) ? e.personen.slice(0, 12).map(x => String(x).slice(0, 40)) : [],
      ontvangen: new Date().toISOString(),
    };
    await env.KELDER.put(`k:${code}:inbox:${bericht.id}`, JSON.stringify(bericht));
    return json({ ok: true });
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
