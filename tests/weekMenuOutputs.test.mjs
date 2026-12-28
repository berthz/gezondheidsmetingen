import test from "node:test";
import assert from "node:assert/strict";
import { newWeek } from "../src/weekMenuCore.js";
import { groupShoppingItems, shoppingText, weekRecipeBook } from "../src/weekMenuOutputs.js";

test("Boodschappen worden gegroepeerd en volledig gekopieerd met afvinkstatus", () => {
    const groups = groupShoppingItems([{ name: "Appel", amount: 2, unit: "stuk" },
        { name: "Kaas", amount: 100, unit: "g" }, { name: "Onbekend", amount: 1, unit: "g" }]);
    assert.deepEqual(groups.map(g => g.name), ["Fruit", "Zuivel, kaas en eieren", "Overig"]);
    assert.match(shoppingText(groups, String, [1]), /☑ Kaas – 100 g/);
    assert.match(shoppingText(groups), /☐ Onbekend – 1 g/);
});

test("Recept staat eenmaal in weekboek met alle dagen en een gedeelde bereiding eenmaal geteld", () => {
    const plan = newWeek("2026-12-21");
    const entry = { source: "library", recipeId: "brood", title: "Brood", servings: 10,
        ingredients: [{ name: "Meel", amount: 1000, unit: "g" }] };
    for (let day = 0; day < 5; day++) Object.assign(plan.slots[`${day}-ontbijt`], {
        enabled: true, entry, portions: 2, batchId: "batch", prepareFull: true });
    plan.approvedAt = 1;
    const book = weekRecipeBook(plan);
    assert.equal(book.length, 1);
    assert.equal(book[0].uses.length, 5);
    assert.equal(book[0].portions, 10);
    assert.equal(book[0].ingredients[0].amount, 1000);
});
