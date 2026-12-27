import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { TestContext } from "node:test";
import db from "../src/config/database";

type Call = (path: string, method?: string, body?: unknown, key?: string, tenant?: string, auth?: string)
  => Promise<{ status: number; data: any }>;

// Executado somente após a verificação do cluster em financialHttp.
export async function testInstallments(t: TestContext, call: Call, userId: string) {
  const shared = randomUUID();
  for (const type of ["PAYABLE", "RECEIVABLE"] as const) {
    const test = (name: string, run: () => Promise<void>) => t.test("Parcelamento " + type + " — " + name, run);
    const payable = type === "PAYABLE";
    const field = payable ? "payable" : "receivable";
    const path = field + "s";
    const url = path + "/installments";
    const opposite = (payable ? "receivables" : "payables") + "/installments";
    const party = payable ? "supplierId" : "customerId";
    const company = async () => (await db.company.create({ data: {
      name: "Teste", memberships: { create: { userId, role: "OWNER" } },
    } })).id;
    const a = await company();
    const b = await company();
    const category = async (companyId = a, direction = type) => (await db.financialCategory.create({
      data: { companyId, type: direction, name: randomUUID() },
    })).id;
    const contact = async (companyId = a) => {
      const data = { companyId, name: randomUUID() };
      return (payable ? await db.supplier.create({ data }) : await db.customer.create({ data })).id;
    };
    const disable = async (id: string) => {
      const change = { where: { id }, data: { active: false } };
      if (payable) await db.supplier.update(change);
      else await db.customer.update(change);
    };
    const categoryId = await category();
    const partyId = await contact();
    const financialAccountId = (await db.financialAccount.create({
      data: { companyId: a, name: randomUUID(), type: "EXTERNAL_CASH" },
    })).id;
    const body = { description: "Equipamento", issueDate: "2020-01-01", firstDueDate: "2021-01-31",
      totalAmount: "1000.00", installmentCount: 3, categoryId, [party]: partyId };
    const reason = { reason: "Correção" };
    const send = (p: string, method = "GET", data?: unknown, key?: string, tenant = a, auth?: string) =>
      call(p, method, data, key, tenant, auth);
    async function expect(code: number, ...args: Parameters<typeof send>) {
      const result = await send(...args);
      assert.equal(result.status, code, args[0] + " HTTP " + result.status);
      return result.data;
    }
    const create = async (changes = {}, key?: string) =>
      (await expect(201, url, "POST", { ...body, ...changes }, key)).installmentGroup;
    const group = (g: { id: string }) => url + "/" + g.id;
    const get = async (g: { id: string }) => (await expect(200, group(g))).installmentGroup;
    const cancel = (g: { id: string }) => group(g) + "/cancel";
    const title = (g: any, i = 0) => path + "/" + g.installments[i].id;
    const payment = (amount: string) => ({ financialAccountId, amount, paymentMethod: "PIX" });
    const pay = async (p: string, amount: string) =>
      (await expect(201, p + "/settlements", "POST", payment(amount))).transaction;
    const reverse = (p: string, id: string) => p + "/transactions/" + id + "/reverse";
    const key = randomUUID();
    const g = await create({}, key);
    await test("criação, soma, numeração, vencimentos e listagem de títulos", async () => {
      assert.equal(g.status, "OPEN");
      assert.equal(g.overdueAmount, "1000.00");
      assert.equal(g.openCount, 3);
      assert.equal(g[payable ? "supplier" : "customer"].id, partyId);
      assert.deepEqual(g.installments.map((e: any) => [e.installmentNumber, e.originalAmount, e.dueDate,
        e.installmentGroupId, e.status, e.settledAmount]), [
        [1, "333.33", "2021-01-31", g.id, "OPEN", "0.00"],
        [2, "333.33", "2021-02-28", g.id, "OPEN", "0.00"],
        [3, "333.34", "2021-03-31", g.id, "OPEN", "0.00"],
      ]);
      assert.deepEqual(await get(g), g);
      assert.equal((await expect(200, path)).pagination.total, 3);
    });
    await test("limites monetários e de quantidade", async () => {
      const min = await create({ totalAmount: "1.20", installmentCount: 120, [party]: undefined });
      assert.equal(min.installments.length, 120);
      assert.ok(min.installments.every((e: any) => e.originalAmount === "0.01" && e[party] === null));
      const max = await create({ totalAmount: "9999999999.99", installmentCount: 2 });
      assert.equal(max.remainingAmount, "9999999999.99");
      assert.equal(max.installments[1].originalAmount, "5000000000.00");
    });
    for (const day of [29, 30, 31]) await test("dia original " + day + ", virada e bissexto", async () => {
      const row = await create({ firstDueDate: "2023-12-" + day, installmentCount: 5 });
      assert.deepEqual(row.installments.map((e: any) => e.dueDate), ["2023-12-" + day, "2024-01-" + day,
        "2024-02-29", "2024-03-" + day, "2024-04-" + Math.min(day, 30)]);
    });
    await test("datas civis extremas e inválidas", async () => {
      for (const date of ["2021-02-29", "2019-12-31", "9999-11-01", "0000-01-01", "2021-1-01"]) {
        await expect(400, url, "POST", { ...body, firstDueDate: date });
      }
      const last = await create({ issueDate: "0001-01-01", firstDueDate: "9999-10-31" });
      assert.equal(last.issueDate, "0001-01-01");
      assert.equal(last.installments[2].dueDate, "9999-12-31");
    });
    await test("valores, quantidade, chave e campos protegidos", async () => {
      for (const totalAmount of [10, "0", "-10", "0.02", "1.001", "10000000000.00", "NaN"]) {
        await expect(400, url, "POST", { ...body, totalAmount });
      }
      for (const installmentCount of [0, -1, 1, 2.5, 121, "3"]) {
        await expect(400, url, "POST", { ...body, installmentCount });
      }
      for (const k of ["companyId", "originalAmount", "dueDate", "extra", "status", "origin", "installmentNumber",
        payable ? "customerId" : "supplierId"]) await expect(400, url, "POST", { ...body, [k]: b });
      await expect(400, url, "POST", body, "");
      await expect(400, cancel(g), "PATCH", reason, "");
      await expect(400, cancel(g), "PATCH", { reason: " " });
    });
    await test("autenticação, empresa, direção e vínculos", async () => {
      await expect(401, url, "GET", undefined, undefined, a, "");
      await expect(400, url, "GET", undefined, undefined, "");
      await expect(404, group(g), "GET", undefined, undefined, b);
      await expect(404, title(g), "GET", undefined, undefined, b);
      await expect(404, cancel(g), "PATCH", reason, undefined, b);
      await expect(404, opposite + "/" + g.id);
      await expect(400, url + "?companyId=" + b);
      await expect(404, url, "POST", { ...body, categoryId: await category(b) });
      await expect(404, url, "POST", { ...body, [party]: await contact(b) });
      await expect(409, url, "POST", { ...body, categoryId: await category(a, payable ? "RECEIVABLE" : "PAYABLE") });
      assert.equal((await expect(200, url, "GET", undefined, undefined, b)).pagination.total, 0);
    });
    await test("perfis e replay com autorização atual", async () => {
      const where = { userId_companyId: { userId, companyId: a } };
      try {
        for (const role of ["ADMIN", "MANAGER", "CASHIER", "EMPLOYEE"] as const) {
          await db.membership.update({ where, data: { role } });
          const read = role === "ADMIN" || role === "MANAGER" ? 200 : 403;
          await expect(read, url);
          await expect(read, group(g));
          await expect(role === "ADMIN" ? 201 : 403, url, "POST", body, key);
          if (role === "ADMIN") await expect(200, cancel(await create()), "PATCH", reason);
          else await expect(403, cancel(g), "PATCH", reason);
        }
      } finally { await db.membership.update({ where, data: { role: "OWNER" } }); }
    });
    await test("chave independente por empresa, operação e conteúdo normalizado", async () => {
      assert.equal((await create({ totalAmount: "1000", description: " Equipamento " }, key)).id, g.id);
      await expect(409, url, "POST", { ...body, installmentCount: 4 }, key);
      const other = await expect(201, url, "POST", { ...body, [party]: null, categoryId: await category(b) }, key, b);
      assert.notEqual(other.installmentGroup.id, g.id);
      const row = await create({}, shared);
      await expect(200, cancel(row), "PATCH", reason, shared);
    });
    await test("filtros antes da paginação, ordenação e totais", async () => {
      const filter = await category();
      const data = { categoryId: filter, description: "Busca 100%" };
      const one = await create(data);
      const two = await create({ ...data, firstDueDate: "2021-02-01" });
      await create({ ...data, firstDueDate: "9998-03-01" });
      const query = url + "?limit=1&categoryId=" + filter + "&" + party + "=" + partyId
        + "&search=busca%20100%25&status=OPEN&overdue=true&issueDateFrom=2020-01-01&issueDateTo=2020-01-01"
        + "&firstDueDateFrom=2021-01-31&firstDueDateTo=2021-02-01";
      const rows = await expect(200, query);
      assert.equal(rows.pagination.total, 2);
      assert.equal(rows.installmentGroups[0].id, one.id);
      assert.equal((await expect(200, query + "&page=2")).installmentGroups[0].id, two.id);
      await pay(title(two), "10");
      const partial = await expect(200, query.replace("OPEN", "PARTIALLY_SETTLED"));
      assert.equal(partial.installmentGroups[0].id, two.id);
      assert.equal(partial.pagination.total, 1);
      assert.equal((await expect(200, url + "?overdue=false&categoryId=" + filter)).pagination.total, 1);
      for (const q of ["origin=MANUAL", "dueDateFrom=2020-01-01", "page=0", "status=X", "overdue=1"]) {
        await expect(400, url + "?" + q);
      }
    });
    await test("cadastros inativos preservam leitura e impedem criação", async () => {
      const id = await contact();
      const cat = await category();
      const row = await create({ [party]: id, categoryId: cat });
      await disable(id);
      await db.financialCategory.update({ where: { id: cat }, data: { active: false } });
      assert.equal((await get(row)).category.active, false);
      assert.equal((await get(row))[payable ? "supplier" : "customer"].active, false);
      await expect(409, url, "POST", { ...body, [party]: id });
      await expect(409, url, "POST", { ...body, categoryId: cat });
    });
    await test("bloqueio de edição e cancelamento individual", async () => {
      await expect(409, title(g), "PUT", { description: "Mudança" });
      await expect(409, title(g) + "/cancel", "PATCH", reason);
    });
    await test("liquidação parcial fora de ordem, estorno, replay e histórico", async () => {
      const p = title(g, 2);
      const tx = await pay(p, "30");
      const partial = await create({}, key);
      assert.equal(partial.partiallySettledCount, 1);
      assert.equal(partial.overdueAmount, "970.00");
      assert.deepEqual(partial.installments[0], g.installments[0]);
      await expect(409, p + "/settlements", "POST", payment("303.35"));
      await expect(409, cancel(g), "PATCH", reason);
      await expect(201, reverse(p, tx.id), "POST", reason);
      assert.equal((await create({}, key)).status, "OPEN");
      await expect(409, cancel(g), "PATCH", reason);
      assert.equal((await get(g)).openCount, 3);
      assert.equal((await expect(200, p + "/transactions")).transactions.length, 2);
    });
    await test("liquidação total, resumo e reabertura", async () => {
      const row = await create();
      const tx = await pay(title(row), "333.33");
      await expect(409, cancel(row), "PATCH", reason);
      await pay(title(row, 1), "333.33");
      await pay(title(row, 2), "333.34");
      assert.equal((await get(row)).status, "SETTLED");
      await expect(201, reverse(title(row), tx.id), "POST", reason);
      const reopened = await get(row);
      assert.equal(reopened.status, "PARTIALLY_SETTLED");
      assert.equal(reopened.remainingAmount, "333.33");
      assert.equal(reopened.settledCount, 2);
      await pay(title(row), "333.33");
      assert.equal((await get(row)).status, "SETTLED");
    });
    await test("cancelamento integral, auditoria e reenvios", async () => {
      const k = randomUUID();
      const row = await create({}, k);
      const result = (await expect(200, cancel(row), "PATCH", reason, k)).installmentGroup;
      assert.equal(result.cancelledAmount, "1000.00");
      assert.equal(result.cancelledCount, 3);
      assert.equal(result.status, "CANCELLED");
      assert.equal(result.remainingAmount, "0.00");
      assert.equal(result.overdueAmount, "0.00");
      assert.ok(result.installments.every((e: any) => e.cancelledById === userId && e.cancelledAt
        && e.cancelReason === reason.reason && e.status === "CANCELLED"));
      assert.deepEqual((await expect(200, cancel(row), "PATCH", reason, k)).installmentGroup, result);
      assert.deepEqual(await create({}, k), result);
      await expect(409, cancel(row), "PATCH", reason);
      await expect(409, cancel(g), "PATCH", reason, k);
      await expect(409, title(row) + "/settlements", "POST", payment("1"));
    });
    await test("estrutura inconsistente não é corrigida silenciosamente", async () => {
      const row = await create();
      const where = { id: row.id };
      await db.financialInstallmentGroup.update({ where, data: { installmentCount: 4 } });
      try {
        await expect(409, group(row));
        await expect(409, cancel(row), "PATCH", reason);
      } finally { await db.financialInstallmentGroup.update({ where, data: { installmentCount: 3 } }); }
    });
    for (const different of [true, false]) await test("criações concorrentes, dados diferentes " + different, async () => {
      const k = randomUUID();
      const before = await db.financialInstallmentGroup.count({ where: { companyId: a } });
      const results = await Promise.all([send(url, "POST", body, k),
        send(url, "POST", { ...body, installmentCount: different ? 4 : 3 }, k)]);
      assert.deepEqual(results.map(r => r.status).sort(), different ? [201, 409] : [201, 201]);
      assert.equal(await db.financialInstallmentGroup.count({ where: { companyId: a } }), before + 1);
    });
    for (const race of ["cancelamento", "liquidação", "estorno"]) await test("cancelamento versus " + race, async () => {
      const row = await create();
      const p = title(row, 1);
      const tx = race === "estorno" ? await pay(p, "20") : null;
      const [left, right] = await Promise.all([send(cancel(row), "PATCH", reason),
        tx ? send(reverse(p, tx.id), "POST", reason) : race === "liquidação"
          ? send(p + "/settlements", "POST", payment("20")) : send(cancel(row), "PATCH", reason)]);
      const current = await get(row);
      if (tx) {
        assert.deepEqual([left.status, right.status], [409, 201]);
        assert.equal(current.openCount, 3);
      } else if (race === "liquidação" && right.status === 201) {
        assert.equal(left.status, 409);
        assert.equal(current.settledAmount, "20.00");
        assert.equal(current.cancelledCount, 0);
      } else {
        assert.deepEqual([left.status, right.status].sort(), [200, 409]);
        assert.equal(current.cancelledCount, 3);
      }
    });
    for (const link of ["categoryId", party]) await test("criação versus desativação de " + link, async () => {
      const id = link === party ? await contact() : await category();
      const data = { ...body, [link]: id };
      const [result] = await Promise.all([send(url, "POST", data), link === party ? disable(id)
        : db.financialCategory.update({ where: { id }, data: { active: false } })]);
      assert.ok([201, 409].includes(result.status));
      if (result.status === 201) assert.equal((await get(result.data.installmentGroup)).openCount, 3);
      await expect(409, url, "POST", data);
    });
    await test("liquidações simultâneas de parcelas distintas", async () => {
      const row = await create();
      await Promise.all([pay(title(row), "10"), pay(title(row, 1), "20")]);
      assert.equal((await get(row)).settledAmount, "30.00");
    });
    for (const stage of ["reserva", "grupo", "intermediária", "última", "commit", "cancelar segunda", "cancelar todas"]) {
      await test("rollback — " + stage, async () => {
        const cancelling = stage.startsWith("cancelar");
        const row = cancelling ? await create() : null;
        const k = randomUUID();
        const attempt = (code: number) => row ? expect(code, cancel(row), "PATCH", reason, k)
          : expect(code, url, "POST", body, k);
        const table = stage === "reserva" ? '"FinancialRequest"' : stage === "grupo"
          ? '"FinancialInstallmentGroup"' : '"FinancialEntry"';
        const where = { companyId: a };
        const snapshot = async () => Promise.all([
          db.financialInstallmentGroup.count({ where }), db.financialEntry.count({ where }),
          db.financialRequest.count({ where: { ...where, requestId: k } }),
          row ? get(row) : null,
        ]);
        const before = await snapshot();
        assert.match(a, /^[a-z0-9-]+$/i);
        const deferred = stage === "commit" || stage === "cancelar todas";
        const trigger = deferred ? "CONSTRAINT TRIGGER" : "TRIGGER";
        const event = cancelling ? "UPDATE" : "INSERT";
        const timing = deferred ? " DEFERRABLE INITIALLY DEFERRED" : "";
        const number = stage === "intermediária" || stage === "cancelar segunda" ? 2 : stage === "última" ? 3 : 0;
        const condition = "NEW.\"companyId\" = '" + a + "'" + (number ? ' AND NEW."installmentNumber" = ' + number : "");
        await db.$executeRaw`CREATE FUNCTION gf_fail_group() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN RAISE EXCEPTION 'falha de teste'; END $$`;
        try {
          await db.$executeRawUnsafe("CREATE " + trigger + " gf_fail_group AFTER " + event + " ON " + table + timing
            + " FOR EACH ROW WHEN (" + condition + ") EXECUTE FUNCTION gf_fail_group()");
          await attempt(500);
          assert.deepEqual(await snapshot(), before);
        } finally {
          await db.$executeRawUnsafe("DROP TRIGGER IF EXISTS gf_fail_group ON " + table);
          await db.$executeRaw`DROP FUNCTION gf_fail_group()`;
        }
        await attempt(cancelling ? 200 : 201);
      });
    }
  }
}
