import { state } from "./state.js";

export const FOOD_UNITS = ["g", "ml", "cup", "Britse cup", "eetlepel", "theelepel", "stuk"];

export const CONVERSION_FIELDS = [
    ["cupMl", "Amerikaanse cup (ml)", 240],
    ["ukCupMl", "Britse imperial cup (ml)", 284.13],
    ["tablespoonMl", "Eetlepel (ml)", 15],
    ["teaspoonMl", "Theelepel (ml)", 5],
    ["thinDensity", "Dunne vloeistoffen (g/ml)", 1],
    ["dairyDensity", "Melk en vergelijkbare dranken (g/ml)", 1.03],
    ["oilDensity", "Olie (g/ml)", 0.92],
    ["syrupDensity", "Dikke siroop en honing (g/ml)", 1.3],
    ["flourDensity", "Luchtige droge stoffen zoals bloem (g/ml)", 0.55],
    ["grainDensity", "Droge granen en suiker (g/ml)", 0.8],
    ["spreadDensity", "Smeerbare producten (g/ml)", 0.95],
    ["defaultDensity", "Overige producten (g/ml)", 1],
    ["defaultPieceG", "Onbekend gewicht per stuk (g)", 100]
];

export function getFoodConversions() {
    const saved = state.instellingenData?.foodConversions || {};
    return Object.fromEntries(CONVERSION_FIELDS.map(([key, , fallback]) => {
        const value = Number(saved[key]);
        return [key, Number.isFinite(value) && value > 0 ? value : fallback];
    }));
}

function densityFor(product, settings) {
    const name = String(product?.name || "").toLocaleLowerCase("nl-NL");
    if (/honing|stroop|siroop/.test(name)) return [settings.syrupDensity, "dikke siroop of honing"];
    if (/olie|bak.? en braadvet/.test(name)) return [settings.oilDensity, "olie"];
    if (/bloem|meel|havermout|muesli|cacaopoeder|paneermeel/.test(name)) return [settings.flourDensity, "luchtige droge stof"];
    if (/rijst|couscous|kristalsuiker|rietsuiker|zout|kruiden|specerijen/.test(name)) return [settings.grainDensity, "droge stof"];
    if (/boter|margarine|pindakaas|smeerkaas/.test(name)) return [settings.spreadDensity, "smeerbaar product"];
    if (/melk|yoghurt|kwark|room/.test(name)) return [settings.dairyDensity, "zuivel"];
    if (/water|sap|bouillon|azijn|koffie|thee/.test(name)) return [settings.thinDensity, "dunne vloeistof"];
    return [settings.defaultDensity, "algemeen gemiddelde"];
}

// The returned factor is always in the product's basis unit per selected unit.
export function estimateFoodConversion(product, unit, knownPieceWeight = null) {
    const basis = product?.basisUnit || "g";
    if (unit === basis) return { value: 1, label: "De eenheden zijn gelijk." };
    const settings = getFoodConversions();
    const [density, category] = densityFor(product, settings);
    const proposal = product?.onlineProposal;
    const proposedDensity = Number(proposal?.gramsPerMl);
    const gramsPerMl = Number.isFinite(proposedDensity) && proposedDensity > 0 ? proposedDensity : density;
    if (unit === "stuk") {
        const proposedWeight = Number(proposal?.gramsPerPiece);
        const weight = proposedWeight > 0 ? proposedWeight : knownPieceWeight || settings.defaultPieceG;
        return { value: basis === "ml" ? weight / gramsPerMl : weight, label: `Schatting per stuk: ${weight} g${!proposedWeight && !knownPieceWeight ? " (algemeen gemiddelde)" : ""}. Aanpasbaar.` };
    }
    if (unit === "g" && basis === "ml") return { value: 1 / gramsPerMl, label: `Geschatte dichtheid: ${gramsPerMl} g/ml. Aanpasbaar.` };
    const volume = { ml: 1, cup: settings.cupMl, "Britse cup": settings.ukCupMl, eetlepel: settings.tablespoonMl, theelepel: settings.teaspoonMl }[unit];
    if (!volume) return null;
    const value = basis === "ml" ? volume : volume * gramsPerMl;
    return { value, label: basis === "ml" ? `Inhoud: ${volume} ml. Aanpasbaar.` : `Geschat met ${gramsPerMl} g/ml (${category}); ${volume} ml per ${unit}. Aanpasbaar.` };
}
