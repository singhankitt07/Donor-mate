import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BLOOD_GROUPS,
  compatibleDonorGroups,
  compatibleRecipientGroups,
} from "../utils/bloodCompatibility.js";

test("blood group compatibility covers each supported recipient group", () => {
  assert.deepEqual(BLOOD_GROUPS, ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]);
  assert.deepEqual(compatibleDonorGroups("AB+"), BLOOD_GROUPS);
  assert.deepEqual(compatibleDonorGroups("O-"), ["O-"]);
  assert.deepEqual(compatibleDonorGroups("not-a-group"), []);
});

test("donor matching reverses recipient compatibility correctly", () => {
  assert.deepEqual(compatibleRecipientGroups("O-"), BLOOD_GROUPS);
  assert.deepEqual(compatibleRecipientGroups("AB+"), ["AB+"]);
  assert.deepEqual(compatibleRecipientGroups("invalid"), []);
});
