function weekCategoryAllowed(meal, categoryId, categories = {}, preferences = null) {
    if (meal === "fruit") return false;
    const normalize = value => String(value || "").trim().toLocaleLowerCase("nl-NL").replace(/^snacks$/, "snack");
    if (Array.isArray(preferences?.[meal])) return preferences[meal].some(id => String(id) === String(categoryId)
        || normalize(categories[id]) && normalize(categories[id]) === normalize(categories[categoryId] || categoryId));
    const name = String(categories[categoryId] || categoryId || "").trim().toLocaleLowerCase("nl-NL");
    const allowed = { ontbijt: ["ontbijt", "brood"], lunch: ["lunch", "brood"], diner: ["diner"],
        snack: ["tussendoor", "snack", "snacks"] };
    return (allowed[meal] || []).includes(name);
}
function readWeekCategoryPreferences(raw) {
    if (raw?.configured !== true) return null;
    return Object.fromEntries(["ontbijt", "lunch", "diner", "snack"].map(meal => [meal,
        Object.entries(raw.meals?.[meal] || {}).filter(([, selected]) => selected === true).map(([id]) => id)]));
}
module.exports = { weekCategoryAllowed, readWeekCategoryPreferences };
