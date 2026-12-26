import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { TestContext } from "node:test";
import db from "../src/config/database";
import { Prisma } from "../src/generated/prisma/client";

type Call = (path: string, method?: string, body?: unknown, key?: string, tenant?: string, auth?: string)
  => Promise<{ status: number; data: any }>;

// financialHttp verifica o cluster, o histórico aplicado e a sessão antes de chamar estes casos.
export async function testSettlements(t: TestContext, call: Call, userId: string) {
  const company = async () => (await db.company.create({ data: {
    name: "Loja de teste", memberships: { create: { userId, role: "OWNER" } },
  } })).id;
  const a = await company();
  const b = await company();
  const account = async (companyId = a) => (await db.financialAccount.create({ data: {
    companyId, name: randomUUID(), type: "EXTERNAL_CASH",
  } })).id;
  const foreignAccount = await account(b);
  const shared = randomUUID();
  const product = await db.product.create({ data: { companyId: a, name: "Produto", stock: "3", salePrice: "5" } });
  await db.stockMovement.create({ data: { companyId: a, userId, productId: product.id, type: "ENTRY", quantity: "3" } });
  const supplier = await db.supplier.create({ data: { companyId: a, name: "Fornecedor" } });
  const customer = await db.customer.create({ data: { companyId: a, name: "Cliente" } });
  await db.purchase.create({ data: { companyId: a, userId, supplierId: supplier.id, subtotal: "9", total: "9" } });
  const sale = await db.sale.create({ data: { companyId: a, userId, subtotal: "5", total: "5" } });
  await db.payment.create({ data: { saleId: sale.id, amount: "5", method: "PIX" } });
  const register = await db.cashRegister.create({ data: { companyId: a, name: "Caixa" } });
  const session = await db.cashSession.create({ data: { cashRegisterId: register.id, userId, openingAmount: "20" } });
  await db.cashMovement.create({ data: { companyId: a, userId, cashSessionId: session.id, amount: "10", type: "SUPPLY" } });


  for (const field of ["payable", "receivable"] as const) {
    const type = field === "payable" ? "PAYABLE" : "RECEIVABLE";
    const path = field + "s";
    const opposite = field === "payable" ? "receivables" : "payables";
    const test = (name: string, run: () => Promise<void>) => t.test(type + " — " + name, run);
    const send = (url: string, method = "GET", body?: unknown, key?: string, tenant = a, auth?: string) =>
      call(url, method, body, key, tenant, auth);
    async function expect(status: number, ...args: Parameters<typeof send>) {
      const result = await send(...args);
      assert.equal(result.status, status, args[0] + " HTTP " + result.status);
      return result.data;
    }
    const create = async (companyId = a, links = {}) => {
      const category = await db.financialCategory.create({ data: { name: randomUUID(), companyId, type } });
      const result = await expect(201, path, "POST", { ...links, categoryId: category.id, description: "Teste",
        issueDate: "2020-01-01", dueDate: "2020-02-01", originalAmount: "100" }, undefined, companyId);
      assert.equal(result[field].status, "OPEN");
      return path + "/" + result[field].id;
    };
    const financialAccountId = await account();
    const body = { financialAccountId, amount: "10", paymentMethod: "PIX", notes: " Teste " };
    const title = await create(a, field === "payable" ? { supplierId: supplier.id } : { customerId: customer.id });
    const id = title.split("/")[1];
    const post = title + "/settlements";
    const history = title + "/transactions";
    const other = await create();
    const where = { userId_companyId: { companyId: a, userId } };
    const key = randomUUID();
    const cancel = { reason: "Teste" };

    await test("histórico vazio e parâmetros de consulta", async () => {
      assert.deepEqual(await expect(200, history), { transactions: [],
        pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } });
      for (const query of ["page=0", "limit=101", "page=1&page=2", "type=SETTLEMENT"]) {
        await expect(400, history + "?" + query);
      }
      await expect(400, post + "?type=PAYABLE", "POST", body);
    });
    await test("precisão, limites e formato monetário", async () => {
      for (const amount of [0.01, "0.00", "-1", "10.000", "10,5", "Infinity", "NaN", "10000000000", "1e1"]) {
        await expect(400, post, "POST", { ...body, amount });
      }
      await expect(409, post, "POST", { ...body, amount: "9999999999.99" }, key);
    });
    await test("campos obrigatórios, protegidos, observações e chave", async () => {
      for (const name of ["id", "companyId", "financialEntryId", "type", "origin", "status", "settledAmount",
        "remainingAmount", "userId", "createdById", "transactionDate", "createdAt", "reversalOfId",
        "reversalOfType", "reason", "extra"]) await expect(400, post, "POST", { ...body, [name]: null });
      for (const invalid of [{ amount: undefined }, { financialAccountId: undefined }, { paymentMethod: undefined },
        { financialAccountId: "!" }, { paymentMethod: "INVALID" }, { notes: "😀".repeat(1001) }, { notes: " " }]) {
        await expect(400, post, "POST", { ...body, ...invalid });
      }
      for (const k of ["", "!", "a".repeat(129)]) await expect(400, post, "POST", body, k);
    });
    await test("autenticação, contexto, empresa e vínculo ativos", async () => {
      for (const url of [post, history]) {
        const method = url === post ? "POST" : "GET";
        const input = url === post ? body : undefined;
        await expect(401, url, method, input, key, a, "");
        await expect(400, url, method, input, key, "");
        await db.membership.update({ where, data: { active: false } });
        try { await expect(404, url, method, input, key); }
        finally { await db.membership.update({ where, data: { active: true } }); }
        await db.company.update({ where: { id: a }, data: { active: false } });
        try { await expect(404, url, method, input, key); }
        finally { await db.company.update({ where: { id: a }, data: { active: true } }); }
      }
    });
    await test("escopo por direção, empresa, conta e título", async () => {
      for (const target of [title.replace(path, opposite), path + "/" + randomUUID()]) {
        await expect(404, target + "/settlements", "POST", body, key);
        await expect(404, target + "/transactions");
      }
      await expect(404, post, "POST", { ...body, financialAccountId: foreignAccount }, key, b);
      await expect(404, history, "GET", undefined, undefined, b);
      for (const value of [foreignAccount, randomUUID()]) {
        await expect(404, post, "POST", { ...body, financialAccountId: value }, key);
      }
      assert.equal(await db.financialRequest.count({ where: { requestId: key } }), 0);
    });
    await test("centavo e baixa parcial com categoria e contraparte inativas", async () => {
      const categoryId = (await expect(200, title))[field].categoryId;
      await expect(200, "categories/" + categoryId + "/deactivate", "PATCH");
      if (field === "payable") await db.supplier.update({ where: { id: supplier.id }, data: { active: false } });
      else await db.customer.update({ where: { id: customer.id }, data: { active: false } });
      const start = Date.now();
      const result = await expect(201, post, "POST", body, key);
      const tx = result.transaction;
      assert.ok(Date.parse(tx.transactionDate) >= start && Date.parse(tx.transactionDate) <= Date.now());
      assert.deepEqual(tx.user, { id: userId, name: "Gestor" });
      assert.equal(tx.account.id, financialAccountId);
      for (const [k, v] of Object.entries({ financialAccountId, amount: "10.00", paymentMethod: "PIX", userId,
        companyId: a, financialEntryId: id, type: "SETTLEMENT", notes: "Teste", reason: null,
        reversalOfId: null, reversalOfType: null })) assert.equal(tx[k], v);
      const request = await db.financialRequest.findFirstOrThrow({ where: { companyId: a, requestId: key } });
      assert.equal(request.resourceId, tx.id);
      assert.equal(request.operation, field + ".settlement.create");
      assert.equal(result[field].category.active, false);
      assert.equal(result[field][field === "payable" ? "supplier" : "customer"].active, false);
      assert.equal(result[field].remainingAmount, "90.00");
      assert.deepEqual((await expect(200, history)).transactions, [tx]);
      const partial = (await expect(201, post, "POST", { ...body, amount: "0.01", notes: null }))[field];
      assert.equal(partial.status, "PARTIALLY_SETTLED");
      assert.equal(partial.overdue, true);
      assert.equal(partial.settledAmount, "10.01");
      assert.equal(partial.remainingAmount, "89.99");
      await expect(409, title, "PUT", { originalAmount: "200" });
      await expect(409, title + "/cancel", "PATCH", cancel);
      await expect(409, post, "POST", { ...body, amount: "90" });
    });
    await test("perfis e autorização no replay", async () => {
      try {
        for (const role of ["MANAGER", "CASHIER", "EMPLOYEE", "ADMIN"] as const) {
          await db.membership.update({ where, data: { role } });
          await expect(role === "MANAGER" || role === "ADMIN" ? 200 : 403, history);
          await expect(role === "ADMIN" ? 201 : 403, post, "POST", body, key);
          await expect(role === "ADMIN" ? 201 : 403, other + "/settlements", "POST", body);
        }
      } finally { await db.membership.update({ where, data: { role: "OWNER" } }); }
    });
    await test("replay normalizado e conflitos por campo", async () => {
      const result = await expect(201, post, "POST", { ...body, amount: "10.00", notes: "Teste" }, key);
      assert.equal(result[field].settledAmount, "10.01");
      assert.equal(result.transaction.amount, "10.00");
      for (const diff of [{ amount: "11" }, { financialAccountId: await account() }, { paymentMethod: "CASH" }, { notes: null }]) {
        await expect(409, post, "POST", { ...body, ...diff }, key);
      }
      await expect(409, other + "/settlements", "POST", body, key);
    });
    await test("liquidação total, filtros e bloqueios", async () => {
      const result = (await expect(201, post, "POST", { ...body, amount: "89.99", paymentMethod: "CASH" }))[field];
      assert.equal(result.status, "SETTLED");
      assert.equal(result.overdue, false);
      assert.equal(result.originalAmount, "100.00");
      assert.equal(result.settledAmount, "100.00");
      assert.equal(result.remainingAmount, "0.00");
      assert.deepEqual((await expect(200, title))[field], result);
      assert.ok((await expect(200, path + "?status=SETTLED"))[path].some((r: { id: string }) => r.id === id));
      await expect(409, post, "POST", body);
      await expect(409, title, "PUT", { description: "Teste" });
      await expect(409, title + "/cancel", "PATCH", cancel);
      await expect(409, "accounts/" + financialAccountId, "PUT", { type: "BANK" });
    });
    await test("paginação, ordem e replay após desativação e quitação", async () => {
      await expect(200, "accounts/" + financialAccountId + "/deactivate", "PATCH");
      await expect(409, other + "/settlements", "POST", body);
      const replay = await expect(201, post, "POST", body, key);
      assert.equal(replay[field].status, "SETTLED");
      const rows = (await expect(200, history)).transactions;
      assert.equal(rows.length, 3);
      assert.deepEqual(rows[2], replay.transaction);
      assert.equal(rows[2].account.active, false);
      for (let i = 0; i < rows.length; i++) {
        const page = await expect(200, history + "?limit=1&page=" + (i + 1));
        assert.deepEqual(page.transactions, [rows[i]]);
        assert.deepEqual(page.pagination, { total: 3, page: i + 1, limit: 1, totalPages: 3 });
        if (i) assert.ok(rows[i - 1].transactionDate + rows[i - 1].id > rows[i].transactionDate + rows[i].id);
      }
    });
    body.financialAccountId = await account();
    await test("chaves independentes por empresa e operação e baixa integral", async () => {
      for (const tenant of [a, b]) {
        const target = await create(tenant);
        const result = await expect(201, target + "/settlements", "POST", { ...body, amount: "100",
          financialAccountId: tenant === a ? body.financialAccountId : foreignAccount }, shared, tenant);
        assert.equal(result[field].status, "SETTLED");
        assert.equal(result.transaction.companyId, tenant);
      }
    });
    await test("cancelado mantém histórico acessível", async () => {
      const target = await create();
      await expect(200, target + "/cancel", "PATCH", cancel);
      await expect(409, target + "/settlements", "POST", body);
      assert.deepEqual((await expect(200, target + "/transactions")).transactions, []);
    });
    await test("histórico divergente bloqueia e estorno integral preexistente zera o líquido", async () => {
      const target = await create();
      const data = { companyId: a, userId, financialEntryId: target.split("/")[1], amount: "3",
        financialAccountId: body.financialAccountId, transactionDate: new Date("2020-02-01T00:00:00Z"), paymentMethod: "PIX" as const };
      const original = await db.financialTransaction.create({ data: { ...data, type: "SETTLEMENT" } });
      const requestId = randomUUID();
      await expect(409, target + "/settlements", "POST", body, requestId);
      assert.equal((await expect(200, target))[field].settledAmount, "0.00");
      assert.equal((await expect(200, target + "/transactions")).pagination.total, 1);
      await db.financialTransaction.create({ data: { ...data, type: "REVERSAL", reversalOfType: "SETTLEMENT",
        reversalOfId: original.id, reason: "Fixture" } });
      await expect(201, target + "/settlements", "POST", body, requestId);
      const rows = (await expect(200, target + "/transactions")).transactions;
      assert.equal(rows.length, 3);
      assert.ok(rows[1].id > rows[2].id);
    });
    for (const scenario of ["saldo suficiente", "excesso", "reenvio", "edição", "cancelamento", "desativação"]) {
      await test("concorrência com " + scenario, async () => {
        const target = await create();
        const data = { ...body, amount: scenario === "excesso" ? "70" : "50", financialAccountId: await account() };
        const url = target + "/settlements";
        const requestId = randomUUID();
        const first = send(url, "POST", data, requestId);
        const second = scenario === "edição" ? send(target, "PUT", { originalAmount: "40" })
          : scenario === "cancelamento" ? send(target + "/cancel", "PATCH", cancel)
          : scenario === "desativação" ? send("accounts/" + data.financialAccountId + "/deactivate", "PATCH")
          : send(url, "POST", data, scenario === "reenvio" ? requestId : undefined);
        const [x, y] = await Promise.all([first, second]);
        const entry = (await expect(200, target))[field];
        const rows = (await expect(200, target + "/transactions")).transactions;
        if (scenario === "saldo suficiente" || scenario === "reenvio") {
          assert.deepEqual([x.status, y.status], [201, 201]);
          assert.equal(x.data.transaction.id === y.data.transaction.id, scenario === "reenvio");
        } else if (scenario === "excesso") {
          assert.deepEqual([x.status, y.status].sort(), [201, 409]);
        } else if (scenario === "desativação") {
          assert.equal(y.status, 200);
          assert.ok([201, 409].includes(x.status));
          await expect(409, url, "POST", data);
        } else {
          assert.deepEqual([x.status, y.status], x.status === 201 ? [201, 409] : [409, 200]);
          if (scenario === "edição") assert.equal(entry.originalAmount, x.status === 201 ? "100.00" : "40.00");
        }
        const count = scenario === "saldo suficiente" ? 2 : scenario === "excesso" || x.status === 201 ? 1 : 0;
        assert.equal(rows.length, count);
        const settled = new Prisma.Decimal(data.amount).mul(count);
        assert.equal(entry.settledAmount, settled.toFixed(2));
        const cancelled = scenario === "cancelamento" && !count;
        assert.equal(entry.status, cancelled ? "CANCELLED" : count === 2 ? "SETTLED" : count ? "PARTIALLY_SETTLED" : "OPEN");
        assert.equal(entry.remainingAmount, cancelled ? "0.00" : new Prisma.Decimal(entry.originalAmount).minus(settled).toFixed(2));
      });
    }
    for (const stage of ["reserva", "lançamento", "atualização"]) {
      await test("rollback após " + stage + " e reutilização da chave", async () => {
        const target = await create();
        const before = (await expect(200, target))[field];
        const requestId = randomUUID();
        // Gatilhos limitados à fixture. A falha diferida ocorre na confirmação da transação.
        const table = stage === "reserva" ? '"FinancialRequest"' : stage === "lançamento" ? '"FinancialTransaction"' : '"FinancialEntry"';
        assert.match(before.id, /^[a-f0-9-]{36}$/);
        const condition = stage === "reserva" ? 'NEW."requestId" = ' + "'" + requestId + "'"
          : stage === "lançamento" ? 'NEW."financialEntryId" = ' + "'" + before.id + "'" : "NEW.id = '" + before.id + "'";
        await db.$executeRaw`CREATE FUNCTION gf_fail_settlement() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN RAISE EXCEPTION 'falha de teste'; END $$`;
        try {
          const event = stage === "atualização" ? 'CONSTRAINT TRIGGER gf_fail AFTER UPDATE ON ' + table + ' DEFERRABLE INITIALLY DEFERRED'
            : 'TRIGGER gf_fail AFTER INSERT ON ' + table;
          await db.$executeRawUnsafe("CREATE " + event + " FOR EACH ROW WHEN (" + condition + ") EXECUTE FUNCTION gf_fail_settlement()");
          const error = await expect(500, target + "/settlements", "POST", body, requestId);
          assert.deepEqual(error, { error: "Erro interno do servidor." });
        } finally {
          await db.$executeRawUnsafe("DROP TRIGGER IF EXISTS gf_fail ON " + table);
          await db.$executeRaw`DROP FUNCTION gf_fail_settlement()`;
        }
        assert.deepEqual((await expect(200, target))[field], before);
        assert.equal((await expect(200, target + "/transactions")).pagination.total, 0);
        assert.equal(await db.financialRequest.count({ where: { companyId: a, requestId } }), 0);
        await expect(201, target + "/settlements", "POST", body, requestId);
        assert.equal((await expect(200, target + "/transactions")).pagination.total, 1);
      });
    }
    await test("preserva cadastros, outros títulos e operações comerciais", async () => {
      const target = await create();
      const scope = { companyId: a };
      const options = { where: scope, orderBy: { id: "asc" as const } };
      const snapshot = () => Promise.all([
        db.product.findMany(options), db.stockMovement.findMany(options), db.purchase.findMany(options),
        db.sale.findMany(options), db.payment.findMany({ where: { sale: scope } }),
        db.cashSession.findMany({ where: { cashRegister: scope } }), db.cashMovement.findMany(options),
        db.financialAccount.findMany(options), db.financialCategory.findMany(options),
        db.financialEntry.findMany({ ...options, where: { ...scope, id: { not: target.split("/")[1] } } }),
      ]);
      const before = await snapshot();
      for (const paymentMethod of ["CREDIT_CARD", "TRANSFER", "DEBIT_CARD", "OTHER", "CASH"]) {
        const result = await expect(201, target + "/settlements", "POST", { ...body, paymentMethod });
        assert.equal(result.transaction.paymentMethod, paymentMethod);
      }
      assert.deepEqual(await snapshot(), before);
    });
  }
}
