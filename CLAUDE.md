# Bart's Cellar

Wijnkelder-app (PWA) als kerstcadeau voor Bart. Hij is niet technisch en heeft geen ondersteuning: alles moet zonder uitleg werken en mag geen onderhoud vragen. Communiceer met Steven in het Nederlands, kort en zonder jargon; hij is geen developer.

Live: https://stevenhollandia.github.io/wijnkelder/ (GitHub Pages, branch `main`, root). Een push naar `main` is meteen live voor Bart, dus alleen pushen als Steven daarom vraagt of het werk af en getest is.

## Uitgangspunten
- Geen backend, geen accounts, geen betaalde diensten, geen API-sleutels.
- Geen externe afhankelijkheden of CDN's: alles staat in deze map (ook de lettertypes in `fonts/`).
- Alles werkt offline op iPhone (Safari, op het beginscherm gezet).
- Gegevens staan alleen op het toestel; de back-up (JSON via het iOS-deelmenu naar iCloud Drive) is het enige vangnet. Wijzig het back-upformaat nooit zonder dat oude back-ups nog terug te zetten zijn.

## Opbouw
- `index.html`: de hele app (CSS, HTML, JS), zonder framework. Functies zijn top-level; namen zijn Nederlands.
- `wijndata.js`: lijsten `LANDEN` (land + regio's, meest voorkomend eerst) en `DRUIVEN`.
- `sw.js`: service worker, netwerk-eerst met cache als terugval. **Verhoog `CACHE` (`bartscellar-vN`) bij elke release** en zet nieuwe bestanden in `FILES`.
- `manifest.json`, `apple-touch-icon-v2.png`, `icon-192.png`, `icon-512.png`: icoon. iOS toont geen SVG als beginschermicoon; bij een nieuw icoon een nieuwe bestandsnaam gebruiken, anders blijft Safari het oude tonen.
- `voorbeeldinventaris.csv`: voorbeeld voor de CSV-import (puntkomma's; druiven met komma's ertussen).

IndexedDB `bartscellar` (versie 3), stores:
- `wijnen`: `{id, naam, wijnhuis, jaargang, druiven[], druif, land, regio, kleur, aantal, rek, vak, locatie, aankoopjaar, aankoopprijs, huidigeWaarde, drinkenVanaf, drinkenTot, notitie, foto, barcode, proefnotities[{id, datum, score 1-5, notitie, gelegenheid}], aangemaaktOp}`
- `geschiedenis`: logboek `{type 'in'|'uit', aantal, jaar, datum, wijnId, naam, land, ...}`. Elke wijziging van een aantal logt hier (via `log()`); balans per jaar en kalender lezen hieruit.
- `wensen`: verlanglijst, zelfde velden als een wijn zonder voorraad.
- `instellingen`: `{sleutel, waarde}`, o.a. `welkomGetoond`, `lastBackup`, `historieGevuld`.
Bij een nieuwe store: DB-versie ophogen, store aanmaken in `onupgradeneeded`, en meenemen in `maakBackup`, `importBackup` en `bevestigAllesVerwijderen`.

## Huisstijl
Ontwerp (logo, icoon, iconen, stijlgids, schermen): https://claude.ai/artifact/PssM13awZfq2FacZKrYFZL. Volg het bij elke UI-wijziging.
- Kleuren (CSS-variabelen): kelderzwart `#110D0C`, kelder `#1A1413`, vat `#241B19`, écrin `#6A1020`, bladgoud `#C8A564`, licht goud `#E2CB93`, perkament `#F1E8D8`, rook `#A39584`. Wijnsoorten: rood `#B4344A`, wit `#E4D49A`, rosé `#E0A397`, mousserend `#F3EBCF`, dessert `#C2842F`.
- Letters: Pinyon Script alleen voor de naam en het monogram; Cormorant Garamond voor titels, wijnnamen, jaargangen (cursief, goud) en bedragen; EB Garamond voor tekst en labels in kleinkapitalen.
- Vormen: rechthoeken 2px, écrinvlakken met dubbele omlijsting, briljanten (ruitjes) in plaats van sterren, één gouden hoofdknop per scherm, tikvlakken minimaal 44px, geen emoji.
- Vier tabs (Kelder, Toevoegen, Drinkvenster, Proefnotities). Statistieken via het waardeblok, verlanglijst via de regel op de kelderpagina.
- Toon: kort, warm, een tikje plechtig; "je", nooit "u"; geen uitroeptekens.

## Werkwijze
- Test elke wijziging in de browser op iPhone-formaat (375×812, donker): `python3 -m http.server 8765` in deze map, of de preview "wijnkelder". Controleer de console op fouten en `node --check` op het script bij grote ingrepen.
- Gebruik testdata alleen lokaal en wis daarna de IndexedDB (`indexedDB.deleteDatabase('bartscellar')`).
- Commitberichten in het Nederlands.
