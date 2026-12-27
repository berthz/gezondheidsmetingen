# OpenAI-budget in systeemstatus

De app leest via een beveiligde Firebase-functie de maandkosten van één OpenAI-project en de harde projectlimiet. Alleen de ingestelde Firebase-gebruikers-UID mag dit opvragen. De Admin-key blijft in Firebase Secret Manager. Er worden geen modelaanvragen gedaan. De server bewaart een volledig geslaagd resultaat maximaal vijf minuten in geheugen. Kostenrapportage kan vertraagd zijn. Prepaidtegoed, organisatielimieten en sleutelgebonden limieten worden niet opgehaald.

## Eenmalig instellen

1. Maak in de OpenAI API Platform-organisatie een **Admin API key** aan met toegang tot kostenrapportage en projectlimieten. Gebruik dezelfde organisatie als de gewone API-key van de app. Zoek bij het betreffende OpenAI-project de project-ID die met `proj_` begint.
2. Zoek in Firebase Console onder Authentication → Users je gebruikers-UID.
3. Maak lokaal in de map `functions` het bestand `.env.gezondheidsmetingen` met deze twee regels, ingevuld met je eigen waarden.

   ```dotenv
   OPENAI_STATUS_PROJECT_ID=proj_JOUW_PROJECT_ID
   OPENAI_STATUS_OWNER_UID=JOUW_FIREBASE_UID
   ```

   Dit bestand staat in .gitignore. Zet de Admin-key er niet in.
4. Voer vanuit de projectmap in PowerShell uit en plak de Admin-key uitsluitend bij de verborgen invoervraag.

   ```powershell
   firebase functions:secrets:set OPENAI_ADMIN_API_KEY --project gezondheidsmetingen
   firebase deploy --only functions:getOpenAIBudgetStatus --project gezondheidsmetingen
   ```

5. Publiceer ook de bijgewerkte webapp via je gebruikelijke publicatiemethode. Open **Instellingen → Systeemstatus bekijken → OpenAI-budget**. De knop haalt de rapportage opnieuw op.

Bij ontbrekende rapportage controleer je de organisatie, project-ID, UID en rechten van de Admin-key. Een project zonder harde limiet heeft geen berekenbaar resterend projectbudget. Een waarschuwing bij 80% of 95% stelt geen limiet in.
