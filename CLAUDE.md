# Bart's Cellar

Wijnkelder-app (PWA) als kerstcadeau voor Bart. Hij is niet technisch en heeft geen ondersteuning: alles moet zonder uitleg werken en mag geen onderhoud vragen. Communiceer met Steven in het Nederlands, kort en zonder jargon; hij is geen developer.

Live: https://bartscellar.bartscellar.workers.dev (Worker `bartscellar` op Barts eigen, gratis Cloudflare-account). Live zetten: `npx wrangler deploy` in deze map. Voorheen GitHub Pages (https://stevenhollandia.github.io/wijnkelder/, branch `main`); zolang dat aan staat, is een push naar `main` daar ook live. Alleen live zetten als Steven daarom vraagt of het werk af en getest is. Verander het webadres nooit meer: een ander adres betekent een lege opslag op de telefoon.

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
- `manifest.json`, `icon-180-zegel.png` (apple-touch-icon), `icon-192-zegel.png`, `icon-512-zegel.png`, `merk-120.png` (transparant merkje): logo "Zegel B" (cirkels, rondschrift BART’S CELLAR · FLUMSERBERG · SINDS 2026, B in Tenor Sans). iOS toont geen SVG als beginschermicoon; bij een nieuw icoon een nieuwe bestandsnaam gebruiken, anders blijft Safari het oude tonen.
- `voorbeeldinventaris.csv`: voorbeeld voor de CSV-import (puntkomma's; druiven met komma's ertussen).

IndexedDB `bartscellar` (versie 3), stores:
- `wijnen`: `{id, naam, wijnhuis, jaargang, druiven[], druif, land, regio, kleur, aantal, rek, vak, locatie, aankoopjaar, aankoopprijs, huidigeWaarde, drinkenVanaf, drinkenTot, notitie, foto, barcode, proefnotities[{id, datum, score 1-5, notitie, gelegenheid}], aangemaaktOp}`
- `geschiedenis`: logboek `{type 'in'|'uit', aantal, jaar, datum, wijnId, naam, land, ...}`. Elke wijziging van een aantal logt hier (via `log()`); balans per jaar en kalender lezen hieruit.
- `wensen`: verlanglijst, zelfde velden als een wijn zonder voorraad.
- `instellingen`: `{sleutel, waarde}`, o.a. `welkomGetoond`, `lastBackup`, `historieGevuld`, `keldercode`, `cloudOk`, `cloudFout`, `cloudDirty`, `cloudSinds`, `cloudBewustLeeg`, `noodnotitie` (alleen op het toestel, niet in back-ups).
Delen en toegang (Instellingen, tandwiel in de kelderkop; blok GEBEURTENISSEN, INSTELLINGEN en UITNODIGING in index.html, `meekijker()` in de Worker):
- Bart nodigt per persoon uit met een eigen toegangscode van zes getallen (`t:<code>` in KV: kelder, naam, recht `kijken`|`volledig`, sinds, laatst). Intrekken verwijdert die sleutel; de gast verliest dan bij de volgende verversing de kelder. Oude meekijkcodes met letters (`m:<code>`) blijven werken als `kijken`.
- Gasten lezen de online kopie. Alles wat een gast doet (fles openen, en met volledige toegang ook nieuw/wijzig/aantal/verwijder) gaat als gebeurtenis met een vast id naar `k:<code>:inbox:<id>`. Barts telefoon past ze toe (`verwerkInbox` → `pasOpeningToe`/`pasGebeurtenisToe`), onthoudt de ids in `verwerkteIds` (ook in de online kopie als `verwerkt`), en de gast past nog niet verwerkte gebeurtenissen opnieuw toe op Barts stand. Per veld wint de laatste wijziging (`wijn.veldTijd`), de voorraad gaat met plus/min en nooit onder nul, verwijderen gaat niet door als de wijn daarna nog gewijzigd is. Alleen Bart markeert verzamelflessen en geeft rechten.
- Delen gaat altijd na een eigen tik (WhatsApp via wa.me, het iOS-deelmenu of kopiëren): iOS weigert het deelmenu als er eerst op internet gewacht is. Na "Uitnodiging maken" verschijnt daarom een kaart met die drie knoppen.
- Tijdlijn bundelt openingen van dezelfde wijn per dag tot één kaart ("3× geopend"); tikken op de kaart opent het beoordelingsformulier met de beoordeling van dat jaar al ingevuld met −/+ om het aantal te corrigeren (voorraad telt mee; alleen de eigenaar). Per wijn per jaar is er één beoordeling: openen met cijfer of later beoordelen werkt een bestaande beoordeling van dat jaar bij. Een wijn bekijken vanuit de tijdlijn toont geen knop "Fles openen".
- Fles openen en beoordelen zijn los: "Fles openen" bewaart een proefnotitie zonder cijfer; "Beoordelen" in de tijdlijn vult die later aan (gebeurtenis `beoordeel` met het id van de notitie, mag iedereen met toegang; per notitie wint de laatste beoordeling via `beoordeeldOp`). Bart verwerkt beoordelingen na de openingen.
- Verzamelfles: iedereen mag hem openen na een bevestiging; opent een gast hem, dan krijgt Bart een melding in de app (`meldingen`, banner op de kelderpagina) en staat hij in de tijdlijn als "Verzamelfles geopend". Bewust geen pushmeldingen.
- Uitnodiging: link `/?uitnodiging=<12 cijfers>`. In Safari toont de app de stappen voor het beginscherm; de Worker geeft dan een manifest met `start_url` inclusief de code (daarom staat `/manifest.json` in `run_worker_first`), zodat de beginscherm-app meteen de kluis opent en de getallen zelf indraait. Werkt dat op een toestel niet, dan typt de gast de code uit het bericht in de kluis.
Online kopie (index.html, blok ONLINE KOPIE): elke schrijfactie roept `cloudGewijzigd()` aan; 20 s later (en bij app verlaten/openen) stuurt `cloudSync()` de stand. Ook zonder wijzigingen eens per week (hartslag), zodat een storing opvalt. Herstel: `vraagKeldercode()` → `haalKelderTerug()`.
Bij een nieuwe store: DB-versie ophogen, store aanmaken in `onupgradeneeded`, en meenemen in `maakBackup`, `importBackup` en `bevestigAllesVerwijderen`.

