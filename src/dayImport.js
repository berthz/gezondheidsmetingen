import { sumNutritionValues } from "./nutrition.js";

// Spreadsheet totals may change manual values, while registered entries stay intact.
export function mergeImportedDayTotals(existing, date, totals) {
    const current = existing || { datum: date, foodEntries: {} };
    const foodEntries = current.foodEntries && typeof current.foodEntries === "object" && !Array.isArray(current.foodEntries)
        ? current.foodEntries : {};
    const registered = sumNutritionValues(Object.values(foodEntries));
    const manual = {};
    for (const [key, label] of [["kcal", "kcalIn"], ["carbs", "koolhydratenIn"], ["protein", "eiwittenIn"], ["fat", "vettenIn"]]) {
        if (!Number.isFinite(totals[key]) || totals[key] < 0) throw new Error(`${date}: ongeldige waarde voor ${label}.`);
        if (totals[key] + 0.001 < registered[key]) {
            throw new Error(`${date}: ${label} (${totals[key]}) is lager dan de voeding die al geregistreerd staat (${registered[key]}). Pas eerst de product- of receptregistraties aan. Er zijn geen wijzigingen opgeslagen.`);
        }
        manual[key] = Math.max(0, totals[key] - registered[key]);
    }
    return {
        ...current, datum: date, foodEntries,
        manualKcalIn: manual.kcal, manualCarbsIn: manual.carbs,
        manualProteinIn: manual.protein, manualFatIn: manual.fat,
        manualCarbsEntered: true, manualProteinEntered: true, manualFatEntered: true, manualMacrosComplete: true
    };
}
