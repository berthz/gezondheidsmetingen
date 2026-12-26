# Wensenlijst

Deze lijst bevat werk dat nog niet in de app zit. Afgeronde wensen staan onderaan als korte historie. De nummers van open wensen sluiten op elkaar aan; als wensen worden toegevoegd of afgerond, nummeren we de open lijst opnieuw.

## Open wensen

### W-01 — Recept uit een filmpje halen

- Een URL naar een receptvideo invoeren en waar mogelijk gesproken tekst en zichtbare bereidingsstappen laten analyseren.
- De app maakt een concept met ingrediënten, hoeveelheden, stappen en onzekerheden die extra controle nodig hebben.
- De gebruiker controleert het concept en de NEVO-koppelingen voordat het wordt opgeslagen.

### W-02 — AI-afbeeldingen bij recepten (deels afgerond)

- **Al beschikbaar:** een AI-afbeelding van het gerecht laten maken vanuit de recepteditor, het voorbeeld bekijken en de afbeelding bij het recept opslaan. AI-afbeeldingen zijn als zodanig herkenbaar en worden verkleind voordat ze naar Firebase Storage gaan.
- **Nog open:** optioneel afbeeldingen van belangrijke bereidingsstappen laten maken.

### W-03 — CSS opschonen en opdelen

- De centrale stylesheet is inmiddels ruim 3.200 regels lang.
- CSS opdelen in logisch georganiseerde bestanden of modules, bijvoorbeeld per pagina of component.
- Dubbele en verouderde regels en onnodige overschrijvingen opsporen en verwijderen.
- De bestaande vormgeving, responsiviteit en werking behouden en na elke stap de relevante schermen controleren.

### W-04 — Geautomatiseerde tests en controles bij wijzigingen

- Geautomatiseerde tests toevoegen voor belangrijke berekeningen, validatie en gegevensverwerking.
- Een GitHub Actions-workflow instellen die relevante controles uitvoert bij een push en bij een pull request.
- Een wijziging kan pas naar `main` worden samengevoegd als de controles slagen; de gebruiker beoordeelt de pull request.

### W-05 — Veelgebruikte producten en maaltijden sneller registreren

- Favorieten en recent gebruikte NEVO-producten en eigen producten tonen.
- Veelgebruikte combinaties als een snelle maaltijd of vaste registratie kunnen bewaren.
- Hoeveelheden en eenheden vooraf invullen, maar vóór opslaan laten controleren.

### W-06 — AI-weekmenu, meal prepping en boodschappenlijst (deels afgerond)

- **Al beschikbaar:** de pagina **Recepten ontdekken** kan losse receptvoorstellen zoeken op basis van een opdracht, zelf aanpasbare filters en optioneel het smaakprofiel. Je kunt direct starten of een opdracht plannen zodat deze ook draait wanneer je app gesloten is. Voorstellen blijven apart totdat je ze zelf aan je recepten toevoegt.
- **Nog open:** een voorstel omzetten in een compleet weekmenu met dagen, maaltijdmomenten, porties en voedingswaarden; gerechten vervangen en het menu aanpassen voordat je het bewaart.
- Recepten aan dagen en maaltijdmomenten koppelen in een weekoverzicht. Porties en hoeveelheden worden aangepast aan het aantal eters en de gekozen planning.
- Een meal-prep-plan maken voor een gekozen kookdag, bijvoorbeeld zaterdag of zondag. Het plan groepeert voorbereidingen en kookstappen, geeft een logische volgorde en schat de benodigde totale voorbereidingstijd.
- Per recept aangeven wat vooraf kan worden bereid en wat geschikt is om in te vriezen. Ingevroren porties kunnen met datum en aantal worden bijgehouden, zodat ze later aan een maaltijd kunnen worden toegewezen.
- Vanuit het goedgekeurde menu en de meal-prep-planning één boodschappenlijst maken door dezelfde ingrediënten samen te voegen en hoeveelheden op te tellen. Reeds aanwezige voorraad kan later van de benodigde hoeveelheid worden afgetrokken.
- Producten op de lijst kunnen afvinken en de weekplanning, kookvolgorde en boodschappenlijst prettig op een telefoon gebruiken.

### W-07 — Toegankelijkheids- en gebruikscontrole

- De belangrijkste schermen controleren op bediening met toetsenbord, duidelijke focus, labels voor schermlezers, contrast en voldoende grote tikvlakken.
- De invoer en navigatie op kleine telefoons controleren, inclusief lange productnamen, foutmeldingen en lege toestanden.
- Bevindingen omzetten in kleine verbeteringen zonder de bestaande visuele lijn te verliezen.

