# Spraak en AI voor recepten instellen

De recepteneditor kan in een ondersteunde browser Nederlandse spraak omzetten naar tekst. Daarna kan de tekst op verzoek via een beveiligde Firebase Cloud Function worden omgezet naar een receptconcept.

## Wat wordt waar verwerkt?

- De browser vraagt toegang tot de microfoon en verzorgt de spraakherkenning. De opname wordt niet door deze app opgeslagen. De browser kan spraak voor herkenning naar zijn eigen spraakdienst sturen.
- De uitgeschreven tekst wordt pas naar OpenAI gestuurd wanneer je op **Omzetten naar receptconcept** klikt. De functie vraagt `store: false` aan; de tekst wordt niet in de appdatabase bewaard.
- De OpenAI-sleutel staat als Firebase Secret Manager-geheim op de server. Hij staat niet in de browsercode, database of GitHub.
- De AI stelt titel, maaltijdcategorie, ingrediënten, hoeveelheden, bereidingstijden en stappen voor. De AI levert geen voedingswaarden aan.
- Je kiest zelf voor ieder voorgesteld ingrediënt het juiste NEVO-product. De app berekent de voedingswaarden daarna met de NEVO-gegevens en jouw hoeveelheden.
- De functie vraagt om een aangemelde gebruiker en beperkt elk account tot 10 conceptaanvragen per UTC-dag.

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

3. Publiceer alleen de nieuwe beveiligde functie:

   ```powershell
   firebase deploy --only functions:createRecipeDraft
   ```

Cloud Functions vereist voor dit Firebase-project het Blaze-abonnement en kan bij gebruik kosten veroorzaken. ChatGPT Plus betaalt OpenAI API-gebruik niet automatisch; daarvoor is API-billing op het OpenAI Platform nodig. De functie heeft een limiet van 10 AI-aanvragen per account per dag. Stel daarnaast in Google Cloud Billing een budgetmelding in; een budgetmelding blokkeert kosten niet automatisch.

## Gebruik

Open de app via HTTPS of `localhost`, log in en open **Recepten → Nieuw recept**. Klik op **Recept inspreken**, geef de browser toestemming voor de microfoon en stop wanneer je klaar bent. Controleer of de tekst goed is herkend, pas die zo nodig aan en klik op **Omzetten naar receptconcept**. Controleer het AI-voorstel en kies **Overnemen in formulier**. Koppel daarna elke ingrediëntnaam aan het juiste product uit de NEVO-lijst, controleer de hoeveelheden en voedingswaarden en sla het recept zelf op.

Als spraakherkenning in de browser niet beschikbaar is, kun je de receptbeschrijving in hetzelfde tekstvak typen. De AI-omzetting vereist de eenmalig gepubliceerde Firebase Cloud Function en een ingestelde API-sleutel.
