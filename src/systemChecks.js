import { calculateFoodNutrition, calculateRecipeNutrition, getDayNutritionTotals, dayNutritionFields } from "./nutrition.js";
import { estimateFoodConversion } from "./foodConversions.js";
import { findUniqueExactProductMatch, findFoodProductMatches } from "./productSearch.js";
import { wouldCreateRecipeCycle, expandRecipeIngredients, makeRecipeComponent } from "./recipeComponents.js";
import { paginateItems } from "./domain.js";
import { mergeImportedDayTotals } from "./dayImport.js";

const food = { id: "food", name: "Testproduct", basisUnit: "g", basisAmount: 100, kcal: 150, carbs: 20, protein: 5, fat: 4 };
const ingredient = { product: food, amount: 200, unit: "g", gramsPerUnit: 1 };
const near = (a, b) => Number.isFinite(a) && Math.abs(a - b) < 0.000001;
const expect = (condition, message) => { if (!condition) throw new Error(message); };

// These fixtures never read or write a user's database.
export const systemChecks = [
    ["Excel-import", "Bestaande producten en recepten blijven behouden", () => {
        const entries = { a: { source: "recipe", kcal: 300, carbs: 40, protein: 10, fat: 8 } };
        const result = mergeImportedDayTotals({ foodEntries: entries, stappen: 123 }, "2026-01-01", { kcal: 400, carbs: 45, protein: 12, fat: 9 });
        expect(result.foodEntries === entries && result.stappen === 123 && result.manualKcalIn === 100, "Daggegevens verloren");
    }],
    ["Excel-import", "Te laag totaal wordt geweigerd", () => {
        let rejected = false;
        try { mergeImportedDayTotals({ foodEntries: { a: { kcal: 300 } } }, "2026-01-01", { kcal: 100, carbs: 0, protein: 0, fat: 0 }); }
        catch { rejected = true; }
        expect(rejected, "Ongeldig totaal geaccepteerd");
    }],
    ["Dagregistratie", "Product per 100 gram", () => expect(near(calculateFoodNutrition(ingredient).kcal, 300), "Onjuiste kcal")],
    ["Dagregistratie", "Handmatige invoer plus producten", () => {
        const total = getDayNutritionTotals({ manualKcalIn: 100, manualCarbsIn: 2, foodEntries: { a: { kcal: 300, carbs: 40 } } }).total;
        expect(near(total.kcal, 400) && near(total.carbs, 42), "Onjuist dagtotaal");
    }],
    ["Dagregistratie", "Bestaand totaal wordt niet dubbel geteld", () => {
        expect(near(getDayNutritionTotals({ kcalIn: 300, foodEntries: { a: { kcal: 300 } } }).total.kcal, 300), "Dubbele invoer");
    }],
    ["Dagregistratie", "Verwijderen behoudt handmatige waarden", () => {
        const fields = dayNutritionFields({ kcal: 75, protein: 5 }, []);
        expect(fields.kcalIn === 75 && fields.proteinIn === 5 && fields.manualKcalIn === 75, "Handmatige waarden verloren");
    }],
    ["Recepten", "Voedingswaarden per portie", () => {
        const result = calculateRecipeNutrition([ingredient], 4);
        expect(near(result.total.kcal, 300) && near(result.perServing.kcal, 75), "Onjuiste portiewaarde");
    }],
    ["Recepten", "Basisrecept uitsplitsen", () => {
        const component = makeRecipeComponent({ id: "a", title: "Test", servings: 4, ingredients: [ingredient], nutritionTotal: { kcal: 300, carbs: 40, protein: 10, fat: 8 } }, 2);
        expect(near(expandRecipeIngredients([component])[0].amount, 100), "Onjuiste hoeveelheid basisrecept");
    }],
    ["Recepten", "Kringverwijzingen blokkeren", () => {
        const recipes = [{ id: "a", ingredients: [{ subRecipe: { recipeId: "b" } }] }, { id: "b", ingredients: [] }];
        expect(wouldCreateRecipeCycle("b", "a", recipes) && !wouldCreateRecipeCycle("a", "b", recipes), "Kringcontrole onjuist");
    }],
    ["Voedingsmiddelen", "Hoofdletters en alternatieve namen", () => {
        const p = { id: "1", name: "Kool bloem", aliases: ["bloemkool"] };
        expect(findUniqueExactProductMatch("BLOEMKOOL", [p]) === p, "Naam niet gekoppeld");
    }],
    ["Voedingsmiddelen", "Exacte naam boven overige resultaten", () => {
        const p = { id: "1", name: "Mayonaise" };
        expect(findFoodProductMatches("mayonaise", [{ id: "2", name: "Mayonaise light" }, p])[0] === p, "Volgorde onjuist");
    }],
    ["Omrekening", "Theelepel naar milliliter", () => {
        const result = estimateFoodConversion({ name: "Water", basisUnit: "ml" }, "theelepel");
        expect(result && result.value > 0, "Geen volumeomrekening");
    }],
    ["Omrekening", "Onbekend stuk krijgt geen standaardgewicht", () => {
        expect(estimateFoodConversion({ name: "Onbekend", basisUnit: "g" }, "stuk") === null, "Onbekend gewicht ingevuld");
    }],
    ["Omrekening", "Bekende stukmaat", () => {
        expect(estimateFoodConversion(food, "stuk", 45)?.value === 45, "Onjuiste stukmaat");
    }],
    ["Interface", "Paginering behoudt alle resultaten", () => {
        const items = Array.from({ length: 25 }, (_, i) => i);
        const pages = [0, 1, 2].map(page => paginateItems(items, page, 12).items);
        expect(pages.flat().length === 25 && pages[2][0] === 24, "Resultaten ontbreken");
    }]
];

export function runSystemChecks() {
    return systemChecks.map(([group, name, check]) => {
        try { check(); return { group, name, passed: true }; }
        catch (error) { return { group, name, passed: false, message: error.message || "Controle mislukt" }; }
    });
}
