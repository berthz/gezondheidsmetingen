# Gezondheidsmetingen

Een Nederlandstalige webapp om gezondheidsmetingen en dagelijkse voedings- en activiteitsgegevens bij te houden. De app gebruikt Firebase voor Google-inloggen en persoonlijke opslag. De interface is gemaakt met HTML en CSS; `javascript.js` start de JavaScript-modules in `src/`.

## Wat de app kan

- Metingen invoeren, bekijken, bewerken en verwijderen.
- Een dashboard tonen met het laatste gewicht, gewichtsdoelvoortgang, dagbalans, gewichtstrend en recente metingen.
- Grafieken tonen voor afzonderlijke metingen of een combinatie daarvan.
- Een doel instellen en dagelijkse kcal-inname, koolhydraten, eiwitten, vetten, stappen en sport registreren. Macro’s uit recepten worden automatisch bij de handmatige invoer opgeteld; het dagoverzicht en dashboard tonen de kcalbalans en inname tegenover instelbare macrodagrichtwaarden met groene, rode of oranje status.
- Recepten invoeren met ingrediënten, eigen of AI-gegenereerde gerechtfoto's, bereidingsstappen en automatisch berekende voedingswaarden per portie.
- Een recept in het Nederlands inspreken of typen, of een recept-URL invoeren, en daar via AI een controleerbaar concept van maken. URL-import probeert eerst de pagina rechtstreeks uit te lezen en schakelt bij een blokkade over op online zoeken naar de opgegeven bron. Amerikaanse/Britse maten worden waar mogelijk naar metrische hoeveelheden omgerekend, met de oorspronkelijke maat en eventuele schatting ter controle. Een gevonden bronafbeelding wordt ook geprobeerd op te halen. De gebruiker controleert het concept en koppelt ingrediënten zelf aan NEVO-producten; alleen die productgegevens bepalen de berekende voedingswaarden.
- Producten zoeken in de Nederlandstalige NEVO-lijst van het RIVM; receptporties worden opgeteld bij de handmatige daginvoer.
- Instellingen beheren voor kcal per stap en de standaard kcal per sportsessie; de kcal-behoefte wordt uit metingen gehaald.
- In de lokale werkversie Google Health koppelen om dagelijkse stappen van een gekoppelde Fitbit op te halen. Een synchronisatie vervangt de handmatige stappenwaarde van dezelfde dag en laat overige daggegevens staan. De Firebase-functies, Google OAuth-configuratie en secrets moeten nog worden ingesteld en gepubliceerd voordat dit beschikbaar is op GitHub Pages.
- Firebase Hosting bevat lokaal ook een openbare OAuth-informatiepagina, privacyverklaring en een route voor de Google OAuth-terugkeer. Deze worden samen met de functies gepubliceerd wanneer de Google Health-koppeling wordt geactiveerd.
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
- `functions/index.js` — beveiligde Firebase-functies voor AI-receptconcepten, waaronder URL-import met online zoekterugval; de OpenAI-sleutel wordt alleen via Secret Manager gelezen.
- `functions/googleHealth.js` — Google Health OAuth-koppeling, versleutelde tokenopslag, handmatige en geplande stappensynchronisatie.
- `src/state.js` en `src/domain.js` — gedeelde appgegevens, velden en algemene berekeningen.
- `src/measurements.js`, `src/daily.js`, `src/dashboard.js` en `src/settings.js` — meetgegevens, doelen, dagelijkse gegevens, dashboardsamenvatting en calorie-instellingen.
- `src/recipes.js` — recepten, voedingsmiddelen, NEVO-import, voedingsberekening, receptfoto's en receptregistraties per dag.
- `src/charts.js` en `src/exports.js` — grafieken en import-/exportfuncties.
- `src/errors.js` — gedeelde meldingen bij opslagfouten.
- `manifest.json` — naam, startinstellingen en pictogrammen voor installatie als webapp.
- `sw.js` — service worker voor netwerk- en cachegedrag.
- `docs/firebase-opslagregels.md` — Firebase Storage-regels voor de NEVO-dataset en receptfoto's.
- `docs/spraakrecepten-instellen.md` — eenmalige installatie, gebruik en privacy-informatie voor spraak en AI-receptconcepten.
- `docs/google-health-instellen.md` — Google Cloud OAuth, Firebase secrets en publicatie van automatische stappensynchronisatie.
- `oauth-home.html` en `privacy.html` — openbare informatiepagina en privacyverklaring voor de Google OAuth-configuratie; controleer de privacytekst voordat deze wordt gepubliceerd.

