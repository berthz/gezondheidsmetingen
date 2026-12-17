# Wensenlijst

Ideeën voor toekomstige uitbreidingen. Dit document beschrijft gewenste mogelijkheden; het betekent niet dat ze al in de app bestaan.
De W-nummers lopen door. Als een wens wordt verwijderd, hernummeren we de wensen erna zodat de lijst aansluitend blijft.

## W-01 — Recepten beheren

- Recepten zelf in de app kunnen invoeren, bewaren, bewerken en verwijderen.
- Recepten indelen in ontbijt, lunch en diner.
- Ingrediënten zoeken in de Nederlandstalige RIVM-NEVO-voedingsmiddelentabel, met gewicht of eenheid en berekende kcal, koolhydraten, eiwitten en vetten per recept en per portie.
- Ingrediënten uit een AI-receptconcept automatisch koppelen aan een eenduidige NEVO-match; bij meerdere mogelijke producten blijft een keuze nodig om verkeerde voedingswaarden te voorkomen.
- Een niet gevonden ingrediënt direct vanuit de receptregel als eigen product kunnen opslaan met voedingswaarden per 100 gram of milliliter; het wordt daarna samen met NEVO doorzocht.
- Stuks, milliliters, theelepels en eetlepels automatisch omrekenen naar de NEVO-basis met zichtbare, aanpasbare schattingen.
- Afbeeldingen bij recepten kunnen bewaren en verkleinen om opslagruimte te besparen.
- Een gegeten aantal porties aan een datum toevoegen zonder de handmatige kcal-invoer of andere recepten te overschrijven.
- De NEVO-versie zichtbaar maken en een nieuwe officiële RIVM-dataset kunnen installeren.
- Een URL naar een receptpagina of een filmpje met een recept kunnen invoeren.
- AI de pagina of video laten analyseren, zodat ingrediënten en bereidingswijze worden herkend en als een eigen recept in de app worden opgeslagen.

De wens is om zowel zelf recepten toe te voegen als recepten uit online bronnen over te nemen. Het gaat om een opgegeven URL; de app hoeft dus niet zelf het internet af te zoeken naar recepten.

**Status:** recepten handmatig invoeren en beheren, de NEVO-productzoeker, voedingsberekeningen, receptfoto's, porties aan daginvoer toevoegen en spraak invoeren met een controleerbaar AI-receptconcept zijn geïmplementeerd en naar `main` gepusht. De Firebase-functie is ingesteld en gepubliceerd. Automatische koppeling van eenduidige AI-ingrediënten, aanpasbare eenheidsschattingen, eigen producten vanuit de receptregel, de portieberekening bij daginvoer, voedingswaarden per ingrediënt en mobiel spraakherkenningsgedrag zijn getest op laptop en mobiel en naar `main` gepusht. De NEVO-zoeklijst ververst na het laden; de Firebase Storage CORS-configuratie staat ingesteld voor GitHub Pages. Voor onduidelijke producten blijft een controle of eigen omrekening nodig; URL- en video-invoer blijven toekomstig werk.

## W-02 — AI-afbeeldingen bij recepten

AI afbeeldingen laten genereren op basis van een recept:

- een afbeelding van het bereide eindresultaat;
- afbeeldingen van de tussenstappen tijdens de bereiding.

## W-03 — Eten inspreken en voedingswaarden analyseren

Via een knop kunnen inspreken wat er is gegeten. De app zet de spraak om naar tekst en analyseert de maaltijd. De analyse moet een schatting geven van de kcal-inname en de hoeveelheid koolhydraten, zodat dit bij de voedingsregistratie kan worden gebruikt.

## W-04 — Verdere refactoring en CSS-opschoning

De bestaande code verder opschonen en beter onderhoudbaar maken, met volledig behoud van de huidige functionaliteit en uitstraling. De centrale stylesheet is inmiddels erg lang geworden en moet daarom ook worden gerefactord:

- CSS opdelen in logisch georganiseerde bestanden of modules, bijvoorbeeld per pagina of component.
- Dubbele en verouderde stijlregels en onnodige overschrijvingen opsporen en opruimen.
- De visuele vormgeving, responsiviteit en bestaande werking behouden.
- Na elke stap controleren dat de relevante schermen er hetzelfde uit blijven zien.

