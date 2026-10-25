import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isIndianPostalCode,
  isIndianRegion,
} from "../utils/india.js";

test("India registration accepts supported states and union territories only", () => {
  assert.equal(isIndianRegion("Maharashtra"), true);
  assert.equal(isIndianRegion("  delhi "), true);
  assert.equal(isIndianRegion("California"), false);
});

test("India PIN codes must be six digits and start with a valid postal prefix", () => {
  assert.equal(isIndianPostalCode("400001"), true);
  assert.equal(isIndianPostalCode("900001"), false);
  assert.equal(isIndianPostalCode("12345"), false);
  assert.equal(isIndianPostalCode("40000A"), false);
});
