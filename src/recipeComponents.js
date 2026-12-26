import { getRecipeNutritionPerServing, getRecipePortionCount } from "./nutrition.js";

export const isRecipeComponent = item => Boolean(item?.subRecipe?.recipeId);

export function recipeDependsOn(recipeId, targetId, recipes = [], visited = new Set()) {
    if (!recipeId || !targetId) return false;
    if (recipeId === targetId) return true;
    if (visited.has(recipeId)) return false;
    visited.add(recipeId);
    const recipe = recipes.find(item => item.id === recipeId);
    return (recipe?.ingredients || []).some(item => isRecipeComponent(item)
        && recipeDependsOn(item.subRecipe.recipeId, targetId, recipes, visited));
}

export function wouldCreateRecipeCycle(parentId, childId, recipes = []) {
    return Boolean(parentId && recipeDependsOn(childId, parentId, recipes));
}

// Store a snapshot so later edits never silently change an existing recipe or day.
export function expandRecipeIngredients(ingredients = [], multiplier = 1, depth = 0) {
    if (depth > 30) return [];
    return ingredients.flatMap(item => {
        const amount = Number(item?.amount) * multiplier;
        if (!Number.isFinite(amount) || amount <= 0) return [];
        if (isRecipeComponent(item)) {
            const servings = Math.max(1, Number(item.subRecipe.servings) || 1);
            return expandRecipeIngredients(item.subRecipe.ingredients || [], amount / servings, depth + 1);
        }
        return item.product ? [{ ...item, amount }] : [];
    });
}

export function makeRecipeComponent(recipe, portions = 1) {
    const nutrition = getRecipeNutritionPerServing(recipe);
    return {
        product: { id: `recipe-${recipe.id}`, name: recipe.title || "Recept", source: "Recept", basisUnit: "portie", basisAmount: 1, ...nutrition },
        amount: portions, unit: "portie", gramsPerUnit: 1,
        subRecipe: {
            recipeId: recipe.id, title: recipe.title || "Recept", servings: getRecipePortionCount(recipe),
            updatedAt: Number(recipe.updatedAt) || 0,
            ingredients: JSON.parse(JSON.stringify(expandRecipeIngredients(recipe.ingredients || [])))
        }
    };
}

export function componentIsStale(item, recipes = [], visited = new Set()) {
    if (!isRecipeComponent(item)) return false;
    const id = item.subRecipe.recipeId;
    const current = recipes.find(recipe => recipe.id === id);
    if (!current || (Number(current.updatedAt) || 0) !== (Number(item.subRecipe.updatedAt) || 0)) return true;
    if (visited.has(id)) return true;
    visited.add(id);
    return (current.ingredients || []).some(child => componentIsStale(child, recipes, new Set(visited)));
}
