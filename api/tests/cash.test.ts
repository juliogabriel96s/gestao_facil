import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import app from "../src/app";
import db from "../src/config/database";
import { generateToken } from "../src/services/authService";
import { calculateSessionTotals } from "../src/models/cashModel";
import { Prisma } from "../src/generated/prisma/client";
import { validateCreateCashMovementInput, validateCloseCashSessionInput } from "../src/utils/validators";

test("centavos e meios eletrônicos", () => {
  const D = Prisma.Decimal;
  const totals = calculateSessionTotals(new D("0.1"), [
    { type: "SALE_PAYMENT", paymentMethod: "CASH", amount: new D("0.2") },
    { type: "SALE_PAYMENT", paymentMethod: "DEBIT_CARD", amount: new D(20) },
    { type: "SALE_REFUND", paymentMethod: "PIX", amount: new D(10) },
  ]);
  assert.equal(totals.expectedCash.toString(), "0.3");
});

test("valores inválidos e fechamento zerado", () => {
  for (const amount of [0, -1, "0x20", 1e-8, "1.001", Infinity, null]) {
    assert.equal(validateCreateCashMovementInput({ amount, description: "teste" }, "sangria").valid, false);
  }
  assert.ok(validateCloseCashSessionInput({ closingBalance: 0 }).valid);
});

test("HTTP com PostgreSQL isolado", { skip: process.env.CASH_INTEGRATION !== "1" }, async t => {
  assert.equal(process.env.DATABASE_URL, "postgresql://gf_test@127.0.0.1:56743/postgres?schema=public");
  process.env.JWT_SECRET = randomUUID();
  const server = app.listen(0, "127.0.0.1");
  t.after(async () => { server.close(); await db.$disconnect(); });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const port = address.port;
  const user = await db.user.create({ data: { name: "Teste", email: randomUUID()+"@example.test", passwordHash: "disabled" } });
  const userId = user.id;
  const token = generateToken({ userId, email: user.email });
  const company = await db.company.create({ data: { name: "Teste", memberships: { create: { userId, role: "OWNER" } } } });
  const companyId = company.id;
  const other = await db.company.create({ data: { name: "Outra", memberships: { create: { userId, role: "CASHIER" } } } });
  async function api(path: string, body?: object, status = 200, key?: string, tenant = companyId) {
    const res = await fetch("http://127.0.0.1:"+port+"/api/"+path, {
      method: body ? (/\/(finalize|cancel)$/.test(path) ? "PATCH" : "POST") : "GET",
      headers: { authorization: "Bearer "+token, "x-company-id": tenant, "content-type": "application/json",
        ...(key ? { "Idempotency-Key": key } : {}) },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (status) assert.equal(res.status, status, path+" "+JSON.stringify(data));
    return { ...data, code: res.status };
  }
  async function race(call: () => Promise<any>, expected: number[]) {
    const results = await Promise.all([call(), call()]);
    assert.deepEqual(results.map(r => r.code).sort(), expected);
  }
  const product = await db.product.create({ data: { companyId, name: "Teste", salePrice: 30, stock: 5 } });
  const stock = async () => Number((await db.product.findUniqueOrThrow({ where: { id: product.id } })).stock);
  async function draft() {
    const sale = await db.sale.create({ data: { companyId, userId, total: 30, subtotal: 30,
      items: { create: { productId: product.id, unitPrice: 30, quantity: 1, total: 30 } } } });
    return "sales/"+sale.id;
  }
  const sale = await draft();
  await race(() => api(sale+"/payments", { method: "CASH", amount: 10 }, 0, "p1"), [201,409]);
  for (const method of ["PIX","CREDIT_CARD"]) await api(sale+"/payments", { method, amount: 10 }, 201);
  await api(sale+"/finalize", {}, 400);
  assert.equal(await stock(), 5);
  await api("cash/registers", { name: "Teste" }, 403, undefined, other.id);
  const cashRegisterId = (await api("cash/registers", { name: "Teste" }, 201)).cashRegister.id;
  assert.equal((await api("cash/registers")).cashRegisters.length, 1);
  await api("cash/open", { cashRegisterId, openingBalance: 100 }, 404, undefined, other.id);
  await race(() => api("cash/open", { cashRegisterId, openingBalance: 100 }, 0), [201,409]);
  const id = (await api("cash/current")).session.id;
  await api("cash/sessions/"+id, undefined, 404, undefined, other.id);
  await race(() => api("cash/supplies", { amount: 20, description: "Troco" }, 0, "s1"), [201,409]);
  await race(() => api("cash/withdrawals", { amount: 120, description: "Cofre" }, 0), [201,400]);
  await race(() => api(sale+"/finalize", {}, 0), [200,409]);
  assert.equal(await stock(), 4);
  const current = (await api("cash/current")).session;
  assert.equal(current.totals.expectedCash, "10");
  assert.equal(current.totals.totalSales, "30");
  assert.equal((await api("cash/movements?type=SALE_PAYMENT&limit=1")).pagination.total, 3);
  await api("cash/withdrawals", { amount: 1, description: "Teste" }, 201);
  await api(sale+"/cancel", { cashRefundConfirmed: true }, 409);
  assert.equal(await stock(), 4);
  await api("cash/supplies", { amount: 1, description: "Teste" }, 201);
  const cancelled = await api(sale+"/cancel", { cashRefundConfirmed: true });
  assert.equal(cancelled.cashRefundsRegistered, 1);
  assert.equal(cancelled.electronicRefundRequired, true);
  await api(sale+"/cancel", {}, 409);
  assert.equal(await stock(), 5);
  const second = await draft();
  await api(second+"/payments", { method: "CASH", amount: 30 }, 201);
  await api(second+"/finalize", {});
  assert.equal((await api(second+"/cancel", {})).paymentRefundRequired, true);
  const third = await draft();
  await api(third+"/payments", { method: "PIX", amount: 30 }, 201);
  await api(third+"/finalize", {});
  await race(() => api("cash/close", { closingBalance: 29 }, 0), [200,409]);
  await api("cash/supplies", { amount: 1, description: "Teste" }, 400);
  assert.equal((await api("cash/sessions?status=CLOSED")).pagination.total, 1);
  await api(third+"/cancel", { cashRefundConfirmed: true }, 409);
  assert.equal((await api(third+"/cancel", {})).cashSessionWasClosed, true);
  const detail = (await api("cash/sessions/"+id)).session;
  assert.equal(detail.expectedClosingAmount, "30");
  assert.equal(detail.difference, "-1");
  assert.equal(detail.closedById, userId);
  assert.equal(detail.sales.length, 3);
});