**Status:** de eerdere JavaScript-refactorreeks is uitgevoerd en naar `main` gepusht. De CSS-opschoning en modularisering zijn nog niet uitgevoerd.

## W-05 — Geautomatiseerde tests

Geautomatiseerde tests toevoegen voor belangrijke functies en berekeningen. De tests moeten automatisch worden uitgevoerd bij iedere push naar GitHub, zodat fouten snel zichtbaar worden.

## W-06 — Google Health-koppeling voor stappen

De app koppelen aan Google Health en automatisch het aantal stappen per dag ophalen en registreren.

**Nog uit te werken bij ontwerp:** bepalen welke Google-dienst of gezondheidsgegevenskoppeling hiervoor wordt gebruikt, hoe toestemming wordt gevraagd en hoe dubbele of ontbrekende daggegevens worden behandeld.

## W-07 — Instellingen voor calorieaannames

Een aparte pagina of een instellingenknop bovenaan de app toevoegen om de aannames voor de bewegings- en calorieverbruiksberekening te beheren. De instellingen moeten ten minste bevatten:

- het aantal kcal per stap;
- de kcal-waarde voor een sportsessie, die nu op de pagina **Doelstellingen** staat.

Bij het uitwerken bekijken we ook welke persoonlijke gegevens of instellingen de schattingen verbeteren, zoals lichaamsgewicht en eventueel de bron of datum waarop een instelling is aangepast. De plek en vorm (eigen pagina of knop bovenaan) worden bij het ontwerp gekozen.

**Status:** de instellingenpagina, de aanpasbare waarden en uitleg bij de resultaatberekening zijn geïmplementeerd en naar `main` gepusht.

## W-08 — Modernere vormgeving

De HTML-structuur en CSS van de app vernieuwen voor een modernere, samenhangende uitstraling. Daarbij blijft de bestaande functionaliteit behouden en blijft de app prettig bruikbaar op verschillende schermformaten.

**Status:** Metingen, Analyse en Doelstelling zijn vernieuwd en staan op `main`. De doelpagina heeft bovenaan doelinstelling en dagelijkse invoer, daaronder het compacte dagoverzicht en onderaan voortgangskaarten met inzichten naast de trendgrafiek. De kleuren sluiten aan op de blauwe vormgeving van Metingen en Analyse, met teal als accent. De PDF-export heeft twee paginabrede meettabellen, grafieken met waardelabels bij individuele meetpunten en een vernieuwd weekoverzicht.

## Nog uit te werken bij ontwerp

Bij het uitwerken van deze wensen bepalen we onder andere hoe de gebruiker AI-herkende receptinformatie kan controleren of corrigeren. Bij URL's kan ook blijken dat een website of video niet rechtstreeks uitleesbaar is; dat moet de app dan duidelijk melden.

## W-09 — Dagelijkse macro-inname bijhouden

- Koolhydraten, eiwitten en vetten in grammen tonen in het dagoverzicht en de dashboardkaart.
- Receptregistraties automatisch optellen bij handmatige voedingsinvoer.
- De mogelijkheid bieden om macro’s van handmatig geregistreerd eten in te voeren.
- De dagelijkse inname per macro vergelijken met instelbare persoonlijke richtwaarden en laten zien wanneer een richtwaarde is overschreden.
- Duidelijk aangeven wanneer oudere of handmatige registraties onvolledig zijn; ontbrekende voedingswaarden niet automatisch schatten.

**Status:** handmatige macro-invoer, optelling van receptmacro’s, instelbare dagrichtwaarden (startwaarden: 275 g koolhydraten, 130 g eiwitten en 75 g vetten) en de vier dagresultaten in het dagoverzicht en dashboard zijn geïmplementeerd en naar `main` gepusht. Groen betekent binnen de richtwaarde of een kcal-tekort, rood betekent een overschrijding of kcal-overschot en oranje betekent ontbrekende/onvolledige gegevens. Bij gedeeltelijke invoer blijft het bekende deel zichtbaar; ontbrekende waarden worden niet als nul geschat.

Prioriteiten en volgorde zijn nog niet vastgesteld.
