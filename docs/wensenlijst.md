# Wensenlijst

Ideeën voor toekomstige uitbreidingen. Dit document beschrijft gewenste mogelijkheden; het betekent niet dat ze al in de app bestaan.
De W-nummers zijn vaste verwijzingen; ze veranderen niet als we de wensen later anders rangschikken.

## W-01 — Recepten beheren

- Recepten zelf in de app kunnen invoeren, bewaren, bewerken en verwijderen.
- Recepten indelen in ontbijt, lunch en diner.
- Ingrediënten zoeken in de Nederlandstalige RIVM-NEVO-voedingsmiddelentabel, met gewicht of eenheid en berekende kcal, koolhydraten, eiwitten en vetten per recept en per portie.
- Afbeeldingen bij recepten kunnen bewaren en verkleinen om opslagruimte te besparen.
- Een gegeten aantal porties aan een datum toevoegen zonder de handmatige kcal-invoer of andere recepten te overschrijven.
- De NEVO-versie zichtbaar maken en een nieuwe officiële RIVM-dataset kunnen installeren.
- Een URL naar een receptpagina of een filmpje met een recept kunnen invoeren.
- AI de pagina of video laten analyseren, zodat ingrediënten en bereidingswijze worden herkend en als een eigen recept in de app worden opgeslagen.

De wens is om zowel zelf recepten toe te voegen als recepten uit online bronnen over te nemen. Het gaat om een opgegeven URL; de app hoeft dus niet zelf het internet af te zoeken naar recepten.

**Status:** de receptenpagina, handmatige invoer, productzoeker op basis van NEVO, macroberekening, receptfoto's en het optellen van porties bij daginvoer zijn lokaal uitgewerkt. Spraak- en URL/video-invoer blijven latere uitbreidingen. De eerste NEVO-ZIP moet na het aanpassen van Firebase Storage-regels via Instellingen worden geïnstalleerd. Lokale gebruikerscontrole moet nog plaatsvinden.

## W-02 — AI-afbeeldingen bij recepten

AI afbeeldingen laten genereren op basis van een recept:

- een afbeelding van het bereide eindresultaat;
- afbeeldingen van de tussenstappen tijdens de bereiding.

## W-03 — Eten inspreken en voedingswaarden analyseren

Via een knop kunnen inspreken wat er is gegeten. De app zet de spraak om naar tekst en analyseert de maaltijd. De analyse moet een schatting geven van de kcal-inname en de hoeveelheid koolhydraten, zodat dit bij de voedingsregistratie kan worden gebruikt.

## W-04 — Realistischere bewegingsanalyse

De berekening van verbruikte kcal door beweging realistischer maken en de huidige aannames beoordelen. Onder andere:

- klopt de huidige berekening van `0,04 kcal` per stap?
- is het aannemelijk dat een sportsessie `500 kcal` verbrandt?

De analyse moet duidelijk maken welke gegevens en aannames de schatting beïnvloeden, zodat de uitkomst beter bij de persoon en activiteit past.

## W-05 — Refactoring

De eerder besproken technische opschoning van de bestaande app: de code overzichtelijker en beter onderhoudbaar maken, met behoud van de huidige functionaliteit.

**Status:** de afgesproken eerste refactorreeks is uitgevoerd en lokaal gecontroleerd: controlepunten vastleggen, code opdelen in modules, weergave/sortering verbeteren, Firebase-luisterverbindingen en offline synchronisatie beheren, en opslagfouten afhandelen. Verdere onderhoudsverbeteringen kunnen later als aparte wensen worden toegevoegd.

## W-06 — Geautomatiseerde tests

Geautomatiseerde tests toevoegen voor belangrijke functies en berekeningen. De tests moeten automatisch worden uitgevoerd bij iedere push naar GitHub, zodat fouten snel zichtbaar worden.

## W-07 — Google Health-koppeling voor stappen

De app koppelen aan Google Health en automatisch het aantal stappen per dag ophalen en registreren.

