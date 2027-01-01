import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { TestContext } from "node:test";
import db from "../src/config/database";
import { businessDay } from "../src/services/payableService";

// Executar somente após validar o cluster descartável em financialHttp.test.ts.
export async function financialCashCases(t: TestContext, base: string, auth: string, userId: string) {
  const test = (name: string, run: () => Promise<void>) => t.test("Caixa financeiro — " + name, run);
  const today = businessDay().toISOString().slice(0, 10);
  const reason = { reason: "Correção de lançamento" };
  async function setup(openingAmount = 100) {
    const { id: companyId } = await db.company.create({ data: {
      name: "Loja", memberships: { create: { userId, role: "OWNER" } },
    } });
    async function send(path: string, body?: unknown, key: string = randomUUID(),
      method = body === undefined ? "GET" : "POST") {
      const response = await fetch(base + path, { method, body: JSON.stringify(body),
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + auth,
          "x-company-id": companyId, ...(key && { "Idempotency-Key": key }) } });
      return { status: response.status, data: await response.json() };
    }
    async function expect(code: number, ...args: Parameters<typeof send>) {
      const response = await send(...args);
      assert.equal(response.status, code, args[0] + " HTTP " + response.status);
      return response.data;
    }
    const register = await db.cashRegister.create({ data: { companyId, name: "PDV" } });
    const cashSessionId: string = (await expect(201, "cash/open", { cashRegisterId: register.id, openingAmount })).session.id;
    const financialAccountId: string = (await expect(201, "financial/accounts",
      { name: "Dinheiro do PDV", type: "PHYSICAL_CASH" })).account.id;
    const input = (amount = "10", extra = {}) => ({
      financialAccountId, cashSessionId, amount, paymentMethod: "CASH", ...extra,
    });
    const read = (path: string) => expect(200, path);
    const current = async () => (await read("cash/current")).session.totals;
    const close = (closingAmount: number) => expect(200, "cash/close", { closingAmount });
    async function title(payable = false, originalAmount = "100") {
      const type = payable ? "PAYABLE" : "RECEIVABLE";
      const category = await db.financialCategory.create({ data: { companyId, name: randomUUID(), type } });
      const field = payable ? "payable" : "receivable";
      const path = "financial/" + field + "s";
      const created = await expect(201, path, { categoryId: category.id, originalAmount, description: "Teste",
        issueDate: today, dueDate: today });
      const id: string = created[field].id;
      return path + "/" + id;
    }
    const pay = async (path: string, amount = "10", key?: string) =>
      (await expect(201, path + "/settlements", input(amount), key)).transaction;
    return { companyId, cashSessionId, financialAccountId, send, expect, input, current, title, read, close, pay };
  }
  const reverse = (path: string, id: string) => path + "/transactions/" + id + "/reverse";
  for (const payable of [false, true]) {
    await test((payable ? "pagamento" : "recebimento") + " parcial, integral, estorno e auditoria", async () => {
      const a = await setup(), path = await a.title(payable);
      const field = payable ? "payable" : "receivable";
      const kind = payable ? "FINANCIAL_PAYMENT" : "FINANCIAL_RECEIPT";
      const first = await a.pay(path, "40");
      assert.equal((await a.read(path))[field].remainingAmount, "60.00");
      const last = await a.pay(path, "60");
      assert.equal((await a.read(path))[field].status, "SETTLED");
      assert.equal((await a.current()).expectedCash, payable ? "0" : "200");
      await a.expect(409, path + "/settlements", a.input());
      const key = randomUUID(), url = reverse(path, last.id);
      const result = await a.expect(201, url, reason, key);
      assert.equal(result[field].remainingAmount, "60.00");
      assert.equal(result.transaction.reversalOfId, last.id);
      assert.equal(result.transaction.cashMovement.type, kind + "_REVERSAL");
      await a.expect(409, url, reason);
      await a.expect(409, reverse(path, result.transaction.id), reason);
      const totals = await a.current();
      assert.equal(totals.expectedCash, payable ? "60" : "140");
      assert.equal(totals.totalSales, "0");
      assert.deepEqual(totals.salesByPaymentMethod, []);
      assert.equal(totals.financial[payable ? "payments" : "receipts"], "100");
      assert.equal(totals.financial[payable ? "paymentReversals" : "receiptReversals"], "60");
      const history = await a.read(path + "/transactions");
      assert.equal(history.pagination.total, 3);
      const movements = await a.read("cash/movements?type=" + kind + "&cashSessionId=" + a.cashSessionId);
      assert.equal(movements.pagination.total, 2);
      for (const event of [first, last, result.transaction]) {
        assert.equal(event.cashMovement.cashSessionId, a.cashSessionId);
        assert.equal(event.user.id, userId);
        assert.ok(history.transactions.some((x: typeof event) => x.id === event.id && x.cashMovement.id === event.cashMovement.id));
        const m = await db.cashMovement.findUniqueOrThrow({ where: { id: event.cashMovement.id } });
        assert.deepEqual([m.financialTransactionId, m.userId, m.amount.toFixed(2), m.saleId, m.paymentId],
          [event.id, userId, event.amount, null, null]);
      }
      const closed = (await a.close(payable ? 60 : 140)).session;
      assert.equal(closed.difference, "0");
      assert.equal(closed.expectedClosingAmount, totals.expectedCash);
      assert.deepEqual(closed.totals.financial, totals.financial);
      assert.equal((await a.read("cash/sessions")).sessions[0].expectedClosingAmount, totals.expectedCash);
      const session = "cash/sessions/" + a.cashSessionId;
      const before = await a.read(session);
      assert.deepEqual(before.session.totals.financial, totals.financial);
      assert.deepEqual(await a.expect(201, url, reason, key), result);
      await a.expect(409, reverse(path, first.id), reason);
      await a.expect(409, path + "/settlements", a.input());
      assert.deepEqual(await a.read(session), before);
    });
  }
  await test("contas externas, inclusive dinheiro, não usam sessão", async () => {
    const a = await setup(), path = await a.title();
    await a.close(100);
    for (const type of ["BANK", "EXTERNAL_CASH", "DIGITAL_WALLET", "OTHER"] as const) {
      const account = await db.financialAccount.create({ data: { companyId: a.companyId, name: type, type } });
      const body = { amount: "10", financialAccountId: account.id, paymentMethod: "CASH" };
      await a.expect(400, path + "/settlements", { ...body, cashSessionId: a.cashSessionId });
      const { transaction } = await a.expect(201, path + "/settlements", body);
      assert.equal(transaction.cashMovement, null);
      assert.equal((await a.expect(201, reverse(path, transaction.id), reason)).transaction.cashMovement, null);
    }
    assert.equal(await db.cashMovement.count({ where: { companyId: a.companyId } }), 0);
  });
  await test("sessão, método, saldo do título, conta, chave e campos protegidos", async () => {
    const a = await setup(), path = await a.title(), post = path + "/settlements";
    for (const extra of [{ cashSessionId: undefined }, { cashSessionId: null }, { cashSessionId: "x" },
      { paymentMethod: "PIX" }, { amount: "0" }, { companyId: a.companyId }, { userId }, { expectedCash: "100" }])
      await a.expect(400, post, a.input("1", extra));
    await a.expect(400, post, a.input(), "");
    await a.expect(409, post, a.input("101"));
    await a.expect(404, post, a.input("1", { cashSessionId: randomUUID() }));
    await a.expect(200, "financial/accounts/" + a.financialAccountId + "/deactivate", {}, randomUUID(), "PATCH");
    await a.expect(409, post, a.input());
    assert.equal((await a.current()).expectedCash, "100");
    await a.expect(200, path + "/cancel", reason, randomUUID(), "PATCH");
    await a.expect(409, post, a.input());
  });
  await test("isolamento e sessão de outro operador", async () => {
    const a = await setup(), b = await setup(), path = await a.title();
    const post = path + "/settlements";
    await a.expect(404, post, a.input("1", { cashSessionId: b.cashSessionId }));
    await a.expect(404, post, a.input("1", { financialAccountId: b.financialAccountId }));
    await b.expect(404, post, b.input());
    const other = await db.user.create({ data: { name: "Outro", email: randomUUID() + "@example.test",
      passwordHash: randomUUID(), memberships: { create: { companyId: a.companyId, role: "ADMIN" } } },
      select: { id: true } });
    const register = await db.cashRegister.create({ data: { companyId: a.companyId, name: "Outro" } });
    const session = await db.cashSession.create({ data: { cashRegisterId: register.id, userId: other.id, openingAmount: 1 } });
    await a.expect(403, post, a.input("1", { cashSessionId: session.id }));
    assert.equal((await a.current()).expectedCash, "100");
  });
  await test("perfis financeiros, leitura e autorização de replay", async () => {
    const a = await setup(), path = await a.title(), key = randomUUID();
    const first = await a.pay(path, "10", key);
    for (const role of ["CASHIER", "EMPLOYEE", "MANAGER", "ADMIN", "OWNER"] as const) {
      await db.membership.update({ where: { userId_companyId: { userId, companyId: a.companyId } }, data: { role } });
      const write = role === "ADMIN" || role === "OWNER";
      await a.expect(write || role === "MANAGER" ? 200 : 403, path + "/transactions");
      await a.expect(write ? 201 : 403, path + "/settlements", a.input(), key);
      await a.expect(write ? 201 : 403, path + "/settlements", a.input());
      if (role !== "OWNER") await a.expect(write ? 201 : 403, reverse(path, first.id), reason);
    }
  });
  await test("saldo insuficiente bloqueia pagamento e estorno, chaves reutilizáveis", async () => {
    const a = await setup(0), bill = await a.title(true), credit = await a.title();
    const key = randomUUID();
    await a.expect(409, bill + "/settlements", a.input(), key);
    const receipt = await a.pay(credit);
    await a.pay(bill, "10", key);
    const url = reverse(credit, receipt.id), retry = randomUUID();
    await a.expect(409, url, reason, retry);
    assert.equal((await a.read(credit)).receivable.settledAmount, "10.00");
    await a.expect(201, "cash/supplies", { amount: 10, description: "Fundo" });
    await a.expect(201, url, reason, retry);
    assert.equal((await a.current()).expectedCash, "0");
  });
  await test("mesma chave simultânea e replay depois de fechar sem transferir para a próxima sessão", async () => {
    const a = await setup(), path = await a.title(), key = randomUUID();
    const [x, y] = await Promise.all([a.pay(path, "10", key), a.pay(path, "10", key)]);
    assert.deepEqual(x, y);
    await a.expect(409, path + "/settlements", a.input("11"), key);
    const closed = (await a.close(110)).session;
    const next = (await a.expect(201, "cash/open", { cashRegisterId: closed.cashRegisterId, openingAmount: 50 })).session;
    await a.expect(409, path + "/settlements", a.input("10", { cashSessionId: next.id }), key);
    assert.deepEqual(await a.pay(path, "10", key), x);
    await a.expect(409, reverse(path, x.id), reason);
    assert.equal((await a.current()).expectedCash, "50");
    assert.equal(await db.cashMovement.count({ where: { companyId: a.companyId } }), 1);
  });
  await test("duas baixas disputam o título e dois estornos disputam o original", async () => {
    const a = await setup(), path = await a.title();
    const settle = () => a.send(path + "/settlements", a.input("80"));
    const results = await Promise.all([settle(), settle()]);
    assert.deepEqual(results.map(x => x.status).sort(), [201, 409]);
    const url = reverse(path, results.find(x => x.status === 201)!.data.transaction.id);
    const outcomes = await Promise.all([a.send(url, reason), a.send(url, reason)]);
    assert.deepEqual(outcomes.map(x => x.status).sort(), [201, 409]);
    assert.equal((await a.current()).expectedCash, "100");
    assert.equal((await a.read(path + "/transactions")).transactions.length, 2);
  });
  for (const withdrawal of [false, true]) {
    await test("disputa por dinheiro com " + (withdrawal ? "sangria" : "outro pagamento"), async () => {
      const a = await setup(), x = await a.title(true), y = await a.title(true);
      const [first, second] = await Promise.all([a.send(x + "/settlements", a.input("80")),
        withdrawal ? a.send("cash/withdrawals", { amount: 80, description: "Cofre" })
          : a.send(y + "/settlements", a.input("80"))]);
      assert.deepEqual([first.status, second.status], first.status === 201 ? [201, withdrawal ? 400 : 409] : [409, 201]);
      assert.equal((await a.current()).expectedCash, "20");
      assert.equal((await a.read("cash/movements")).pagination.total, 1);
    });
  }
  for (const reversing of [false, true]) {
    await test("fechamento simultâneo a " + (reversing ? "estorno" : "liquidação"), async () => {
      const a = await setup(), path = await a.title();
      const original = reversing ? await a.pay(path) : null;
      const [result, closed] = await Promise.all([
        original ? a.send(reverse(path, original.id), reason) : a.send(path + "/settlements", a.input()),
        a.close(100),
      ]);
      assert.ok([201, 409].includes(result.status));
      const net = (result.status === 201) !== reversing ? "110" : "100";
      assert.equal(closed.session.expectedClosingAmount, net);
      assert.equal((await a.read("cash/sessions/" + a.cashSessionId)).session.totals.expectedCash, net);
      assert.equal((await a.read(path)).receivable.settledAmount, net === "110" ? "10.00" : "0.00");
    });
  }
  await test("venda em dinheiro, cancelamento e pagamentos financeiros concorrentes", async () => {
    const a = await setup(0), companyId = a.companyId;
    const p = await db.product.create({ data: { companyId, name: "Teste", salePrice: 20, stock: 1 } });
    const sale = (await a.expect(201, "sales", { items: [{ productId: p.id, quantity: 1 }] })).sale;
    const path = "sales/" + sale.id;
    await a.expect(201, path + "/payments", { method: "CASH", amount: 20 });
    const bill = await a.title(true);
    const [, payment] = await Promise.all([a.expect(200, path + "/finalize", {}, "", "PATCH"),
      a.send(bill + "/settlements", a.input("20"))]);
    assert.ok([201, 409].includes(payment.status));
    if (payment.status === 201) await a.expect(201, reverse(bill, payment.data.transaction.id), reason);
    const [refund, paid] = await Promise.all([a.send(path + "/cancel", { cashRefundConfirmed: true }, "", "PATCH"),
      a.send(bill + "/settlements", a.input("20"))]);
    assert.deepEqual([refund.status, paid.status], paid.status === 201 ? [409, 201] : [200, 409]);
    const totals = await a.current();
    assert.equal(totals.totalSales, "20");
    assert.equal(totals.expectedCash, "0");
    assert.equal(String((await db.product.findUniqueOrThrow({ where: { id: p.id } })).stock), paid.status === 201 ? "0" : "1");
  });
  await test("origens SALE e PURCHASE, seis relatórios e ausência de novas baixas comerciais", async () => {
    const a = await setup(), companyId = a.companyId;
    const customer = await db.customer.create({ data: { companyId, name: "Cliente" } });
    const supplier = await db.supplier.create({ data: { companyId, name: "Fornecedor" } });
    const p = await db.product.create({ data: { companyId, name: "Teste", salePrice: 50, stock: 1 } });
    const paths: string[] = [];
    for (const sale of [true, false]) {
      const type = sale ? "RECEIVABLE" : "PAYABLE";
      const category = await db.financialCategory.create({ data: { companyId, name: type, type } });
      const item = { productId: p.id, quantity: 1 };
      const doc = sale ? (await a.expect(201, "sales", { customerId: customer.id, items: [item] })).sale
        : (await a.expect(201, "purchases", { supplierId: supplier.id, items: [{ ...item, unitCost: 30 }] })).purchase;
      if (!sale) await a.expect(200, "purchases/" + doc.id + "/confirm", {}, "", "PATCH");
      const url = sale ? "sales/" + doc.id + "/finalize" : "purchases/" + doc.id + "/receive";
      await a.expect(200, url, { financial: { [sale ? "generateReceivable" : "generatePayable"]: true,
        categoryId: category.id, issueDate: today, firstDueDate: today, installmentCount: 1 } }, randomUUID(), "PATCH");
      const field = sale ? "receivables" : "payables";
      const list = await a.read("financial/" + field + "?" + (sale ? "saleId" : "purchaseId") + "=" + doc.id);
      const path = "financial/" + field + "/" + list[field][0].id;
      paths.push(path);
      await a.pay(path, sale ? "25" : "10");
    }
    const report = (url: string) => a.read("financial/" + url);
    const totals = (await report("cash-flow/realized")).totals;
    assert.equal(totals.netResult, "15.00");
    assert.equal(totals.transactionCount, 2);
    assert.deepEqual((await report("reports/accounts?accountType=PHYSICAL_CASH")).totals, totals);
    assert.equal((await report("reports/categories")).totals.RECEIVABLE.realized.netAmount, "25.00");
    assert.equal((await report("summary")).currentPosition.PAYABLE.pendingAmount, "20.00");
    assert.equal((await report("cash-flow/projected")).totals.receivable, "25.00");
    assert.equal((await report("upcoming-due")).totals.entryCount, 2);
    assert.equal((await a.current()).expectedCash, "115");
    for (const path of paths) {
      const event = (await a.read(path + "/transactions")).transactions[0];
      await a.expect(201, reverse(path, event.id), reason);
    }
    assert.equal((await report("cash-flow/realized")).totals.netResult, "0.00");
    assert.equal((await a.current()).expectedCash, "100");
    assert.equal(await db.stockMovement.count({ where: { companyId } }), 2);
    assert.equal(await db.payment.count({ where: { sale: { companyId } } }), 0);
  });
  await test("banco protege vínculo, imutabilidade e obrigatoriedade do movimento", async () => {
    const a = await setup(), path = await a.title();
    const event = await a.pay(path);
    const where = { id: event.cashMovement.id };
    const m = await db.cashMovement.findUniqueOrThrow({ where });
    await assert.rejects(db.cashMovement.update({ where, data: { amount: 1 } }));
    await assert.rejects(db.cashMovement.delete({ where }));
    await assert.rejects(db.cashMovement.create({ data: { ...m, id: randomUUID() } }));
    await assert.rejects(db.cashMovement.create({ data: { ...m, id: randomUUID(), financialTransactionId: null } }));
    await assert.rejects(db.financialTransaction.create({ data: {
      companyId: a.companyId, userId, financialEntryId: event.financialEntryId, financialAccountId: a.financialAccountId,
      amount: 1, type: "SETTLEMENT", transactionDate: new Date(), paymentMethod: "CASH",
    } }));
    assert.equal((await a.read(path + "/transactions")).pagination.total, 1);
    assert.deepEqual(await db.cashMovement.findUnique({ where }), m);
  });

  async function snapshot(companyId: string) {
    const filter = { where: { companyId }, orderBy: { id: "asc" as const } };
    return JSON.stringify(await Promise.all([
      db.financialRequest.findMany(filter), db.financialTransaction.findMany(filter),
      db.financialEntry.findMany(filter), db.cashMovement.findMany(filter),
      db.cashSession.findMany({ where: { cashRegister: { companyId } } }),
    ]));
  }
  for (const reversal of [false, true]) {
    for (const table of ["FinancialTransaction", "FinancialEntry", "CashMovement", "FinancialRequest"] as const) {
      await test("rollback de " + (reversal ? "estorno" : "baixa") + " em " + table, async () => {
        const a = await setup(), path = await a.title(), key = randomUUID();
        const url = reversal ? reverse(path, (await a.pay(path)).id) : path + "/settlements";
        const data = reversal ? reason : a.input();
        const initial = await snapshot(a.companyId);
        assert.match(a.companyId, /^c[a-z0-9]{24}$/);
        const deferred = table === "FinancialRequest";
        const action = table === "FinancialEntry" ? "UPDATE" : "INSERT";
        await db.$executeRaw`CREATE FUNCTION gf_physical_failure() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN RAISE EXCEPTION 'falha controlada'; END $$`;
        try {
          await db.$executeRawUnsafe(`CREATE ${deferred ? "CONSTRAINT " : ""}TRIGGER gf_physical_failure
            AFTER ${action} ON "${table}" ${deferred ? "DEFERRABLE INITIALLY DEFERRED" : ""}
            FOR EACH ROW WHEN (NEW."companyId" = '${a.companyId}') EXECUTE FUNCTION gf_physical_failure()`);
          assert.deepEqual(await a.expect(500, url, data, key), { error: "Erro interno do servidor." });
        } finally {
          await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS gf_physical_failure ON "${table}"`);
          await db.$executeRaw`DROP FUNCTION gf_physical_failure()`;
        }
        assert.ok(await snapshot(a.companyId) === initial, "Estado alterado após falha");
        await a.expect(201, url, data, key);
        assert.equal((await a.current()).expectedCash, reversal ? "100" : "110");
      });
    }
  }
}
