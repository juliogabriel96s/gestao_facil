import test from "node:test";
import { purchaseFinancialCases } from "./purchaseFinancialCases";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import app from "../src/app";
import db from "../src/config/database";
import { registerUser, loginUser } from "../src/services/authService";
import { receivePurchaseTransaction } from "../src/models/purchaseModel";

test("Compras e estoque em PostgreSQL temporário", {
  skip: process.env.PURCHASE_INTEGRATION !== "1",
}, async t => {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.ok(url.protocol === "postgresql:" && url.host === "127.0.0.1:56743"
    && url.pathname === "/postgres" && url.search === "?schema=public"
    && !url.password && !url.hash, "Use somente a instância local isolada de testes");
  t.after(async () => { await db.$disconnect(); });
  const [target] = await db.$queryRaw<{ directory: string }[]>`
    SELECT current_setting('data_directory') AS directory
    WHERE current_database() = 'postgres' AND current_schema() = 'public'
  `;
  assert.ok(target && /[/\\]gf-receive-[a-z0-9-]+$/i.test(target.directory),
    "O diretório temporário do cluster deve ter prefixo gf-receive-");

  process.env.JWT_SECRET = randomUUID();
  const login = { email: randomUUID() + "@example.test", password: randomUUID() };
  const user = await registerUser({ ...login, name: "Comprador" });
  const session = await loginUser(login);
  const company = (name: string, role: "OWNER" | "CASHIER" = "OWNER") =>
    db.company.create({ data: { name, memberships: { create: { userId: user.id, role } } } });
  const { id: companyId } = await company("Loja");
  const other = await company("Outra loja");
  const cashier = await company("Operador", "CASHIER");
  const supplier = await db.supplier.create({ data: { companyId, name: "Fornecedor" } });
  const server = app.listen(0, "127.0.0.1");
  t.after(() => { server.close(); });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = "http://127.0.0.1:" + address.port + "/api/";

  async function api(path: string, method = "PATCH", body = {}, tenant = companyId) {
    const response = await fetch(base + path, {
      method,
      headers: {
        Authorization: "Bearer " + session.token,
        "x-company-id": tenant,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    return { status: response.status, data: await response.json() };
  }

  await purchaseFinancialCases(t, base, session.token, user.id);

  const product = (name: string, tenant = companyId) => db.product.create({
    data: { companyId: tenant, name, salePrice: 20, stock: 5 },
  });

  async function purchase(first?: Awaited<ReturnType<typeof product>>, second?: Awaited<ReturnType<typeof product>>) {
    const a = first ?? await product("A");
    const b = second ?? await product("B");
    const created = await api("purchases", "POST", {
      supplierId: supplier.id, invoiceNumber: "123", invoiceSeries: "1",
      discount: 2, additionalExpenses: 3.5,
      items: [
        { productId: a.id, quantity: 1.25, unitCost: 10, discount: 0.5 },
        { productId: b.id, quantity: 2, unitCost: 8 },
      ],
    });
    assert.equal(created.status, 201);
    const id: string = created.data.purchase.id;
    const path = "purchases/" + id;
    assert.equal((await api(path + "/confirm")).status, 200);
    return { id, a, b, path, receive: (tenant = companyId) =>
      api(path + "/receive", "PATCH", {}, tenant) };
  }

  async function check(p: Awaited<ReturnType<typeof purchase>>, status: "PENDING" | "RECEIVED" | "CANCELLED") {
    const received = status === "RECEIVED";
    const row = await db.purchase.findUniqueOrThrow({ where: { id: p.id } });
    const movements = await db.stockMovement.findMany({ where: { purchaseId: p.id } });
    const stock = async (id: string) =>
      (await db.product.findUniqueOrThrow({ where: { id } })).stock.toString();
    assert.deepEqual({
      status: row.status, receivedBy: row.receivedById, dated: !!row.receivedAt,
      stocks: [await stock(p.a.id), await stock(p.b.id)], count: movements.length,
    }, {
      status, receivedBy: received ? user.id : null, dated: received,
      stocks: received ? ["6.25", "7"] : ["5", "5"], count: received ? 2 : 0,
    });
    assert.deepEqual([row.subtotal, row.discount, row.additionalExpenses, row.total].map(String),
      ["28", "2", "3.5", "29.5"]);
    if (received) {
      for (const [productId, quantity] of [[p.a.id, "1.25"], [p.b.id, "2"]]) {
        const movement = movements.find(m => m.productId === productId);
        assert.ok(movement);
        assert.deepEqual([movement.companyId, movement.userId, movement.type,
          String(movement.quantity), movement.notes, movement.reason],
          [companyId, user.id, "ENTRY", quantity, "NF 123-1", "Recebimento de compra"]);
      }
    }
  }

  await t.test("produto inativo não deixa entrada parcial e permite nova tentativa", async () => {
    const p = await purchase();
    const items = await db.purchaseItem.findMany({ where: { purchaseId: p.id } });
    const where = { id: items[1].productId };
    await db.product.update({ where, data: { active: false } });
    assert.equal((await p.receive()).status, 400);
    await check(p, "PENDING");
    await db.product.update({ where, data: { active: true } });
    assert.equal((await p.receive()).status, 200);
    await check(p, "RECEIVED");
  });

  await t.test("recebimento, valores, autoria e repetição", async () => {
    const p = await purchase();
    const result = await p.receive();
    assert.equal(result.status, 200);
    assert.equal(result.data.stockMovementsCount, 2);
    assert.equal(result.data.purchase.status, "RECEIVED");
    assert.equal((await p.receive()).status, 409);
    await check(p, "RECEIVED");
  });

  await t.test("duas requisições simultâneas recebem a compra uma única vez", async () => {
    const p = await purchase();
    const results = await Promise.all([p.receive(), p.receive()]);
    assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
    await check(p, "RECEIVED");
  });

  await t.test("entrada parcial legada impede duplicação e permanece intacta", async () => {
    const p = await purchase();
    await db.$transaction([
      db.product.update({ where: { id: p.a.id }, data: { stock: { increment: "1.25" } } }),
      db.stockMovement.create({ data: {
        companyId, purchaseId: p.id, productId: p.a.id, userId: user.id,
        type: "ENTRY", quantity: "1.25", reason: "Recebimento de compra",
      } }),
    ]);
    assert.equal((await p.receive()).status, 409);
    assert.equal((await db.purchase.findUniqueOrThrow({ where: { id: p.id } })).status, "PENDING");
    assert.equal(await db.stockMovement.count({ where: { purchaseId: p.id } }), 1);
    for (const [id, expected] of [[p.a.id, "6.25"], [p.b.id, "5"]]) {
      assert.equal(String((await db.product.findUniqueOrThrow({ where: { id } })).stock), expected);
    }
  });

  await t.test("compras simultâneas com produtos em ordem inversa", async () => {
    const first = await purchase();
    const second = await purchase(first.b, first.a);
    const results = await Promise.all([first.receive(), second.receive()]);
    assert.deepEqual(results.map(r => r.status), [200, 200]);
    for (const { id } of [first, second]) {
      assert.equal((await db.purchase.findUniqueOrThrow({ where: { id } })).status, "RECEIVED");
      assert.equal(await db.stockMovement.count({ where: { purchaseId: id } }), 2);
    }
    for (const { id } of [first.a, first.b]) {
      assert.equal(String((await db.product.findUniqueOrThrow({ where: { id } })).stock), "8.25");
    }
  });

  await t.test("compra pendente não admite edição nem nova confirmação durante o recebimento", async () => {
    const p = await purchase();
    const results = await Promise.all([
      api(p.path, "PUT", { discount: 1 }), api(p.path + "/confirm"), p.receive(),
    ]);
    assert.deepEqual(results.map(r => r.status), [400, 400, 200]);
    await check(p, "RECEIVED");
  });

  await t.test("empresa diferente, perfil sem permissão e produto de outra empresa", async () => {
    const p = await purchase();
    assert.equal((await p.receive(other.id)).status, 404);
    assert.equal((await p.receive(cashier.id)).status, 403);
    await check(p, "PENDING");
    const foreign = await product("Externo", other.id);
    await db.purchaseItem.updateMany({
      where: { purchaseId: p.id, productId: p.b.id }, data: { productId: foreign.id },
    });
    assert.equal((await p.receive()).status, 404);
    await check(p, "PENDING");
    assert.equal(String((await db.product.findUniqueOrThrow({ where: { id: foreign.id } })).stock), "5");
  });

  await t.test("falha real no segundo incremento desfaz a primeira entrada", async () => {
    // Duas linhas do mesmo produto. Qualquer uma cabe em Decimal(12,3) sozinha.
    const a = await product("Limite");
    const p = await purchase(a, a);
    const where = { id: a.id };
    await db.product.update({ where, data: { stock: "999999997" } });
    await assert.rejects(receivePurchaseTransaction(companyId, p.id, user.id),
      /overflow|out of range|too large/i);
    assert.equal(String((await db.product.findUniqueOrThrow({ where })).stock), "999999997");
    assert.equal(await db.stockMovement.count({ where: { purchaseId: p.id } }), 0);
    const row = await db.purchase.findUniqueOrThrow({ where: { id: p.id } });
    assert.equal(row.status, "PENDING");
    assert.equal(row.receivedAt, null);
    assert.equal(row.receivedById, null);
    await db.product.update({ where, data: { stock: 5 } });
    assert.equal((await p.receive()).status, 200);
    assert.equal(String((await db.product.findUniqueOrThrow({ where })).stock), "8.25");
    assert.equal(await db.stockMovement.count({ where: { purchaseId: p.id } }), 2);
    assert.equal((await db.purchase.findUniqueOrThrow({ where: { id: p.id } })).status, "RECEIVED");
  });

  await t.test("cancelamento e recebimento concorrentes têm apenas um vencedor", async () => {
    const p = await purchase();
    const [receive, cancel] = await Promise.all([p.receive(), api(p.path + "/cancel", "PATCH", { reason: "Teste" })]);
    if (receive.status === 200) assert.ok([400, 409].includes(cancel.status));
    else assert.deepEqual([receive.status, cancel.status], [400, 200]);
    await check(p, receive.status === 200 ? "RECEIVED" : "CANCELLED");
  });

  await t.test("entrada, saída e ajuste manuais continuam consistentes", async () => {
    const a = await product("Manual");
    for (const [action, quantity, expected] of [
      ["entry", 2, 201], ["exit", 8, 400], ["exit", 1, 201], ["adjustment", 4, 201],
    ] as const) {
      const result = await api("stock/movements/" + action, "POST",
        { productId: a.id, quantity, reason: "Conferência" });
      assert.equal(result.status, expected, action);
    }
    const where = { productId: a.id };
    assert.equal(await db.stockMovement.count({ where }), 3);
    assert.equal(String((await db.product.findUniqueOrThrow({ where: { id: a.id } })).stock), "4");
  });
});
