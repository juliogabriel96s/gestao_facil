import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { TestContext } from "node:test";
import db from "../src/config/database";
import { registerUser, loginUser } from "../src/services/authService";
import { businessDay } from "../src/services/payableService";

type Call = (path: string, method?: string, body?: unknown, key?: string, tenant?: string, auth?: string)
  => Promise<{ status: number; data: any }>;

// Executado somente após a verificação do cluster, das migrations e do login em financialHttp.
export async function testReceivables(t: TestContext, call: Call, userId: string) {
  const test = (name: string, run: () => Promise<void>) => t.test("Contas a receber — " + name, run);
  await test("virada do dia em Fortaleza", async () => {
    assert.equal(businessDay(new Date("2028-03-01T02:59:59.999Z")).toISOString(), "2028-02-29T00:00:00.000Z");
    assert.equal(businessDay(new Date("2028-03-01T03:00:00Z")).toISOString(), "2028-03-01T00:00:00.000Z");
  });
  const company = async () => (await db.company.create({ data: {
    name: "Loja", memberships: { create: { userId, role: "OWNER" } },
  } })).id;
  const a = await company();
  const b = await company();
  const category = async (companyId = a, type: "RECEIVABLE" | "PAYABLE" = "RECEIVABLE", active = true) =>
    (await db.financialCategory.create({ data: { companyId, name: randomUUID(), type, active } })).id;
  const customer = async (companyId = a, active = true) =>
    (await db.customer.create({ data: { companyId, name: "Cliente", active } })).id;
  const categoryId = await category();
  const customerId = await customer();
  const otherCategory = await category(b);
  const otherCustomer = await customer(b);
  const debit = await category(a, "PAYABLE");
  const inactiveCategory = await category(a, "RECEIVABLE", false);
  const inactiveCustomer = await customer(a, false);
  const body = { categoryId, description: "Receita 100%", originalAmount: "450.75",
    issueDate: "2020-02-28", dueDate: "2020-02-29" };
  const foreign = { ...body, categoryId: otherCategory, customerId: otherCustomer };
  const reason = { reason: "Duplicação" };
  function send(path = "", method = "GET", input?: unknown, key?: string, tenant = a, auth?: string) {
    return call("receivables" + path, method, input, key, tenant, auth);
  }
  async function expect(status: number, ...args: Parameters<typeof send>) {
    const result = await send(...args);
    assert.equal(result.status, status, (args[1] ?? "GET") + " " + args[0] + " HTTP " + result.status);
    return result.data;
  }
  const create = async (extra = {}, key?: string) =>
    (await expect(201, "", "POST", { ...body, ...extra }, key)).receivable;
  const get = async (id: string) => (await expect(200, "/" + id)).receivable;
  const scope = { companyId: { in: [a, b] } };
  const options = { where: scope, orderBy: { id: "asc" as const } };
  const state = () => Promise.all([db.financialEntry.findMany(options), db.financialRequest.findMany(options)]);
  const commercial = () => Promise.all([
    db.product.findMany(options), db.stockMovement.findMany(options), db.purchase.findMany(options),
    db.sale.findMany(options), db.payment.findMany({ where: { sale: scope } }),
    db.cashSession.findMany({ where: { cashRegister: scope } }), db.cashMovement.findMany(options),
    db.financialAccount.findMany(options), db.financialTransaction.findMany(options),
  ]);

  await test("lista vazia, recurso ausente e ID inválido", async () => {
    assert.deepEqual(await expect(200, ""), { receivables: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } });
    await expect(404, "/" + randomUUID());
    await expect(400, "/!");
  });
  const shared = randomUUID();
  const first = await create({ customerId, notes: "Leitura" }, shared);
  const second = await create({ dueDate: "2099-01-01" });
  const other = (await expect(201, "", "POST", foreign, shared, b)).receivable;
  await test("padrões, centavos, cliente opcional e chaves independentes por empresa", async () => {
    assert.equal(other.companyId, b);
    assert.notEqual(other.id, first.id);
    assert.deepEqual(await get(first.id), first);
    for (const [key, value] of Object.entries({ ...body, customerId, notes: "Leitura", companyId: a,
      createdById: userId, status: "OPEN", type: "RECEIVABLE", origin: "MANUAL", installmentNumber: 1,
      installmentGroupId: null, purchaseId: null, saleId: null, supplierId: null, settledAmount: "0.00",
      remainingAmount: "450.75", overdue: true })) assert.equal(first[key], value, key);
    assert.deepEqual(Object.keys(first.customer).sort(), ["active", "id", "name"]);
    assert.equal(first.category.id, categoryId);
    assert.equal(second.customer, null);
    assert.equal(first.cancelledAt, null);
    assert.equal(first.cancelledById, null);
    assert.equal(first.cancelReason, null);
    assert.equal("supplier" in first, false);
    assert.equal(second.overdue, false);
  });
  await test("limites monetários e precisão", async () => {
    for (const originalAmount of ["0", "-1", "10000000000", "1.001", "1.000", "1e2", "1,2", "Infinity", "NaN", 1, null]) {
      await expect(400, "", "POST", { ...body, originalAmount });
    }
    assert.equal((await create({ originalAmount: "9999999999.99" })).remainingAmount, "9999999999.99");
  });
  await test("datas civis, limites textuais, campos obrigatórios e protegidos", async () => {
    for (const field of Object.keys(body)) await expect(400, "", "POST", { ...body, [field]: undefined });
    for (const data of [{ issueDate: "2020-2-01" }, { dueDate: "2027-02-30" }, { issueDate: "0000-01-01" },
      { dueDate: "2020-02-27" }, { description: " " }, { description: "x".repeat(256) }, { notes: "x".repeat(2001) }]) {
      await expect(400, "", "POST", { ...body, ...data });
    }
    for (const key of ["companyId", "origin", "status", "type", "createdById", "settledAmount", "purchaseId",
      "saleId", "supplierId", "installmentNumber", "installmentGroupId", "cancelledAt", "cancelledById", "cancelReason", "createdAt", "updatedAt", "id", "accountId", "unknown"]) {
      await expect(400, "", "POST", { ...body, [key]: b });
      await expect(400, "/" + first.id, "PUT", { [key]: b });
    }
    await expect(400, "/" + first.id, "PUT", {});
    await expect(400, "/" + first.id, "PUT", { issueDate: "2020-03-01" });
    await expect(400, "/" + first.id, "PUT", { dueDate: "2020-02-27" });
  });
  await test("vínculos ausentes, externos, inativos e direção incorreta", async () => {
    const before = await state();
    for (const [status, data] of [
      [404, { categoryId: randomUUID() }], [404, { categoryId: otherCategory }],
      [404, { customerId: randomUUID() }], [404, { customerId: otherCustomer }],
      [409, { categoryId: debit }], [409, { categoryId: inactiveCategory }], [409, { customerId: inactiveCustomer }],
    ] as const) {
      await expect(status, "", "POST", { ...body, ...data });
      await expect(status, "/" + first.id, "PUT", data);
    }
    assert.deepEqual(await state(), before);
  });
  await test("duas empresas e título a pagar inacessível", async () => {
    const opposite = await db.financialEntry.create({ data: { ...body, companyId: a, type: "PAYABLE",
      categoryId: debit, createdById: userId, issueDate: new Date(body.issueDate), dueDate: new Date(body.dueDate) } });
    const before = await state();
    for (const [tenant, id] of [[a, other.id], [b, first.id], [a, opposite.id]]) {
      await expect(404, "/" + id, "GET", undefined, undefined, tenant);
      await expect(404, "/" + id, "PUT", { notes: "abc" }, undefined, tenant);
      await expect(404, "/" + id + "/cancel", "PATCH", reason, undefined, tenant);
    }
    assert.equal((await expect(200, "")).pagination.total, 3);
    assert.equal((await expect(200, "", "GET", undefined, undefined, b)).pagination.total, 1);
    assert.deepEqual(await state(), before);
  });
  await test("autenticação, contexto, vínculo e empresa ativos", async () => {
    await expect(401, "", "GET", undefined, undefined, a, "");
    await expect(401, "", "GET", undefined, undefined, a, randomUUID());
    await expect(400, "", "GET", undefined, undefined, "");
    await expect(400, "?companyId=" + b);
    await expect(404, "", "GET", undefined, undefined, randomUUID());
    const where = { userId_companyId: { userId, companyId: b } };
    const before = await state();
    await db.membership.update({ where, data: { active: false } });
    await expect(404, "", "POST", foreign, shared, b);
    await db.membership.update({ where, data: { active: true } });
    await db.company.update({ where: { id: b }, data: { active: false } });
    await expect(404, "", "POST", foreign, shared, b);
    await db.company.update({ where: { id: b }, data: { active: true } });
    assert.deepEqual(await state(), before);
  });
  for (const role of ["OWNER", "ADMIN", "MANAGER", "CASHIER", "EMPLOYEE"] as const) {
    await test("cinco ações e replay com perfil " + role, async () => {
      const credentials = { email: randomUUID() + "@example.test", password: randomUUID() };
      const actor = await registerUser({ ...credentials, name: role });
      await db.membership.create({ data: { userId: actor.id, companyId: a, role } });
      const auth = (await loginUser(credentials)).token;
      const write = role === "OWNER" || role === "ADMIN";
      const read = write || role === "MANAGER";
      const before = await state();
      const created = await expect(write ? 201 : 403, "", "POST", body, undefined, a, auth);
      const path = "/" + (write ? created.receivable.id : first.id);
      await expect(read ? 200 : 403, "", "GET", undefined, undefined, a, auth);
      await expect(read ? 200 : 403, path, "GET", undefined, undefined, a, auth);
      await expect(write ? 200 : 403, path, "PUT", { notes: role }, undefined, a, auth);
      const result = await expect(write ? 200 : 403, path + "/cancel", "PATCH", reason, undefined, a, auth);
      if (write) assert.equal(result.receivable.cancelledById, actor.id);
      else {
        await expect(403, "", "POST", { ...body, customerId, notes: "Leitura" }, shared, a, auth);
        assert.deepEqual(await state(), before);
      }
    });
  }

  await test("mínimo monetário, limites de texto e ano bissexto", async () => {
    const description = "x".repeat(255);
    const notes = "y".repeat(2000);
    const row = await create({ description: " " + description + " ", notes, originalAmount: "0.01",
      issueDate: "2016-02-29", dueDate: "2016-02-29" });
    assert.equal(row.description, description);
    assert.equal(row.remainingAmount, "0.01");
    assert.equal(row.notes, notes);
    await expect(400, "", "POST", { ...body, issueDate: "2019-02-29" });
    await expect(400, "", "POST", { ...body, customerId: "!" });
    await expect(400, "", "POST", { ...body, notes: " " });
    await expect(400, "", "POST", { ...body, supplierId: null });
    await expect(200, "/" + row.id + "/cancel", "PATCH", { reason: "x".repeat(500) });
  });
  const day = businessDay();
  const today = day.toISOString().slice(0, 10);
  const due = await create({ dueDate: today, description: "Vence hoje" });
  const fixture = { companyId: a, createdById: userId, categoryId, type: "RECEIVABLE",
    issueDate: new Date(body.issueDate), dueDate: new Date(body.dueDate), description: "Histórico", originalAmount: "10.25" } as const;
  const partial = await db.financialEntry.create({ data: { ...fixture, status: "PARTIALLY_SETTLED", settledAmount: "2.10" } });
  const paid = await db.financialEntry.create({ data: { ...fixture, status: "SETTLED", settledAmount: "10.25" } });
  const sale = await db.sale.create({ data: { companyId: a, userId, customerId, subtotal: "10.25", total: "10.25" } });
  const linked = await db.financialEntry.create({ data: { ...fixture, customerId, origin: "SALE", saleId: sale.id } });
  const group = await db.financialInstallmentGroup.create({ data: { companyId: a, type: "RECEIVABLE",
    createdById: userId, description: "Grupo", totalAmount: "20.50", installmentCount: 2,
    issueDate: fixture.issueDate, firstDueDate: fixture.dueDate } });
  const installment = await db.financialEntry.create({ data: { ...fixture, installmentGroupId: group.id } });
  const history = await db.financialEntry.create({ data: fixture });
  const bank = await db.financialAccount.create({ data: { name: "Banco", companyId: a, type: "BANK" } });
  const movement = { companyId: a, userId, financialAccountId: bank.id, financialEntryId: history.id,
    amount: "1", transactionDate: new Date(), paymentMethod: "PIX" } as const;
  const settlement = await db.financialTransaction.create({ data: { ...movement, type: "SETTLEMENT" } });
  await db.financialTransaction.create({ data: { ...movement, type: "REVERSAL", reversalOfId: settlement.id,
    reversalOfType: "SETTLEMENT", reason: "Correção" } });
  const previousCommercial = await commercial();


  await test("estados, origem e histórico impedem editar e cancelar", async () => {
    const before = await state();
    for (const row of [partial, paid, linked, installment, history]) {
      await expect(409, "/" + row.id, "PUT", { notes: "alteração" });
      await expect(409, "/" + row.id + "/cancel", "PATCH", reason);
    }
    assert.deepEqual(await state(), before);
  });
  await test("atraso e saldo em aberto, parcial e quitado", async () => {
    assert.equal(due.overdue, false);
    assert.equal((await get(partial.id)).remainingAmount, "8.15");
    assert.equal((await get(partial.id)).overdue, true);
    assert.equal((await get(paid.id)).remainingAmount, "0.00");
    assert.equal((await get(paid.id)).overdue, false);
  });
  await test("filtros individuais e combinados, busca literal e intervalos", async () => {
    const all = (await expect(200, "")).receivables;
    assert.ok(all.some((row: typeof first) => row.status === "CANCELLED"));
    for (const [query, count] of [
      ["status=PARTIALLY_SETTLED", 1], ["origin=SALE", 1], ["categoryId=" + categoryId, all.length],
      ["customerId=" + customerId, 2], ["customerId=" + otherCustomer, 0], ["categoryId=" + otherCategory, 0],
      ["search=vence", 1], ["search=%25", 5], ["issueDateFrom=2020-02-29", 0], ["issueDateTo=2020-02-28", all.length],
      ["dueDateFrom=" + today, 2], ["dueDateTo=2020-02-29", all.length - 2],
      ["status=OPEN&origin=MANUAL&overdue=true&search=receita&customerId=" + customerId
        + "&categoryId=" + categoryId + "&dueDateFrom=2020-02-29&dueDateTo=2020-02-29", 1],
    ] as const) assert.equal((await expect(200, "?" + query)).pagination.total, count, query);
  });
  await test("ordem estável, atraso antes da paginação e contagem", async () => {
    const all = (await expect(200, "")).receivables;
    for (const overdue of [true, false]) {
      const expected = all.filter((row: typeof first) => row.overdue === overdue)
        .map((row: typeof first) => row.dueDate + row.id).sort();
      const seen: string[] = [];
      for (let page = 1; page <= Math.ceil(expected.length / 2); page++) {
        const result = await expect(200, "?overdue=" + overdue + "&limit=2&page=" + page);
        assert.deepEqual(result.pagination, { page, limit: 2, total: expected.length, totalPages: Math.ceil(expected.length / 2) });
        for (const row of result.receivables) {
          assert.equal(row.overdue, overdue);
          seen.push(row.dueDate + row.id);
        }
      }
      assert.deepEqual(seen, expected);
    }
  });
  await test("filtros inválidos", async () => {
    for (const query of ["supplierId=" + customerId, "status=OVERDUE", "origin=PURCHASE", "overdue=1", "search=", "categoryId=!", "customerId=!",
      "issueDateFrom=2027-02-30", "issueDateFrom=2020-02-01&issueDateTo=2020-01-01",
      "dueDateFrom=2020-02-01&dueDateTo=2020-01-01", "page=0", "limit=101", "page=1&page=2", "x=1"]) {
      await expect(400, "?" + query);
    }
  });
  await test("edição parcial, remoção, histórico inativo e campos imutáveis", async () => {
    const id = first.id;
    const change = { categoryId: await category(), customerId: await customer(), issueDate: "2021-01-01",
      dueDate: "2021-02-01", description: "Mensal", originalAmount: "123.45" };
    const edited = (await expect(200, "/" + id, "PUT", change, shared)).receivable;
    for (const [key, value] of Object.entries(change)) assert.equal(edited[key], value);
    for (const key of ["id", "companyId", "createdAt", "createdById", "type", "origin", "settledAmount"]) {
      assert.equal(edited[key], first[key]);
    }
    assert.ok(edited.updatedAt > first.updatedAt);
    await db.financialCategory.update({ where: { id: change.categoryId }, data: { active: false } });
    await db.customer.update({ where: { id: change.customerId }, data: { active: false } });
    const read = await get(id);
    assert.equal(read.category.active, false);
    assert.equal(read.customer.active, false);
    await expect(200, "/" + id, "PUT", { description: "Outra" });
    const unchanged = await get(id);
    assert.equal(unchanged.categoryId, change.categoryId);
    assert.equal(unchanged.customerId, change.customerId);
    const cleared = (await expect(200, "/" + id, "PUT", { customerId: null, notes: null })).receivable;
    assert.equal(cleared.notes, null);
    assert.equal(cleared.customer, null);
    assert.deepEqual((await expect(200, "/" + id, "PUT", change, shared)).receivable, cleared);
    await expect(409, "/" + second.id, "PUT", change, shared);
    assert.deepEqual(await create({ customerId, notes: "Leitura" }, shared), cleared);
  });
  await test("cancelamento, motivo obrigatório, preservação e replay", async () => {
    const path = "/" + first.id;
    const before = await get(first.id);
    for (const input of [{}, { reason: " " }, { reason: "x".repeat(501) }, { ...reason, companyId: b }]) {
      await expect(400, path + "/cancel", "PATCH", input);
    }
    const cancelled = (await expect(200, path + "/cancel", "PATCH", reason, shared)).receivable;
    assert.equal(cancelled.status, "CANCELLED");
    assert.equal(cancelled.cancelledById, userId);
    assert.equal(cancelled.cancelReason, reason.reason);
    assert.ok(Number.isFinite(Date.parse(cancelled.cancelledAt)));
    assert.equal(cancelled.remainingAmount, "0.00");
    assert.equal(cancelled.overdue, false);
    for (const field of ["description", "category", "customer", "originalAmount", "settledAmount", "issueDate",
      "dueDate", "createdAt", "createdById"]) assert.deepEqual(cancelled[field], before[field]);
    assert.deepEqual(await get(first.id), cancelled);
    assert.deepEqual((await expect(200, path + "/cancel", "PATCH", reason, shared)).receivable, cancelled);
    await expect(409, path + "/cancel", "PATCH", reason);
    await expect(409, path + "/cancel", "PATCH", { reason: "Outro" }, shared);
    await expect(409, path, "PUT", { notes: "Nova" });
    assert.deepEqual(await create({ customerId, notes: "Leitura" }, shared), cancelled);
  });
  await test("chaves obrigatórias e válidas nas três escritas", async () => {
    for (const key of ["", "a b", "x".repeat(129)]) {
      await expect(400, "", "POST", body, key);
      await expect(400, "/" + second.id, "PUT", { notes: null }, key);
      await expect(400, "/" + second.id + "/cancel", "PATCH", reason, key);
    }
  });
  await test("rollback e reutilização de chave", async () => {
    const key = randomUUID();
    const before = await state();
    await expect(404, "", "POST", { ...body, customerId: otherCustomer }, key);
    assert.deepEqual(await state(), before);
    await create({}, key);
  });
  await test("criação simultânea normalizada e conflito", async () => {
    const key = randomUUID();
    const count = await db.financialEntry.count({ where: scope });
    const results = await Promise.all(["1", "1.0", "1.00"].map(originalAmount => create({ originalAmount }, key)));
    assert.equal(new Set(results.map(row => row.id)).size, 1);
    assert.equal(await db.financialEntry.count({ where: scope }), count + 1);
    await expect(409, "", "POST", body, key);
  });
  await test("edição e cancelamento concorrentes", async () => {
    const { id } = await create();
    const [edit, cancel] = await Promise.all([
      send("/" + id, "PUT", { description: "Editada" }), send("/" + id + "/cancel", "PATCH", reason),
    ]);
    assert.equal(cancel.status, 200);
    assert.ok([200, 409].includes(edit.status));
    const row = await get(id);
    assert.equal(row.status, "CANCELLED");
    assert.equal(row.description, edit.status === 200 ? "Editada" : body.description);
  });
  await test("cancelamentos concorrentes com chaves distintas", async () => {
    const { id } = await create();
    const results = await Promise.all([1, 2].map(() => send("/" + id + "/cancel", "PATCH", reason)));
    assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
    assert.equal(await db.financialRequest.count({ where: { companyId: a, resourceId: id, operation: "receivable.cancel" } }), 1);
  });

  for (const link of ["FinancialCategory", "Customer"] as const) {
    await test("desativação concorrente de " + link, async () => {
      const key = randomUUID();
      const isCategory = link === "FinancialCategory";
      const id = isCategory ? await category() : await customer();
      const before = await state();
      let pending!: ReturnType<typeof send>;
      await db.$transaction(async tx => {
        const update = { where: { id }, data: { active: false } };
        if (isCategory) await tx.financialCategory.update(update);
        else await tx.customer.update(update);
        pending = isCategory ? send("", "POST", { ...body, categoryId: id }, key)
          : send("/" + second.id, "PUT", { customerId: id }, key);
        // Só libera a desativação após observar a espera pela trava na conexão HTTP.
        for (let n = 0; n < 100; n++) {
          const [row] = await tx.$queryRaw<{ blocked: boolean }[]>`
            SELECT EXISTS (SELECT 1 FROM pg_stat_activity
              WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))) AS blocked
          `;
          if (row.blocked) return;
          await new Promise(resolve => setTimeout(resolve, 15));
        }
        assert.fail("A requisição não aguardou a trava do vínculo.");
      });
      assert.equal((await pending).status, 409);
      assert.deepEqual(await state(), before);
    });
  }
  await test("mesma chave em pagar e receber, sem efeitos em cadastros ou títulos alheios", async () => {
    const key = randomUUID();
    const supplier = await db.supplier.create({ data: { companyId: a, name: "Loja de teste" } });
    const payment = await call("payables", "POST", { ...body, categoryId: debit, supplierId: supplier.id }, key, a);
    assert.equal(payment.status, 201);
    const snapshot = () => Promise.all([
      db.financialEntry.findMany({ ...options, where: { ...scope, type: "PAYABLE" } }),
      db.financialCategory.findMany(options), db.customer.findMany(options), db.supplier.findMany(options),
      commercial(),
    ]);
    const before = await snapshot();
    const created = await create({ customerId }, key);
    assert.notEqual(created.id, payment.data.payable.id);
    const path = "/" + created.id;
    await expect(200, path, "PUT", { description: "Nova receita" }, key);
    const cancelled = await expect(200, path + "/cancel", "PATCH", reason, key);
    assert.deepEqual(await create({ customerId }, key), cancelled.receivable);
    assert.deepEqual(await snapshot(), before);
  });
  await test("estoque, compras, vendas, pagamentos, caixa, contas e transações preservados", async () => {
    assert.deepEqual(await commercial(), previousCommercial);
  });
}
