import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { TestContext } from "node:test";
import db from "../src/config/database";
import { businessDay } from "../src/services/payableService";
import { dayMs, iso } from "../src/utils/financialReportValidators";
import type { FinancialEntryType, Prisma } from "../src/generated/prisma/client";

type Call = (path: string, method?: string, body?: unknown, key?: string, tenant?: string, auth?: string)
  => Promise<{ status: number; data: any }>;

export async function testReports(t: TestContext, call: Call, userId: string) {
  const test = (name: string, run: () => Promise<void>) => t.test("Relatórios — " + name, run);
  const company = async () => (await db.company.create({ data: {
    name: "Relatórios", memberships: { create: { userId, role: "OWNER" } },
  } })).id;
  const companyId = await company();
  const other = await company();
  const where = { userId_companyId: { companyId, userId } };
  const get = async (path: string, status = 200, tenant = companyId, auth?: string) => {
    const result = await call(path, "GET", undefined, "", tenant, auth);
    assert.equal(result.status, status, path + " HTTP " + result.status);
    return result.data;
  };
  const paths = ["summary", "cash-flow/realized", "cash-flow/projected", "upcoming-due", "reports/categories", "reports/accounts"];
  const [summary, realized, projected, due, categories, accounts] = paths;
  const day = businessDay();
  const date = (n: number) => new Date(day.getTime() + n * dayMs);
  const period = (a: string, b = a) => "?startDate=" + a + "&endDate=" + b;
  const range = period(iso(day), iso(date(1)));
  await test("empresa vazia e períodos padrão", async () => {
    const empty = await get(summary);
    assert.equal(empty.currentPosition.PAYABLE.entryCount, 0);
    assert.equal(empty.period.startDate, iso(day).slice(0, 8) + "01");
    assert.equal((await get(realized)).totals.netResult, "0.00");
    assert.equal((await get(projected)).series.length, 31);
    for (const path of [due, categories, accounts]) {
      const result = await get(path);
      assert.deepEqual(result.rows, []);
      assert.deepEqual(result.pagination, { page: 1, limit: 20, total: 0, totalPages: 0 });
    }
  });
  await test("autenticação e contexto ativo", async () => {
    for (const auth of ["", randomUUID()]) await get(summary, 401, companyId, auth);
    await get(summary, 400, "");
    await get(summary, 404, randomUUID());
    await db.membership.update({ where, data: { active: false } });
    await get(summary, 404);
    await db.membership.update({ where, data: { active: true } });
    await db.company.update({ where: { id: companyId }, data: { active: false } });
    await get(summary, 404);
    await db.company.update({ where: { id: companyId }, data: { active: true } });
  });
  for (const role of ["CASHIER", "EMPLOYEE", "MANAGER", "ADMIN", "OWNER"] as const) {
    await test("acesso " + role, async () => {
      await db.membership.update({ where, data: { role } });
      for (const path of paths) await get(path, ["CASHIER", "EMPLOYEE"].includes(role) ? 403 : 200);
    });
  }
  await test("datas civis, repetição e intervalo inclusivo", async () => {
    for (const query of [period("2025-02-29"), period("2024-2-01"), period("2024-02-02", "2024-02-01"),
      period("2024-01-01", "2025-01-01"), "?startDate=2025-01-01", "?endDate=2025-01-01",
      "?origin=SALE&origin=SALE", "?categoryId[]=x"]) await get(summary + query, 400);
    assert.equal((await get(realized + period("2024-01-01", "2024-12-31"))).series.length, 366);
  });
  await test("contratos fechados, enums, paginação e injeção", async () => {
    for (const path of paths) await get(path + "?companyId=" + other, 400);
    for (const query of ["summary?x=1", "summary?origin=INVALID", "summary?categoryId=%27%20OR%201=1",
      "reports/accounts?accountType=PIX", "reports/accounts?page=0", "reports/categories?limit=101",
      "upcoming-due?days=91", "upcoming-due?days=-1", "upcoming-due?days=1.5", "upcoming-due?type=ALL",
      "cash-flow/projected?paymentMethod=PIX", "cash-flow/projected?financialAccountId=" + randomUUID(),
      "cash-flow/realized?groupBy=WEEK", "cash-flow/realized?paymentMethod=CARD"]) await get(query, 400);
  });

  const category = async (type: FinancialEntryType) => (await db.financialCategory.create({
    data: { name: "Mesmo nome", type, companyId },
  })).id;
  const account = async () => (await db.financialAccount.create({
    data: { name: "Conta", type: "BANK", companyId },
  })).id;
  const pay = await category("PAYABLE"), receive = await category("RECEIVABLE");
  const a = await account(), b = await account();
  const entry = async (categoryId: string, originalAmount: string, days: number,
    extra: Partial<Prisma.FinancialEntryUncheckedCreateInput> = {}) => (await db.financialEntry.create({ data: {
    companyId, categoryId, type: categoryId === pay ? "PAYABLE" : "RECEIVABLE", originalAmount,
    issueDate: date(-10), dueDate: date(days), description: "Teste", createdById: userId, ...extra,
  } })).id;
  async function post(financialEntryId: string, financialAccountId: string, amount: string,
    transactionDate: Date, reversalOfId?: string) {
    return (await db.financialTransaction.create({ data: {
      companyId, financialEntryId, financialAccountId, amount, transactionDate, userId, paymentMethod: "PIX",
      type: reversalOfId ? "REVERSAL" : "SETTLEMENT",
      ...(reversalOfId && { reversalOfId, reversalOfType: "SETTLEMENT", reason: "Teste" }),
    } })).id;
  }
  for (const [cat, acc, original, net, reversed, days] of [
    [receive, a, "1000", "500", "100", 0], [pay, b, "800", "350", "50", 1],
  ] as const) {
    const id = await entry(cat, original, days, { settledAmount: net, status: "PARTIALLY_SETTLED" });
    const start = new Date(iso(day) + "T03:00:00Z");
    await post(id, acc, net, start);
    const tx = await post(id, acc, reversed, start);
    await post(id, acc, reversed, new Date(start.getTime() + dayMs - 1), tx);
  }
  await db.financialCategory.update({ where: { id: receive }, data: { active: false } });
  await db.financialAccount.update({ where: { id: a }, data: { active: false } });
  await test("filtros inexistentes e cruzados, inclusive com dois vínculos", async () => {
    for (const tenant of [companyId, other]) {
      await get(summary + "?categoryId=" + (tenant === other ? pay : randomUUID()), 404, tenant);
      await get(accounts + "?financialAccountId=" + (tenant === other ? a : randomUUID()), 404, tenant);
    }
    for (const path of paths) {
      const empty = await get(path, 200, other);
      assert.equal(empty.pagination?.total ?? empty.currentPosition?.RECEIVABLE.entryCount ?? empty.totals.netResult,
        empty.series ? "0.00" : 0);
    }
  });
  const expected = { grossReceipts: "600.00", receiptReversals: "100.00", netReceipts: "500.00",
    grossPayments: "400.00", paymentReversals: "50.00", netPayments: "350.00",
    inflows: "650.00", outflows: "500.00", netResult: "150.00", settlementCount: 4, reversalCount: 2, transactionCount: 6 };
  await test("referência, limites de Fortaleza, totais e acumulado", async () => {
    const result = await get(realized + range);
    assert.deepEqual(result.totals, expected);
    assert.deepEqual(result.series[0], { ...expected, period: iso(day), cumulativeNetResult: "150.00" });
    assert.equal(result.series[1].transactionCount, 0);
    assert.equal(result.series[1].cumulativeNetResult, "150.00");
    assert.equal((await get(realized + period(iso(date(-1))))).totals.transactionCount, 0);
    const current = await get(summary + range);
    assert.deepEqual(current.realized, expected);
    assert.equal(current.currentPosition.PAYABLE.pendingAmount, "450.00");
    assert.equal(current.currentPosition.RECEIVABLE.dueTodayAmount, "500.00");
    assert.equal(current.currentPosition.PAYABLE.futureAmount, "450.00");
    assert.equal(current.currentPosition.RECEIVABLE.partiallySettledCount, 1);
    const forecast = await get(projected + range);
    assert.deepEqual(forecast.totals, { receivable: "500.00", payable: "450.00", netResult: "50.00", entryCount: 2 });
    assert.equal(forecast.series[1].cumulativeNetResult, "50.00");
    if (process.env.REPORT_EXAMPLES === "1") t.diagnostic(JSON.stringify({ current, result, forecast }));
  });
  await test("filtros combinados, inativos e períodos independentes", async () => {
    const filters = "&categoryId=" + receive + "&origin=MANUAL";
    const full = filters + "&financialAccountId=" + a + "&paymentMethod=PIX";
    const r = await get(realized + range + full);
    assert.equal(r.totals.netResult, "500.00");
    assert.deepEqual((await get(summary + range + filters)).realized, r.totals);
    const filtered = await get(accounts + range + full + "&accountType=BANK");
    assert.equal(filtered.rows[0].active, false);
    assert.deepEqual(filtered.totals, r.totals);
    assert.equal((await get(realized + range + "&paymentMethod=CASH")).totals.transactionCount, 0);
    assert.equal((await get(projected + range + filters)).totals.netResult, "500.00");
    assert.equal((await get(projected + range + "&origin=SALE")).totals.entryCount, 0);
    const old = await get(summary + period(iso(date(-10))));
    assert.deepEqual(old.currentPosition, (await get(summary)).currentPosition);
    assert.equal(old.realized.transactionCount, 0);
  });
  await test("contas homônimas, totais antes da página e página vazia", async () => {
    for (const page of [1, 2, 3]) {
      const data = await get(accounts + range + "&limit=1&page=" + page);
      assert.deepEqual(data.totals, expected);
      assert.equal(data.pagination.total, 2);
      assert.equal(data.rows[0]?.id, [a, b].sort()[page - 1]);
    }
  });
  await test("categorias homônimas, competência e realização independentes", async () => {
    const data = await get(categories + range + "&limit=1&page=2");
    assert.equal(data.rows[0].id, receive);
    assert.equal(data.rows[0].active, false);
    assert.equal(data.rows[0].issued.issuedCount, 0);
    assert.equal(data.totals.PAYABLE.realized.netAmount, expected.netPayments);
    assert.equal(data.totals.RECEIVABLE.realized.netAmount, expected.netReceipts);
    const issue = await get(categories + period(iso(date(-10))) + "&categoryId=" + pay + "&type=PAYABLE&origin=MANUAL");
    assert.equal(issue.rows.length, 1);
    assert.equal(issue.rows[0].issued.pendingAmount, "450.00");
    assert.equal(issue.rows[0].realized.grossAmount, "0.00");
  });

  const register = await db.cashRegister.create({ data: { companyId, name: "Caixa" } });
  const session = await db.cashSession.create({ data: { cashRegisterId: register.id, userId, openingAmount: "20" } });
  await db.cashMovement.create({ data: { companyId, userId, cashSessionId: session.id, amount: "10", type: "SUPPLY" } });
  await test("GET preserva títulos, históricos, cadastros, reservas e caixa", async () => {
    const options = { where: { companyId }, orderBy: { id: "asc" as const } };
    const snapshot = () => Promise.all([db.financialEntry.findMany(options), db.financialRequest.findMany(options),
      db.financialCategory.findMany(options), db.financialAccount.findMany(options), db.financialTransaction.findMany(options),
      db.financialInstallmentGroup.findMany(options), db.cashMovement.findMany(options),
      db.cashSession.findUnique({ where: { id: session.id } })]);
    const before = await snapshot();
    for (const path of paths) await get(path);
    assert.deepEqual(await snapshot(), before);
  });

  await entry(pay, "15", -1);
  await entry(receive, "12", 0, { status: "CANCELLED", cancelledAt: new Date(), cancelledById: userId, cancelReason: "Teste" });
  for (const cat of [pay, receive]) {
    const amount = cat === pay ? "23" : "42";
    const id = await entry(cat, amount, 0, { issueDate: new Date("2020-01-01") });
    const tx = await post(id, a, amount, new Date("2020-02-01T02:59:59.999Z"));
    await post(id, a, amount, new Date("2020-02-01T03:00:00Z"), tx);
  }
  const settled = await entry(pay, "0.01", 0, { status: "SETTLED", settledAmount: "0.01", issueDate: new Date("2020-01-01") });
  await post(settled, a, "0.01", new Date("2020-04-01T03:00:00Z"));
  await test("estornos em outro mês e meses vazios", async () => {
    const jan = await get(realized + period("2020-01-31"));
    assert.equal(jan.totals.netResult, "19.00");
    const feb = await get(realized + period("2020-02-01") + "&groupBy=MONTH");
    assert.equal(feb.totals.netReceipts, "-42.00");
    assert.equal(feb.totals.netPayments, "-23.00");
    assert.equal(feb.totals.netResult, "-19.00");
    const all = await get(realized + period("2020-01-31", "2020-04-01") + "&groupBy=MONTH");
    assert.deepEqual(all.series.map((s: { cumulativeNetResult: string }) => s.cumulativeNetResult),
      ["19.00", "0.00", "0.00", "-0.01"]);
    assert.equal(all.totals.netResult, "-0.01");
    assert.equal(all.series[2].transactionCount, 0);
  });
  await test("cancelados separados, liquidados e vencidos", async () => {
    const current = (await get(summary)).currentPosition;
    assert.equal(current.RECEIVABLE.cancelledCount, 1);
    assert.equal(current.RECEIVABLE.cancelledAmount, "12.00");
    assert.equal(current.PAYABLE.overdueCount, 1);
    assert.equal(current.PAYABLE.overdueAmount, "15.00");
    assert.equal(current.PAYABLE.settledCount, 1);
    assert.equal(current.PAYABLE.openCount, 2);
    assert.equal(current.PAYABLE.dueTodayCount, 1);
    const issued = (await get(categories + period(iso(date(-10))))).totals.RECEIVABLE.issued;
    assert.equal(issued.cancelledAmount, "12.00");
    assert.equal(issued.originalAmount, "1000.00");
  });
  await test("reabertos, vencidos anteriores e datas passadas", async () => {
    const result = await get(projected + range);
    assert.equal(result.priorOverdue.payable, "15.00");
    assert.equal(result.totals.receivable, "542.00");
    assert.equal(result.totals.payable, "473.00");
    const past = await get(projected + period(iso(date(-1)), iso(day)) + "&groupBy=MONTH");
    assert.equal(past.priorOverdue.entryCount, 0);
    assert.equal(past.totals.payable, "38.00");
    const future = await get(projected + period(iso(date(1))));
    assert.equal(future.priorOverdue.entryCount, 1);
    assert.equal(future.totals.netResult, "-450.00");
  });
  await test("hoje, limite de 90 dias, ordem e totais sem paginação", async () => {
    await entry(pay, "1", 90);
    await entry(pay, "2", 91);
    const today = await get(due + "?days=0");
    assert.equal(today.pagination.total, 3);
    const ids = today.rows.map((row: { id: string }) => row.id);
    assert.deepEqual(ids, [...ids].sort());
    const page = await get(due + "?days=90&type=PAYABLE&limit=1&page=3");
    assert.equal(page.rows[0].daysUntilDue, 90);
    assert.equal(page.totals.payable, "474.00");
    assert.equal(page.pagination.totalPages, 3);
  });
  await test("parcelas com centavos sem duplicar o grupo", async () => {
    const group = await db.financialInstallmentGroup.create({ data: {
      type: "PAYABLE", companyId, createdById: userId, description: "Parcelas", issueDate: day,
      firstDueDate: date(2), installmentCount: 3, totalAmount: "1000",
    } });
    for (const [i, amount] of ["333.34", "333.33", "333.33"].entries()) {
      const dueDate = date(2);
      dueDate.setUTCMonth(dueDate.getUTCMonth() + i);
      await entry(pay, amount, 2, { issueDate: day, dueDate, installmentGroupId: group.id, installmentNumber: i + 1 });
    }
    const totals = (await get(projected + period(iso(date(2)), iso(date(70))))).totals;
    assert.equal(totals.payable, "1000.00");
    assert.equal(totals.entryCount, 3);
    assert.equal((await get(summary)).currentPosition.PAYABLE.pendingAmount, "1491.00");
    const page = await get(due + "?days=90&categoryId=" + pay);
    assert.equal(page.rows[2].installmentGroupId, group.id);
    assert.equal(page.rows[2].installmentNumber, 1);
  });
  await test("agregado acima do limite individual", async () => {
    for (const amount of ["9999999999.99", "0.01"]) await entry(receive, amount, 120);
    assert.equal((await get(projected + period(iso(date(120))))).totals.receivable, "10000000000.00");
  });
  await test("divergência no histórico gera conflito sem corrigir o título", async () => {
    const bad = await db.financialCategory.create({ data: { companyId: other, name: "Teste", type: "PAYABLE" } });
    const id = await entry(bad.id, "9", 0, { companyId: other, type: "PAYABLE", status: "SETTLED", settledAmount: "9" });
    await get(summary, 409, other);
    assert.equal((await db.financialEntry.findUniqueOrThrow({ where: { id } })).status, "SETTLED");
    await get(summary);
  });
  await test("página e totais coerentes durante liquidação concorrente", async () => {
    const id = await entry(pay, "7", 3);
    const path = due + "?days=3&type=PAYABLE";
    const before = await get(path);
    const reads = () => Promise.all(Array.from({ length: 5 }, () => get(path)));
    const [responses] = await Promise.all([reads(), db.$transaction([
      db.financialEntry.update({ where: { id }, data: { status: "SETTLED", settledAmount: "7" } }),
      db.financialTransaction.create({ data: { companyId, financialEntryId: id, financialAccountId: b,
        userId, paymentMethod: "PIX", type: "SETTLEMENT", amount: "7", transactionDate: new Date() } }),
    ])]);
    const after = await get(path);
    assert.equal(before.pagination.total, after.pagination.total + 1);
    for (const response of responses) {
      const expected = response.rows.some((row: { id: string }) => row.id === id) ? before : after;
      assert.deepEqual(response.totals, expected.totals);
      assert.deepEqual(response.pagination, expected.pagination);
    }
  });
}
