# Huidige functionaliteit en controlepunten

Dit document beschrijft het gedrag dat in de huidige code van de app is aangetroffen. Het dient als referentie voor refactoring: na wijzigingen vergelijken we de app met deze beschrijving. Waar gedrag een bekende beperking of een mogelijk probleem is, staat dat erbij; dat maakt het nog geen gewenste toekomstige werking.

## Aanmelden en gegevens

- De app gebruikt Google-aanmelding via Firebase Authentication.
- Zonder aangemelde gebruiker zijn de meet-, analyse- en doel-schermen verborgen.
- Metingen, doelen en daggegevens worden per Firebase-gebruikers-ID opgeslagen onder `metingen/<uid>`, `doel/<uid>` en `dagData/<uid>`.
- De app luistert naar wijzigingen in Firebase en ververst de bijbehorende lijsten en weergaven.
- De service worker wordt geregistreerd wanneer de browser die ondersteunt. Navigatieverzoeken gaan rechtstreeks naar het netwerk; andere succesvolle verzoeken binnen de scope kunnen in de cache terechtkomen.

**Controle:** meld aan, controleer dat de schermen en jouw gegevens verschijnen, meld af en controleer dat de gegevensschermen verborgen zijn. Meld opnieuw aan en controleer dat je gegevens terugkomen.

## Metingen

- Een meting heeft een datum en velden voor gewicht, BMI, vetpercentage, waterpercentage, spiermassa, spierscore, botmassa, kcal-behoefte, kJ-behoefte, leeftijd, viscerale vetscore en buikomvang.
- Vetmassa, vetvrije massa en watermassa worden afgeleid en niet rechtstreeks ingevoerd:
  - vetmassa = gewicht × vetpercentage ÷ 100;
  - vetvrije massa = gewicht − vetmassa;
  - watermassa = gewicht × waterpercentage ÷ 100.
- De berekende afgeleide waarden worden op één decimaal afgerond.
- De datum is verplicht. Bij het aanmaken wordt een tweede meting op dezelfde datum geweigerd.
- Een nieuwe meting krijgt een ID op basis van het huidige tijdstip. Bij bewerken blijft het bestaande ID behouden.
- Metingen kunnen via de historische keuzelijst of via de tabel worden bewerkt en verwijderd. Verwijderen vraagt om bevestiging.
- Het overzicht toont datum en gewicht, met paginering van tien regels.
- Een lege meting kan worden gereset met de knop **Reset**.

**Controle:** voeg een meting toe met gewicht en percentages; controleer de drie afgeleide waarden. Probeer dezelfde datum nogmaals toe te voegen. Bewerk daarna een bestaande meting en controleer dat deze niet als extra regel verschijnt. Verwijder ten slotte een testmeting.

## Analyse en grafieken

- De analyse bevat een enkele grafiek met een keuzelijst voor de meetvelden.
- De enkele grafiek toont metingen op datumvolgorde en bevat een voortschrijdend gemiddelde van maximaal drie waarden als verborgen trenddataset.
- Er is een gecombineerde grafiek waarin een of meer velden geselecteerd kunnen worden. Kcal en kJ krijgen een eigen rechteras.
- De grafieken kunnen opnieuw worden opgebouwd wanneer de analyseweergave wordt geopend of de pagina opnieuw zichtbaar wordt.
- PDF-export biedt een selectie van meetvelden voor grafieken. Het rapport bevat ook meetgegevens en wekelijkse kcal-grafieken voor beschikbare daggegevens uit ongeveer de laatste 30 dagen.

**Controle:** kies een ander veld, toon een gecombineerde grafiek met twee velden en controleer dat de assen/labels zichtbaar zijn. Exporteer een PDF met een selectie en controleer of meettabel en grafieken aanwezig zijn.

## Doel en daggegevens

