import test from "node:test";
import assert from "node:assert/strict";
import budget from "../functions/openaiBudgetMath.js";

test("OpenAI-maand loopt in UTC, ook bij jaarwisseling", () => {
    const range = budget.monthRange(new Date("2026-12-27T12:00:00Z"));
    assert.equal(new Date(range.start * 1000).toISOString(), "2026-12-01T00:00:00.000Z");
    assert.equal(new Date(range.end * 1000).toISOString(), "2027-01-01T00:00:00.000Z");
});
test("OpenAI-kosten tellen ook correcties mee", () => {
    assert.equal(budget.sumCosts([{ results: [{ amount: { value: 3, currency: "usd" } }, { amount: { value: -1, currency: "usd" } }] }]), 2);
    assert.throws(() => budget.sumCosts([{ results: [{ amount: { value: 2, currency: "eur" } }] }]));
});
test("Projectlimiet wordt van centen naar dollars omgerekend", () => {
    assert.equal(budget.parseLimit({ threshold_amount: 2500, currency: "USD", interval: "month" }), 25);
    assert.equal(budget.parseLimit(null), null);
    assert.throws(() => budget.parseLimit({ threshold_amount: 2500, currency: "EUR", interval: "month" }));
});
