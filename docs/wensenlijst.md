# Wensenlijst

Deze lijst bevat werk dat nog niet in de app zit. Afgeronde wensen staan onderaan als korte historie. De nummers van open wensen sluiten op elkaar aan; als wensen worden toegevoegd of afgerond, nummeren we de open lijst opnieuw.

## Open wensen

### W-01 — Recept overnemen van een website

- Een URL naar een specifieke receptpagina invoeren.
- AI haalt waar mogelijk titel, beschrijving, porties, bereidingstijd, ingrediënten en stappen uit de pagina.
- De app toont eerst een controleerbaar concept. De gebruiker corrigeert de gegevens en koppelt ingrediënten aan NEVO of eigen producten voordat het recept wordt opgeslagen.
- De bronlink blijft bij het recept zichtbaar. Als de site niet uitleesbaar is, geeft de app dat aan en kan de gebruiker de recepttekst zelf plakken.

### W-02 — Recept uit een filmpje halen

- Een URL naar een receptvideo invoeren en waar mogelijk gesproken tekst en zichtbare bereidingsstappen laten analyseren.
- De app maakt een concept met ingrediënten, hoeveelheden, stappen en onzekerheden die extra controle nodig hebben.
- De gebruiker controleert het concept en de NEVO-koppelingen voordat het wordt opgeslagen.

### W-03 — AI-afbeeldingen bij recepten

- Een afbeelding van het bereide gerecht laten genereren.
- Optioneel afbeeldingen van belangrijke bereidingsstappen laten maken.
- Afbeeldingen comprimeren voordat ze in Firebase Storage worden bewaard; duidelijk tonen welke afbeeldingen door AI zijn gemaakt.

### W-04 — Eten inspreken en voedingswaarden schatten

- Via een microfoonknop inspreken wat er is gegeten; de spraak wordt tekst.
- AI zet de tekst om in herkenbare producten en hoeveelheden en geeft een schatting van kcal, koolhydraten, eiwitten en vetten.
- De gebruiker controleert of corrigeert producten en hoeveelheden voordat de registratie aan de dag wordt toegevoegd.
- Schattingen duidelijk onderscheiden van berekende waarden uit NEVO of eigen productgegevens.

### W-05 — CSS opschonen en opdelen

- De centrale stylesheet is inmiddels ruim 3.200 regels lang.
- CSS opdelen in logisch georganiseerde bestanden of modules, bijvoorbeeld per pagina of component.
- Dubbele en verouderde regels en onnodige overschrijvingen opsporen en verwijderen.
- De bestaande vormgeving, responsiviteit en werking behouden en na elke stap de relevante schermen controleren.

### W-06 — Geautomatiseerde tests en controles bij wijzigingen

- Geautomatiseerde tests toevoegen voor belangrijke berekeningen, validatie en gegevensverwerking.
- Een GitHub Actions-workflow instellen die relevante controles uitvoert bij een push en bij een pull request.
- Een wijziging kan pas naar `main` worden samengevoegd als de controles slagen; de gebruiker beoordeelt de pull request.

### W-07 — Stappen automatisch ophalen

- De lokale app en Firebase-backend bevatten nu een Google Health-koppeling voor dagelijkse stappentotalen van Google Health/een gekoppelde Fitbit.
- Google Health-toestemming, versleutelde opslag van de koppeltoken en handmatig synchroniseren van vandaag en gisteren zijn uitgewerkt.
- Een automatische synchronisatie is gepland voor 23:55 en een laatste bijwerking voor de vorige dag om 03:15 (tijdzone Europe/Amsterdam).
- Een opgehaald totaal vervangt het handmatig ingevoerde stappenaantal van die datum; overige daggegevens blijven behouden.
- Nog nodig om deze wens af te ronden: Google Cloud OAuth/API-instellingen invullen, Firebase secrets instellen, functies publiceren en de koppeling met echte Fitbit-data controleren. De automatische planning werkt pas nadat die backend is gepubliceerd.

### W-08 — Veelgebruikte producten en maaltijden sneller registreren

- Favorieten en recent gebruikte NEVO-producten en eigen producten tonen.
- Veelgebruikte combinaties als een snelle maaltijd of vaste registratie kunnen bewaren.
- Hoeveelheden en eenheden vooraf invullen, maar vóór opslaan laten controleren.

