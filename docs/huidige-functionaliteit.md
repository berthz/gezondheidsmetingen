# Huidige functionaliteit en controlepunten

Dit document beschrijft het gedrag dat in de huidige code van de app is aangetroffen. Het dient als referentie voor refactoring: na wijzigingen vergelijken we de app met deze beschrijving. Waar gedrag een bekende beperking of een mogelijk probleem is, staat dat erbij; dat maakt het nog geen gewenste toekomstige werking.

## Aanmelden en gegevens

- De app gebruikt Google-aanmelding via Firebase Authentication.
- Zonder aangemelde gebruiker zijn de meet-, analyse- en doel-schermen verborgen.
- Metingen, doelen, calorie-instellingen en daggegevens worden per Firebase-gebruikers-ID opgeslagen onder `metingen/<uid>`, `doel/<uid>`, `instellingen/<uid>` en `dagData/<uid>`.
- De app luistert naar wijzigingen in Firebase en ververst de bijbehorende lijsten en weergaven. De luisterverbindingen worden bij accountwissel of uitloggen opgeruimd.
- Bij uitloggen worden de lokale gegevens van die gebruiker uit de appstatus en de schermen gewist.
- Firebase-opslagbewerkingen worden afgewacht. Als een opslag- of verwijderbewerking mislukt, krijgt de gebruiker een melding.
- De service worker wordt geregistreerd wanneer de browser die ondersteunt. Navigatieverzoeken gaan rechtstreeks naar het netwerk; andere succesvolle verzoeken binnen de scope kunnen in de cache terechtkomen.

**Controle:** meld aan, controleer dat de schermen en jouw gegevens verschijnen, meld af en controleer dat de gegevensschermen verborgen zijn. Meld opnieuw aan en controleer dat je gegevens terugkomen.

## Metingen

- Het metingenscherm begint met samenvattingskaarten voor het laatste gewicht, gewichtsdoelvoortgang en de dagbalans.
- Een gewichtsgrafiek toont maximaal de twintig meest recente metingen met een ingevuld gewicht.
- Het dagoverzicht vergelijkt kcal-inname met totaal verbruik in twee visuele balken en toont daarnaast stappen en actief verbruik (stappen en eventueel sport). Totaal verbruik is inclusief de kcal-behoefte uit de meting.
- Een tabel toont de vijf meest recente meetregels met datum, gewicht, BMI en vetpercentage. Daaronder staan het invoerformulier met alle beschikbare invoervelden, een historische selectie met een korte preview en bewerk-/verwijderacties, en de volledige metingentabel met zoeken, filteren op jaar, paginering en directe bewerk-/verwijderacties.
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

**Controle:** voeg een meting toe met gewicht en percentages; controleer de drie afgeleide waarden, dashboardkaarten, trendgrafiek en lijst met recente metingen. Probeer dezelfde datum nogmaals toe te voegen. Bewerk daarna een bestaande meting en controleer dat deze niet als extra regel verschijnt. Verwijder ten slotte een testmeting en controleer of het dashboard bijwerkt.

## Analyse en grafieken

- De analyse bevat een enkele grafiek met een keuzelijst voor de meetvelden.
- De enkele grafiek toont metingen op datumvolgorde en toont de waarde bij elk geldig individueel meetpunt. De waarden blijven ook zichtbaar in de vernieuwde grafiekstijl. De grafiek bevat een voortschrijdend gemiddelde van maximaal drie waarden als verborgen trenddataset.
- Er is een gecombineerde grafiek waarin een of meer velden geselecteerd kunnen worden. Kcal en kJ krijgen een eigen rechteras.
- De gecombineerde grafiek toont de waarde bij het meest recente geldige meetpunt van iedere geselecteerde reeks.
- De analysepagina groepeert grafiekbediening, PDF-export en JSON-/Excel-back-up in aparte secties. Importknoppen tonen de geselecteerde bestandsnaam.
- De grafieken kunnen opnieuw worden opgebouwd wanneer de analyseweergave wordt geopend of de pagina opnieuw zichtbaar wordt.
- Metingen, dagoverzicht, eigen producten en recepten gebruiken dezelfde paginabalk: maximaal negen paginanummers op laptop (vier links en rechts van de huidige pagina) en vijf op mobiel (twee links en rechts). `««` en `»»` springen naar de eerste en laatste pagina. De paginagrootte blijft per lijst ingesteld: tien metingen/dagen, twintig/veertig/tachtig eigen producten of twaalf recepten.
- PDF-export biedt een selectie van meetvelden voor grafieken. Het meetoverzicht is verdeeld over twee paginabrede tabellen; afgeleide meetwaarden worden volgens dezelfde formules als in de app berekend. De geselecteerde grafieken tonen een waarde bij elk geldig individueel meetpunt. Het rapport bevat ook wekelijkse grafieken voor beschikbare kcal-inname en totaal verbruik uit ongeveer de laatste 30 dagen.

