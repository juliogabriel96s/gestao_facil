import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import db from "../src/config/database";
import type { Prisma } from "../src/generated/prisma/client";
import { registerUser } from "../src/services/authService";

// Exercita somente a estrutura PostgreSQL. Não simula os futuros serviços financeiros.
test("Fundação financeira em PostgreSQL descartável", {
  skip: process.env.FINANCIAL_INTEGRATION !== "1",
}, async t => {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.ok(url.protocol === "postgresql:" && url.host === "127.0.0.1:56743"
    && ["/postgres", "/gf_empty"].includes(url.pathname) && url.search === "?schema=public"
    && !url.password && !url.hash, "Use somente o cluster financeiro de teste");
  t.after(async () => { await db.$disconnect(); });
  const [server] = await db.$queryRaw<{ directory: string; database: string }[]>`
    SELECT current_setting('data_directory') AS directory, current_database() AS database
    WHERE current_schema() = 'public' AND inet_server_port() = 56743
      AND inet_server_addr() = '127.0.0.1'::inet
  `;
  assert.ok(server && server.database === url.pathname.slice(1)
    && /[/\\]gf-receive-financial-[a-z0-9-]+$/i.test(server.directory),
    "Diretório ou identidade do servidor temporário incorretos");

  const [history] = await db.$queryRaw<{ applied: number }[]>`
    SELECT count(*)::int AS applied FROM _prisma_migrations
    WHERE migration_name = '20261223000000_financial_foundation'
      AND finished_at IS NOT NULL AND rolled_back_at IS NULL
  `;
  assert.equal(history.applied, 1);

  const user = await registerUser({
    name: "Operador fictício", email: randomUUID() + "@example.test", password: randomUUID(),
  });
  const userId = user.id;
  async function fixture() {
    const { id: companyId } = await db.company.create({ data: {
      name: "Loja de teste", memberships: { create: { userId, role: "OWNER" } },
    } });
    const customer = await db.customer.create({ data: { companyId, name: "Cliente" } });
    const supplier = await db.supplier.create({ data: { companyId, name: "Fornecedor" } });
    const amounts = { companyId, userId, subtotal: "10.25", total: "10.25" };
    const purchase = await db.purchase.create({ data: { ...amounts, supplierId: supplier.id } });
    const sale = await db.sale.create({ data: { ...amounts, customerId: customer.id } });
    return { companyId, supplier, customer, purchase, sale };
  }
  const a = await fixture();
  const b = await fixture();
  const { companyId } = a;
  const category = (companyId: string, type: "PAYABLE" | "RECEIVABLE", name = "Água e Luz") =>
    db.financialCategory.create({ data: { companyId, type, name } });
  const account = (companyId: string) => db.financialAccount.create({
    data: { companyId, name: "Banco", type: "BANK" },
  });
  const payable = await category(companyId, "PAYABLE");
  const receivable = await category(companyId, "RECEIVABLE");
  const otherCategory = await category(b.companyId, "PAYABLE");
  const bank = await account(companyId);
  const otherBank = await account(b.companyId);
  const issueDate = new Date("2027-01-01T00:00:00Z");
  const dueDate = new Date("2027-01-31T00:00:00Z");
  const common = { companyId, description: "Teste", createdById: userId, issueDate };
  const base = { ...common, type: "PAYABLE", categoryId: payable.id,
    originalAmount: "10.25", dueDate } as const;
  const credit = { type: "RECEIVABLE", categoryId: receivable.id } as const;
  const entry = (data: Partial<Prisma.FinancialEntryUncheckedCreateInput> = {}) =>
    db.financialEntry.create({ data: { ...base, ...data } });
  const group = (data: Partial<Prisma.FinancialInstallmentGroupUncheckedCreateInput> = {}) =>
    db.financialInstallmentGroup.create({ data: {
      ...common, type: "PAYABLE", totalAmount: "20.50", installmentCount: 2,
      firstDueDate: dueDate, ...data,
    } });
  const bill = await entry({ supplierId: a.supplier.id });
  const debt = await entry({ ...credit, customerId: a.customer.id });
  const otherBill = await entry({ companyId: b.companyId, categoryId: otherCategory.id });
  const plan = await group();
  const movement = (data: Partial<Prisma.FinancialTransactionUncheckedCreateInput> = {}) =>
    db.financialTransaction.create({ data: {
      companyId, userId, financialEntryId: bill.id, type: "SETTLEMENT", amount: "5.10",
      paymentMethod: "PIX", financialAccountId: bank.id, transactionDate: new Date(), ...data,
    } });
  const payment = await movement();
  const reversal = { type: "REVERSAL", reversalOfId: payment.id,
    reversalOfType: "SETTLEMENT", reason: "Correção" } as const;
  const requestId = randomUUID();
  const request = (tenant = companyId, operation = "create", fingerprint = "dados-a") =>
    db.financialRequest.create({ data: {
      companyId: tenant, userId, requestId, operation, requestFingerprint: fingerprint,
      resourceId: tenant === companyId ? bill.id : otherBill.id,
    } });

  const duplicate = { code: "P2002" };
  const foreignKey = { code: "P2003" };
  const check = /23514|check constraint|restrição de verificação/i;

  await t.test("categoria por empresa e direção, conta bancária ativa", () => {
    assert.equal(payable.active, true);
    assert.notEqual(payable.id, receivable.id);
    assert.equal(bank.type, "BANK");
    assert.equal(bank.active, true);
  });
  await t.test("títulos manuais a pagar e receber, datas civis e centavos", () => {
    assert.equal(bill.status, "OPEN");
    assert.equal(bill.type, "PAYABLE");
    assert.equal(debt.type, "RECEIVABLE");
    assert.equal(bill.originalAmount.toFixed(2), "10.25");
    assert.equal(debt.settledAmount.toString(), "0");
    assert.deepEqual(debt.dueDate, dueDate);
  });
  await t.test("grupo válido e parcelas distintas", async () => {
    assert.equal(plan.totalAmount.toFixed(2), "20.50");
    for (const installmentNumber of [1, 2]) {
      await entry({ installmentGroupId: plan.id, installmentNumber });
    }
  });
  await t.test("liquidação registrada sem movimento automático de caixa", async () => {
    assert.equal(payment.amount.toFixed(2), "5.10");
    assert.equal(await db.cashMovement.count({ where: { companyId } }), 0);
  });
  await t.test("valores, total e quantidade de parcelas positivos", async () => {
    for (const amount of ["0", "-0.01"]) {
      await assert.rejects(entry({ originalAmount: amount }), check);
      await assert.rejects(group({ totalAmount: amount }), check);
      await assert.rejects(movement({ amount }), check);
    }
    await assert.rejects(group({ installmentCount: 0 }), check);
    await assert.rejects(entry({ installmentNumber: 0 }), check);
    await assert.rejects(entry({ installmentNumber: 2 }), check);
    await assert.rejects(db.$executeRaw`
      UPDATE "FinancialEntry" SET "originalAmount" = 'NaN' WHERE id = ${bill.id}
    `, /23514|FinancialEntry_amount_check/);
  });
  await t.test("limites e coerência de saldo e status", async () => {
    await entry({ status: "SETTLED", settledAmount: "10.25" });
    await entry({ status: "PARTIALLY_SETTLED", settledAmount: "0.01" });
    for (const [status, settledAmount] of [
      ["OPEN", "-1"], ["OPEN", "1"], ["SETTLED", "0"], ["SETTLED", "10.26"],
      ["PARTIALLY_SETTLED", "0"], ["PARTIALLY_SETTLED", "10.25"],
    ] as const) await assert.rejects(entry({ status, settledAmount }), check);
  });
  await t.test("cancelamento exige autoria, data, motivo e saldo líquido zero", async () => {
    const cancelled = { status: "CANCELLED", cancelledAt: new Date(),
      cancelledById: userId, cancelReason: "Correção" } as const;
    await entry(cancelled);
    await assert.rejects(entry({ ...cancelled, settledAmount: "1" }), check);
    await assert.rejects(entry({ ...cancelled, cancelledById: null }), check);
    await assert.rejects(entry({ ...cancelled, cancelledAt: null }), check);
    await assert.rejects(entry({ ...cancelled, cancelReason: " " }), check);
    await assert.rejects(entry({ cancelReason: "Inválido" }), check);
  });
  await t.test("normalização de categoria e nomes vazios", async () => {
    await assert.rejects(category(companyId, "PAYABLE", "  água  E  LUZ "), duplicate);
    await assert.rejects(category(companyId, "PAYABLE", " "), check);
  });
  await t.test("cliente, fornecedor, categoria, grupo e autoria isolados", async () => {
    await assert.rejects(entry({ supplierId: b.supplier.id }), foreignKey);
    await assert.rejects(entry({ ...credit, customerId: b.customer.id }), foreignKey);
    await assert.rejects(entry({ categoryId: otherCategory.id }), foreignKey);
    await assert.rejects(entry({ categoryId: receivable.id }), foreignKey);
    const otherGroup = await group({ companyId: b.companyId });
    await assert.rejects(entry({ installmentGroupId: otherGroup.id }), foreignKey);
    await assert.rejects(entry({ createdById: randomUUID() }), foreignKey);
  });
  await t.test("origem e contraparte comercial obrigatórias e da mesma empresa", async () => {
    await assert.rejects(entry({ purchaseId: a.purchase.id }), check);
    await assert.rejects(entry({ origin: "PURCHASE", purchaseId: a.purchase.id }), check);
    await assert.rejects(entry({ ...credit, origin: "SALE", customerId: a.customer.id }), check);
    await assert.rejects(entry({ origin: "SALE", saleId: a.sale.id, customerId: a.customer.id }), check);
    await assert.rejects(entry({ origin: "PURCHASE", purchaseId: b.purchase.id,
      supplierId: a.supplier.id }), foreignKey);
    await assert.rejects(entry({ ...credit, origin: "SALE", saleId: b.sale.id,
      customerId: a.customer.id }), foreignKey);
  });
  await t.test("parcela única e coerência entre grupo, tipo e origem", async () => {
    const g = await group();
    await entry({ installmentGroupId: g.id });
    await assert.rejects(entry({ installmentGroupId: g.id }), duplicate);
    await assert.rejects(entry({ ...credit, installmentGroupId: g.id, installmentNumber: 2 }), foreignKey);
    await assert.rejects(group({ origin: "SALE" }), check);
    const commercial = await group({ origin: "PURCHASE" });
    await assert.rejects(entry({ installmentGroupId: commercial.id }), foreignKey);
  });
  await t.test("unicidade comercial avulsa e parcelada em compras e vendas", async () => {
    for (const source of [
      { type: "PAYABLE", origin: "PURCHASE", purchaseId: a.purchase.id, supplierId: a.supplier.id },
      { ...credit, origin: "SALE", saleId: a.sale.id, customerId: a.customer.id },
    ] as const) {
      await entry(source);
      await assert.rejects(entry(source), duplicate);
      const g = await group({ type: source.type, origin: source.origin });
      await assert.rejects(entry({ ...source, installmentGroupId: g.id }), duplicate);
      const other = await group({ type: source.type, origin: source.origin });
      await entry({ ...source, installmentGroupId: g.id, installmentNumber: 2 });
      await assert.rejects(entry({ ...source, installmentGroupId: other.id, installmentNumber: 2 }), duplicate);
    }
  });
  await t.test("conta, título e estorno de outra empresa rejeitados", async () => {
    await assert.rejects(movement({ financialAccountId: otherBank.id }), foreignKey);
    await assert.rejects(movement({ financialEntryId: otherBill.id }), foreignKey);
    await assert.rejects(movement({ ...reversal, companyId: b.companyId,
      financialEntryId: otherBill.id, financialAccountId: otherBank.id }), foreignKey);
  });
  await t.test("estorno exige baixa original, título, valor integral, método e motivo", async () => {
    await assert.rejects(movement({ ...reversal, amount: "1" }), foreignKey);
    await assert.rejects(movement({ ...reversal, financialEntryId: debt.id }), foreignKey);
    await assert.rejects(movement({ ...reversal, paymentMethod: "CASH" }), foreignKey);
    await assert.rejects(movement({ ...reversal, reason: null }), check);
    await assert.rejects(movement({ ...reversal, reversalOfType: null }), check);
    const id = randomUUID();
    await assert.rejects(movement({ ...reversal, id, reversalOfId: id }), check);
    const reversed = await movement(reversal);
    await assert.rejects(movement(reversal), duplicate);
    await assert.rejects(movement({ ...reversal, reversalOfId: reversed.id }), foreignKey);
  });
  await t.test("histórico imutável e exclusão de título com movimento bloqueada", async () => {
    const where = { id: payment.id };
    await assert.rejects(db.financialTransaction.update({ where, data: { notes: "Teste" } }), check);
    await assert.rejects(db.financialTransaction.delete({ where }), check);
    // PostgreSQL 18 pode reportar RESTRICT como 23001 sem conversão para P2003.
    await assert.rejects(db.financialEntry.delete({ where: { id: bill.id } }), (error: unknown) =>
      error instanceof Error && (("code" in error && error.code === "P2003") ||
        /23001.*FinancialTransaction_companyId_financialEntryId_fkey/s.test(error.message)));
    assert.equal(await db.financialEntry.count({ where: { id: bill.id } }), 1);
  });
  await t.test("idempotência única por operação e empresa, inclusive em concorrência", async () => {
    const attempts = await Promise.allSettled([request(), request()]);
    assert.equal(attempts.filter(x => x.status === "fulfilled").length, 1);
    const failure = attempts.find(x => x.status === "rejected");
    assert.ok(failure && failure.reason.code === "P2002");
    await assert.rejects(request(companyId, "create", "dados-b"), duplicate);
    await request(b.companyId);
    await request(companyId, "cancel");
  });
});
