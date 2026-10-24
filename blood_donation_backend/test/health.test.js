import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import app from "../app.js";

const savedDatabaseUrl = process.env.DATABASE_URL;
delete process.env.DATABASE_URL;

let server;
let port;

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      port = server.address().port;
      resolve();
    });
  });
});

after(() => {
  server.close();
  if (savedDatabaseUrl === undefined) {
    delete process.env.DATABASE_URL;
  } else {
    process.env.DATABASE_URL = savedDatabaseUrl;
  }
});

test("health endpoint reports unavailable when DATABASE_URL is missing", async () => {
  const response = await fetch(`http://127.0.0.1:${port}/health`);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    status: "error",
    database: "unavailable",
  });
});
