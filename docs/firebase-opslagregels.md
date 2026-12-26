# Firebase Storage-regels voor recepten

De receptenfunctie bewaart afbeeldingen en de RIVM-bronbestanden in Firebase Storage. Afbeeldingen worden in de browser verkleind tot maximaal 1.200 pixels en ongeveer 600 KB per afbeelding. Het officiële NEVO-ZIP-bestand wordt ongewijzigd bewaard; de app maakt daarnaast een zoekbestand met de voedingswaarden die de receptenfunctie gebruikt.

## Regels toevoegen

Open **Firebase Console → Storage → Rules**. Voeg de volgende twee `match`-blokken toe **binnen** het bestaande `match /b/{bucket}/o { ... }`-blok. Vervang niet zonder controle alle bestaande regels: andere opslagpaden kunnen al door de app of een andere functie worden gebruikt.

```text
match /recipe-images/{userId}/{recipeId}/{imageId} {
  allow read: if request.auth != null && request.auth.uid == userId;
  allow create, update: if request.auth != null
    && request.auth.uid == userId
    && request.resource.size < 1 * 1024 * 1024
    && request.resource.contentType == 'image/webp';
  allow delete: if request.auth != null && request.auth.uid == userId;
}

match /nevo/{userId}/{allPaths=**} {
  allow read, write: if request.auth != null && request.auth.uid == userId;
}
```

De `nevo`-map is per gebruiker afgeschermd. De NEVO-dataset is geen privévoedselinformatie, maar door de map per gebruiker te beveiligen kunnen alleen de eigenaar en diens aangemelde app de bestanden bijwerken.

## Realtime Database

Naast de bestaande paden gebruikt de functie `recepten/<uid>`, `eigenVoedingsmiddelen/<uid>` en `nevoData/<uid>/active`. Daggegevens blijven onder `dagData/<uid>` staan. De bestaande database-regels moeten deze paden toestaan voor de aangemelde eigenaar. De huidige regels zijn niet in deze repository opgeslagen; controleer ze in Firebase Console voordat de functie wordt gebruikt.

Alternatieve NEVO-namen staan onder `instellingen/<uid>/nevoAliases`. De eigenaar moet dit pad kunnen lezen en schrijven. De officiële NEVO-bestanden blijven ongewijzigd. Een naam wordt alleen gebruikt als de NEVO-code, officiële naam en basis (g of ml) nog overeenkomen. Bij een gewijzigde of ontbrekende koppeling verschijnt ‘Controle nodig’ onder Voedingsmiddelen. Bewerk de koppeling daar om een nieuw product te kiezen.

De omrekeninstellingen staan onder `instellingen/<uid>/foodConversions`. De eigenaar moet ook dit pad kunnen lezen en schrijven. De app gebruikt standaardwaarden wanneer er nog geen persoonlijke waarden zijn opgeslagen. Aanpassing van deze instellingen verandert de officiële NEVO-bestanden en bestaande opgeslagen dagregistraties niet.

## NEVO-bron

De app toont als bronvermelding: **Gebaseerd op gegevens van NEVO-online versie [versie], RIVM, Bilthoven**. Het oorspronkelijke ZIP-bestand blijft ongewijzigd bewaard in Storage, naast het app-zoekbestand.
