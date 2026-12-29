import { expandRecipeIngredients } from "./recipeComponents.js";
import { getRecipeNutritionPerServing, calculateRecipeNutrition, NUTRITION_KEYS, sumNutritionValues } from "./nutrition.js";

export const DAYS = ["Maandag", "Dinsdag", "Woensdag", "Donderdag", "Vrijdag", "Zaterdag", "Zondag"];
export const prepDayLabel = day => day === -2 ? "Zaterdag vóór deze week" : day === -1 ? "Zondag vóór deze week" : DAYS[day] || "Onbekend";
export const MEALS = { ontbijt: "Ontbijt", lunch: "Lunch", diner: "Diner", snack: "Snack", fruit: "Fruit" };
export const UNITS = ["g", "ml", "stuk"];
const positive = (n, fallback = 1) => Number.isFinite(Number(n)) && Number(n) > 0 ? Number(n) : fallback;
export function weekMonday(date = new Date()) {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
    d.setDate(d.getDate() - (d.getDay() + 6) % 7);
    return localDate(d);
}
export function localDate(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function addDays(iso, days) {
    const d = new Date(iso + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
}
export function newWeek(week) {
    const slots = {};
    for (let day = 0; day < 7; day++) for (const meal of Object.keys(MEALS)) {
        slots[`${day}-${meal}`] = { enabled: false, portions: 1, entry: null, approved: false };
    }
    return { week, slots, additions: {}, foodprep: true, notes: "", approvedAt: null, approvalMode: null, syncedEntryIds: [] };
}
export function normalizeWeek(raw, week) {
    const plan = newWeek(week);
    if (!raw || typeof raw !== "object") return plan;
    for (const id of Object.keys(plan.slots)) {
        const s = raw.slots?.[id];
        if (s) plan.slots[id] = { enabled: s.enabled === true, portions: positive(s.portions), entry: s.entry || null, approved: s.approved === true,
            batchId: String(s.batchId || ""), prepareFull: s.prepareFull === true,
            prepDay: Number.isInteger(s.prepDay) && s.prepDay >= -2 && s.prepDay < 7 ? s.prepDay : null };
    }
    const additions = {};
    for (const [key, list] of Object.entries(raw.additions || {})) {
        if (/^[0-6]-(ontbijt|lunch|diner|snack|fruit|los)$/.test(key) && Array.isArray(list))
            additions[key] = list.filter(x => x?.entry && Number(x.portions) > 0);
    }
    return { ...plan, additions, foodprep: raw.foodprep !== false, notes: String(raw.notes || "").slice(0, 1200), approvedAt: raw.approvedAt || null,
        approvalMode: raw.approvedAt ? (raw.approvalMode === "menu-only" ? "menu-only" : "with-daily") : null,
        syncedEntryIds: Array.isArray(raw.syncedEntryIds) ? raw.syncedEntryIds.filter(id => typeof id === "string") : null,
        shoppingChecked: Array.isArray(raw.shoppingChecked) ? raw.shoppingChecked.filter(Number.isInteger) : [] };
}
export function mealSelectionState(plan, meal) {
    const selected = Array.from({ length: 7 }, (_, day) => Boolean(plan.slots[`${day}-${meal}`]?.enabled));
    return { checked: selected.every(Boolean), indeterminate: selected.some(Boolean) && !selected.every(Boolean) };
}
export function setWeekSlotEnabled(plan, id, enabled, makeId = () => crypto.randomUUID()) {
    const slot = plan.slots[id];
    if (!slot || slot.enabled === enabled) return;
    slot.enabled = enabled; slot.approved = false;
    if (!enabled) { slot.batchId = ""; slot.prepDay = null; slot.prepareFull = false; }
    else if (slot.entry && slot.entry.source !== "product") assignBatch(plan, id, slot.entry, makeId);
}
export function batchUsage(plan, batchId, except = "") {
    return Object.entries(plan.slots).reduce((sum, [id, slot]) =>
        sum + (id !== except && slot.enabled && slot.batchId === batchId ? Number(slot.portions) || 0 : 0), 0);
}
export function scaleEntry(entry, yieldPortions) {
    const factor = yieldPortions / positive(entry.servings);
    return { ...entry, servings: yieldPortions, ingredients: (entry.ingredients || []).map(i => ({ ...i, amount: Number(i.amount) * factor })) };
}
// Link a serving to an existing preparation when it has enough portions left.
export function assignBatch(plan, id, entry, makeId = () => crypto.randomUUID(), prepDay = Number(id.split("-")[0])) {
    const slot = plan.slots[id];
    if (!slot) return;
    const same = other => entry.recipeId || other?.recipeId ? Boolean(entry.recipeId && entry.recipeId === other?.recipeId)
        : (!entry.mealCategory || !other?.mealCategory || entry.mealCategory === other.mealCategory)
            && String(entry.title).trim().toLowerCase() === String(other?.title || "").trim().toLowerCase();
    const candidate = Object.entries(plan.slots).find(([otherId, s]) => otherId !== id && s.enabled && s.batchId
        && (s.prepDay === null || s.prepDay <= Number(id[0])) && same(s.entry)
        && (!s.prepareFull || batchUsage(plan, s.batchId, id) + slot.portions <= positive(s.entry.servings)));
    if (candidate) {
        const s = candidate[1];
        const needed = batchUsage(plan, s.batchId, id) + slot.portions;
        const scaled = needed > s.entry.servings ? scaleEntry(s.entry, needed) : s.entry;
        for (const other of Object.values(plan.slots)) if (other.batchId === s.batchId && other !== slot) {
            other.entry = scaled;
            if (scaled !== s.entry) other.approved = false;
        }
        Object.assign(slot, { entry: scaled, batchId: s.batchId, prepDay: s.prepDay, prepareFull: s.prepareFull === true, approved: false });
    } else {
        const yieldPortions = Math.max(positive(entry.servings), slot.portions);
        Object.assign(slot, { entry: yieldPortions === entry.servings ? entry : scaleEntry(entry, yieldPortions),
            batchId: makeId(), prepDay, prepareFull: false, approved: false });
    }
}
// Repair older automatically created batches for the same recipe.
export function consolidateBatches(plan, makeId = () => crypto.randomUUID()) {
    const groups = new Map();
    for (const [id, slot] of Object.entries(plan.slots)) {
        if (!slot.enabled || !slot.entry || slot.prepareFull) continue;
        const e = slot.entry;
        const key = e.recipeId ? `recipe:${e.recipeId}` : `text:${e.mealCategory || id.split("-")[1]}:${e.title.trim().toLowerCase()}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push([id, slot]);
    }
    let count = 0;
    for (const group of groups.values()) {
        if (group.length < 2) continue;
        if (group[0][1].batchId && group.every(([, s]) => s.batchId === group[0][1].batchId)) continue;
        const total = group.reduce((n, [, s]) => n + s.portions, 0);
        const base = group[0][1].entry;
        const entry = scaleEntry(base, total);
        const batchId = makeId();
        const prepDay = Math.min(...group.map(([id, s]) => s.prepDay ?? Number(id[0])));
        for (const [, s] of group) Object.assign(s, { entry, batchId, prepDay, prepareFull: true, approved: false });
        count++;
    }
    return count;
}
export function recipeEntry(recipe) {
    const ingredients = expandRecipeIngredients(recipe.ingredients || []).map(item => {
        const unit = String(item.unit || "g");
        const factor = ["g", "ml"].includes(unit) ? 1 : Number(item.gramsPerUnit);
        const basisUnit = item.product?.basisUnit === "ml" ? "ml" : "g";
        const convertible = Number.isFinite(factor) && factor > 0;
        return { name: String(item.product?.name || "Ingrediënt"), amount: convertible ? Number(item.amount) * factor : Number(item.amount),
            unit: convertible && !["g", "ml"].includes(unit) ? basisUnit : unit };
    });
    const stored = recipe.nutritionTotal || recipe.nutritionPerServing;
    const completeStored = stored && NUTRITION_KEYS.every(k => stored[k] !== null && stored[k] !== undefined && Number.isFinite(Number(stored[k])));
    const completeProducts = recipe.ingredients?.length && recipe.ingredients.every(i => i.product && NUTRITION_KEYS.every(k => i.product[k] !== null && i.product[k] !== undefined && Number.isFinite(Number(i.product[k]))));
    const nutrition = completeStored ? getRecipeNutritionPerServing(recipe)
        : completeProducts ? calculateRecipeNutrition(recipe.ingredients, positive(recipe.servings)).perServing : null;
    return { source: "library", recipeId: recipe.id, title: recipe.title || "Recept", servings: positive(recipe.servings), nutritionPerServing: nutrition,
        ingredients, steps: Array.isArray(recipe.steps) ? recipe.steps.map(String) : [], prepMinutes: Number(recipe.prepMinutes || 0) + Number(recipe.cookMinutes || 0),
        freezerFriendly: false, notes: "", imageUrl: recipe.images?.[0]?.url || "" };
}
export function plannedAdditions(plan) {
    return Object.entries(plan?.additions || {}).flatMap(([key, items]) =>
        (key.endsWith("-los") || plan.slots[key]?.enabled) ? (items || []).map((item, index) => ({ ...item, key, index, day: Number(key[0]), extra: true })) : []);
}
export function weekDayNutrition(plan) {
    const days = Array.from({ length: 7 }, () => ({ ...sumNutritionValues([]), incomplete: false }));
    const add = (day, entry, portions) => {
        const n = entry?.nutritionPerServing;
        if (!n || !NUTRITION_KEYS.every(k => Number.isFinite(n[k]) && n[k] >= 0)) { days[day].incomplete = true; return; }
        for (const k of NUTRITION_KEYS) days[day][k] += n[k] * portions;
    };
    for (const [id, slot] of Object.entries(plan?.slots || {})) if (slot.enabled && slot.entry) add(Number(id[0]), slot.entry, slot.portions);
    for (const item of plannedAdditions(plan)) add(item.day, item.entry, item.portions);
    return days;
}
export function canApprove(plan, requireChecks = true) {
    const enabled = Object.values(plan.slots).filter(s => s.enabled);
    return (enabled.length > 0 || plannedAdditions(plan).length > 0) && plannedAdditions(plan).every(s => (!requireChecks || s.approved) && s.entry?.title && Array.isArray(s.entry.ingredients) && s.entry.ingredients.length
        && s.entry.ingredients.every(i => i.name && Number(i.amount) > 0 && i.unit))
        && enabled.every(s => s.entry?.title && (!requireChecks || s.approved) && s.portions > 0
        && Array.isArray(s.entry.ingredients) && s.entry.ingredients.length > 0
        && s.entry.ingredients.every(i => i.name && Number(i.amount) > 0 && i.unit));
}
export function approveAllWeekItems(plan) {
    if (!plan || !canApprove(plan, false) || weekDayNutrition(plan).some(day => day.incomplete)) return false;
    for (const slot of Object.values(plan.slots)) if (slot.enabled) slot.approved = true;
    for (const [key, items] of Object.entries(plan.additions || {})) {
        if (key.endsWith("-los") || plan.slots[key]?.enabled) for (const item of items || []) item.approved = true;
    }
    return true;
}
export function approveFilledWeekItems(plan) {
    let count = 0;
    const mark = item => { if (item?.entry && !item.approved) { item.approved = true; count++; } };
    for (const slot of Object.values(plan?.slots || {})) if (slot.enabled) mark(slot);
    for (const [key, items] of Object.entries(plan?.additions || {})) {
        if (key.endsWith("-los") || plan.slots[key]?.enabled) for (const item of items || []) mark(item);
    }
    return count;
}
export function shoppingList(plan) {
    if (!plan.approvedAt || !canApprove(plan)) return [];
    const result = new Map();
    const prepared = new Set();
    for (const slot of Object.values(plan.slots)) {
        if (!slot.enabled || !slot.entry) continue;
        const full = slot.prepareFull && slot.batchId;
        if (full && prepared.has(slot.batchId)) continue;
        if (full) prepared.add(slot.batchId);
        const multiplier = full ? 1 : positive(slot.portions) / positive(slot.entry.servings);
        for (const item of slot.entry.ingredients || []) {
            const name = String(item.name).trim();
            const unit = String(item.unit).trim();
            const key = name.toLocaleLowerCase("nl-NL").replace(/\s+/g, " ") + "|" + unit.toLowerCase();
            const row = result.get(key) || { name, unit, amount: 0 };
            row.amount += Number(item.amount) * multiplier;
            result.set(key, row);
        }
    }
    for (const item of plannedAdditions(plan)) {
        for (const ingredient of item.entry.ingredients || []) {
            const name = String(ingredient.name).trim(), unit = String(ingredient.unit).trim();
            const key = name.toLocaleLowerCase("nl-NL").replace(/\s+/g, " ") + "|" + unit.toLowerCase();
            const row = result.get(key) || { name, unit, amount: 0 };
            row.amount += Number(ingredient.amount) * positive(item.portions) / positive(item.entry.servings);
            result.set(key, row);
        }
    }
    return [...result.values()].sort((a, b) => a.name.localeCompare(b.name, "nl"));
}
export function prepBatches(plan) {
    if (!plan.approvedAt || !canApprove(plan)) return [];
    const groups = new Map();
    for (const [id, slot] of Object.entries(plan.slots)) {
        if (!slot.enabled || !slot.entry || !["ontbijt", "lunch", "diner"].includes(id.split("-")[1])) continue;
        const e = slot.entry;
        const key = slot.batchId || JSON.stringify([e.recipeId || "", e.title, e.servings, e.ingredients]);
        const group = groups.get(key) || { title: e.title, portions: 0, yieldPortions: e.servings, prepDay: slot.prepDay ?? null, days: [], freezerFriendly: Boolean(e.freezerFriendly) };
        group.portions += slot.portions; group.days.push(DAYS[Number(id[0])]); groups.set(key, group);
    }
    return [...groups.values()].sort((a, b) => b.portions - a.portions);
}
