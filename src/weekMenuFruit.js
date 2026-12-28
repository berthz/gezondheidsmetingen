import { findUniqueExactProductMatch } from "./productSearch.js";
import { calculateFoodNutrition } from "./nutrition.js";

export function fruitMenuEntry(product) {
    if (!product || (product.basisUnit || "g") !== "g") return null;
    const nutritionPerServing = calculateFoodNutrition({ product, amount: 100, gramsPerUnit: 1 });
    if (!nutritionPerServing) return null;
    return { source: "product", title: product.name, servings: 1,
        ingredients: [{ name: product.name, amount: 100, unit: "g" }], nutritionPerServing, steps: [] };
}

export function preferredFruitEntries(preferences, products) {
    return String(preferences || "").split(/[,;\n]+/).map(name => name.trim()).filter(Boolean)
        .map(name => fruitMenuEntry(findUniqueExactProductMatch(name, products))).filter(Boolean);
}