**Controle:** kies een ander veld, toon een gecombineerde grafiek met twee velden en controleer dat de assen/labels zichtbaar zijn. Exporteer een PDF met een selectie en controleer of meettabel en grafieken aanwezig zijn.

## Recepten

- Een aparte sectie **Voeding** bevat de pagina **Recepten**. Op desktop staan Gezondheid en Voeding als groepen in de zijbalk; op telefoons wisselt de bovenste sectiekeuze tussen de onderdelen en toont de onderste navigatie alleen de pagina's van het gekozen onderdeel.
- Recepten hebben een titel, maaltijdtype (ontbijt, lunch of diner), beschrijving, portieaantal, voorbereidingstijd, bereidingstijd, benodigde apparaten, bereidingsstappen en maximaal vijf afbeeldingen.
- Receptcategorieën kunnen worden toegevoegd, hernoemd, met slepen gesorteerd en verwijderd. De categorievolgorde kan ook met de pijltoetsen worden aangepast wanneer de sleepgreep focus heeft. Bij verwijderen kun je de recepten uit die categorie eerst naar een andere categorie verplaatsen. De ingestelde volgorde wordt gebruikt in de categorieknoppen en de recepteditor.
- De receptenlijst toont maximaal twaalf recepten per pagina. De paginanummers schuiven mee met de huidige pagina: maximaal negen nummers op laptop (vier ervoor en erna) en vijf op mobiel (twee ervoor en erna). De dubbele punthaken springen naar de eerste of laatste pagina. Zoeken en categoriefilters beginnen opnieuw op pagina één.
- Afbeeldingen worden in de browser naar WebP verkleind, maximaal 1.200 pixels aan de langste zijde en ongeveer 600 KB per afbeelding, voordat ze naar Firebase Storage worden geüpload.
- In de recepteditor kan AI een afbeelding van het gerecht maken. Je ziet eerst een voorbeeld; de afbeelding wordt pas met het recept opgeslagen wanneer je het recept opslaat. AI-afbeeldingen zijn als zodanig gelabeld. Afbeeldingen van afzonderlijke bereidingsstappen worden nog niet gegenereerd.
- Een recept kan ingrediënten uit de geïnstalleerde NEVO-productlijst of eigen voedingsmiddelen bevatten. Productwaarden blijven aan hun bron en versie gekoppeld. De app vult een geschatte omrekening voor ml, cups, lepels en stuks automatisch in wanneer de productbasis afwijkt. Je kunt de omrekening per regel aanpassen.
- Een opgeslagen recept kan als ingrediënt worden toegevoegd via **Zoek een product of eigen recept** in een ingrediëntregel, of via **Zoek een eigen recept als ingrediënt**. Kies het recept en stel het aantal hele of gedeeltelijke porties in. Het huidige recept en recepten die een kringverwijzing zouden maken zijn uitgesloten. De app bewaart een momentopname van de voedingswaarden en onderliggende ingrediënten. In de editor en receptweergave zijn de ingrediënten uitklapbaar. Bij een gewijzigd basisrecept verschijnt een melding; kies in de editor **Bijwerken vanuit basisrecept** om de momentopname te vernieuwen. Bestaande dagregistraties veranderen hierdoor niet.
- Een recept kan zichzelf ook via andere recepten niet bevatten. Een basisrecept dat nog door een ander recept wordt gebruikt, kan pas worden verwijderd nadat die koppelingen zijn weggehaald. Bij toevoegen aan een dag worden de onderliggende ingrediënten naar het gegeten aantal porties uitgesplitst.
- Een unieke exacte naam wordt automatisch gekoppeld bij overname of invoer. Dit wordt opnieuw geprobeerd wanneer de NEVO-lijst beschikbaar komt. Meerdere gelijkwaardige matches blijven ter keuze. Een gekoppeld product en een positieve hoeveelheid zijn nodig om het recept op te slaan.
- Kcal, koolhydraten, eiwitten en vetten worden op basis van de ingrediënthoeveelheden berekend voor het hele gerecht en per portie.
- In **Nieuw recept** kan een URL van een receptpagina worden ingevoerd. De Firebase-functie probeert de pagina eerst rechtstreeks op te halen en laat AI de pagina-inhoud omzetten naar een concept. Als de site die serveraanvraag blokkeert of geen leesbare pagina teruggeeft, probeert de functie met online zoeken uitsluitend de opgegeven bron-URL te vinden en de receptgegevens daaruit te halen. AI geeft ook een Nederlandse NEVO-zoekterm per ingrediënt mee om automatische koppeling en productzoeken te versnellen. Amerikaanse/Britse maten worden waar mogelijk naar metrische hoeveelheden omgezet; het concept toont de bronmaat en een notitie bij een omrekening of schatting. Als het recept niet betrouwbaar kan worden geverifieerd, volgt een foutmelding met het verzoek de ingrediënten en stappen zelf te plakken; er wordt dan geen recept opgeslagen.
- Als de bronpagina een herkenbare receptafbeelding heeft, probeert de functie die ook op te halen. Een mislukte afbeeldingsdownload verhindert het receptconcept niet. De gebruiker controleert en bewerkt het concept in de editor en slaat het recept zelf op; de bronlink blijft bij het receptconcept/recept beschikbaar.
- URL-import gebruikt dezelfde Firebase Secret Manager-sleutel `OPENAI_API_KEY` als de andere AI-receptfuncties. De webzoekterugval wordt alleen aangeroepen als rechtstreeks ophalen van de pagina mislukt.
- Een receptportie wordt als afzonderlijke registratie aan een datum toegevoegd. De daginname bestaat uit handmatig ingevoerde kcal plus de kcal van receptregistraties. Het opslaan van een daginvoer behoudt de recepten; het toevoegen van een recept behoudt de handmatige invoer en eerdere recepten.
- Receptregistraties kunnen afzonderlijk worden verwijderd. De app rekent het dagtotaal daarna opnieuw uit. Een registratie bewaart de voedingswaarden van het moment waarop deze werd toegevoegd.
- Recepten en eigen voedingsmiddelen staan per gebruiker in Realtime Database. Afbeeldingen, het oorspronkelijke NEVO-ZIP-bestand en de doorzoekbare NEVO-productlijst staan per gebruiker in Firebase Storage. De lijst wordt lokaal gecachet voor direct zoeken.
- Een nieuwe NEVO-versie wordt niet automatisch bij elke zoekopdracht opgehaald. De gebruiker opent de officiële RIVM-downloadpagina, kiest de ZIP onder Voedingsmiddelen en installeert deze. De actuele versie en het aantal producten worden daarna getoond.
- De eerste NEVO-lijst wordt pas actief nadat de Storage-regels zijn ingesteld en het ZIP-bestand via Voedingsmiddelen is geüpload. De bestaande Firebase database-regels moeten ook de nieuwe recepten- en productpaden toestaan.

