export function meldOpslagfout(bericht, error) {
    console.error("Firebase-bewerking mislukt:", error);
    alert(`${bericht} Controleer je verbinding en probeer het opnieuw.`);
}
