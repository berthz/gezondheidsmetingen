import { addDays, plannedAdditions } from "./weekMenuCore.js";
import { NUTRITION_KEYS, calculateFoodNutrition } from "./nutrition.js";
import { expandRecipeIngredients } from "./recipeComponents.js";

const positive = value => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 1;
const nutrition = (values, factor) => Object.fromEntries(NUTRITION_KEYS.map(key => [key, Number(values?.[key] || 0) * factor]));

// Store a normal editable day entry, using the planned snapshot for its totals.
function dayEntry(entry, portions, recipes, addedAt) {
    const servings = positive(entry.servings), multiplier = portions / servings;
    const totals = nutrition(entry.nutritionPerServing, portions);
    const recipe = recipes.find(r => r.id && r.id === entry.recipeId);
    let items = [];
    if (recipe) {
        const recipeServings = positive(recipe.servings);
        const expanded = expandRecipeIngredients(recipe.ingredients || [], portions / recipeServings);
        const calculated = expanded.map(item => {
            const product = item.product;
            const values = calculateFoodNutrition(item);
            if (!values) return null;
            const snapshot = Object.fromEntries(["id", "code", "name", "source", "category", "basisUnit", "basisAmount", ...NUTRITION_KEYS]
                .filter(key => product[key] !== undefined && product[key] !== null).map(key => [key, product[key]]));
            return { name: product.name, product: snapshot, amount: item.amount, unit: item.unit || product.basisUnit || "g", gramsPerUnit: Number(item.gramsPerUnit) || 1, ...values };
        });
        const sums = Object.fromEntries(NUTRITION_KEYS.map(key => [key, calculated.reduce((sum, item) => sum + (item?.[key] || 0), 0)]));
        // A library recipe may have changed since the week was planned.
        if (calculated.length && calculated.every(Boolean) && NUTRITION_KEYS.every(key => Math.abs(sums[key] - totals[key]) < 0.01)) items = calculated;
    }
    if (!items.length && entry.source === "product" && entry.ingredients?.length === 1) {
        const ingredient = entry.ingredients[0];
        const amount = Number(ingredient.amount) * multiplier;
        if (amount > 0) {
            const unit = ingredient.unit === "ml" ? "ml" : "g";
            const product = { name: entry.title, source: "Weekmenu", basisUnit: unit, basisAmount: 100,
                ...nutrition(totals, 100 / amount) };
            items = [{ name: entry.title, product, amount, unit, gramsPerUnit: 1, ...totals }];
        }
    }
    if (!items.length) {
        // AI recipes have aggregate values only. Keep an editable portion snapshot
        // without inventing nutrition values for individual ingredients.
        const product = { name: entry.title, source: "Weekmenu", basisUnit: "stuk", basisAmount: 1, ...nutrition(entry.nutritionPerServing, 1) };
        items = [{ name: entry.title, product, amount: portions, unit: "stuk", gramsPerUnit: 1, ...totals }];
    }
    const isProduct = entry.source === "product";
    return { source: isProduct ? "product" : "recipe", ...(entry.recipeId ? { recipeId: entry.recipeId } : {}),
        title: entry.title, portions, recipeServings: servings, recipeMultiplier: multiplier, items, ...totals, addedAt };
}

export function weekMenuDayEntries(plan, recipes = [], addedAt = Date.now()) {
    const days = new Map();
    const add = (day, key, entry, portions) => {
        const date = addDays(plan.week, day);
        if (!days.has(date)) days.set(date, {});
        const id = weekMenuEntryId(plan.week, key);
        days.get(date)[id] = { ...dayEntry(entry, Number(portions), recipes, addedAt), id };
    };
    for (const [key, slot] of Object.entries(plan.slots || {})) {
        if (slot.enabled && slot.entry && Number(slot.portions) > 0) add(Number(key[0]), key, slot.entry, slot.portions);
    }
    for (const item of plannedAdditions(plan)) {
        add(item.day, weekMenuExtraKey(item.key, item, item.index), item.entry, item.portions);
    }
    return days;
}

// Firebase may reorder object keys and omit empty fields. Compare the editable
// content only, with rounded numbers, to recognize changes made in daily input.
export function weekMenuEntryId(week, key) {
    return `wm_${week}_${key.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
}

export function weekMenuExtraKey(key, item, index) {
    return `${key}_extra_${item.id || index}`;
}

function fingerprint(entry) {
    const round = x => Math.round((Number(x) || 0) * 1e8) / 1e8;
    return JSON.stringify([entry.title, entry.source, entry.recipeId || "", round(entry.portions),
        ...NUTRITION_KEYS.map(k => round(entry[k])), (entry.items || []).map(i => [i.name, i.product?.id || "", i.unit,
            round(i.amount), round(i.gramsPerUnit), ...NUTRITION_KEYS.map(k => round(i[k]))])]);
}

// Planning remains intact when actual intake changes.
export function weekMenuRegistrationStatus({ entry, marker, planned, wasSynced = false, loaded = true }) {
    if (!loaded) return "unknown";
    if (!entry) return marker?.active || wasSynced && !marker ? "removed" : "pending";
    if (!marker?.active) return "changed";
    if (fingerprint(entry) !== marker.fingerprint || planned && fingerprint(planned) !== marker.fingerprint) return "changed";
    return "registered";
}

export function reconcileWeekMenuDay(currentEntries, currentImports, desired, week) {
    const entries = { ...currentEntries }, imports = { ...currentImports };
    const prefix = `wm_${week}_`;
    for (const [id, marker] of Object.entries(imports)) {
        if (!id.startsWith(prefix) || !marker.active || desired[id]) continue;
        if (entries[id] && fingerprint(entries[id]) === marker.fingerprint) delete entries[id];
        imports[id] = { ...marker, active: false };
    }
    for (const [id, entry] of Object.entries(desired)) {
        const marker = imports[id];
        if (marker?.active) {
            // A missing entry was deliberately removed in daily input.
            if (!entries[id] || fingerprint(entries[id]) !== marker.fingerprint) continue;
        } else if (entries[id]) continue;
        const next = { ...entry, addedAt: entries[id]?.addedAt || entry.addedAt };
        entries[id] = next;
        imports[id] = { active: true, fingerprint: fingerprint(next) };
    }
    return { entries, imports };
}