**Nog uit te werken bij ontwerp:** bepalen welke Google-dienst of gezondheidsgegevenskoppeling hiervoor wordt gebruikt, hoe toestemming wordt gevraagd en hoe dubbele of ontbrekende daggegevens worden behandeld.

## W-08 — Instellingen voor calorieaannames

Een aparte pagina of een instellingenknop bovenaan de app toevoegen om de aannames voor de bewegings- en calorieverbruiksberekening te beheren. De instellingen moeten ten minste bevatten:

- het aantal kcal per stap;
- de kcal-waarde voor een sportsessie, die nu op de pagina **Doelstellingen** staat.

Bij het uitwerken bekijken we ook welke persoonlijke gegevens of instellingen de schattingen verbeteren, zoals lichaamsgewicht en eventueel de bron of datum waarop een instelling is aangepast. De plek en vorm (eigen pagina of knop bovenaan) worden bij het ontwerp gekozen.

Deze wens hangt samen met W-04: de instellingen moeten de berekening aanpasbaar maken en duidelijk tonen welke waarden de app gebruikt.

**Status:** de instellingenpagina en uitleg bij de resultaatberekening zijn lokaal uitgewerkt. Na succesvol opslaan verschijnt twee seconden een bevestiging. Wacht op lokale controle voordat deze wens als afgerond wordt gemarkeerd of naar GitHub wordt gepusht.

## W-09 — Modernere vormgeving

De HTML-structuur en CSS van de app vernieuwen voor een modernere, samenhangende uitstraling. Daarbij blijft de bestaande functionaliteit behouden en blijft de app prettig bruikbaar op verschillende schermformaten.

**Status:** Metingen, Analyse en Doelstelling zijn vernieuwd en staan op `main`. De doelpagina heeft bovenaan doelinstelling en dagelijkse invoer, daaronder het compacte dagoverzicht en onderaan voortgangskaarten met inzichten naast de trendgrafiek. De kleuren sluiten aan op de blauwe vormgeving van Metingen en Analyse, met teal als accent. De PDF-export heeft twee paginabrede meettabellen, grafieken met waardelabels bij individuele meetpunten en een vernieuwd weekoverzicht.

## Nog uit te werken bij ontwerp

Bij het uitwerken van deze wensen bepalen we onder andere hoe receptgegevens en porties worden vastgelegd, hoe de gebruiker AI-herkende informatie kan controleren of corrigeren, en welke persoonlijke gegevens nodig zijn voor voedings- en bewegingsschattingen. Bij URL's kan ook blijken dat een website of video niet rechtstreeks uitleesbaar is; dat moet de app dan duidelijk melden.

## W-10 — Dagelijkse macro-inname bijhouden

- Koolhydraten, eiwitten en vetten in grammen tonen in het dagoverzicht en de dashboardkaart.
- Receptregistraties automatisch optellen bij handmatige voedingsinvoer.
- De mogelijkheid bieden om macro’s van handmatig geregistreerd eten in te voeren.
- De dagelijkse inname per macro vergelijken met instelbare persoonlijke richtwaarden en laten zien wanneer een richtwaarde is overschreden.
- Duidelijk aangeven wanneer oudere of handmatige registraties onvolledig zijn; ontbrekende voedingswaarden niet automatisch schatten.

**Status:** de invoervelden, optelling van receptmacro’s, instelbare dagrichtwaarden (startwaarden: 275 g koolhydraten, 130 g eiwitten en 75 g vetten), en vier gekleurde dagresultaten in het dagoverzicht en dashboard zijn lokaal uitgewerkt. Groen betekent binnen de richtwaarde of een kcal-tekort, rood betekent een overschrijding of kcal-overschot en oranje betekent ontbrekende/onvolledige gegevens. Bij gedeeltelijke invoer blijft het bekende deel zichtbaar; ontbrekende waarden worden niet als nul geschat. Wacht op lokale controle voordat de huidige wijzigingen naar GitHub worden gepusht.

Prioriteiten en volgorde zijn nog niet vastgesteld.
