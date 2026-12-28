import test from "node:test";
import assert from "node:assert/strict";
import { newWeek } from "../src/weekMenuCore.js";
import { weekMenuDayEntries, reconcileWeekMenuDay } from "../src/weekMenuDaily.js";
import { dayNutritionFields, getManualDayNutrition } from "../src/nutrition.js";

const soup = { source: "ai", title: "Soep", servings: 2, ingredients: [{ name: "Wortel", amount: 400, unit: "g" }],
    nutritionPerServing: { kcal: 200, carbs: 20, protein: 8, fat: 5 } };

test("Weekmenu maakt per datum gewone daginvoer met gegeten porties en extra's", () => {
    const plan = newWeek("2026-12-21");
    Object.assign(plan.slots["0-diner"], { enabled: true, entry: soup, portions: 1 });
    plan.additions["0-diner"] = [{ id: "extra", entry: soup, portions: 0.5 }];
    plan.additions["2-los"] = [{ id: "los", entry: { source: "product", title: "Paprika", servings: 1,
        ingredients: [{ name: "Paprika", amount: 100, unit: "g" }], nutritionPerServing: { kcal: 30, carbs: 6, protein: 1, fat: 0 } }, portions: 1 }];
    const days = weekMenuDayEntries(plan, [], 123);
    assert.equal(days.size, 2);
    const monday = Object.values(days.get("2026-12-21"));
    assert.equal(monday.length, 2);
    assert.equal(monday[0].kcal, 200);
    assert.equal(monday[1].kcal, 100);
    assert.equal(monday[0].items[0].kcal, 200);
    assert.equal(Object.values(days.get("2026-12-23"))[0].items[0].amount, 100);
});

test("Opnieuw goedkeuren verdubbelt niet en bewaart bewerkte of verwijderde daginvoer", () => {
    const plan = newWeek("2026-12-21");
    Object.assign(plan.slots["0-diner"], { enabled: true, entry: soup, portions: 1 });
    const desired = weekMenuDayEntries(plan, [], 123).get("2026-12-21");
    const id = Object.keys(desired)[0];
    const first = reconcileWeekMenuDay({ manual: { title: "Eigen" } }, {}, desired, plan.week);
    const again = reconcileWeekMenuDay(first.entries, first.imports, desired, plan.week);
    assert.equal(Object.keys(again.entries).length, 2);
    const edited = { ...again.entries, [id]: { ...again.entries[id], kcal: 99 } };
    assert.equal(reconcileWeekMenuDay(edited, again.imports, desired, plan.week).entries[id].kcal, 99);
    delete edited[id];
    assert.equal(reconcileWeekMenuDay(edited, again.imports, desired, plan.week).entries[id], undefined);
    const removed = reconcileWeekMenuDay(again.entries, again.imports, {}, plan.week);
    assert.equal(removed.entries[id], undefined);
    assert.ok(removed.entries.manual);
});

test("Bestaande handmatige invoer blijft meetellen bij import", () => {
    const day = { manualKcalIn: 100, manualCarbsIn: 2, manualProteinIn: 3, manualFatIn: 4, foodEntries: {} };
    const fields = dayNutritionFields(getManualDayNutrition(day), [{ kcal: 200, carbs: 20, protein: 8, fat: 5 }]);
    assert.equal(fields.manualKcalIn, 100);
    assert.equal(fields.kcalIn, 300);
});