Prioriteiten en uitvoervolgorde zijn nog niet vastgesteld. De grootste open onderdelen zijn W-03 (CSS opschonen), W-04 (geautomatiseerde controles), W-06 (weekmenu en meal prepping) en W-07 (toegankelijkheid). W-01 (video-import) en W-05 (sneller dagelijks registreren) zijn aanvullende verbeteringen.

## Afgerond of uitgewerkt

- **NEVO en omrekening:** alternatieve namen beheren, samengestelde namen zoeken en unieke matches automatisch koppelen. Standaardmaten en dichtheden voor cups, lepels, ml en stuks zijn instelbaar; de app vult geschatte omrekeningen automatisch in.

- **Recepten en NEVO:** recepten aanmaken, bekijken, bewerken en verwijderen; NEVO-producten zoeken en eigen voedingsmiddelen opslaan; voedingswaarden per ingrediënt, per portie en voor het volledige gerecht berekenen; een gegeten aantal porties naar verhouding aan een dag toevoegen; receptafbeeldingen opslaan.
- **AI-receptafbeeldingen:** vanuit de recepteditor een gerechtfoto laten genereren, het voorbeeld beoordelen en de foto bij het recept opslaan. Het maken van stap-voor-stap afbeeldingen blijft open onder W-02.
- **Eten inspreken en maaltijdfoto’s:** eten inspreken of tekst typen en AI producten/hoeveelheden laten herkennen. Foto’s analyseren kan met meerdere modelkeuzes; de app zoekt eerst NEVO/eigen producten en daarna online voedingsbronnen en kan ontbrekende waarden schatten. De uitkomst wordt aan de dag toegevoegd, met bron- en schattingsinformatie; de geregistreerde lijst kan daarna worden aangepast. Fotoanalyse kan automatisch eigen producten aanmaken.
- **Recept overnemen van een website:** de code staat op `main`; na deployment van `createRecipeDraftFromUrl`, `createRecipeDraft` en Hosting kun je via **Nieuw recept** een URL invoeren. De app probeert de pagina rechtstreeks uit te lezen en gebruikt bij een blokkade online zoeken naar exact die bronlink. Amerikaanse/Britse maten worden waar mogelijk omgerekend; de bronmaat en eventuele schatting blijven in het concept zichtbaar. Een Nederlandse NEVO-zoekterm wordt per ingrediënt klaargezet en een gevonden bronafbeelding wordt meegenomen als die beschikbaar is. De app toont een controleerbaar concept; ingrediënten worden pas na jouw koppeling aan NEVO of eigen producten doorgerekend en het recept wordt pas opgeslagen na jouw actie. Als de bron niet betrouwbaar kan worden uitgelezen, kun je de recepttekst zelf plakken.
- **Spraak voor receptconcepten:** een recept inspreken of typen en daar via de beveiligde Firebase-functie een controleerbaar AI-concept van laten maken. Ingrediënten moeten daarna in de editor aan NEVO of eigen producten worden gekoppeld. Dit staat los van eten inspreken of een maaltijd fotograferen voor de dagregistratie.
- **Google Health-stappensynchronisatie:** Fitbit/Google Health koppelen, stappen handmatig synchroniseren en automatisch laten ophalen aan het einde van de dag met een latere bijwerking. Het opgehaalde dagtotaal vervangt handmatig ingevoerde stappen en behoudt de overige daggegevens.
- **Dagelijkse macro’s en instellingen:** handmatige kcal en macro’s registreren, receptwaarden erbij optellen, dagrichtwaarden instellen en resultaten in het dagoverzicht en dashboard tonen.
- **Calorie-instellingen:** kcal per stap en per sportsessie beheren, met uitleg bij de berekening.
- **Vormgeving:** de pagina’s Metingen, Analyse en Doelstelling en de PDF-export zijn vernieuwd voor desktop en mobiel.
- **Eerdere JavaScript-refactor:** de eerste opschoning en opsplitsing van JavaScript in modules is uitgevoerd. W-03 gaat specifiek over de nog niet uitgevoerde CSS-opschoning.

Deze afgeronde onderdelen zijn volgens de projectgeschiedenis naar `main` gepusht. Zie ook [huidige-functionaliteit.md](huidige-functionaliteit.md) en [README.md](../README.md).