**Lokale controle na inrichting:** installeer de NEVO-ZIP, zoek een Nederlands product, maak een recept met twee ingrediënten, controleer de waarden per portie, voeg een deel van een portie toe aan een datum met bestaande handmatige kcal en een eerder recept, sla de dagelijkse invoer op en verwijder daarna één receptregistratie. Controleer dat de drie bijdragen en het totaal kloppen. Controleer ook een foto-upload, de NEVO-versieweergave en URL-import met een publiek toegankelijke receptpagina. Test de zoekterugval met een bron die rechtstreekse uitlezing blokkeert; controleer dat het resultaat een concept blijft en dat de bronafbeelding optioneel is.

## Voedingsmiddelen, zoeken en omrekenen

- **Voedingsmiddelen** bevat eigen producten, de NEVO-installatie en beheer van alternatieve NEVO-namen. Aliassen worden per gebruiker bewaard. Bij een nieuwe NEVO-versie blijven ze alleen actief als code, officiële naam en basis overeenkomen; anders is controle nodig.
- De gedeelde zoekfunctie negeert hoofdletters en accenten. Ze herkent ook bepaalde gescheiden of omgekeerde samenstellingen, zoals `bloemkool` en `kool bloem`, en bijvoeglijke vormen zoals `zwarte peper` en `peper zwart`. Bereidingsvormen blijven onderscheiden. Zoekresultaten met andere namen zijn geen automatische exacte match.
- De recepteditor gebruikt een naamindex voor unieke exacte matches, ook na het laden van de productlijst. Een unieke officiële exacte naam krijgt voorrang op een gelijknamig eigen product. Bij meerdere officiële exacte matches kiest de gebruiker zelf.
- Onder **Instellingen → Omrekening van ingrediënten** staan de inhoud van de Amerikaanse cup, Britse imperial cup, eetlepel en theelepel, geschatte dichtheden per productgroep, een algemene dichtheid en een standaardgewicht voor onbekende stuks. De instellingen worden per gebruiker opgeslagen onder `instellingen/<uid>/foodConversions`.
- De gedeelde berekening gebruikt de productbasis (g of ml), de gekozen eenheid en waar mogelijk een geschatte dichtheid. Voor volumes naar gram is de factor inhoud in ml × dichtheid in g/ml. Voor onbekende producten geldt de algemene dichtheid. Een bekende stukmaat of een online voorgestelde maat kan voorrang krijgen. Dit zijn schattingen; de gebruiker kan een individuele omrekening aanpassen. Bestaande opgeslagen registraties worden niet automatisch herberekend.

