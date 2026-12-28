// Category names may be custom, so compare their displayed labels.
export function weekCategoryAllowed(meal, categoryId, categories = {}, preferences = null) {
    if (meal === "fruit") return false;
    const normalize = value => String(value || "").trim().toLocaleLowerCase("nl-NL").replace(/^snacks$/, "snack");
    if (Array.isArray(preferences?.[meal])) return preferences[meal].some(id => String(id) === String(categoryId)
        || normalize(categories[id]) && normalize(categories[id]) === normalize(categories[categoryId] || categoryId));
    const name = String(categories[categoryId] || categoryId || "").trim().toLocaleLowerCase("nl-NL");
    const allowed = { ontbijt: ["ontbijt", "brood"], lunch: ["lunch", "brood"], diner: ["diner"],
        snack: ["tussendoor", "snack", "snacks"] };
    return (allowed[meal] || []).includes(name);
}

export function searchWeekRecipes(recipes, query = "", meal = "", categoryLabel = value => value, preferences = null, categories = {}) {
    const normalize = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("nl-NL").trim();
    const words = normalize(query).split(/\s+/).filter(Boolean);
    return (recipes || []).filter(recipe => (!meal || weekCategoryAllowed(meal, recipe.category, { ...categories, [recipe.category]: categoryLabel(recipe.category) }, preferences))
        && words.every(word => normalize(recipe.title).includes(word)));
}

export function defaultWeekCategoryPreferences(options) {
    return Object.fromEntries(WEEK_MEALS.map(meal => [meal,
        options.filter(([id, label]) => weekCategoryAllowed(meal, id, { [id]: label })).map(([id]) => id)]));
}

export const WEEK_MEALS = ["ontbijt", "lunch", "diner", "snack"];
export function readWeekCategoryPreferences(raw) {
    if (raw?.configured !== true) return null;
    return Object.fromEntries(WEEK_MEALS.map(meal => [meal, Object.entries(raw.meals?.[meal] || {})
        .filter(([, selected]) => selected === true).map(([id]) => id)]));
}
export function writeWeekCategoryPreferences(preferences) {
    return { configured: true, meals: Object.fromEntries(WEEK_MEALS.map(meal => [meal,
        Object.fromEntries((preferences[meal] || []).map(id => [id, true]))])) };
}