## Recepten en NEVO installeren

De NEVO-lijst bevat gegevens van het RIVM en wordt niet per zoekopdracht live opgehaald. De gebruiker installeert de officiële ZIP via **Instellingen → Voedingsmiddelenlijst (NEVO)**. De app bewaart het oorspronkelijke bestand en een doorzoekbare lijst apart in Firebase Storage; de productlijst wordt daarna lokaal gecachet. De app toont bij berekende voedingswaarden de NEVO-bron en versie.

Recepten en eigen voedingsmiddelen worden per gebruiker in Firebase Realtime Database bewaard. Daggegevens bevatten totale `kcalIn`-, `carbsIn`-, `proteinIn`- en `fatIn`-waarden, handmatige invoer en een lijst `foodEntries`. Zo worden handmatige invoer en receptporties bij elkaar opgeteld. Macro’s van oudere dagen waarvoor ze niet waren vastgelegd, worden als onvolledig aangeduid. De persoonlijke macrodagrichtwaarden worden samen met de overige instellingen bewaard.

Voor uploads moeten de regels uit [docs/firebase-opslagregels.md](docs/firebase-opslagregels.md) aan de bestaande Firebase Storage-regels worden toegevoegd. Controleer ook in Realtime Database Rules dat `recepten/<uid>`, `eigenVoedingsmiddelen/<uid>` en `nevoData/<uid>/active` voor de aangemelde eigenaar toegankelijk zijn.

De gewone webapp gebruikt Firebase-modules en bibliotheken voor grafieken, PDF, Excel en pictogrammen via externe CDN-links. Voor spraak- en URL-receptimport zijn Node.js/npm en de Firebase CLI nodig; volg daarvoor [docs/spraakrecepten-instellen.md](docs/spraakrecepten-instellen.md). De OpenAI-sleutel hoort uitsluitend in Firebase Secret Manager en niet in de browser of GitHub.

## Gegevens en back-ups

Firebase bewaart gegevens per ingelogde gebruiker, onder de paden `metingen/<uid>`, `doel/<uid>`, `instellingen/<uid>` en `dagData/<uid>`. Maak vóór een import een export/back-up. Een Excel-import synchroniseert de inhoud van de aanwezige bladen: bestaande datums die niet in een geïmporteerd blad voorkomen, kunnen worden verwijderd. De JSON-import vervangt de meetgegevens van de huidige gebruiker.

De Firebase-configuratie in de browser is projectidentificatie, geen vervanging voor toegangsbeveiliging. Beveiliging moet worden afgedwongen met Firebase Authentication en database-regels.

## Refactorstatus

De afgesproken eerste refactorreeks is uitgevoerd en lokaal gecontroleerd, met behoud van de bestaande schermen, berekeningen, databasepaden en import-/exportresultaten:

- De huidige functies en rekenregels zijn vastgelegd in `docs/huidige-functionaliteit.md`.
- De JavaScript-code is verdeeld over modules voor Firebase, gegevens, grafieken, weergave en import/export.
- Tabellen en inzichten tonen dynamische waarden als tekst; sorteren verandert de gedeelde gegevenslijsten niet.
- Firebase-listeners worden bij uitloggen opgeruimd. Nieuwe offline metingen worden gekoppeld aan het ingelogde account.
- Opslag- en importbewerkingen wachten op Firebase en melden fouten.

Mogelijke latere verbeteringen, zoals uitgebreidere validatie, toegankelijkheid, vormgeving of service-worker-cachebeleid, zijn niet onderdeel van deze afgeronde refactorreeks.
