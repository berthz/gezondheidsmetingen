import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mergeImportedDayTotals } from "../src/dayImport.js";
import { getDayNutritionTotals } from "../src/nutrition.js";

const require = createRequire(import.meta.url);
const xlsx = require("../vendor/xlsx/0.18.5/xlsx.full.min.js");

test("Excel-ronde met gewijzigde dagtotalen bewaart gekoppelde voeding", () => {
    const sheet = xlsx.utils.json_to_sheet([{ datum: "2026-01-01", kcalIn: 500, koolhydratenIn: 50, eiwittenIn: 20, vettenIn: 10 }]);
    const workbook = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(workbook, sheet, "Dagdata");
    const buffer = xlsx.write(workbook, { type: "buffer", bookType: "xlsx" });
    const row = xlsx.utils.sheet_to_json(xlsx.read(buffer, { type: "buffer" }).Sheets.Dagdata)[0];
    const existing = { datum: row.datum, stappen: 1234, foodEntries: { r: { source: "recipe", kcal: 300, carbs: 30, protein: 10, fat: 5 } } };
    const merged = mergeImportedDayTotals(existing, row.datum, { kcal: row.kcalIn, carbs: row.koolhydratenIn, protein: row.eiwittenIn, fat: row.vettenIn });
    assert.deepEqual(merged.foodEntries, existing.foodEntries);
    assert.equal(merged.stappen, 1234);
    assert.deepEqual(getDayNutritionTotals(merged).total, { kcal: 500, carbs: 50, protein: 20, fat: 10 });
    assert.equal(existing.manualKcalIn, undefined);
});