- Het doel bestaat uit gewenst gewichtsverlies in kilogram, een startdatum en een instelbare kcal-waarde voor sport.
- Het totale doel wordt berekend als gewenst gewichtsverlies × 7000 kcal.
- Per datum kan de gebruiker kcal-inname, stappen en wel/geen sport opslaan.
- De berekening gebruikt de kcal-behoefte van de meest recente meting op of vóór die datum. Als er geen passende meting is, wordt de eerste meting gebruikt; zonder metingen is de basis 2000 kcal.
- Stapverbruik is `stappen × 0,04 kcal`. Sportverbruik is de ingestelde sportwaarde als sport is aangevinkt.
- Totaal verbruik = basisbehoefte + stapverbruik + sportverbruik.
- Verschil = kcal-inname − totaal verbruik. Een negatief verschil telt als kcal-tekort.
- Per datum wordt één dagrecord bijgehouden. Dagoverzicht en voortgang hebben paginering van tien regels.
- Het doeloverzicht toont voortgang, een cumulatieve trend, eenvoudige inzichten en een voorspelling wanneer er voldoende dagdata is.
- Daggegevens kunnen worden bewerkt of na bevestiging verwijderd.

**Controle:** stel een doel en startdatum in. Sla een dag op met kcal-inname, stappen en sport; controleer de berekening en het teken van het verschil. Bewerk dezelfde datum en controleer dat er één dagrecord blijft. Verwijder daarna een testdag.

## Back-up en gegevensuitwisseling

- **JSON export:** downloadt de meetgegevens als `metingen_backup.json`.
- **JSON import:** accepteert een lijst van meetobjecten met een positief, veilig geheel ID en een echte datum in `YYYY-MM-DD`-vorm. Dubbele ID's of ongeldige meetregels worden geweigerd. Een geslaagde import vervangt de meetgegevens van de aangemelde gebruiker; doelen en daggegevens blijven buiten deze JSON-import.
- **Excel export:** maakt een werkmap met de bladen `Metingen` en `Dagdata`.
- **Excel import:** leest bladen met exact die namen. Bestaande records op dezelfde datum worden bijgewerkt; nieuwe datums worden toegevoegd. Records waarvan de datum ontbreekt in het betreffende geïmporteerde blad worden verwijderd. De app toont na verwerking een melding.
- De Excel-import berekent de afgeleide velden voor daggegevens opnieuw op basis van de huidige metingen en doelinstellingen.
- **PDF export:** downloadt een gezondheidsrapport. **Mail PDF** downloadt eerst de PDF en opent daarna een e-mailconcept; de gebruiker voegt het bestand zelf toe.

**Controle:** maak vóór een import een export/back-up. Test JSON met een geldige kopie en met een ongeldige datum/ID. Test Excel eerst met een kopie en let erop dat ontbrekende datums in een geïmporteerd blad worden verwijderd.

## Bekende aandachtspunten in de huidige implementatie

Deze punten horen bij de huidige code en moeten bij de refactor expliciet worden bewaakt of verbeterd:

- Dezelfde Firebase-luisterfuncties worden bij iedere aanmeldstatus geregistreerd; bestaande luisterfuncties worden niet zichtbaar afgemeld.
- De lokale offline wachtrij bevat geen gebruikers-ID. Een item dat offline is aangemaakt kan daardoor worden gesynchroniseerd onder de gebruiker die op het moment van synchroniseren is aangemeld.
- `slaDagOp` zet de gedeelde `isSaving`-status voordat alle vroege stopvoorwaarden zijn afgehandeld. Bij ontbrekende aanmelding of datum kan die status vast blijven staan.
- Sommige weergave- en exportfuncties sorteren arrays die uit de gedeelde appstatus komen. De volgorde in geheugen kan daardoor veranderen.
- Tabellen en inzichten gebruiken op meerdere plaatsen `innerHTML` voor dynamische inhoud. Geïmporteerde of opgeslagen waarden moeten bij een refactor veilig als tekst worden weergegeven.
- Firebase-opslagbewerkingen zijn op veel plekken niet afgewacht; de interface kan daardoor succes tonen of resetten voordat een opslagfout zichtbaar wordt.
- De Excel-import kan gegevens verwijderen. Dit gedrag moet behouden blijven zolang dat de afgesproken synchronisatie is, maar moet altijd herkenbaar en veilig te controleren zijn.

## Aanpak voor controle na refactoring

1. Gebruik per onderwerp de bovenstaande controlepunten met testgegevens, niet met de enige kopie van echte gezondheidsgegevens.
2. Controleer invoer, bewerken, verwijderen, grafieken, doelberekening, exports, imports, aanmelden/afmelden en offline synchronisatie afzonderlijk.
3. Vergelijk ook databasepaden en record-ID's vóór en na wijzigingen.
4. Verwijder of wijzig een bestaand gedrag pas nadat we expliciet hebben vastgesteld dat het een fout is en wat het gewenste gedrag wordt.

