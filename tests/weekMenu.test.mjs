import test from "node:test";
import assert from "node:assert/strict";
import { weekMonday, addDays, newWeek, normalizeWeek, recipeEntry, canApprove, approveAllWeekItems, approveFilledWeekItems, shoppingList, prepBatches, assignBatch, batchUsage, scaleEntry, prepDayLabel, consolidateBatches, weekDayNutrition, mealSelectionState, setWeekSlotEnabled } from "../src/weekMenuCore.js";

test("Alle ingevulde vakjes aanvinken werkt ook als andere plekken leeg zijn", () => {
    const plan = newWeek("2026-12-21");
    plan.slots["0-ontbijt"].enabled = true;
    plan.slots["0-ontbijt"].entry = { title: "Ontbijt" };
    plan.slots["0-snack"].enabled = true;
    plan.additions["0-los"] = [{ entry: { title: "Paprika" }, portions: 1 }];
    assert.equal(approveFilledWeekItems(plan), 2);
    assert.equal(plan.slots["0-ontbijt"].approved, true);
    assert.equal(plan.slots["0-snack"].approved, false);
    assert.equal(approveFilledWeekItems(plan), 0);
    assert.equal(canApprove(plan), false);
});

test("Hele week goedkeuren markeert plekken en extra's en weigert onvolledige invoer", () => {
    const plan = newWeek("2026-12-21");
    plan.slots["0-ontbijt"].enabled = true;
    assert.equal(approveAllWeekItems(plan), false);
    const entry = { title: "Appel", servings: 1, ingredients: [{ name: "Appel", amount: 100, unit: "g" }],
        nutritionPerServing: { kcal: 52, carbs: 12, protein: 0.3, fat: 0.2 } };
    plan.slots["0-ontbijt"].entry = entry;
    plan.additions["0-los"] = [{ id: "extra", entry, portions: 1, approved: false }];
    assert.equal(canApprove(plan), false);
    assert.equal(approveAllWeekItems(plan), true);
    assert.equal(plan.additions["0-los"][0].approved, true);
    assert.equal(canApprove(plan), true);
    entry.nutritionPerServing = null;
    assert.equal(approveAllWeekItems(plan), false);
});

test("Een hele eetmomentrij kan aan en uit zonder andere rijen te wijzigen", () => {
    const plan = newWeek("2026-12-21");
    assert.deepEqual(mealSelectionState(plan, "ontbijt"), { checked: false, indeterminate: false });
    setWeekSlotEnabled(plan, "0-lunch", true);
    setWeekSlotEnabled(plan, "0-ontbijt", true);
    assert.deepEqual(mealSelectionState(plan, "ontbijt"), { checked: false, indeterminate: true });
    for (let day = 0; day < 7; day++) setWeekSlotEnabled(plan, `${day}-ontbijt`, true);
    assert.deepEqual(mealSelectionState(plan, "ontbijt"), { checked: true, indeterminate: false });
    for (let day = 0; day < 7; day++) setWeekSlotEnabled(plan, `${day}-ontbijt`, false);
    assert.deepEqual(mealSelectionState(plan, "ontbijt"), { checked: false, indeterminate: false });
    assert.equal(plan.slots["0-lunch"].enabled, true);
});

test("Dagtotalen en boodschappen tellen extras mee en schalen recepten naar gegeten porties", () => {
    const plan = newWeek("2026-12-21");
    const soup = { title: "Soep", servings: 2, ingredients: [{ name: "Wortel", amount: 400, unit: "g" }],
        nutritionPerServing: { kcal: 200, carbs: 20, protein: 8, fat: 5 } };
    Object.assign(plan.slots["0-diner"], { enabled: true, entry: soup, portions: 1, approved: true });
    plan.additions["0-diner"] = [{ id: "extra", entry: { title: "Kaas", servings: 1, ingredients: [{ name: "Kaas", amount: 30, unit: "g" }],
        nutritionPerServing: { kcal: 100, carbs: 1, protein: 7, fat: 8 } }, portions: 1, approved: true }];
    plan.additions["0-los"] = [{ id: "los", entry: { title: "Paprika", servings: 1, ingredients: [{ name: "Paprika", amount: 100, unit: "g" }],
        nutritionPerServing: { kcal: 30, carbs: 6, protein: 1, fat: 0 } }, portions: 1, approved: true }];
    plan.approvedAt = 1;
    assert.deepEqual(weekDayNutrition(plan)[0], { kcal: 330, carbs: 27, protein: 16, fat: 13, incomplete: false });
    assert.deepEqual(shoppingList(plan), [{ name: "Kaas", unit: "g", amount: 30 }, { name: "Paprika", unit: "g", amount: 100 }, { name: "Wortel", unit: "g", amount: 200 }]);
    plan.additions["0-los"][0].entry.nutritionPerServing = null;
    assert.equal(weekDayNutrition(plan)[0].incomplete, true);
});

