# Spraak en AI voor recepten instellen

De recepteneditor kan in een ondersteunde browser Nederlandse spraak omzetten naar tekst. Tekst kan op verzoek via een beveiligde Firebase Cloud Function worden omgezet naar een receptconcept. Je kunt ook een URL van een receptpagina invoeren: de functie probeert de pagina rechtstreeks uit te lezen en schakelt alleen bij een mislukte rechtstreekse poging over op online zoeken naar precies die bron-URL.

## Wat wordt waar verwerkt?

- De browser vraagt toegang tot de microfoon en verzorgt de spraakherkenning. De opname wordt niet door deze app opgeslagen. De browser kan spraak voor herkenning naar zijn eigen spraakdienst sturen.
- De uitgeschreven tekst wordt pas naar OpenAI gestuurd wanneer je op **Omzetten naar receptconcept** klikt. De functie vraagt `store: false` aan; de tekst wordt niet in de appdatabase bewaard.
- De OpenAI-sleutel staat als Firebase Secret Manager-geheim op de server. Hij staat niet in de browsercode, database of GitHub.
- De AI stelt titel, maaltijdcategorie, ingrediënten, hoeveelheden, bereidingstijden en stappen voor. De AI levert geen voedingswaarden aan.
- Bij URL-import probeert AI titel, porties, ingrediënten, apparaten en stappen van de opgegeven bronpagina over te nemen. De zoekterugval mag geen ander recept als vervanging gebruiken en hoort geen ontbrekende ingrediënten of exacte hoeveelheden te verzinnen. Als de bron niet betrouwbaar te verifiëren is, mislukt de import met een melding dat je de tekst zelf kunt plakken.
- De URL-import behoudt cups waar mogelijk als `cup` of `Britse cup`. Gewichtsmaten en overige volumematen worden waar mogelijk metrisch gemaakt. De oorspronkelijke maat en eventuele omrekennotitie staan bij het concept. Per ingrediënt wordt een Nederlandse NEVO-zoekterm klaargezet.
- Een bij de bron gevonden afbeelding wordt apart opgehaald. Als de afbeelding niet beschikbaar is, kan het receptconcept nog steeds worden getoond en kun je later een eigen of AI-afbeelding toevoegen.
- Unieke exacte overeenkomsten worden automatisch gekoppeld, ook wanneer de NEVO-lijst later geladen wordt. Bij meerdere gelijkwaardige producten kies je zelf. Controleer de hoeveelheid en de geschatte omrekening voordat je opslaat. De app berekent de voedingswaarden met de gekoppelde productgegevens.
- De standaardmaten en dichtheden staan onder **Instellingen → Omrekening van ingrediënten**. Dezelfde berekening wordt gebruikt bij recepten en dagregistraties. Een schatting kan per ingrediënt worden aangepast.
- De functie vraagt om een aangemelde gebruiker en beperkt elk account tot 50 conceptaanvragen per UTC-dag. Dezelfde teller geldt voor receptconcepten uit spraak/tekst en URL-import.

## Eenmalige activering

1. Maak een API-sleutel aan in het [OpenAI Platform](https://platform.openai.com/api-keys) en stel daar een gebruikslimiet of waarschuwing in. Een ChatGPT-abonnement betaalt deze API-aanroepen niet automatisch.
2. Open PowerShell in de map van deze repository en voer uit:

   ```powershell
   cd C:\Users\berth\Documents\Codex\gezondheidsmetingen
   npm install -g firebase-tools
   npm install --prefix functions
   firebase login
   firebase functions:secrets:set OPENAI_API_KEY
   ```

   Plak de API-sleutel alleen in de geheime invoer van Firebase CLI wanneer daarom wordt gevraagd. Zet hem nooit in een bestand of chat.

3. Publiceer de benodigde functies en Hosting. Na wijzigingen aan de AI-eenheden moeten ook deze functies opnieuw worden gepubliceerd:

   ```powershell
   firebase deploy --only functions:createRecipeDraft,functions:createRecipeDraftFromUrl,functions:parseDailyFood,hosting
   ```

Cloud Functions vereist voor dit Firebase-project het Blaze-abonnement en kan bij gebruik kosten veroorzaken. ChatGPT Plus betaalt OpenAI API-gebruik niet automatisch; daarvoor is API-billing op het OpenAI Platform nodig. Receptconcepten uit spraak/tekst en URL-import delen een limiet van 50 AI-aanvragen per account per UTC-dag. Stel daarnaast in Google Cloud Billing een budgetmelding in; een budgetmelding blokkeert kosten niet automatisch.

## Gebruik

Open de app via HTTPS of `localhost`, log in en open **Recepten → Nieuw recept**. Voor spraak: klik op **Recept inspreken**, geef de browser toestemming voor de microfoon en stop wanneer je klaar bent. Controleer de herkende tekst en klik op **Omzetten naar receptconcept**. Voor URL-import: plak de volledige link naar een receptpagina en klik op **Receptpagina uitlezen**. Controleer het concept, kies zo nodig **Overnemen in formulier**, controleer de automatisch gekoppelde producten en kies ontbrekende matches zelf, controleer hoeveelheden en voedingswaarden en sla het recept zelf op.

Als spraakherkenning in de browser niet beschikbaar is, kun je de receptbeschrijving in hetzelfde tekstvak typen. De AI-omzetting en URL-import vereisen de gepubliceerde Firebase Cloud Functions en een ingestelde API-sleutel. URL-import kan langer duren wanneer online zoeken nodig is. OpenAI kan een URL of recept niet altijd indexeren of inhoudelijk verifiëren; in dat geval moet je de ingrediënten en stappen zelf in de editor plakken. Er zijn geen aparte browserinstellingen of een tweede sleutel voor deze terugval nodig.
