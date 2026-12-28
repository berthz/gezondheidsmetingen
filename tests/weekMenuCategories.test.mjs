import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { weekCategoryAllowed, searchWeekRecipes, defaultWeekCategoryPreferences, readWeekCategoryPreferences, writeWeekCategoryPreferences } from "../src/weekMenuCategories.js";
const server = createRequire(import.meta.url)("../functions/weekMenuCategories.js");
test("Weekmenu beperkt categorieën op maaltijd, inclusief eigen broodcategorie", () => {
    const categories = { abc: "Brood", def: "Diner" };
    for (const [meal, category, expected] of [
        ["ontbijt", "ontbijt", true], ["ontbijt", "abc", true], ["lunch", "abc", true],
        ["ontbijt", "def", false], ["lunch", "diner", false], ["diner", "abc", false],
        ["diner", "def", true], ["snack", "tussendoor", true], ["fruit", "diner", false]
    ]) {
        assert.equal(weekCategoryAllowed(meal, category, categories), expected);
        assert.equal(server.weekCategoryAllowed(meal, category, categories), expected);
    }
});

test("Eigen categorieën gelden per eetmoment in zoeken en op de server, ook bij lege selectie", () => {
    const defaults = defaultWeekCategoryPreferences([["b", "Brood"], ["s", "Tussendoor"], ["d", "Diner"]]);
    assert.deepEqual(defaults.ontbijt, ["b"]);
    defaults.snack = ["b", "d"]; defaults.fruit = [];
    const stored = writeWeekCategoryPreferences(defaults);
    delete stored.meals.fruit; // Realtime Database omits empty objects.
    const prefs = readWeekCategoryPreferences(stored);
    assert.deepEqual(server.readWeekCategoryPreferences(stored), prefs);
    assert.equal(weekCategoryAllowed("snack", "d", {}, prefs), true);
    assert.equal(server.weekCategoryAllowed("fruit", "d", {}, prefs), false);
    assert.equal(weekCategoryAllowed("fruit", "fruit", {}, { fruit: ["fruit"] }), false);
    assert.equal(server.weekCategoryAllowed("fruit", "fruit", {}, { fruit: ["fruit"] }), false);
    assert.deepEqual(searchWeekRecipes([{ title: "Soep", category: "d" }], "soep", "snack", x => x, prefs).length, 1);
});

test("Snackcategorie werkt ook bij oudere recepten met een categorienaam in plaats van id", () => {
    const categories = { custom123: "Snacks" }, preferences = { snack: ["custom123"] };
    for (const allowed of [weekCategoryAllowed, server.weekCategoryAllowed]) {
        assert.equal(allowed("snack", "custom123", categories, preferences), true);
        assert.equal(allowed("snack", "Snack", categories, preferences), true);
        assert.equal(allowed("snack", "Snacks", categories, preferences), true);
    }
});

test("Receptzoeker vindt woorden onafhankelijk van hoofdletters en accenten binnen de passende categorie", () => {
    const recipes = [{ title: "Gezonde vegan Twix-bars", category: "s" },
        { title: "Vegan diner", category: "d" }, { title: "Crème lunch", category: "l" }];
    const labels = { s: "Tussendoor", d: "Diner", l: "Lunch" };
    const label = id => labels[id];
    assert.deepEqual(searchWeekRecipes(recipes, "VEGAN twix", "snack", label), [recipes[0]]);
    assert.deepEqual(searchWeekRecipes(recipes, "vegan", "ontbijt", label), []);
    assert.deepEqual(searchWeekRecipes(recipes, "creme", "lunch", label), [recipes[2]]);
});
