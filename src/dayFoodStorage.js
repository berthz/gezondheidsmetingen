import { db } from "./firebase.js";
import { getManualDayNutrition, dayNutritionFields } from "./nutrition.js";
import { ref, push, runTransaction } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-database.js";

function dayFoodPath(userId, date) {
    if (!userId || !date) throw new Error("Log in en kies een datum.");
    return `dagData/${userId}/${date}`;
}

export function createDayFoodEntryId(userId, date) {
    return push(ref(db, `${dayFoodPath(userId, date)}/foodEntries`)).key;
}

// Every food-entry write goes through this transaction so concurrent changes
// keep the manual correction and the inclusive day totals in sync.
export function updateDayFoodEntries(userId, date, transformEntries, decorateDay) {
    const dayRef = ref(db, dayFoodPath(userId, date));
    return runTransaction(dayRef, currentValue => {
        const current = currentValue && typeof currentValue === "object" ? currentValue : {};
        const existingEntries = current.foodEntries && typeof current.foodEntries === "object" && !Array.isArray(current.foodEntries)
            ? current.foodEntries
            : {};
        const nextEntries = transformEntries({ ...existingEntries }, current);
        if (!nextEntries || typeof nextEntries !== "object" || Array.isArray(nextEntries)) return;

        const entryValues = Object.values(nextEntries);
        const totals = dayNutritionFields(getManualDayNutrition(current), entryValues);
        const extraFields = typeof decorateDay === "function" ? decorateDay(current, totals) || {} : {};
        return {
            ...current,
            ...extraFields,
            datum: date,
            foodEntries: nextEntries,
            ...totals,
            verschil: totals.kcalIn - (Number(extraFields.totaalVerbruik ?? current.totaalVerbruik) || 0)
        };
    }, { applyLocally: true });
}

export async function addDayFoodEntry(userId, date, entry, decorateDay) {
    const id = createDayFoodEntryId(userId, date);
    const result = await updateDayFoodEntries(userId, date, entries => ({
        ...entries,
        [id]: { ...entry, id }
    }), decorateDay);
    return { id, result };
}

export function removeDayFoodEntry(userId, date, entryId, decorateDay) {
    return updateDayFoodEntries(userId, date, entries => {
        if (!entries[entryId]) return null;
        delete entries[entryId];
        return entries;
    }, decorateDay);
}
