# Gezondheidsmetingen

Een Nederlandstalige webapp om gezondheidsmetingen en dagelijkse voedings- en activiteitsgegevens bij te houden. De app gebruikt Firebase voor Google-inloggen en persoonlijke opslag. De interface is gemaakt met HTML en CSS; `javascript.js` start de JavaScript-modules in `src/`.

## Wat de app kan

- Metingen invoeren, bekijken, bewerken en verwijderen.
- Grafieken tonen voor afzonderlijke metingen of een combinatie daarvan.
- Een doel instellen en dagelijkse kcal-inname, stappen en sport registreren.
- Voortgang, trends en een eenvoudige voorspelling tonen.
- Gegevens exporteren naar PDF, Excel of een JSON-back-up en gegevens importeren.
- Als webapp installeren en basisbestanden via een service worker cachen.

## De app lokaal openen

Open de repository in Visual Studio Code en start de map met de extensie **Live Server**. Open de URL die Live Server toont. Open `index.html` niet rechtstreeks als lokaal bestand: Firebase-aanmelding en ES-modules hebben een webserver nodig.

Voor Google-inloggen moet de gebruikte host zijn toegestaan in **Firebase Console → Authentication → Settings → Authorized domains**. De toegang tot meetgegevens wordt daarnaast bepaald door de Realtime Database Security Rules. Houd die regels beperkt tot de ingelogde gebruiker; een toegestane domeinnaam geeft op zichzelf geen toegang tot de database.

## Bestanden

- `index.html` — schermstructuur en knoppen.
- `style.css` — desktop- en mobiele vormgeving.
- `javascript.js` — startpunt dat de appcode uit `src/` laadt.
- `src/app.js` en `src/ui.js` — aanmelden, appstart, navigatie en levenscyclus van de pagina.
- `src/firebase.js` — Firebase-configuratie en verbindingen.
- `src/state.js` en `src/domain.js` — gedeelde appgegevens, velden en algemene berekeningen.
- `src/measurements.js` en `src/daily.js` — meetgegevens, doelen en dagelijkse gegevens.
- `src/charts.js` en `src/exports.js` — grafieken en import-/exportfuncties.
- `manifest.json` — naam, startinstellingen en pictogrammen voor installatie als webapp.
- `sw.js` — service worker voor netwerk- en cachegedrag.

De app gebruikt Firebase-modules en bibliotheken voor grafieken, PDF, Excel en pictogrammen via externe CDN-links. Er is momenteel geen Node.js-buildstap of `npm install` nodig.

## Gegevens en back-ups

Firebase bewaart gegevens per ingelogde gebruiker, onder de paden `metingen/<uid>`, `doel/<uid>` en `dagData/<uid>`. Maak vóór een import een export/back-up. Een Excel-import synchroniseert de inhoud van de aanwezige bladen: bestaande datums die niet in een geïmporteerd blad voorkomen, kunnen worden verwijderd. De JSON-import vervangt de meetgegevens van de huidige gebruiker.

De Firebase-configuratie in de browser is projectidentificatie, geen vervanging voor toegangsbeveiliging. Beveiliging moet worden afgedwongen met Firebase Authentication en database-regels.

## Voorgestelde refactorroute

De refactor hoort in kleine stappen te gebeuren, met dezelfde schermen, berekeningen, databasepaden en import-/exportresultaten:

1. Leg eerst de huidige gebruikersstromen en rekenregels vast en maak handmatige controlepunten voor invoer, bewerken, verwijderen, grafieken, exports, imports, offline gedrag en aanmelden.
2. **Uitgevoerd:** de code is verdeeld over modules voor Firebase, metingen, doelen en dagdata, grafieken, import/export, gedeelde gegevens en appstart. De berekeningen en databasepaden zijn bij deze structurele stap niet aangepast.
3. Maak weergavefuncties veiliger en voorspelbaarder: voorkom dat sorteren de gedeelde arrays wijzigt en bouw dynamische inhoud zonder onbetrouwbare waarden rechtstreeks als HTML in te voegen.
4. Beheer Firebase-listeners expliciet bij aanmelden en afmelden, en behandel opslagfouten en offline synchronisatie gecontroleerd.
5. Pas pas na vergelijking met de controlepunten verbeteringen aan in validatie, toegankelijkheid, stijl en service-worker-cachebeleid.

Elke stap moet afzonderlijk worden nagekeken en naar GitHub worden gepusht. Een refactor is pas klaar als de bestaande functionaliteit met dezelfde gegevens en gebruikerstappen is gecontroleerd.
