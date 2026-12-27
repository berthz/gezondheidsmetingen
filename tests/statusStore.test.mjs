import test from "node:test";
import assert from "node:assert/strict";
import { state } from "../src/state.js";
import { readSystemStatus, recordSystemStatus, recordAiResult, saveLocalBudget } from "../src/systemStatusStore.js";

test("Status en kosten blijven per gebruiker gescheiden en bevatten geen aanvraaginhoud", () => {
    const storage = new Map();
    globalThis.localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
    globalThis.window = { dispatchEvent() {} };
    state.currentUser = { uid: "test-a" };
    recordSystemStatus("firebase", "error", "Verbinding mislukt.");
    recordSystemStatus("firebase", "ok", "Verbinding hersteld.");
    recordAiResult(0.25, true);
    recordAiResult(null, true);
    assert.equal(saveLocalBudget(5), true);
    const result = readSystemStatus();
    assert.equal(result.history.length, 2);
    assert.equal(Object.values(result.costs)[0].usd, 0.25);
    assert.equal(Object.values(result.costs)[0].unpriced, 1);
    state.currentUser = { uid: "test-b" };
    assert.deepEqual(readSystemStatus().services, {});
    recordSystemStatus("firebase", "error", "Verouderd resultaat.", "test-a");
    assert.deepEqual(readSystemStatus().history, []);
    assert.equal(saveLocalBudget(-1), false);
    state.currentUser = null;
});
