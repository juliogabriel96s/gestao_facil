import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { TestContext } from "node:test";
import db from "../src/config/database";
import { businessDay } from "../src/services/payableService";

// Executado após a verificação do cluster e das migrations em financialHttp.test.ts.
export async function saleFinancialCases(t: TestContext, base: string, auth: string, userId: string) {
  const test = (name: string, run: () => Promise<void>) => t.test("Venda financeira — " + name, run);
  const tenant = async () => {
    const { id: companyId } = await db.company.create({ data: {
      name: "Teste", memberships: { create: { userId, role: "OWNER" } },
    } });
    const { id: customerId } = await db.customer.create({ data: { companyId, name: "Cliente" } });
    const { id: categoryId } = await db.financialCategory.create({ data: { companyId, name: "Vendas", type: "RECEIVABLE" } });
    const register = await db.cashRegister.create({ data: { companyId, name: "PDV" } });
    const session = await db.cashSession.create({ data: { cashRegisterId: register.id, userId, openingAmount: 0 } });
    return { companyId, customerId, categoryId, sessionId: session.id };
  };
  const a = await tenant(), b = await tenant();
  async function request(path: string, body?: unknown, key: string = randomUUID(), company = a.companyId,
    method = "PATCH", session = auth) {
    const response = await fetch(base + path, { method, headers: {
      "Content-Type": "application/json", ...(session && { Authorization: "Bearer " + session }),
      ...(company && { "x-company-id": company }), ...(key && { "Idempotency-Key": key }),
    }, body: JSON.stringify(body) });
    return { status: response.status, data: await response.json() };
  }
  async function expect(status: number, ...args: Parameters<typeof request>) {
    const result = await request(...args);
    assert.equal(result.status, status, args[0] + " HTTP " + result.status);
    return result.data;
  }
  const get = (path: string, company = a.companyId) => expect(200, "financial/" + path, undefined, "", company, "GET");
  const config = { generateReceivable: true, categoryId: a.categoryId, issueDate: "2026-12-28",
    firstDueDate: "2027-01-31", installmentCount: 1, notes: "  Mercadorias  " };
  const body = (fields = {}) => ({ financial: { ...config, ...fields } });
  const reason = { reason: "Devolução" };
  const split = body({ installmentCount: 3 });
  async function draft(scope = a, customerId: string | null = scope.customerId, price = 1000, shared?: string) {
    const { companyId } = scope;
    const productId = shared ?? (await db.product.create({ data: { companyId, name: "A", salePrice: price, stock: 1 } })).id;
    const { sale } = await expect(201, "sales", { customerId, items: [{ productId, quantity: 1 }] }, "", companyId, "POST");
    const id: string = sale.id;
    const path = "sales/" + id;
    return { ...scope, productId, id, path, finish: path + "/finalize", cancel: path + "/cancel",
      pay: path + "/payments", list: "receivables?saleId=" + id };
  }
  type Sale = Awaited<ReturnType<typeof draft>>;
  const pay = (s: Sale, amount: number, method = "CASH") =>
    expect(201, s.pay, { method, amount }, randomUUID(), s.companyId, "POST");
  const entries = (s: Sale) => db.financialEntry.findMany({ where: { companyId: s.companyId, saleId: s.id },
    orderBy: { installmentNumber: "asc" } });
  const stock = async (s: Sale) => String((await db.product.findUniqueOrThrow({ where: { id: s.productId } })).stock);
  async function check(s: Sale, count: number, state = "COMPLETED") {
    const where = { companyId: s.companyId, saleId: s.id };
    const sale = await db.sale.findUniqueOrThrow({ where: { id: s.id }, include: { payments: true } });
    assert.equal(sale.status, state);
    assert.equal(sale.cashSessionId, state === "DRAFT" ? null : s.sessionId);
    assert.equal(await stock(s), state === "COMPLETED" ? "0" : "1");
    assert.equal(await db.stockMovement.count({ where }), state === "COMPLETED" ? 1 : state === "DRAFT" ? 0 : 2);
    assert.equal(await db.cashMovement.count({ where: { ...where, type: "SALE_PAYMENT" } }),
      state === "DRAFT" ? 0 : sale.payments.length);
    const rows = await entries(s);
    assert.equal(rows.length, count);
    if (state !== "DRAFT") assert.ok(rows.reduce((sum, e) => sum.minus(e.originalAmount),
      sale.payments.reduce((sum, p) => sum.minus(p.amount), sale.total)).isZero());
    for (const [i, e] of rows.entries()) {
      assert.deepEqual([e.origin, e.type, e.customerId, e.categoryId, e.createdById, e.installmentNumber,
        !!e.installmentGroupId, e.installmentGroupId, e.status, String(e.settledAmount), e.supplierId, e.purchaseId],
        ["SALE", "RECEIVABLE", s.customerId, s.categoryId, userId, i + 1, count > 1, rows[0].installmentGroupId,
          state === "CANCELLED" ? "CANCELLED" : "OPEN", "0", null, null]);
    }
    return rows;
  }

  await test("à vista sem cliente, com e sem flag, exige quitação", async () => {
    for (const input of [undefined, { financial: { generateReceivable: false } }]) {
      const s = await draft(a, null);
      await pay(s, 100);
      await expect(400, s.finish, input, "");
      await expect(400, s.finish, body());
      await pay(s, 900, "PIX");
      await expect(200, s.finish, input, "");
      await expect(409, s.finish, body());
      await check(s, 0);
      assert.equal((await get(s.list)).pagination.total, 0);
      await expect(200, s.cancel, {}, "");
    }
  });
  await test("título único com e sem entrada, replay e conflitos", async () => {
    for (const amount of [0, 100]) {
      const s = await draft(), key = randomUUID();
      if (amount) await pay(s, amount);
      const result = await expect(200, s.finish, body(), key);
      assert.equal(result.sale.payments.length, amount ? 1 : 0);
      assert.deepEqual(await expect(200, s.finish, body({ notes: "Mercadorias" }), key), result);
      await expect(409, s.finish, split, key);
      await expect(409, (await draft()).finish, body(), key);
      await expect(409, s.finish, body());
      const [e] = await check(s, 1);
      assert.equal(e.description, "Venda " + s.id);
      assert.equal(await db.financialTransaction.count({ where: { financialEntryId: e.id } }), 0);
      await expect(400, s.cancel, reason, "");
      await expect(400, s.cancel, {});
      await expect(200, s.cancel, reason);
      await check(s, 1, "CANCELLED");
    }
  });
  await test("resíduo, âncora mensal, ano bissexto, virada do ano e limite", async () => {
    for (const [firstDueDate, next, count] of [
      ["2027-01-31", "2027-02-28", 3], ["2028-01-31", "2028-02-29", 3],
      ["2027-03-31", "2027-04-30", 3], ["2027-12-31", "2028-01-31", 120],
    ] as const) {
      const s = await draft();
      await expect(200, s.finish, body({ firstDueDate, installmentCount: count }));
      const rows = await check(s, count);
      assert.equal(rows[1].dueDate.toISOString().slice(0, 10), next);
      if (count === 3) {
        assert.deepEqual(rows.map(e => String(e.originalAmount)), ["333.33", "333.33", "333.34"]);
        assert.equal(rows[2].dueDate.getUTCDate(), 31);
      }
    }
  });
  await test("entrada mista, filtros, cancelamento conjunto e devolução física única", async () => {
    const s = await draft();
    await pay(s, 40);
    await pay(s, 60, "PIX");
    await expect(200, s.finish, split);
    const rows = await check(s, 3);
    const group = "receivables/installments/" + rows[0].installmentGroupId;
    assert.equal((await get(group)).installmentGroup.totalAmount, "900.00");
    const list = await get(s.list + "&origin=SALE&customerId=" + a.customerId + "&categoryId=" + a.categoryId
      + "&status=OPEN&dueDateFrom=2027-01-31&page=2&limit=1");
    assert.equal(list.pagination.total, 3);
    assert.equal(list.receivables[0].id, rows[1].id);
    await expect(409, "financial/" + group + "/cancel", reason);
    const key = randomUUID(), input = { ...reason, cashRefundConfirmed: true };
    const result = await expect(200, s.cancel, input, key);
    assert.equal(result.cashRefundsRegistered, 1);
    assert.equal(result.electronicRefundRequired, true);
    assert.deepEqual(await expect(200, s.cancel, input, key), result);
    await expect(409, s.cancel, reason, key);
    assert.equal(await db.cashMovement.count({ where: { saleId: s.id, type: "SALE_REFUND" } }), 1);
    assert.equal((await get(group)).installmentGroup.status, "CANCELLED");
    for (const e of await check(s, 3, "CANCELLED")) {
      assert.ok(e.cancelledAt && e.cancelledById === userId && e.cancelReason === reason.reason);
      assert.equal(String(e.originalAmount), "300");
    }
  });
  await test("configuração estrita, datas, campos protegidos, chave e filtros", async () => {
    const s = await draft();
    for (const invalid of [[], { companyId: a.companyId }, { financial: {} }, { financial: { generateReceivable: false, notes: "x" } },
      body({ issueDate: "2027-02-29" }), body({ firstDueDate: "2025-12-01" }),
      body({ firstDueDate: "9999-12-01", installmentCount: 2 }), body({ notes: 1 }), body({ categoryId: "x" }),
      ...[0, 121, 1.5, "3"].map(installmentCount => body({ installmentCount })),
      ...["companyId", "customerId", "saleId", "origin", "originalAmount", "status", "remainingAmount",
        "financialEntryId", "settledAmount", "unknown"].map(k => body({ [k]: s.id }))])
      await expect(400, s.finish, invalid);
    for (const key of ["", "?", "a".repeat(129)]) await expect(400, s.finish, body(), key);
    for (const path of ["receivables?saleId=x", s.list + "&origin=MANUAL", "payables?saleId=" + s.id])
      await expect(400, "financial/" + path, undefined, "", a.companyId, "GET");
    const malformed = await fetch(base + s.finish, { method: "PATCH", body: "{",
      headers: { "Content-Type": "application/json" } });
    assert.equal(malformed.status, 400);
    assert.deepEqual(await malformed.json(), { error: "Requisição inválida." });
    await check(s, 0, "DRAFT");
  });
  await test("categoria, cliente inativo, estoque, saldo zero e centavos insuficientes", async () => {
    const s = await draft();
    for (const type of ["PAYABLE", "RECEIVABLE"] as const) {
      const category = await db.financialCategory.create({ data: { companyId: a.companyId,
        type, active: type === "PAYABLE", name: type } });
      await expect(409, s.finish, body({ categoryId: category.id }));
    }
    await expect(404, s.finish, body({ categoryId: randomUUID() }));
    await db.customer.update({ where: { id: a.customerId }, data: { active: false } });
    try { await expect(409, s.finish, body()); }
    finally { await db.customer.update({ where: { id: a.customerId }, data: { active: true } }); }
    await db.product.update({ where: { id: s.productId }, data: { stock: 0 } });
    await expect(400, s.finish, body());
    await db.product.update({ where: { id: s.productId }, data: { stock: 1 } });
    await pay(s, 999.99);
    await expect(400, s.finish, split);
    await expect(400, s.pay, { method: "PIX", amount: 1 }, randomUUID(), a.companyId, "POST");
    await pay(s, 0.01);
    await expect(400, s.finish, body());
    await check(s, 0, "DRAFT");
  });
  await test("saldo negativo legado e sessão ausente impedem a baixa", async () => {
    const scope = await tenant(), s = await draft(scope);
    const input = body({ categoryId: scope.categoryId });
    await db.payment.create({ data: { saleId: s.id, amount: 1001, method: "PIX" } });
    const error = await expect(400, s.finish, input, randomUUID(), scope.companyId);
    assert.match(error.error, /Saldo inválido/);
    await check(s, 0, "DRAFT");
    await expect(200, "cash/close", { closingBalance: 0 }, "", scope.companyId, "POST");
    const other = await draft(scope);
    const failure = await expect(400, other.finish, input, randomUUID(), scope.companyId);
    assert.match(failure.error, /caixa aberto/);
    await check(other, 0, "DRAFT");
  });
  await test("caixa encerrado impede devolução confirmada e preserva pendência", async () => {
    const scope = await tenant(), s = await draft(scope);
    const company = scope.companyId, key = randomUUID();
    await pay(s, 100);
    await expect(200, s.finish, body({ categoryId: scope.categoryId }), randomUUID(), company);
    await expect(200, "cash/close", { closingBalance: 100 }, "", company, "POST");
    await expect(400, s.cancel, { ...reason, companyId: b.companyId }, key, company);
    await expect(409, s.cancel, { ...reason, cashRefundConfirmed: true }, key, company);
    await check(s, 1);
    const result = await expect(200, s.cancel, reason, key, company);
    assert.ok(result.paymentRefundRequired && result.cashSessionWasClosed);
    assert.equal(result.cashRefundsRegistered, 0);
    await check(s, 1, "CANCELLED");
  });
  await test("autenticação e isolamento com dois vínculos ativos", async () => {
    const s = await draft();
    await expect(401, s.finish, body(), randomUUID(), a.companyId, "PATCH", "");
    await expect(400, s.finish, body(), randomUUID(), "");
    await expect(404, s.finish, body(), randomUUID(), b.companyId);
    await expect(404, s.finish, body({ categoryId: b.categoryId }));
    await expect(404, s.path, { customerId: b.customerId }, "", a.companyId, "PUT");
    await expect(200, s.finish, body());
    const [e] = await check(s, 1);
    await expect(404, s.cancel, reason, randomUUID(), b.companyId);
    assert.equal((await get(s.list, b.companyId)).pagination.total, 0);
    await expect(404, "financial/receivables/" + e.id, undefined, "", b.companyId, "GET");
  });
  for (const role of ["ADMIN", "MANAGER", "CASHIER", "EMPLOYEE", "OWNER"] as const) {
    await test("permissões e replay " + role, async () => {
      const s = await draft(), linked = await draft(), key = randomUUID();
      await expect(200, linked.finish, body(), key);
      const where = { userId_companyId: { userId, companyId: a.companyId } };
      const write = role === "OWNER" || role === "ADMIN";
      await db.membership.update({ where, data: { role } });
      try {
        await expect(write ? 200 : 403, s.finish, body());
        await expect(write ? 200 : 403, linked.finish, body(), key);
        await expect(write || role === "MANAGER" ? 200 : 403, "financial/" + linked.list, undefined, "", a.companyId, "GET");
        await expect(write ? 200 : 403, linked.cancel, reason);
        if (!write) await expect(403, linked.cancel, {}, "");
        await check(linked, 1, write ? "CANCELLED" : "COMPLETED");
      } finally { await db.membership.update({ where, data: { role: "OWNER" } }); }
    });
  }
  const race = async (...jobs: ReturnType<typeof request>[]) => (await Promise.all(jobs)).map(r => r.status).sort();
  await test("finalizações concorrentes com chave igual, diferente e fluxo tradicional", async () => {
    for (const mode of ["igual", "outra", "tradicional"]) {
      const s = await draft(), key = randomUUID();
      const statuses = await race(request(s.finish, body(), key),
        request(s.finish, mode === "tradicional" ? {} : body(), mode === "igual" ? key : randomUUID()));
      assert.equal(statuses[0], 200);
      assert.ok((mode === "igual" ? [200] : mode === "outra" ? [409] : [400, 409]).includes(statuses[1]));
      await check(s, 1);
    }
  });
  await test("pagamento, edição do cliente e cancelamento disputam a venda", async () => {
    const s = await draft();
    const [finish, payment] = await Promise.all([request(s.finish, split),
      request(s.pay, { method: "PIX", amount: 5 }, randomUUID(), a.companyId, "POST")]);
    assert.equal(finish.status, 200);
    assert.ok([201, 400].includes(payment.status));
    await check(s, 3);
    const x = await draft();
    const [final, edit] = await Promise.all([request(x.finish, body()),
      request(x.path, { customerId: null }, "", a.companyId, "PUT")]);
    assert.ok([200, 400, 409].includes(edit.status));
    if (final.status === 200) await check(x, 1);
    else { assert.equal(final.status, 400); await check(x, 0, "DRAFT"); }
    const y = await draft();
    const [f, c] = await Promise.all([request(y.finish, body()), request(y.cancel, reason)]);
    assert.ok([200, 400].includes(f.status) && [200, 400, 409].includes(c.status));
    assert.ok(f.status === 200 || c.status === 200);
    if (f.status === 200) await check(y, 1, c.status === 200 ? "CANCELLED" : "COMPLETED");
    else { assert.equal((await entries(y)).length, 0); assert.equal(await stock(y), "1"); }
  });
  await test("desativação de categoria ou cliente e disputa da última unidade", async () => {
    for (const target of ["customer", "category"]) {
      const scope = await tenant(), s = await draft(scope);
      const [result] = await Promise.all([request(s.finish, body({ categoryId: scope.categoryId }), randomUUID(), scope.companyId),
        target === "customer" ? db.customer.update({ where: { id: scope.customerId }, data: { active: false } })
          : db.financialCategory.update({ where: { id: scope.categoryId }, data: { active: false } })]);
      assert.ok([200, 409].includes(result.status));
      await check(s, result.status === 200 ? 1 : 0, result.status === 200 ? "COMPLETED" : "DRAFT");
    }
    const x = await draft(), y = await draft(a, a.customerId, 1000, x.productId);
    assert.deepEqual(await race(request(x.finish, body()), request(y.finish, body())), [200, 400]);
    assert.equal((await entries(x)).length + (await entries(y)).length, 1);
    assert.equal(await stock(x), "0");
  });
  await test("liquidação e cancelamento se excluem", async () => {
    const s = await draft();
    await expect(200, s.finish, split);
    const [, e] = await entries(s);
    const account = await db.financialAccount.create({ data: { companyId: a.companyId, name: "Banco", type: "BANK" } });
    const [cancel, settle] = await Promise.all([request(s.cancel, reason),
      request("financial/receivables/" + e.id + "/settlements", {
        financialAccountId: account.id, amount: "10", paymentMethod: "PIX",
      }, randomUUID(), a.companyId, "POST")]);
    if (cancel.status === 200) {
      assert.equal(settle.status, 409);
      await check(s, 3, "CANCELLED");
    } else {
      assert.deepEqual([cancel.status, settle.status], [409, 201]);
      assert.equal(await stock(s), "0");
      assert.deepEqual((await entries(s)).map(r => r.status), ["OPEN", "PARTIALLY_SETTLED", "OPEN"]);
    }
  });
  await test("entrada, seis relatórios, liquidações, estornos e histórico bloqueante", async () => {
    const scope = await tenant(), s = await draft(scope, scope.customerId, 1100);
    const company = scope.companyId, key = randomUUID();
    const today = businessDay().toISOString().slice(0, 10);
    const report = (path: string) => get(path + "?origin=SALE", company);
    const account = await db.financialAccount.create({ data: { companyId: company, name: "Banco", type: "BANK" } });
    await pay(s, 100);
    const input = body({ categoryId: scope.categoryId, issueDate: today, firstDueDate: today, installmentCount: 2 });
    const sale = await expect(200, s.finish, input, key, company);
    const [first] = await check(s, 2);
    async function blocked() {
      await expect(409, s.cancel, reason, randomUUID(), company);
      assert.equal(await stock(s), "0");
      assert.equal((await entries(s))[1].status, "OPEN");
      assert.deepEqual(await expect(200, s.finish, input, key, company), sale);
    }
    const path = "financial/receivables/" + first.id;
    await expect(409, path, { originalAmount: "2" }, randomUUID(), company, "PUT");
    await expect(409, path + "/cancel", { reason: "Teste" }, randomUUID(), company);
    assert.equal((await report("summary")).currentPosition.RECEIVABLE.pendingAmount, "1000.00");
    assert.equal((await report("cash-flow/realized")).totals.inflows, "0.00");
    assert.equal((await report("reports/categories")).rows[0].issued.originalAmount, "1000.00");
    assert.equal((await get("upcoming-due?days=90&origin=SALE", company)).totals.entryCount, 2);
    assert.equal((await get("cash-flow/projected?origin=SALE&startDate=" + today + "&endDate=" + today, company)).totals.receivable, "500.00");
    const post = (amount: string) => expect(201, path + "/settlements", {
      amount, financialAccountId: account.id, paymentMethod: "PIX",
    }, randomUUID(), company, "POST");
    const partial = await post("100.00");
    assert.equal(partial.receivable.remainingAmount, "400.00");
    assert.equal(partial.receivable.status, "PARTIALLY_SETTLED");
    await blocked();
    const full = await post("400.00");
    assert.equal(full.receivable.status, "SETTLED");
    assert.equal((await report("cash-flow/realized")).totals.inflows, "500.00");
    await blocked();
    const reverse = (id: string) => expect(201, path + "/transactions/" + id + "/reverse",
      { reason: "Teste" }, randomUUID(), company, "POST");
    const reopened = await reverse(full.transaction.id);
    assert.equal(reopened.receivable.remainingAmount, "400.00");
    const totals = (await report("cash-flow/realized")).totals;
    assert.equal(totals.outflows, "400.00");
    assert.equal(totals.netResult, "100.00");
    assert.deepEqual((await report("reports/accounts")).totals, totals);
    assert.equal((await report("reports/categories")).rows[0].realized.netAmount, "100.00");
    assert.equal((await report("summary")).currentPosition.RECEIVABLE.pendingAmount, "900.00");
    assert.equal((await get("reports/accounts?origin=SALE", b.companyId)).pagination.total, 0);
    const restored = (await reverse(partial.transaction.id)).receivable;
    assert.deepEqual([restored.status, restored.saleId, restored.originalAmount, restored.remainingAmount],
      ["OPEN", s.id, "500.00", "500.00"]);
    assert.equal((await get("receivables/" + first.id + "/transactions", company)).pagination.total, 4);
    await blocked();
    await expect(409, path + "/transactions/" + partial.transaction.id + "/reverse", reason, randomUUID(), company, "POST");
    await expect(409, path + "/settlements", { amount: "501", financialAccountId: account.id, paymentMethod: "PIX" },
      randomUUID(), company, "POST");
    await check(s, 2);
    const cancelled = await draft(scope);
    await expect(200, cancelled.finish, input, randomUUID(), company);
    await expect(200, cancelled.cancel, reason, randomUUID(), company);
    assert.equal((await report("summary")).currentPosition.RECEIVABLE.pendingAmount, "1000.00");
  });

  async function snapshot(s: Sale) {
    const companyId = s.companyId;
    const filter = { where: { companyId }, orderBy: { id: "asc" as const } };
    return JSON.stringify(await Promise.all([
      db.sale.findUnique({ where: { id: s.id }, include: { items: true, payments: true } }),
      db.product.findUnique({ where: { id: s.productId } }),
      db.cashSession.findUnique({ where: { id: s.sessionId } }),
      db.stockMovement.findMany(filter), db.cashMovement.findMany(filter), entries(s),
      db.financialInstallmentGroup.findMany(filter), db.financialTransaction.findMany(filter),
      db.financialRequest.findMany({ where: { companyId, resourceId: s.id }, orderBy: { operation: "asc" } }),
    ]));
  }
  for (const [stage, event, condition, cancelling] of [
    ["baixa", 'AFTER UPDATE ON "Product"', "true", false],
    ["movimento", 'AFTER INSERT ON "StockMovement"', "true", false],
    ["caixa", 'AFTER INSERT ON "CashMovement"', "true", false],
    ["grupo", 'AFTER INSERT ON "FinancialInstallmentGroup"', "true", false],
    ["primeiro título", 'AFTER INSERT ON "FinancialEntry"', 'NEW."installmentNumber" = 1', false],
    ["segunda parcela", 'BEFORE INSERT ON "FinancialEntry"', 'NEW."installmentNumber" = 2', false],
    ["finalização", 'AFTER UPDATE ON "Sale"', "true", false],
    ["reserva", 'AFTER INSERT ON "FinancialRequest" DEFERRABLE INITIALLY DEFERRED', "true", false],
    ["título cancelado", 'AFTER UPDATE ON "FinancialEntry"', "true", true],
    ["devolução", 'AFTER UPDATE ON "Product"', "true", true],
    ["reembolso", 'AFTER INSERT ON "CashMovement"', "true", true],
    ["cancelamento", 'AFTER UPDATE ON "Sale"', "true", true],
  ] as const) {
    await test("rollback de " + stage + " e reutilização da chave", async () => {
      const s = await draft(), key = randomUUID();
      await pay(s, 50);
      if (cancelling) await expect(200, s.finish, split);
      const path = cancelling ? s.cancel : s.finish;
      const input = cancelling ? { ...reason, cashRefundConfirmed: true } : split;
      const initial = await snapshot(s);
      assert.match(a.companyId, /^c[a-z0-9]{24}$/);
      const table = event.split(" ON ")[1].split(" ")[0];
      await db.$executeRaw`CREATE FUNCTION gf_sale_failure() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'falha controlada'; END $$`;
      try {
        const trigger = stage === "reserva" ? "CONSTRAINT TRIGGER" : "TRIGGER";
        await db.$executeRawUnsafe("CREATE " + trigger + " gf_sale_failure " + event +
          ' FOR EACH ROW WHEN (NEW."companyId" = ' + "'" + a.companyId + "' AND " + condition +
          ") EXECUTE FUNCTION gf_sale_failure()");
        assert.deepEqual(await expect(500, path, input, key), { error: "Erro interno do servidor." });
      } finally {
        await db.$executeRawUnsafe("DROP TRIGGER IF EXISTS gf_sale_failure ON " + table);
        await db.$executeRaw`DROP FUNCTION gf_sale_failure()`;
      }
      assert.ok(await snapshot(s) === initial, "Estado alterado após rollback");
      await expect(200, path, input, key);
      await check(s, 3, cancelling ? "CANCELLED" : "COMPLETED");
    });
  }
}
