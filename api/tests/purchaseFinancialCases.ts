import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { TestContext } from "node:test";
import db from "../src/config/database";
import { businessDay } from "../src/services/payableService";

// Chamado somente após a validação do cluster descartável em purchase.test.ts.
export async function purchaseFinancialCases(t: TestContext, base: string, auth: string, userId: string) {
  const test = (name: string, run: () => Promise<void>) => t.test("Compra financeira — " + name, run);
  const tenant = async () => {
    const { id: companyId } = await db.company.create({ data: {
      name: "Teste", memberships: { create: { userId, role: "OWNER" } },
    } });
    const { id: supplierId } = await db.supplier.create({ data: { companyId, name: "Fornecedor" } });
    const { id: categoryId } = await db.financialCategory.create({ data: { companyId, name: "Compras", type: "PAYABLE" } });
    return { companyId, supplierId, categoryId };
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
  const config = { generatePayable: true, categoryId: a.categoryId, issueDate: "2026-12-28",
    firstDueDate: "2027-01-31", installmentCount: 1, notes: "  Mercadorias  " };
  const body = (fields = {}) => ({ financial: { ...config, ...fields } });
  async function purchase(scope = a, unitCost = 500, confirm = true) {
    const { companyId, supplierId } = scope;
    const { id: productId } = await db.product.create({ data: { companyId, name: "A", salePrice: 10, stock: 5 } });
    const data = await expect(201, "purchases", {
      supplierId, discount: 2, additionalExpenses: 3,
      items: [{ productId, quantity: 2, unitCost, discount: 1 }],
    }, "", companyId, "POST");
    const id: string = data.purchase.id;
    const path = "purchases/" + id;
    if (confirm) await expect(200, path + "/confirm", {}, "", companyId);
    return { id, productId, path, receive: path + "/receive", ...scope };
  }
  type Purchase = Awaited<ReturnType<typeof purchase>>;
  const list = (p: Purchase) => get("payables?purchaseId=" + p.id + "&limit=100", p.companyId);
  async function check(p: Purchase, count: number, received = true) {
    const { companyId, id: purchaseId, productId } = p;
    const where = { companyId, purchaseId };
    const row = await db.purchase.findUniqueOrThrow({ where: { id: purchaseId } });
    assert.equal(row.status, received ? "RECEIVED" : "PENDING");
    assert.equal(row.receivedById, received ? userId : null);
    assert.equal(!!row.receivedAt, received);
    assert.equal(String((await db.product.findUniqueOrThrow({ where: { id: productId } })).stock), received ? "7" : "5");
    assert.equal(await db.stockMovement.count({ where }), received ? 1 : 0);
    const entries = await db.financialEntry.findMany({ where, orderBy: { installmentNumber: "asc" } });
    assert.equal(entries.length, count);
    assert.equal(await db.financialRequest.count({ where: { companyId, resourceId: purchaseId } }), count ? 1 : 0);
    if (!count) return entries;
    assert.equal(entries.reduce((sum, e) => sum.plus(e.originalAmount), row.total.negated()).toFixed(2), "0.00");
    assert.equal(new Set(entries.map(e => e.installmentGroupId)).size, 1);
    assert.equal(!!entries[0].installmentGroupId, count > 1);
    for (const [i, e] of entries.entries()) {
      assert.deepEqual([e.type, e.origin, e.status, e.supplierId, e.createdById, e.categoryId, e.installmentNumber,
        e.settledAmount.toString(), e.notes], ["PAYABLE", "PURCHASE", "OPEN", p.supplierId, userId, p.categoryId, i + 1, "0", "Mercadorias"]);
    }
    if (count > 1) {
      const group = await db.financialInstallmentGroup.findUniqueOrThrow({ where: { id: entries[0].installmentGroupId! } });
      assert.deepEqual([group.type, group.origin, group.companyId, group.installmentCount, group.totalAmount.toFixed(2)],
        ["PAYABLE", "PURCHASE", companyId, count, row.total.toFixed(2)]);
    }
    assert.equal(await db.financialTransaction.count({ where: { companyId, financialEntryId: { in: entries.map(e => e.id) } } }), 0);
    return entries;
  }

  await test("sem corpo, vazio e desabilitado preservam recebimento antigo", async () => {
    for (const input of [undefined, {}, { financial: { generatePayable: false } }]) {
      const p = await purchase();
      await expect(200, p.receive, input, "");
      await expect(409, p.receive, body());
      await check(p, 0);
    }
  });
  await test("rascunho, confirmação e cancelamento não geram obrigações", async () => {
    const p = await purchase(a, 500, false);
    await expect(400, p.receive, body());
    assert.equal((await list(p)).pagination.total, 0);
    await expect(200, p.path + "/confirm");
    await check(p, 0, false);
    await expect(200, p.path + "/cancel", { reason: "Teste" });
    await expect(400, p.receive, body());
    assert.equal((await list(p)).pagination.total, 0);
  });
  for (const count of [1, 2, 3, 120]) await test("valor definitivo e parcelas " + count, async () => {
    const p = await purchase();
    const result = await expect(200, p.receive, body({ installmentCount: count }));
    assert.equal(result.stockMovementsCount, 1);
    assert.equal(String(result.purchase.total), "1000");
    const rows = await check(p, count);
    assert.equal((await list(p)).pagination.total, count);
    if (count === 3) {
      assert.deepEqual(rows.map(e => e.originalAmount.toFixed(2)), ["333.33", "333.33", "333.34"]);
      assert.deepEqual(rows.map(e => e.dueDate.toISOString().slice(0, 10)), ["2027-01-31", "2027-02-28", "2027-03-31"]);
      const path = "financial/payables/installments/" + rows[0].installmentGroupId;
      await expect(200, path, undefined, "", a.companyId, "GET");
      await expect(409, path + "/cancel", { reason: "Teste" });
    }
  });
  await test("virada de ano e fevereiro bissexto", async () => {
    const p = await purchase();
    await expect(200, p.receive, body({ installmentCount: 3, firstDueDate: "2027-12-31" }));
    const rows = await check(p, 3);
    assert.deepEqual(rows.map(e => e.dueDate.toISOString().slice(0, 10)), ["2027-12-31", "2028-01-31", "2028-02-29"]);
  });
  await test("campos protegidos, formatos, datas, chave, parcelas e observações", async () => {
    const p = await purchase();
    for (const key of ["", "inválida com espaço", "a".repeat(129)]) await expect(400, p.receive, body(), key);
    for (const key of ["companyId", "id", "purchaseId", "supplierId", "status", "origin", "originalAmount",
      "settledAmount", "remainingAmount", "totalAmount", "createdById", "extra"]) {
      await expect(400, p.receive, body({ [key]: p.id }));
    }
    for (const installmentCount of [0, -1, 1.5, 121, "3", null]) await expect(400, p.receive, body({ installmentCount }));
    for (const input of [{ companyId: b.companyId }, [], { financial: {} }, body({ generatePayable: false }),
      body({ issueDate: "2026-02-29" }), body({ firstDueDate: "2026-12-27" }), body({ notes: 5 }),
      body({ notes: "x".repeat(2001) }), body({ firstDueDate: "9999-12-31", installmentCount: 2 })])
      await expect(400, p.receive, input);
    await expect(400, p.receive + "?companyId=" + b.companyId, body());
    await check(p, 0, false);
  });
  await test("zero, mínimo por parcela e limite Decimal", async () => {
    for (const total of ["0.00", "0.01", "9999999999.99"]) {
      const p = await purchase();
      await db.purchaseItem.updateMany({ where: { purchaseId: p.id }, data: { unitCost: total, quantity: 1, discount: 0, total } });
      await db.purchase.update({ where: { id: p.id }, data: { total, subtotal: total, discount: 0, additionalExpenses: 0 } });
      if (total !== "9999999999.99") {
        await expect(400, p.receive, body({ installmentCount: 2 }));
        await check(p, 0, false);
      }
      if (total !== "0.00") {
        await expect(200, p.receive, body());
        assert.equal((await list(p)).payables[0].originalAmount, total);
      }
    }
  });
  await test("mídia inválida não recebe a compra como tradicional", async () => {
    const p = await purchase();
    const response = await fetch(base + p.receive, { method: "PATCH",
      headers: { Authorization: "Bearer " + auth, "x-company-id": a.companyId, "Content-Type": "text/plain" },
      body: JSON.stringify(body()) });
    assert.equal(response.status, 400);
    await check(p, 0, false);
  });
  await test("produto inativo ou de outra empresa desfaz a reserva", async () => {
    const p = await purchase(), other = await purchase(b), key = randomUUID();
    await db.product.update({ where: { id: p.productId }, data: { active: false } });
    await expect(400, p.receive, body(), key);
    await check(p, 0, false);
    await db.purchaseItem.updateMany({ where: { purchaseId: p.id }, data: { productId: other.productId } });
    await expect(404, p.receive, body(), key);
    await check(p, 0, false);
    await check(other, 0, false);
  });
  await test("categoria inválida, inativa, oposta ou alheia", async () => {
    const p = await purchase();
    for (const categoryId of [randomUUID(), b.categoryId]) await expect(404, p.receive, body({ categoryId }));
    for (const type of ["PAYABLE", "RECEIVABLE"] as const) {
      const category = await db.financialCategory.create({ data: { companyId: a.companyId, name: randomUUID(), type, active: type !== "PAYABLE" } });
      await expect(409, p.receive, body({ categoryId: category.id }));
    }
    await check(p, 0, false);
  });
  await test("fornecedor de outra empresa ou inativo", async () => {
    const p = await purchase();
    await db.purchase.update({ where: { id: p.id }, data: { supplierId: b.supplierId } });
    await expect(404, p.receive, body());
    await db.purchase.update({ where: { id: p.id }, data: { supplierId: a.supplierId } });
    await db.supplier.update({ where: { id: a.supplierId }, data: { active: false } });
    try {
      await expect(409, p.receive, body());
      await check(p, 0, false);
      await expect(200, p.receive, {});
    } finally { await db.supplier.update({ where: { id: a.supplierId }, data: { active: true } }); }
  });
  await test("título cancelado preexistente impede duplicação", async () => {
    const p = await purchase();
    await db.financialEntry.create({ data: { ...a, purchaseId: p.id, type: "PAYABLE", origin: "PURCHASE",
      status: "CANCELLED", description: "Histórico", originalAmount: "2", createdById: userId, issueDate: new Date(),
      dueDate: new Date(), cancelledById: userId, cancelledAt: new Date(), cancelReason: "Teste" } });
    await expect(409, p.receive, body());
    assert.equal((await list(p)).pagination.total, 1);
    assert.equal(await db.stockMovement.count({ where: { purchaseId: p.id } }), 0);
  });

  await test("autenticação, escopo e leitura", async () => {
    const p = await purchase();
    for (const session of ["", randomUUID()]) await expect(401, p.receive, body(), randomUUID(), a.companyId, "PATCH", session);
    await expect(400, p.receive, body(), randomUUID(), "");
    for (const company of [b.companyId, randomUUID()]) await expect(404, p.receive, body(), randomUUID(), company);
    await expect(200, p.receive, body());
    assert.equal((await get("payables?purchaseId=" + p.id, b.companyId)).pagination.total, 0);
    for (const path of ["receivables", "payables/installments"]) {
      await expect(400, "financial/" + path + "?purchaseId=" + p.id, undefined, "", a.companyId, "GET");
    }
  });
  for (const role of ["ADMIN", "MANAGER", "CASHIER", "EMPLOYEE", "OWNER"] as const) {
    await test("permissões " + role, async () => {
      const p = await purchase();
      const where = { userId_companyId: { userId, companyId: a.companyId } };
      const write = role === "OWNER" || role === "ADMIN";
      const read = write || role === "MANAGER";
      await db.membership.update({ where, data: { role } });
      try {
        await expect(write ? 200 : 403, p.receive, body());
        await expect(read ? 200 : 403, "financial/payables?purchaseId=" + p.id, undefined, "", a.companyId, "GET");
        if (!write) await expect(read ? 200 : 403, p.receive, {}, "");
        await check(p, write ? 1 : 0, read);
      } finally { await db.membership.update({ where, data: { role: "OWNER" } }); }
    });
  }
  await test("reenvio normalizado, divergência, outra compra e outra empresa", async () => {
    const key = randomUUID(), p = await purchase(), q = await purchase(), other = await purchase(b);
    const first = await expect(200, p.receive, body(), key);
    assert.deepEqual(await expect(200, p.receive, body({ notes: "Mercadorias" }), key), first);
    await expect(409, p.receive, body({ installmentCount: 2 }), key);
    await expect(409, p.receive, body(), randomUUID());
    await expect(409, q.receive, body(), key);
    await expect(200, other.receive, body({ categoryId: b.categoryId }), key, b.companyId);
    await check(p, 1);
    await check(q, 0, false);
    await check(other, 1);
  });
  for (const mode of ["mesma chave", "chaves distintas", "tradicional"]) {
    await test("corrida com " + mode, async () => {
      const p = await purchase(), key = randomUUID(), input = body({ installmentCount: 3 });
      const [one, two] = await Promise.all([request(p.receive, input, key),
        request(p.receive, mode === "tradicional" ? {} : input, mode === "mesma chave" ? key : randomUUID())]);
      assert.deepEqual([one.status, two.status].sort(), mode === "mesma chave" ? [200, 200] : [200, 409]);
      await check(p, mode === "tradicional" && two.status === 200 ? 0 : 3);
    });
  }
  await test("desativação concorrente da categoria", async () => {
    const scope = await tenant(), p = await purchase(scope);
    const [result] = await Promise.all([request(p.receive, body({ categoryId: scope.categoryId }), randomUUID(), scope.companyId),
      db.financialCategory.update({ where: { id: scope.categoryId }, data: { active: false } })]);
    assert.ok([200, 409].includes(result.status));
    await check(p, result.status === 200 ? 1 : 0, result.status === 200);
  });

  // DDL fixo, restrito à empresa fictícia da suíte. O último gatilho falha no commit.
  for (const [stage, event, condition, count] of [
    ["estoque", 'AFTER UPDATE ON "Product"', "true", 1],
    ["movimento", 'AFTER INSERT ON "StockMovement"', "true", 1],
    ["título", 'BEFORE INSERT ON "FinancialEntry"', "true", 1],
    ["grupo", 'AFTER INSERT ON "FinancialInstallmentGroup"', "true", 3],
    ["segunda parcela", 'BEFORE INSERT ON "FinancialEntry"', 'NEW."installmentNumber" = 2', 3],
    ["status", 'BEFORE UPDATE ON "Purchase"', "NEW.status = 'RECEIVED'", 3],
    ["reserva", 'AFTER INSERT ON "FinancialRequest" DEFERRABLE INITIALLY DEFERRED', "true", 3],
  ] as const) {
    await test("rollback de " + stage + " e reutilização da chave", async () => {
      const p = await purchase(), key = randomUUID(), input = body({ installmentCount: count });
      assert.match(a.companyId, /^c[a-z0-9]{24}$/);
      const table = event.split(" ON ")[1].split(" ")[0];
      const groups = () => db.financialInstallmentGroup.count({ where: { companyId: a.companyId } });
      const before = await groups();
      await db.$executeRaw`CREATE FUNCTION gf_receipt_failure() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'falha controlada'; END $$`;
      try {
        const trigger = stage === "reserva" ? "CONSTRAINT TRIGGER" : "TRIGGER";
        await db.$executeRawUnsafe("CREATE " + trigger + " gf_receipt_failure " + event +
          ' FOR EACH ROW WHEN (NEW."companyId" = ' + "'" + a.companyId + "' AND " + condition +
          ") EXECUTE FUNCTION gf_receipt_failure()");
        assert.deepEqual(await expect(500, p.receive, input, key), { error: "Erro interno do servidor." });
      } finally {
        await db.$executeRawUnsafe("DROP TRIGGER IF EXISTS gf_receipt_failure ON " + table);
        await db.$executeRaw`DROP FUNCTION gf_receipt_failure()`;
      }
      await check(p, 0, false);
      assert.equal(await groups(), before);
      await expect(200, p.receive, input, key);
      await check(p, count);
    });
  }
  await test("liquidações, estorno, proteções e seis relatórios", async () => {
    const scope = await tenant(), p = await purchase(scope);
    const company = scope.companyId;
    const today = businessDay().toISOString().slice(0, 10);
    const report = (path: string) => get(path + "?origin=PURCHASE", company);
    const account = await db.financialAccount.create({ data: { companyId: company, name: "Banco", type: "BANK" } });
    await expect(200, p.receive, body({ categoryId: scope.categoryId, issueDate: today, firstDueDate: today,
      installmentCount: 2 }), randomUUID(), company);
    const [first] = await check(p, 2);
    const path = "financial/payables/" + first.id;
    await expect(409, path, { originalAmount: "2" }, randomUUID(), company, "PUT");
    await expect(409, path + "/cancel", { reason: "Teste" }, randomUUID(), company);
    assert.equal((await report("summary")).currentPosition.PAYABLE.pendingAmount, "1000.00");
    assert.equal((await report("cash-flow/realized")).totals.outflows, "0.00");
    assert.equal((await report("reports/categories")).rows[0].issued.originalAmount, "1000.00");
    assert.equal((await get("upcoming-due?days=90&origin=PURCHASE", company)).totals.entryCount, 2);
    assert.equal((await get("cash-flow/projected?origin=PURCHASE&startDate=" + today + "&endDate=" + today, company)).totals.payable, "500.00");
    const post = (amount: string) => expect(201, path + "/settlements", {
      amount, financialAccountId: account.id, paymentMethod: "PIX",
    }, randomUUID(), company, "POST");
    const partial = await post("100.00");
    assert.equal(partial.payable.remainingAmount, "400.00");
    assert.equal(partial.payable.status, "PARTIALLY_SETTLED");
    const full = await post("400.00");
    assert.equal(full.payable.status, "SETTLED");
    assert.equal((await report("cash-flow/realized")).totals.outflows, "500.00");
    const reverse = (id: string) => expect(201, path + "/transactions/" + id + "/reverse",
      { reason: "Teste" }, randomUUID(), company, "POST");
    const reopened = await reverse(full.transaction.id);
    assert.equal(reopened.payable.remainingAmount, "400.00");
    const totals = (await report("cash-flow/realized")).totals;
    assert.equal(totals.inflows, "400.00");
    assert.equal(totals.netResult, "-100.00");
    assert.deepEqual((await report("reports/accounts")).totals, totals);
    assert.equal((await report("reports/categories")).rows[0].realized.netAmount, "100.00");
    assert.equal((await report("summary")).currentPosition.PAYABLE.pendingAmount, "900.00");
    assert.equal((await get("reports/accounts?origin=PURCHASE", b.companyId)).pagination.total, 0);
    const restored = (await reverse(partial.transaction.id)).payable;
    assert.deepEqual([restored.status, restored.purchaseId, restored.originalAmount, restored.remainingAmount],
      ["OPEN", p.id, "500.00", "500.00"]);
    assert.equal((await get("payables/" + first.id + "/transactions", company)).pagination.total, 4);
    assert.equal(await db.stockMovement.count({ where: { purchaseId: p.id } }), 1);
    assert.equal(String((await db.product.findUniqueOrThrow({ where: { id: p.productId } })).stock), "7");
    assert.equal((await db.purchase.findUniqueOrThrow({ where: { id: p.id } })).status, "RECEIVED");
  });
}
