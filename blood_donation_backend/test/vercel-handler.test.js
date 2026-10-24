import assert from "node:assert/strict";
import { test } from "node:test";
import handler from "../vercel-handler.js";

test("Vercel preflight requests succeed without opening a database connection", async () => {
  const headers = new Map();
  const req = {
    method: "OPTIONS",
    headers: {
      "access-control-request-headers": "content-type",
    },
  };
  const res = {
    statusCode: 200,
    setHeader(name, value) {
      headers.set(name.toLowerCase(), value);
    },
    end() {
      this.ended = true;
    },
  };

  await handler(req, res);

  assert.equal(res.statusCode, 204);
  assert.equal(res.ended, true);
  assert.equal(headers.get("access-control-allow-origin"), "*");
  assert.equal(
    headers.get("access-control-allow-methods"),
    "GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS",
  );
  assert.equal(headers.get("access-control-allow-headers"), "content-type");
});
