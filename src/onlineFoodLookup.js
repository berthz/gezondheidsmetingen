import { functions } from "./firebase.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-functions.js";

const number = value => Number.isFinite(Number(value)) ? Number(value) : 0;

export async function lookupOnlineFoodNutrition(items, { includeCost = false } = {}) {
    const lookup = httpsCallable(functions, "lookupDailyFoodNutrition", { timeout: 120000 });
    const response = await lookup({ items });
    if (includeCost) return { items: response.data?.items || [], costUsd: response.data?.costUsd };
    return response.data?.items || [];
}

export function createOnlineFoodProposal(item, result) {
    if (!result?.found) return null;
    let sourceUrl = "";
    try { const url = new URL(String(result.sourceUrl || "")); if (url.protocol === "https:") sourceUrl = url.toString(); } catch { /* Invalid source links are omitted. */ }
    const proposal = {
        sourceName: result.sourceName || "Online bron",
        sourceUrl,
        confidence: result.confidence || "unknown",
        note: result.note || "",
        gramsPerPiece: Math.max(0, number(result.gramsPerPiece)),
        gramsPerMl: Math.max(0, number(result.gramsPerMl))
    };
    const product = {
        id: `ai-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: item.name,
        source: "AI online voorstel",
        basisUnit: "g",
        basisAmount: 100,
        kcal: Math.max(0, number(result.kcal)),
        carbs: Math.max(0, number(result.carbs)),
        protein: Math.max(0, number(result.protein)),
        fat: Math.max(0, number(result.fat)),
        onlineProposal: proposal
    };
    return { product, onlineProposal: proposal };
}