### W-09 — AI-weekmenu, meal prepping en boodschappenlijst

- Een AI-assistent stelt een weekmenu voor op basis van ingestelde voorkeuren, gerechten die je lekker vindt of vermijdt, gewenste porties, beschikbare tijd en eventuele kcal- en macrodoelen. Allergieën en dieetwensen moeten als harde randvoorwaarden worden behandeld.
- Het voorstel toont per dag en maaltijd het recept, de porties en de berekende voedingswaarden. Jij kunt gerechten vervangen of het menu aanpassen voordat je het bewaart.
- Recepten aan dagen en maaltijdmomenten koppelen in een weekoverzicht. Porties en hoeveelheden worden aangepast aan het aantal eters en de gekozen planning.
- Een meal-prep-plan maken voor een gekozen kookdag, bijvoorbeeld zaterdag of zondag. Het plan groepeert voorbereidingen en kookstappen, geeft een logische volgorde en schat de benodigde totale voorbereidingstijd.
- Per recept aangeven wat vooraf kan worden bereid en wat geschikt is om in te vriezen. Ingevroren porties kunnen met datum en aantal worden bijgehouden, zodat ze later aan een maaltijd kunnen worden toegewezen.
- Vanuit het goedgekeurde menu en de meal-prep-planning één boodschappenlijst maken door dezelfde ingrediënten samen te voegen en hoeveelheden op te tellen. Reeds aanwezige voorraad kan later van de benodigde hoeveelheid worden afgetrokken.
- Producten op de lijst kunnen afvinken en de weekplanning, kookvolgorde en boodschappenlijst prettig op een telefoon gebruiken.
- De AI toont eerst een voorstel en voert geen wijzigingen in de weekplanning of boodschappenlijst door zonder jouw bevestiging.

### W-10 — Toegankelijkheids- en gebruikscontrole

- De belangrijkste schermen controleren op bediening met toetsenbord, duidelijke focus, labels voor schermlezers, contrast en voldoende grote tikvlakken.
- De invoer en navigatie op kleine telefoons controleren, inclusief lange productnamen, foutmeldingen en lege toestanden.
- Bevindingen omzetten in kleine verbeteringen zonder de bestaande visuele lijn te verliezen.

Prioriteiten en uitvoervolgorde zijn nog niet vastgesteld. Mijn eerste advies is W-06 op te pakken vóór grotere refactors of nieuwe AI-functies. Daarna zijn W-08 (sneller dagelijks registreren) en W-10 (toegankelijkheid en mobiel gebruik) logische verbeteringen voor dagelijks gebruik. W-01 en W-02 zijn grotere uitbreidingen; die vragen om broncontrole, duidelijke onzekerheidsmeldingen en een bevestigingsstap.

## Afgerond en al beschikbaar

- **Recepten en NEVO:** recepten aanmaken, bekijken, bewerken en verwijderen; NEVO-producten zoeken en eigen voedingsmiddelen opslaan; voedingswaarden per ingrediënt, per portie en voor het volledige gerecht berekenen; een gegeten aantal porties naar verhouding aan een dag toevoegen; receptafbeeldingen opslaan.
- **Spraak voor receptconcepten:** een recept inspreken of typen en daar via de beveiligde Firebase-functie een controleerbaar AI-concept van laten maken. Ingrediënten moeten daarna in de editor aan NEVO of eigen producten worden gekoppeld. Dit is iets anders dan W-04, dat gaat over inspreken wat al gegeten is.
- **Dagelijkse macro’s en instellingen:** handmatige kcal en macro’s registreren, receptwaarden erbij optellen, dagrichtwaarden instellen en resultaten in het dagoverzicht en dashboard tonen.
- **Calorie-instellingen:** kcal per stap en per sportsessie beheren, met uitleg bij de berekening.
- **Vormgeving:** de pagina’s Metingen, Analyse en Doelstelling en de PDF-export zijn vernieuwd voor desktop en mobiel.
- **Eerdere JavaScript-refactor:** de eerste opschoning en opsplitsing van JavaScript in modules is uitgevoerd. W-05 gaat specifiek over de nog niet uitgevoerde CSS-opschoning.

Deze afgeronde onderdelen zijn volgens de projectgeschiedenis naar `main` gepusht. Zie ook [huidige-functionaliteit.md](huidige-functionaliteit.md) en [README.md](../README.md).