Voorbeeldkelder: met `?demo` achter het adres (bijv. https://bartscellar.bartscellar.workers.dev/?demo), of in de geïnstalleerde app door ongeveer 2 seconden op het logo linksboven te drukken (zet `bcDemo` in localStorage), vult de app een aparte opslag `bartscellar-demo` met een voorbeeldcollectie (`vulDemo`). Die blijft offline (cloud-functies stoppen bij `DEMO`), tot je vanuit de voorbeeldkelder iemand uitnodigt: dan krijgt hij een eigen keldercode en online kopie (`demoDelen`/`demoOnline`), zodat je delen kunt uitproberen. Hij raakt de echte kelder nooit; Wissen trekt de uitnodigingen in; de knop Wissen in de balk bovenaan (of weer lang drukken) verwijdert hem. Verhoog `DEMO_VERSIE` als de voorbeelddata verandert; dan wordt de voorbeeldkelder opnieuw gevuld.

## Ontwerp-onderdelen (versie 11)
- Drie tabs: Kelder (plusknop in de kop opent Toevoegen), Sommelier (id `dw`, advies via `somScore`/`somWaarom`, het oude drinkvenster achter een knop), Tijdlijn (id `pn`, gebeurtenissen uit geschiedenis + proefnotities, kalender als tweede weergave).
- Proefnotitie heeft optioneel `personen` (array, "Met wie"). Meekijkers sturen die mee; de Worker laat het veld door.
- Wijn heeft optioneel `verzamel` (verzamelfles: sommelier slaat hem over, openen vraagt eerst bevestiging, meekijkers kunnen hem niet openen), `formaat` (half|standaard|magnum|groter, ontbreekt = 75 cl) en `dwHandmatig` (Bart heeft het drinkvenster zelf gewijzigd: nooit overschrijven).
- Drinkvenster-model: `berekenDrinkvenster(wijn)` → {van, piek, tot, profiel, niveau, jaar}. Tabellen DW_STREEK, DW_DRUIF, DW_KLEUR, DW_NAAM. **De jaargangtabel DW_JAREN loopt t/m oogst 2026 (DW_JAREN_TOT); latere jaren tellen als normaal. Wie later verder gaat: DW_JAREN aanvullen en DW_JAREN_TOT verschuiven.**
- Keldercode: nieuwe codes zijn zes getallen (12-47-03-88-26-59), in te voeren met de kluis (draaiknop) of door te typen. Oudere codes met letters (ABCD-EFGH-JKLM) blijven werken via "Mijn code heeft letters". Meekijkcodes houden letters. App (`CODE_RE`) en Worker (`CODE`) accepteren beide vormen.

Overzetten uit Vivino (Instellingen, blok OVERZETTEN UIT VIVINO): leest de Vivino-export (zip met cellar.csv, full_wine_list.csv, wishlisted.csv, of een losse csv) op het toestel; zip uitpakken met DecompressionStream('deflate-raw'). Kolommen worden ruim herkend (VIV_KOL). Kelderwijnen met aantal staan aangevinkt, alleen-beoordeelde wijnen uitgevinkt, de verlanglijst gaat naar `wensen`. Wijnen die al in de app staan (zelfde naam en jaargang) worden overgeslagen. Nog niet getest met een echt Vivino-bestand.

## Huisstijl (ivoor & cognac, vanaf versie 11)
Basis-CSS staat bovenaan index.html; `style#ivoor-cognac` en `style#kluis-stijl` leggen het nieuwe ontwerp eroverheen. Ontwerptest: https://claude.ai/artifact/S9uZLUWiws1FpCLV33Gg4r
- Kleuren: achtergrond #F3EDE3, kaart #FBF8F2, vlak #E9E0D2, vlak2 #DDD2C1, tekst #2B1F18, subtekst #7C6C5E, accent cognac #9C5524 (tekst erop #FBF8F2). Waardekaart/advies: verloop 155deg #A85E2A → #6E3514, subtekst #F0D9C2. Licht (color-scheme light).
- Letters: Tenor Sans voor titels, Inter voor tekst (lokaal in `fonts/`, ook in de sw-cache). Logo: de zegel met B (merkje in de kop, groot op het startscherm) plus woordmerk BART’S CELLAR in Tenor Sans met ruime letterafstand. Pinyon Script alleen nog als versiering (medaillon in het wijndetail, kluis).
- Vormen: kaarten 22-24px, knoppen 16-18px, chips als pil, sheets 24px. Schaduw zacht 0 6px 20px rgba(80,45,20,.07). Zwevende menubalk 64px, pil, actieve tab cognac.
- Beoordeling als cijfer met één decimaal (bijv. 4,4) met daaronder vijf kleine sterren, gedeeltelijk gevuld. Invoer in stappen van 0,1: tik een ster, schuif voor de fijnregeling. Geen emoji.
- Toon: kort, warm, een tikje plechtig; "je", nooit "u"; geen uitroeptekens.

## Werkwijze
- Test elke wijziging in de browser op iPhone-formaat (375×812, donker): `npx wrangler dev` in deze map (app plus API met lokale opslag, http://localhost:8787). Zonder API kan ook `python3 -m http.server 8765`. Het browservenster van de desktop-app kan geen service worker registreren; dat is geen fout in de app. Controleer de console op fouten en `node --check` op het script bij grote ingrepen.
- Gebruik testdata alleen lokaal en wis daarna de IndexedDB (`indexedDB.deleteDatabase('bartscellar')`) en de map `.wrangler` (lokale KV).
- Commitberichten in het Nederlands.
