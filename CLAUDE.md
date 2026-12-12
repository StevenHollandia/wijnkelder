# Bart's Cellar

Wijnkelder-app (PWA) als kerstcadeau voor Bart. Hij is niet technisch en heeft geen ondersteuning: alles moet zonder uitleg werken en mag geen onderhoud vragen. Communiceer met Steven in het Nederlands, kort en zonder jargon; hij is geen developer.

Live: wordt verhuisd van GitHub Pages (https://stevenhollandia.github.io/wijnkelder/, branch `main`) naar een eigen, gratis Cloudflare-account voor Bart (Worker `bartscellar` op workers.dev; adres invullen zodra live). Live zetten op Cloudflare: `npx wrangler deploy` in deze map. Zolang GitHub Pages aan staat, is een push naar `main` daar meteen live. Alleen live zetten als Steven daarom vraagt of het werk af en getest is. Verander het webadres nooit meer na de verhuizing: een ander adres betekent een lege opslag op de telefoon.

## Uitgangspunten
- Geen accounts voor Bart, geen betaalde diensten, geen API-sleutels in de code. De enige server is de gratis Cloudflare Worker op hetzelfde adres als de app.
- Geen externe afhankelijkheden of CDN's: alles staat in deze map (ook de lettertypes in `fonts/`).
- Alles werkt offline op iPhone (Safari, op het beginscherm gezet).
- De telefoon is de hoofdopslag. Twee vangnetten: (1) automatische online kopie onder de keldercode (Cloudflare KV), (2) back-upbestand (JSON via het iOS-deelmenu naar iCloud Drive of mail). Wijzig het back-upformaat nooit zonder dat oude back-ups nog terug te zetten zijn.
- De app werkt ook als de online kopie wegvalt; dan verschijnt na 14 dagen een melding met uitleg die Bart aan zijn AI-assistent kan geven. Nooit wachtwoorden of geheimen in de code: de app is openbaar.

## Opbouw
- `index.html`: de hele app (CSS, HTML, JS), zonder framework. Functies zijn top-level; namen zijn Nederlands.
- `wijndata.js`: lijsten `LANDEN` (land + regio's, meest voorkomend eerst) en `DRUIVEN`.
- `worker/index.js`: Cloudflare Worker. Serveert de app en de API onder `/api/` (status, kelder per keldercode, foto's los per SHA-256). Bewaart ook dag- (92 dagen), maand- en "voorleeg"-versies. Een lege kelder overschrijft nooit een gevulde kopie, behalve na Alles verwijderen.
- `wrangler.jsonc`: Cloudflare-instellingen (KV-binding `KELDER`, wordt bij eerste deploy vanzelf aangemaakt). `.assetsignore`: wat niet als website online mag (deze map, worker, node_modules).
- `sw.js`: service worker, eerst uit de cache (snel openen zonder bereik), op de achtergrond bijwerken. Een gewijzigde `index.html` komt dus pas bij de tweede keer openen binnen, of meteen als het cachenummer omhoog gaat (de app herlaadt dan één keer). **Verhoog `CACHE` (`bartscellar-vN`) bij elke release** en zet nieuwe bestanden in `FILES`.
- `manifest.json`, `apple-touch-icon-v2.png`, `icon-192.png`, `icon-512.png`: icoon. iOS toont geen SVG als beginschermicoon; bij een nieuw icoon een nieuwe bestandsnaam gebruiken, anders blijft Safari het oude tonen.
- `voorbeeldinventaris.csv`: voorbeeld voor de CSV-import (puntkomma's; druiven met komma's ertussen).

IndexedDB `bartscellar` (versie 3), stores:
- `wijnen`: `{id, naam, wijnhuis, jaargang, druiven[], druif, land, regio, kleur, aantal, rek, vak, locatie, aankoopjaar, aankoopprijs, huidigeWaarde, drinkenVanaf, drinkenTot, notitie, foto, barcode, proefnotities[{id, datum, score 1-5, notitie, gelegenheid}], aangemaaktOp}`
- `geschiedenis`: logboek `{type 'in'|'uit', aantal, jaar, datum, wijnId, naam, land, ...}`. Elke wijziging van een aantal logt hier (via `log()`); balans per jaar en kalender lezen hieruit.
- `wensen`: verlanglijst, zelfde velden als een wijn zonder voorraad.
- `instellingen`: `{sleutel, waarde}`, o.a. `welkomGetoond`, `lastBackup`, `historieGevuld`, `keldercode`, `cloudOk`, `cloudFout`, `cloudDirty`, `cloudSinds`, `cloudBewustLeeg`, `noodnotitie` (alleen op het toestel, niet in back-ups).
Meekijken (blok Meekijken in index.html, `/api/m/...` in de Worker): Bart maakt onder Back-up een meekijkcode (los van de keldercode, die meekijkers nooit zien). Meekijkers (bijv. Steven, Barts vrouw) zien de online kopie en kunnen alleen een fles openen; alleen Bart voert in. Een opening gaat met een vast id naar `k:<code>:inbox:<id>`; Bart's telefoon verwerkt de inbox bij het synchroniseren (`verwerkInbox` → `pasOpeningToe`, telt per id maar één keer, voorraad nooit onder nul) en ruimt hem daarna op. Zonder bereik blijft de opening in de `wachtrij` van de meekijker en wordt later verstuurd. Een telefoon met een eigen kelder kan niet in meekijkmodus.
Online kopie (index.html, blok ONLINE KOPIE): elke schrijfactie roept `cloudGewijzigd()` aan; 20 s later (en bij app verlaten/openen) stuurt `cloudSync()` de stand. Ook zonder wijzigingen eens per week (hartslag), zodat een storing opvalt. Herstel: `vraagKeldercode()` → `haalKelderTerug()`.
Bij een nieuwe store: DB-versie ophogen, store aanmaken in `onupgradeneeded`, en meenemen in `maakBackup`, `importBackup` en `bevestigAllesVerwijderen`.

Voorbeeldkelder: met `?demo` achter het adres (bijv. https://bartscellar.bartscellar.workers.dev/?demo), of in de geïnstalleerde app door binnen 3 seconden vijf keer op het monogram linksboven te tikken (zet `bcDemo` in localStorage), vult de app een aparte opslag `bartscellar-demo` met een voorbeeldcollectie (`vulDemo`). Die gaat nooit online (cloud-functies stoppen bij `DEMO`) en raakt de echte kelder niet; de knop Wissen in de balk bovenaan (of weer vijf keer tikken) verwijdert hem. Verhoog `DEMO_VERSIE` als de voorbeelddata verandert; dan wordt de voorbeeldkelder opnieuw gevuld.

## Huisstijl
Ontwerp (logo, icoon, iconen, stijlgids, schermen): https://claude.ai/artifact/PssM13awZfq2FacZKrYFZL. Volg het bij elke UI-wijziging.
- Kleuren (CSS-variabelen): kelderzwart `#110D0C`, kelder `#1A1413`, vat `#241B19`, écrin `#6A1020`, bladgoud `#C8A564`, licht goud `#E2CB93`, perkament `#F1E8D8`, rook `#A39584`. Wijnsoorten: rood `#B4344A`, wit `#E4D49A`, rosé `#E0A397`, mousserend `#F3EBCF`, dessert `#C2842F`.
- Letters: Pinyon Script alleen voor de naam en het monogram; Cormorant Garamond voor titels, wijnnamen, jaargangen (cursief, goud) en bedragen; EB Garamond voor tekst en labels in kleinkapitalen.
- Vormen: rechthoeken 2px, écrinvlakken met dubbele omlijsting, briljanten (ruitjes) in plaats van sterren, één gouden hoofdknop per scherm, tikvlakken minimaal 44px, geen emoji.
- Vier tabs (Kelder, Toevoegen, Drinkvenster, Proefnotities). Geen barcodescanner: Safari op de iPhone ondersteunt dat niet. CSV-import staat onderaan Back-up, niet op Toevoegen. Statistieken via het waardeblok, verlanglijst via de regel op de kelderpagina.
- Toon: kort, warm, een tikje plechtig; "je", nooit "u"; geen uitroeptekens.

## Werkwijze
- Test elke wijziging in de browser op iPhone-formaat (375×812, donker): `npx wrangler dev` in deze map (app plus API met lokale opslag, http://localhost:8787). Zonder API kan ook `python3 -m http.server 8765`. Het browservenster van de desktop-app kan geen service worker registreren; dat is geen fout in de app. Controleer de console op fouten en `node --check` op het script bij grote ingrepen.
- Gebruik testdata alleen lokaal en wis daarna de IndexedDB (`indexedDB.deleteDatabase('bartscellar')`) en de map `.wrangler` (lokale KV).
- Commitberichten in het Nederlands.