test("Zes ontbijten uit een recept van vier porties worden opgeschaald", () => {
    const plan = newWeek("2026-12-21");
    const bagels = { recipeId: "bagels", title: "Bagels", servings: 4, ingredients: [{ name: "Meel", amount: 400, unit: "g" }] };
    for (let day = 0; day < 6; day++) {
        const id = `${day}-ontbijt`; plan.slots[id].enabled = true;
        assignBatch(plan, id, bagels, () => "batch", -1);
    }
    assert.equal(batchUsage(plan, "batch"), 6);
    assert.equal(plan.slots["0-ontbijt"].entry.servings, 6);
    for (const slot of Object.values(plan.slots)) if (slot.enabled) slot.approved = true;
    plan.approvedAt = 1;
    assert.equal(shoppingList(plan)[0].amount, 600);
});

test("Oud automatisch geplande batches kunnen worden samengevoegd", () => {
    const plan = newWeek("2026-12-21");
    const entry = { recipeId: "bagels", title: "Bagels", servings: 4, ingredients: [{ name: "Meel", amount: 400, unit: "g" }] };
    for (let day = 0; day < 6; day++) Object.assign(plan.slots[`${day}-ontbijt`], { enabled: true, entry, batchId: `oud${day}`, approved: true });
    assert.equal(consolidateBatches(plan, () => "nieuw"), 1);
    assert.equal(plan.slots["0-ontbijt"].entry.servings, 6);
    assert.equal(plan.slots["0-ontbijt"].approved, false);
});

test("Nieuwe week plant alleen aangevinkte plekken", () => {
    const plan = newWeek("2026-12-21");
    assert.equal(Object.values(plan.slots).filter(s => s.enabled).length, 0);
    for (let d = 0; d < 7; d++) plan.slots[`${d}-ontbijt`].enabled = true;
    for (let d = 0; d < 5; d++) plan.slots[`${d}-lunch`].enabled = true;
    for (let d = 0; d < 3; d++) plan.slots[`${d}-diner`].enabled = true;
    assert.equal(Object.values(normalizeWeek(plan, plan.week).slots).filter(s => s.enabled).length, 15);
});

test("Een brood van tien porties wordt gedeeld en slechts eenmaal meegerekend", () => {
    const plan = newWeek("2026-12-21");
    const bread = { source: "library", recipeId: "bread", title: "Brood", servings: 10, ingredients: [{ name: "Meel", amount: 1000, unit: "g" }] };
    for (let d = 0; d < 5; d++) {
        const id = `${d}-ontbijt`;
        Object.assign(plan.slots[id], { enabled: true, portions: 2 });
        assignBatch(plan, id, bread, () => "batch", -1);
        plan.slots[id].approved = true;
    }
    assert.equal(batchUsage(plan, "batch"), 10);
    plan.approvedAt = 1;
    assert.deepEqual(shoppingList(plan), [{ name: "Meel", unit: "g", amount: 1000 }]);
    assert.equal(prepBatches(plan).length, 1);
    assert.equal(prepBatches(plan)[0].prepDay, -1);
    assert.equal(prepDayLabel(-1), "Zondag vóór deze week");
    assert.equal(scaleEntry(bread, 20).ingredients[0].amount, 2000);
});

test("Weekmenu gebruikt maandag en telt dagen over jaargrenzen", () => {
    assert.equal(weekMonday(new Date(2026, 11, 27, 12)), "2026-12-21");
    assert.equal(addDays("2026-12-28", 6), "2027-01-03");
});
test("Weekmenu bewaart keuzes en vereist expliciete goedkeuring", () => {
    const plan = newWeek("2026-12-21");
    for (const slot of Object.values(plan.slots)) slot.enabled = false;
    const slot = plan.slots["0-diner"];
    slot.enabled = true; slot.portions = 3;
    slot.entry = recipeEntry({ id: "r1", title: "Soep", servings: 2, ingredients: [{ product: { name: "Wortel" }, amount: 200, unit: "g" }] });
    assert.equal(canApprove(plan), false);
    slot.approved = true;
    assert.equal(canApprove(plan), true);
    assert.deepEqual(shoppingList(plan), []);
    plan.approvedAt = 123;
    assert.deepEqual(shoppingList(plan), [{ name: "Wortel", unit: "g", amount: 300 }]);
    assert.equal(prepBatches(plan)[0].portions, 3);
    assert.equal(normalizeWeek(plan, plan.week).slots["0-diner"].portions, 3);
});
test("Boodschappen tellen gelijke producten op en houden eenheden apart", () => {
    const plan = newWeek("2026-12-21");
    for (const slot of Object.values(plan.slots)) slot.enabled = false;
    for (const [id, unit] of [["0-fruit", "stuk"], ["1-fruit", "stuk"], ["2-fruit", "g"]]) {
        Object.assign(plan.slots[id], { enabled: true, approved: true, entry: { title: "Appel", servings: 1, ingredients: [{ name: "Appel", amount: 1, unit }] } });
    }
    plan.approvedAt = 1;
    const list = shoppingList(plan);
    assert.equal(list.find(i => i.unit === "stuk").amount, 2);
    assert.equal(list.find(i => i.unit === "g").amount, 1);
    plan.slots["0-fruit"].approved = false;
    assert.deepEqual(shoppingList(plan), []);
});
