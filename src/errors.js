export function meldOpslagfout(bericht, error) {
    console.error("Firebase-bewerking mislukt:", error);
    alert(`${bericht} Controleer je verbinding en probeer het opnieuw.`);
}

export function describeSaveError(error, stage = "database") {
    const code = String(error?.code || "").toLowerCase();
    let message;
    if (code.includes("unauthorized") || code.includes("permission")) {
        message = stage === "upload"
            ? "Firebase weigert de toegang tot de receptfoto. Controleer je account en de opslagregels."
            : "Firebase weigert het opslaan van het recept. Controleer je account en de databaseregels.";
    } else if (code.includes("auth") || code.includes("unauthenticated")) {
        message = "Je inlogsessie is niet meer geldig. Log opnieuw in met hetzelfde Google-account.";
    } else if (code.includes("network") || code.includes("unavailable") || code.includes("retry-limit")) {
        message = "Firebase is niet bereikbaar. Controleer je internetverbinding en probeer opnieuw.";
    } else if (code.includes("quota") || code.includes("exceeded")) {
        message = "De opslaglimiet is bereikt. Controleer de Firebase-opslag.";
    } else {
        message = stage === "upload" ? "De receptfoto kon niet worden opgeslagen." : "Het recept kon niet worden opgeslagen.";
    }
    return `${message}${code ? ` (Foutcode: ${code})` : ""}`;
}
