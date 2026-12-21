// Canonical nutrition rules used by recipes, day entries, and summaries.
// manual* values contain only manual corrections; *In totals include registered food.
export const NUTRITION_KEYS = Object.freeze(["kcal", "carbs", "protein", "fat"]);

export function nutritionNumber(value, fallback = 0) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
}

export function emptyNutrition() {
    return Object.fromEntries(NUTRITION_KEYS.map(key => [key, 0]));
}

export function normalizeNutrition(values = {}) {
    return Object.fromEntries(NUTRITION_KEYS.map(key => [key, nutritionNumber(values?.[key])]));
}

export function sumNutritionValues(items = []) {
    return items.reduce((total, item) => {
        NUTRITION_KEYS.forEach(key => { total[key] += nutritionNumber(item?.[key]); });
        return total;
    }, emptyNutrition());
}

export function calculateFoodNutrition(item) {
    const product = item?.product;
    if (!product || !NUTRITION_KEYS.every(key => product[key] !== undefined && product[key] !== null)) return null;
    const amount = nutritionNumber(item.amount);
    if (amount <= 0) return null;
    // Keep the app's established fallback: units without an explicit conversion
    // use a 1:1 ratio. Existing saved recipes may not have a conversion field.
    const gramsPerUnit = nutritionNumber(item.gramsPerUnit) || 1;
    const basisAmount = nutritionNumber(product.basisAmount, 100) || 100;
    const ratio = amount * gramsPerUnit / basisAmount;
    return Object.fromEntries(NUTRITION_KEYS.map(key => [key, nutritionNumber(product[key]) * ratio]));
}

export function calculateRecipeNutrition(ingredients = [], servings = 1) {
    const total = sumNutritionValues(ingredients.map(calculateFoodNutrition).filter(Boolean));
    const safeServings = Math.max(1, nutritionNumber(servings, 1));
    const perServing = Object.fromEntries(NUTRITION_KEYS.map(key => [key, total[key] / safeServings]));
    return { total, perServing };
}

export function getRecipePortionCount(recipe) {
    return Math.max(1, nutritionNumber(recipe?.servings, 1));
}

export function getRecipeNutritionPerServing(recipe) {
    const storedPerServing = recipe?.nutritionPerServing || {};
    const total = recipe?.nutritionTotal || {};
    const servings = getRecipePortionCount(recipe);
    return Object.fromEntries(NUTRITION_KEYS.map(key => [
        key,
        total[key] !== undefined && total[key] !== null
            ? nutritionNumber(total[key]) / servings
            : nutritionNumber(storedPerServing[key])
    ]));
}

export function getRecipeNutritionForPortions(recipe, portions) {
    const eatenPortions = Math.max(0, nutritionNumber(portions));
    const recipeServings = getRecipePortionCount(recipe);
    const total = recipe?.nutritionTotal || {};
    const hasWholeRecipeTotals = NUTRITION_KEYS.some(key => total[key] !== undefined && total[key] !== null);
    if (hasWholeRecipeTotals) {
        const recipeMultiplier = eatenPortions / recipeServings;
        return Object.fromEntries(NUTRITION_KEYS.map(key => [key, nutritionNumber(total[key]) * recipeMultiplier]));
    }
    const perServing = getRecipeNutritionPerServing(recipe);
    return Object.fromEntries(NUTRITION_KEYS.map(key => [key, nutritionNumber(perServing[key]) * eatenPortions]));
}

export function getManualDayNutrition(day = {}) {
    const registered = sumNutritionValues(Object.values(day?.foodEntries || {}));
    return Object.fromEntries(NUTRITION_KEYS.map(key => {
        const manualKey = `manual${key[0].toUpperCase()}${key.slice(1)}In`;
        const totalKey = key === "kcal" ? "kcalIn" : `${key}In`;
        if (day?.[manualKey] !== undefined && day[manualKey] !== null) return [key, Math.max(0, nutritionNumber(day[manualKey]))];

        // Legacy records may contain either an inclusive total or the manual part only.
        const savedTotal = Math.max(0, nutritionNumber(day?.[totalKey]));
        return [key, savedTotal >= registered[key] ? savedTotal - registered[key] : savedTotal];
    }));
}

export function calculateDayNutritionTotals(manualValues = {}, foodEntries = []) {
    const manual = normalizeNutrition(manualValues);
    const registered = sumNutritionValues(foodEntries);
    const total = Object.fromEntries(NUTRITION_KEYS.map(key => [key, manual[key] + registered[key]]));
    return { manual, registered, total };
}

export function getDayNutritionTotals(day = {}) {
    return calculateDayNutritionTotals(getManualDayNutrition(day), Object.values(day?.foodEntries || {}));
}

export function dayNutritionFields(manualValues = {}, foodEntries = []) {
    const { manual, total } = calculateDayNutritionTotals(manualValues, foodEntries);
    return {
        manualKcalIn: manual.kcal,
        manualCarbsIn: manual.carbs,
        manualProteinIn: manual.protein,
        manualFatIn: manual.fat,
        kcalIn: total.kcal,
        carbsIn: total.carbs,
        proteinIn: total.protein,
        fatIn: total.fat
    };
}
