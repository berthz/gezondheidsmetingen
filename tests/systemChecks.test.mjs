import test from "node:test";
import assert from "node:assert/strict";
import { systemChecks } from "../src/systemChecks.js";

for (const [group, name, check] of systemChecks) {
    test(`${group} · ${name}`, () => assert.doesNotThrow(check));
}