## Doel en daggegevens

- De doelpagina groepeert doelinstelling en dagelijkse invoer bovenaan, het volledige dagoverzicht daaronder en voortgangskaarten onderaan. De donut toont het voortgangspercentage in het midden. De rechterzijde toont doelgewicht, totaal tekort, startdatum en een samenvatting van de behaalde voortgang. De kaart **Voortgang over tijd** toont drie inzichten naast de blauwe cumulatieve trendgrafiek; een beschikbare datumprognose staat direct onder de grafiek.
- Het doel bestaat uit gewenst gewichtsverlies in kilogram en een startdatum.
- De pagina **Instellingen**, bereikbaar via de knop naast Login/Logout, beheert kcal per stap en de standaard kcal per sportsessie. De bestaande sportwaarde uit het doel wordt gebruikt als beginwaarde totdat de nieuwe instelling is opgeslagen.
- Het totale doel wordt berekend als gewenst gewichtsverlies × 7000 kcal.
- Per datum kan de gebruiker handmatige kcal-inname, handmatige grammen koolhydraten/eiwitten/vetten, stappen en wel/geen sport opslaan. Kcal en macro’s van receptregistraties worden automatisch opgeteld bij de handmatige waarden.
- Het dagoverzicht en de dashboardkaart tonen dagelijkse kcal- en macro-inname, stappen en activiteit. De resultaatweergave toont kcalbalans en inname tegenover instelbare macrodagrichtwaarden in vier compacte tegels. Groen betekent binnen de richtwaarde of een kcal-tekort, rood betekent een overschrijding of kcal-overschot en oranje betekent ontbrekende/onvolledige gegevens. Bij gedeeltelijke invoer toont de app het bekende deel met een melding; ontbrekende macro’s worden niet als nul geschat.
- Het dagoverzicht toont actief verbruik (stappen plus sport), een compacte tekort-/overschotbadge en een uitlegknop voor de volledige berekening.
- De berekening gebruikt de kcal-behoefte van de meest recente meting op of vóór die datum. Als er geen passende meting is, wordt de eerste meting gebruikt; zonder metingen is de basis 2000 kcal.
- Stapverbruik is `stappen × ingestelde kcal per stap`. Sportverbruik is de ingestelde standaardwaarde als sport is aangevinkt.
- Totaal verbruik = basisbehoefte + stapverbruik + sportverbruik.
- Verschil = kcal-inname − totaal verbruik. Een negatief verschil telt als kcal-tekort.
- Een dagregistratie bewaart de gebruikte instellingen, zodat latere wijzigingen alleen nieuwe registraties beïnvloeden. Oudere registraties zonder opgeslagen instellingen tonen een uitleg dat de uitsplitsing uit het opgeslagen totaal is afgeleid.
- De resultaatcel toont de opbouw van de berekening. De info-knop legt de basisbehoefte, stap- en sportinschatting, het totaal en de betekenis van het resultaat uit.
- Per datum wordt één dagrecord bijgehouden. Dagoverzicht en voortgang hebben paginering van tien regels.
- De app bevat een Google Health-koppeling voor stappen, inclusief handmatig ophalen van vandaag en gisteren en geplande synchronisaties om 23:55 en 03:15. Een opgehaald dagtotaal vervangt handmatig ingevoerde stappen en herberekent het verbruik met behoud van overige velden. Dit wordt pas actief nadat Google OAuth en Firebase secrets zijn ingesteld, de Functions zijn gepubliceerd en de webapp is gepubliceerd.
- Het doeloverzicht toont voortgang, een cumulatieve trend, eenvoudige inzichten en een voorspelling wanneer er voldoende dagdata is.
- Daggegevens kunnen worden bewerkt of na bevestiging verwijderd.

