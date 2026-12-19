# Google Health en Fitbit-stappen instellen

De lokale app bevat de koppeling, maar deze werkt pas nadat Google Cloud OAuth is ingesteld en de nieuwe Firebase Functions zijn gepubliceerd. De app gebruikt Google Health voor stappentotalen; je Fitbit Charge 6 moet daarom eerst met hetzelfde Google-account in de Google Health-app synchroniseren.

## Wat de koppeling doet

- Je geeft de app alleen-lezen toegang tot activiteit- en fitnessgegevens.
- De refresh-token wordt door Firebase Functions met AES-256-GCM versleuteld voordat die in Realtime Database wordt opgeslagen. De versleutelingssleutel staat apart in Firebase Secret Manager.
- De app haalt vandaag en gisteren op wanneer je **Nu synchroniseren** kiest.
- Firebase plant daarnaast een synchronisatie om 23:55 en een laatste bijwerking om 03:15 (Amsterdamse tijd), zodat vertraagde Fitbit-synchronisaties kunnen worden meegenomen.
- Het opgehaalde aantal vervangt `stappen` van die datum, ook als daar eerder handmatig een getal stond. Recepten, inname, macro’s, sport en andere dagwaarden blijven behouden. De app bewaart ook `stappenBron` en het synchronisatietijdstip.
- Als Google voor een dag nog geen totaal teruggeeft, laat de app die dag ongemoeid. Synchroniseer later opnieuw.

## Eenmalige Google Cloud-configuratie

Gebruik het Google-account waaraan je Fitbit-account en Google Health zijn gekoppeld.

1. Open [Google Cloud Console](https://console.cloud.google.com/) en selecteer een project. Je kunt het Firebase-project `gezondheidsmetingen` gebruiken.
2. Schakel de **Google Health API** in via **APIs & Services → Library**.
3. Configureer het OAuth-toestemmingsscherm. Voeg tijdens de testfase je eigen Google-account toe als testgebruiker. De app vraagt de scope `https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly`.
4. Maak onder **APIs & Services → Credentials** een OAuth-client van het type **Web application**.
5. Voeg bij **Authorized redirect URIs** exact deze URL toe:

   `https://gezondheidsmetingen.firebaseapp.com/googleHealthOAuthCallback`

   De URL moet exact overeenkomen, inclusief hoofdletters en pad. De code staat in `functions/googleHealth.js`.
6. Bij **Branding** gebruik je de werkende GitHub Pages-informatiepagina als startpagina:

   `https://berthz.github.io/gezondheidsmetingen/oauth-home.html`

   Gebruik als privacyverklaring:

   `https://berthz.github.io/gezondheidsmetingen/privacy.html`

   De informatiepagina beschrijft de app en linkt door naar de gezondheidsmetingen-app. Voeg onder **Authorized domains** ook `berthz.github.io` toe als Google daarom vraagt. Google kan voor verificatie vragen om het domein via Search Console te verifiëren. Controleer de privacyverklaring zelf voordat je deze voor Google-verificatie gebruikt.
7. Bewaar de OAuth **Client ID** en **Client secret**. Deel ze niet in de chat en zet ze niet in een bestand in de repository.

### Let op bij Google OAuth-testmodus

Bij een OAuth-app in de status **Testing** kunnen refresh-tokens voor niet-basale scopes na zeven dagen verlopen. Dan moet je opnieuw koppelen en werkt de automatische nachtophaling tot dat moment niet meer. Voor langdurig automatisch gebruik moet de OAuth-app naar **In production**; Google kan voor deze gevoelige scope verificatie en aanvullende appinformatie vereisen. Start eerst met je eigen account in de testmodus om de technische koppeling te controleren.

## Firebase secrets instellen

Open PowerShell in de projectmap en voer deze opdrachten één voor één uit. Plak de gevraagde waarden alleen in de terminalprompt van Firebase; deel ze niet in de chat.

```powershell
firebase functions:secrets:set GOOGLE_HEALTH_CLIENT_ID
firebase functions:secrets:set GOOGLE_HEALTH_CLIENT_SECRET
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
firebase functions:secrets:set GOOGLE_HEALTH_TOKEN_ENCRYPTION_KEY
```

Bij de derde opdracht verschijnt een willekeurige versleutelingssleutel. Kopieer die direct naar de prompt van de vierde opdracht. Bewaar de sleutel veilig; zonder deze sleutel zijn opgeslagen tokens niet meer te ontsleutelen. Genereer later niet zomaar een nieuwe sleutel, want dan moeten gebruikers opnieuw koppelen.

## Publiceren

Wanneer Google OAuth is ingesteld en de drie secrets bestaan, publiceer je vanuit de projectmap:

```powershell
firebase deploy --only functions,hosting
```

Dit publiceert de Firebase Functions én Firebase Hosting. Hosting publiceert de webapp en stuurt de OAuth-callback veilig door naar de Firebase Function. De Google OAuth-homepage en privacyverklaring staan op GitHub Pages. Firebase kan vragen om Cloud Scheduler/API’s in te schakelen voor de twee geplande synchronisaties. Bevestig dit als je de automatische planning wilt activeren. Geplande functies gebruiken Google Cloud-diensten en kunnen binnen het Firebase Blaze-abonnement verbruik veroorzaken.

De webinterface moet daarna ook via GitHub Pages worden gepubliceerd om de knoppen **Verbind**, **Nu synchroniseren** en **Verbinding verbreken** te gebruiken. De repositorywijzigingen pushen we pas wanneer jij dat vraagt.

## Eerste controle

1. Open Google Health op Android en controleer dat Fitbit de stappen heeft gesynchroniseerd.
2. Open de webapp, log in en ga naar **Instellingen → Stappen automatisch ophalen**.
3. Kies **Verbind Google Health** en geef toestemming met hetzelfde Google-account.
4. Kies **Nu synchroniseren**. De knop haalt de dagtotalen van vandaag en gisteren op; controleer daarna het dagoverzicht.
5. Controleer of `stappen` is vervangen en dat kcal-verbruik opnieuw is berekend, terwijl inname, macro’s, recepten en sport gelijk zijn gebleven.

## Bronnen

- [Over Google Health en de Fitbit API-migratie](https://developers.google.com/health/about)
- [Stappendata en de Google Health API](https://developers.google.com/health/data-types/steps)
- [Google Health API instellen](https://developers.google.com/health/setup)
- [Dagtotalen ophalen](https://developers.google.com/health/aggregate-data)
