import test from "node:test";
import assert from "node:assert/strict";
import { preferredFruitEntries, fruitMenuEntry } from "../src/weekMenuFruit.js";

test("Fruit komt uit profielnamen en gebruikt voedingswaarden per 100 gram", () => {
    const apple = { name: "Appel", basisUnit: "g", basisAmount: 100, kcal: 52, carbs: 12, protein: 0.3, fat: 0.2 };
    const entries = preferredFruitEntries("appel, onbekend", [apple]);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].source, "product");
    assert.equal(entries[0].ingredients[0].amount, 100);
    assert.equal(entries[0].nutritionPerServing.kcal, 52);
    assert.equal(fruitMenuEntry({ ...apple, basisUnit: "ml" }), null);
});
