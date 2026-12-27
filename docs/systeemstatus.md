# Systeemstatus en automatische controles

Open **Instellingen → Systeemstatus bekijken**. Bij een bekende fout of waarschuwing verschijnt ook een statusknop bovenin de app.

## Controles

- De app bewaart de laatst waargenomen Firebase-verbinding, resultaten van AI-aanvragen, Google Health-status en de laatst opgehaalde receptagentstatus lokaal per ingelogd account. De geschiedenis toont de laatste vijf waarschuwingen en herstelmeldingen. Via Toon eerdere meldingen zijn maximaal 50 lokaal bewaarde gebeurtenissen beschikbaar.
- **Controleer alles** controleert de bereikbaarheid van de startpagina vanaf dit apparaat, de Firebase-verbinding, de bestaande Google Health- en agentstatus en de laatste GitHub Actions-run op `main`. Er wordt hierbij geen betaalde OpenAI-aanvraag uitgevoerd. Een ontbrekende GitHub-uitslag kan betekenen dat de repository privé is of de workflow nog niet heeft gedraaid. De link opent de workflow op GitHub.
- De testdetails gebruiken fictieve gegevens en wijzigen geen echte dagregistraties. De tests controleren voedingsberekeningen, receptporties en kringverwijzingen, productzoeken, omrekeningen, paginering en behoud van daggegevens bij Excel-import. Een aparte test schrijft en leest een fictief Excel-bestand.
- De OpenAI-budgetkaart haalt projectkosten en de harde projectlimiet op via Firebase. Zie [OpenAI-budget instellen](openai-budget.md). De lokale kostenschatting blijft apart beschikbaar en omvat alleen aanvragen met kostenopgave op dit apparaat.
- De app kan de actuele Google Cloud-back-upconfiguratie en geslaagde databaseback-ups niet zelf verifiëren. De back-upkaart toont daarom onbekend en verwijst naar Firebase. Er wordt geen automatische back-up ingericht of herstel uitgevoerd.

## GitHub Actions

`node --test tests/*.test.mjs` voert de lokale tests uit. De workflow `app-controles.yml` voert syntax- en testcontroles uit op pushes naar `main` en pull requests. De volledige uitvoer staat in GitHub Actions.

Om een mislukte controle vóór publicatie te blokkeren, bescherm je `main` in GitHub met de vereiste check **controles** en werk je via pull requests. Controleer ook eventuele uitzonderingen voor beheerders. De workflow wijzigt geen Pages- of Firebase-deployinstellingen en voert zelf geen deployment uit.
