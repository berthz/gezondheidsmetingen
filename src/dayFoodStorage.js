import { db } from "./firebase.js";
import { getManualDayNutrition, dayNutritionFields } from "./nutrition.js";
import { reconcileWeekMenuDay } from "./weekMenuDaily.js";
import { ref, push, runTransaction, update } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-database.js";

function dayFoodPath(userId, date) {
    if (!userId || !date) throw new Error("Log in en kies een datum.");
    return `dagData/${userId}/${date}`;
}

export function createDayFoodEntryId(userId, date) {
    return push(ref(db, `${dayFoodPath(userId, date)}/foodEntries`)).key;
}

export function buildDayFoodRecord(currentValue, date, foodEntries, decorateDay) {
    const current = currentValue && typeof currentValue === "object" ? currentValue : {};
    const entries = foodEntries && typeof foodEntries === "object" && !Array.isArray(foodEntries) ? foodEntries : {};
    const totals = dayNutritionFields(getManualDayNutrition(current), Object.values(entries));
    const extraFields = typeof decorateDay === "function" ? decorateDay(current, totals) || {} : {};
    return {
        ...current,
        ...extraFields,
        datum: date,
        foodEntries: entries,
        ...totals,
        verschil: totals.kcalIn - (Number(extraFields.totaalVerbruik ?? current.totaalVerbruik) || 0)
    };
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
        return buildDayFoodRecord(current, date, nextEntries, decorateDay);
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

// Reconcile each day in a transaction, preserving manual values and edits made
// in daily input. Stable IDs make a retry safe after a partial network failure.
export function importWeekMenuDay(userId, date, week, desired, decorateDay) {
    return runTransaction(ref(db, dayFoodPath(userId, date)), currentValue => {
        const current = currentValue && typeof currentValue === "object" ? currentValue : {};
        // Returning the current value lets Firebase retry with server data even
        // when the first transaction callback receives an empty local cache.
        if (!Object.keys(desired).length && !Object.keys(current.weekMenuImports || {}).some(id => id.startsWith(`wm_${week}_`))) return currentValue ?? null;
        const { entries, imports } = reconcileWeekMenuDay(current.foodEntries || {}, current.weekMenuImports || {}, desired, week);
        return { ...buildDayFoodRecord(current, date, entries, decorateDay), weekMenuImports: imports };
    }, { applyLocally: true });
}

// Used by bulk maintenance flows (product edits and spreadsheet imports). It
// keeps their root-level atomic update while applying the same day-record rules.
export function writeDayFoodBatch(userId, dayRecords = [], deletedDates = [], relatedWrites = {}) {
    if (!userId) throw new Error("Log in om dagvoeding op te slaan.");
    const writes = { ...relatedWrites };
    dayRecords.forEach(day => {
        if (!day?.datum) throw new Error("Een dagregistratie mist een datum.");
        writes[dayFoodPath(userId, day.datum)] = buildDayFoodRecord(day, day.datum, day.foodEntries || {});
    });
    deletedDates.filter(Boolean).forEach(date => { writes[dayFoodPath(userId, date)] = null; });
    return Object.keys(writes).length ? update(ref(db), writes) : Promise.resolve();
}