**Controle:** pas de stap- en sportwaarde aan en sla de instellingen op. Sla een dag op met kcal-inname, stappen en sport; controleer de berekening en de uitleg via de info-knop. Wijzig daarna de instellingen en controleer dat het bestaande dagresultaat gelijk blijft en een nieuwe dag de nieuwe waarden gebruikt. Bewerk dezelfde datum en controleer dat er één dagrecord blijft. Verwijder daarna een testdag.

## Back-up en gegevensuitwisseling

- **JSON export:** downloadt de meetgegevens als `metingen_backup.json`.
- **JSON import:** accepteert een lijst van meetobjecten met een positief, veilig geheel ID en een echte datum in `YYYY-MM-DD`-vorm. Dubbele ID's of ongeldige meetregels worden geweigerd. Een geslaagde import vervangt de meetgegevens van de aangemelde gebruiker; doelen en daggegevens blijven buiten deze JSON-import.
- **Excel export:** maakt een werkmap met de bladen `Metingen` en `Dagdata`; dagregels bevatten ook de gebruikte kcal-waarden per stap en per sportsessie.
- **Excel import:** leest bladen met exact die namen. Bestaande records op dezelfde datum worden bijgewerkt; nieuwe datums worden toegevoegd. Records waarvan de datum ontbreekt in het betreffende geïmporteerde blad worden verwijderd. De app toont na verwerking een melding.
- De Excel-import berekent afgeleide velden voor daggegevens opnieuw. Als de Excel-dagregel opgeslagen stap- en sportwaarden bevat, worden die gebruikt; oudere bestanden zonder die kolommen gebruiken de huidige calorie-instellingen.
- **PDF export:** downloadt een gezondheidsrapport. **Mail PDF** downloadt eerst de PDF en opent daarna een e-mailconcept; de gebruiker voegt het bestand zelf toe.

**Controle:** maak vóór een import een export/back-up. Test JSON met een geldige kopie en met een ongeldige datum/ID. Test Excel eerst met een kopie en let erop dat ontbrekende datums in een geïmporteerd blad worden verwijderd.

## Resterende aandachtspunten

- Offline metingen die door een oudere versie zijn opgeslagen, hebben geen gebruikers-ID. Ze blijven lokaal bewaard en worden niet automatisch gesynchroniseerd, om te voorkomen dat ze bij het verkeerde account terechtkomen. Nieuwe offline metingen worden wel aan het actieve account gekoppeld.
- Een Excel-import verwijdert records waarvan de datum ontbreekt in het overeenkomstige geïmporteerde blad. Maak daarom vóór een import een back-up. De databasewijzigingen van één import worden als één update uitgevoerd; bij een fout meldt de app dat de import niet is gelukt.
- De database-regels in Firebase blijven bepalend voor de toegang tot gegevens. Een toegestane aanmeldhost verleent op zichzelf geen database-toegang.

## Aanpak voor controle na refactoring

1. Gebruik per onderwerp de bovenstaande controlepunten met testgegevens, niet met de enige kopie van echte gezondheidsgegevens.
2. Controleer invoer, bewerken, verwijderen, grafieken, doelberekening, exports, imports, aanmelden/afmelden en offline synchronisatie afzonderlijk.
3. Vergelijk ook databasepaden en record-ID's vóór en na wijzigingen.
4. Verwijder of wijzig een bestaand gedrag pas nadat we expliciet hebben vastgesteld dat het een fout is en wat het gewenste gedrag wordt.

