// Loaded before external scripts so startup failures can be reported locally.
window.appBootHealth = { ready: false, errors: [] };
window.addEventListener("error", event => {
    const tag = event.target?.tagName;
    const label = tag ? `Laadfout bij ${tag.toLowerCase()}` : "JavaScript-fout tijdens gebruik";
    if (window.appBootHealth.errors.length < 20) window.appBootHealth.errors.push(label);
}, true);
window.addEventListener("unhandledrejection", () => {
    if (window.appBootHealth.errors.length < 20) window.appBootHealth.errors.push("Niet-afgehandelde JavaScript-aanvraag");
});
