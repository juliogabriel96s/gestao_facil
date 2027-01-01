const assert = require("node:assert/strict");
const { once } = require("node:events");
const test = require("node:test");

test("a aplicação CommonJS compilada responde em GET /", async (t) => {
  const app = require("../dist/app.js").default;
  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, "listening");

  const response = await fetch(`http://127.0.0.1:${server.address().port}/`);
  assert.equal(response.status, 200);
  assert.match((await response.json()).message, /Gestão Fácil/);
});
