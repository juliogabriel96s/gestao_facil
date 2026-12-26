import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { TestContext } from "node:test";
import db from "../src/config/database";
import { Prisma } from "../src/generated/prisma/client";

type Call = (path: string, method?: string, body?: unknown, key?: string, tenant?: string, auth?: string)
  => Promise<{ status: number; data: any }>;

// financialHttp verifica o cluster, o histórico aplicado e a sessão antes de chamar estes casos.
export async function testReversals(t: TestContext, call: Call, userId: string) {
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
    const test = (name: string, run: () => Promise<void>) => t.test("Estorno " + type + " — " + name, run);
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
    const reason = { reason: "Correção de lançamento" };
    const url = (target: string, txId: string) => target + "/transactions/" + txId + "/reverse";
    const pay = async (target: string, amount: string, accountId = financialAccountId, tenant = a, key?: string) =>
      (await expect(201, target + "/settlements", "POST",
        { financialAccountId: accountId, amount, paymentMethod: "PIX" }, key, tenant)).transaction;
    const reverse = (target: string, txId: string, key?: string) =>
      expect(201, url(target, txId), "POST", reason, key);
    const get = async (target: string) => (await expect(200, target))[field];
    const history = async (target: string) => (await expect(200, target + "/transactions")).transactions;
    async function check(target: string, amount: string, count: number) {
      const row = await get(target);
      const rows = await history(target);
      assert.equal(rows.length, count);
      let net = new Prisma.Decimal(0);
      for (const tx of rows) {
        assert.ok(new Prisma.Decimal(tx.amount).gt(0));
        net = tx.type === "SETTLEMENT" ? net.plus(tx.amount) : net.minus(tx.amount);
      }
      assert.equal(net.toFixed(2), amount);
      assert.equal(row.originalAmount, "100.00");
      assert.equal(row.settledAmount, amount);
      assert.equal(row.remainingAmount, new Prisma.Decimal(100).minus(net).toFixed(2));
      assert.equal(row.status, net.isZero() ? "OPEN" : net.eq(100) ? "SETTLED" : "PARTIALLY_SETTLED");
      assert.equal(row.overdue, net.lt(100));
      assert.equal(row.issueDate, "2020-01-01");
      assert.equal(row.dueDate, "2020-02-01");
      return row;
    }
    const title = await create();
    const first = await pay(title, "40");
    const last = await pay(title, "60");
    const endpoint = url(title, last.id);
    const key = randomUUID();
    const other = await create();
    const small = await pay(other, "0.01");
    const foreign = await create(b);
    const outside = await pay(foreign, "12", foreignAccount, b);
    const where = { userId_companyId: { companyId: a, userId } };

    await test("motivo obrigatório, limite, campos protegidos e parâmetros", async () => {
      for (const input of [undefined, {}, [], { reason: null }, { reason: 7 }, { reason: "" },
        { reason: "  " }, { reason: "😀".repeat(250) + "a" }, { reason: "\0" }]) {
        await expect(400, endpoint, "POST", input, key);
      }
      for (const name of ["id", "amount", "type", "companyId", "financialEntryId", "financialAccountId",
        "paymentMethod", "transactionDate", "userId", "reversalOfId", "reversalOfType", "status",
        "settledAmount", "remainingAmount", "extra"]) {
        await expect(400, endpoint, "POST", { ...reason, [name]: "1" }, key);
      }
      for (const invalid of ["", "!", "a".repeat(129)]) await expect(400, endpoint, "POST", reason, invalid);
      await expect(400, endpoint + "?companyId=" + b, "POST", reason, key);
      await expect(400, url(title, "!"), "POST", reason, key);
      await expect(400, url(path + "/!", last.id), "POST", reason, key);
    });
    await test("autenticação e contexto empresarial", async () => {
      for (const auth of ["", randomUUID()]) await expect(401, endpoint, "POST", reason, key, a, auth);
      await expect(400, endpoint, "POST", reason, key, "");
      await expect(404, endpoint, "POST", reason, key, randomUUID());
      await db.membership.update({ where, data: { active: false } });
      try { await expect(404, endpoint, "POST", reason, key); }
      finally { await db.membership.update({ where, data: { active: true } }); }
      await db.company.update({ where: { id: a }, data: { active: false } });
      try { await expect(404, endpoint, "POST", reason, key); }
      finally { await db.company.update({ where: { id: a }, data: { active: true } }); }
    });
    await test("escopo por transação, título, direção e empresa", async () => {
      for (const invalid of [url(title, randomUUID()), url(path + "/" + randomUUID(), last.id),
        url(title, small.id), url(title, outside.id), url(foreign, outside.id), endpoint.replace(path, opposite)]) {
        await expect(404, invalid, "POST", reason, key);
      }
      await expect(404, endpoint, "POST", reason, key, b);
      assert.equal(await db.financialRequest.count({ where: { requestId: key } }), 0);
      await check(title, "100.00", 2);
    });
    await test("estorno integral de uma das duas baixas e retorno ao atraso", async () => {
      const start = Date.now();
      const result = await expect(201, endpoint, "POST", { reason: "  " + reason.reason + " " }, key);
      const tx = result.transaction;
      assert.equal(result.message, "Operação realizada com sucesso.");
      assert.ok(Date.parse(tx.transactionDate) >= start && Date.parse(tx.transactionDate) <= Date.now());
      for (const [k, v] of Object.entries({ companyId: a, financialEntryId: last.financialEntryId,
        financialAccountId, paymentMethod: "PIX", userId, amount: "60.00", type: "REVERSAL",
        reversalOfId: last.id, reversalOfType: "SETTLEMENT", reason: reason.reason })) assert.equal(tx[k], v);
      assert.equal(tx.user.id, userId);
      assert.equal(tx.account.id, financialAccountId);
      assert.notEqual(tx.id, last.id);
      assert.deepEqual(result[field], await check(title, "40.00", 3));
      const request = await db.financialRequest.findFirstOrThrow({ where: { requestId: key, companyId: a } });
      assert.equal(request.resourceId, tx.id);
      assert.equal(request.operation, field + ".reversal.create");
      assert.deepEqual((await reverse(title, last.id, key)), result);
    });
    await test("histórico paginado preserva originais e ordena data e ID", async () => {
      const rows = await history(title);
      assert.equal(rows[0].type, "REVERSAL");
      assert.deepEqual(rows[1], last);
      assert.deepEqual(rows[2], first);
      for (let i = 0; i < rows.length; i++) {
        const page = await expect(200, title + "/transactions?page=" + (i + 1) + "&limit=1");
        assert.deepEqual(page.pagination, { total: 3, totalPages: 3, page: i + 1, limit: 1 });
        assert.deepEqual(page.transactions, [rows[i]]);
        if (i) assert.ok(rows[i - 1].transactionDate + rows[i - 1].id > rows[i].transactionDate + rows[i].id);
      }
    });
    await test("conflitos de chave, duplicidade e estorno de estorno", async () => {
      const original = await get(title);
      await expect(409, endpoint, "POST", { reason: "Outro" }, key);
      await expect(409, url(title, first.id), "POST", reason, key);
      await expect(409, url(other, last.id), "POST", reason, key);
      await expect(409, endpoint, "POST", reason);
      await expect(409, url(title, (await history(title))[0].id), "POST", reason);
      assert.deepEqual(await check(title, "40.00", 3), original);
    });
    await test("perfis nas escritas, consultas e reenvios", async () => {
      try {
        for (const role of ["CASHIER", "EMPLOYEE", "MANAGER", "ADMIN"] as const) {
          await db.membership.update({ where, data: { role } });
          await expect(role === "ADMIN" || role === "MANAGER" ? 200 : 403, title + "/transactions");
          await expect(role === "ADMIN" ? 201 : 403, endpoint, "POST", reason, key);
          await expect(role === "ADMIN" ? 201 : 403, url(other, small.id), "POST", { reason: "😀".repeat(250) });
        }
      } finally { await db.membership.update({ where, data: { role: "OWNER" } }); }
      await check(other, "0.00", 2);
    });
    await test("reabertura preserva histórico e bloqueios de edição e cancelamento", async () => {
      await reverse(title, first.id);
      const opened = await check(title, "0.00", 4);
      await expect(409, title, "PUT", { originalAmount: "150" });
      await expect(409, title + "/cancel", "PATCH", reason);
      await expect(409, endpoint, "POST", reason);
      assert.deepEqual(await get(title), opened);
    });
    await test("nova baixa independente e replay com saldo atual", async () => {
      const before = await reverse(title, last.id, key);
      const next = await pay(title, "60");
      assert.notEqual(next.id, last.id);
      const replay = await reverse(title, last.id, key);
      assert.deepEqual(replay.transaction, before.transaction);
      assert.deepEqual(replay[field], await check(title, "60.00", 5));
    });
    await test("mesma chave por empresa, direção e operação", async () => {
      const target = await create();
      const paid = await pay(target, "100", financialAccountId, a, shared);
      const local = await reverse(target, paid.id, shared);
      const remote = await expect(201, url(foreign, outside.id), "POST", reason, shared, b);
      assert.equal(local.transaction.companyId, a);
      assert.equal(remote.transaction.companyId, b);
      assert.notEqual(local.transaction.id, remote.transaction.id);
      await check(target, "0.00", 2);
    });
    await test("conta, categoria e contraparte inativas preservam vínculos", async () => {
      const target = await create(a, field === "payable" ? { supplierId: supplier.id } : { customerId: customer.id });
      const acc = await account();
      const paid = await pay(target, "39.99", acc);
      const categoryId = (await get(target)).categoryId;
      await expect(200, "accounts/" + acc + "/deactivate", "PATCH");
      await expect(200, "categories/" + categoryId + "/deactivate", "PATCH");
      if (field === "payable") await db.supplier.update({ where: { id: supplier.id }, data: { active: false } });
      else await db.customer.update({ where: { id: customer.id }, data: { active: false } });
      const requestId = randomUUID();
      const result = await reverse(target, paid.id, requestId);
      assert.equal(result.transaction.account.active, false);
      assert.equal(result.transaction.amount, "39.99");
      assert.equal(result[field].category.active, false);
      assert.equal(result[field][field === "payable" ? "supplier" : "customer"].active, false);
      assert.deepEqual(await reverse(target, paid.id, requestId), result);
      await expect(409, target + "/settlements", "POST", { financialAccountId: acc, amount: "1", paymentMethod: "PIX" });
      await check(target, "0.00", 2);
    });
    await test("cancelamento e divergência financeira não permitem saldo negativo", async () => {
      for (const cancelled of [true, false]) {
        const target = await create();
        if (cancelled) await expect(200, target + "/cancel", "PATCH", reason);
        else await pay(target, "1");
        const before = await get(target);
        const extra = await db.financialTransaction.create({ data: { companyId: a, userId,
          financialEntryId: before.id, type: "SETTLEMENT", amount: "2", financialAccountId,
          paymentMethod: "PIX", transactionDate: new Date() } });
        const rows = await history(target);
        await expect(409, url(target, extra.id), "POST", reason);
        assert.deepEqual(await get(target), before);
        assert.deepEqual(await history(target), rows);
      }
    });
    await test("gatilho impede alteração e exclusão de baixa e estorno", async () => {
      for (const tx of await history(other)) {
        const scope = { id: tx.id, companyId: a };
        const checkError = /23514|check constraint|restrição de verificação/i;
        await assert.rejects(db.financialTransaction.update({ where: scope, data: { notes: "Teste" } }), checkError);
        await assert.rejects(db.financialTransaction.delete({ where: scope }), checkError);
      }
      await check(other, "0.00", 2);
    });
    for (const race of ["chaves diferentes", "mesma chave", "duas baixas", "liquidação", "edição", "cancelamento", "desativação"]) {
      await test("concorrência — " + race, async () => {
        const target = await create();
        const acc = await account();
        const paid = await pay(target, "40", acc);
        const second = race === "duas baixas" ? await pay(target, "60", acc) : paid;
        const requestId = randomUUID();
        const one = send(url(target, paid.id), "POST", reason, requestId);
        const two = race === "liquidação" ? send(target + "/settlements", "POST",
          { amount: "25.01", financialAccountId: acc, paymentMethod: "CASH" })
          : race === "edição" ? send(target, "PUT", { originalAmount: "200" })
          : race === "cancelamento" ? send(target + "/cancel", "PATCH", reason)
          : race === "desativação" ? send("accounts/" + acc + "/deactivate", "PATCH")
          : send(url(target, second.id), "POST", reason, race === "mesma chave" ? requestId : undefined);
        const [left, right] = await Promise.all([one, two]);
        if (race === "chaves diferentes") {
          assert.deepEqual([left.status, right.status].sort(), [201, 409]);
        } else {
          assert.equal(left.status, 201);
          assert.equal(right.status, race === "edição" || race === "cancelamento" ? 409 : race === "desativação" ? 200 : 201);
          if (race === "mesma chave") assert.equal(left.data.transaction.id, right.data.transaction.id);
          if (race === "desativação") assert.equal((await expect(200, "accounts/" + acc)).account.active, false);
        }
        const rows = await history(target);
        const ids = rows.filter((tx: { type: string }) => tx.type === "REVERSAL")
          .map((tx: { reversalOfId: string }) => tx.reversalOfId);
        assert.deepEqual(ids.sort(), race === "duas baixas" ? [paid.id, second.id].sort() : [paid.id]);
        await check(target, race === "liquidação" ? "25.01" : "0.00", race === "duas baixas" ? 4 : race === "liquidação" ? 3 : 2);
      });
    }
    for (const stage of ["reserva", "lançamento", "atualização", "confirmação"]) {
      await test("rollback após " + stage + " e reutilização da chave", async () => {
        const target = await create();
        const paid = await pay(target, "100");
        const before = await get(target);
        const requestId = randomUUID();
        // Gatilhos limitados à fixture. A falha diferida ocorre na confirmação da transação.
        const table = stage === "reserva" ? '"FinancialRequest"' : stage === "lançamento" ? '"FinancialTransaction"' : '"FinancialEntry"';
        assert.match(before.id, /^[a-f0-9-]{36}$/);
        const condition = stage === "reserva" ? 'NEW."requestId" = ' + "'" + requestId + "'"
          : stage === "lançamento" ? 'NEW."financialEntryId" = ' + "'" + before.id + "'" : "NEW.id = '" + before.id + "'";
        await db.$executeRaw`CREATE FUNCTION gf_fail_reversal() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN RAISE EXCEPTION 'falha de teste'; END $$`;
        try {
          const event = stage === "confirmação" ? 'CONSTRAINT TRIGGER gf_fail AFTER UPDATE ON ' + table + ' DEFERRABLE INITIALLY DEFERRED'
            : stage === "atualização" ? 'TRIGGER gf_fail AFTER UPDATE ON ' + table
            : 'TRIGGER gf_fail AFTER INSERT ON ' + table;
          await db.$executeRawUnsafe("CREATE " + event + " FOR EACH ROW WHEN (" + condition + ") EXECUTE FUNCTION gf_fail_reversal()");
          const error = await expect(500, url(target, paid.id), "POST", reason, requestId);
          assert.deepEqual(error, { error: "Erro interno do servidor." });
        } finally {
          await db.$executeRawUnsafe("DROP TRIGGER IF EXISTS gf_fail ON " + table);
          await db.$executeRaw`DROP FUNCTION gf_fail_reversal()`;
        }
        assert.deepEqual((await expect(200, target))[field], before);
        assert.deepEqual(await history(target), [paid]);
        assert.equal(await db.financialRequest.count({ where: { companyId: a, requestId } }), 0);
        await expect(201, url(target, paid.id), "POST", reason, requestId);
        await check(target, "0.00", 2);
      });
    }
    await test("preserva cadastros, outros títulos e operações comerciais", async () => {
      const target = await create();
      const paid = await pay(target, "50");
      const scope = { companyId: { in: [a, b] } };
      const options = { where: scope, orderBy: { id: "asc" as const } };
      const snapshot = () => Promise.all([
        db.cashRegister.findMany(options), db.product.findMany(options), db.stockMovement.findMany(options), db.purchase.findMany(options),
        db.sale.findMany(options), db.payment.findMany({ where: { sale: scope } }),
        db.cashSession.findMany({ where: { cashRegister: scope } }), db.cashMovement.findMany(options),
        db.financialTransaction.findMany({ where: { companyId: b }, orderBy: options.orderBy }),
        db.financialRequest.findMany({ where: { companyId: b }, orderBy: options.orderBy }),
        db.financialAccount.findMany(options), db.financialCategory.findMany(options),
        db.financialEntry.findMany({ ...options, where: { ...scope, id: { not: target.split("/")[1] } } }),
      ]);
      const before = await snapshot();
      await reverse(target, paid.id);
      assert.deepEqual(await snapshot(), before);
    });
  }
}
