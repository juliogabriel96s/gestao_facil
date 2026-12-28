import type { FinancialEntryType } from "../generated/prisma/client";
import { aggregate, inconsistentPosition, snapshot, upcoming, visible, type Aggregate } from "../models/financialReportModel";
import { dayMs, iso, type Filters, type Report } from "../utils/financialReportValidators";
import type { AuthorizedCompanyContext } from "./companyService";
import { FinancialError } from "./financialService";
import { authorizeEntry } from "./payableService";

function money(cents: bigint): string {
  const digits = (cents < 0n ? -cents : cents).toString().padStart(3, "0");
  return (cents < 0n ? "-" : "") + digits.slice(0, -2) + "." + digits.slice(-2);
}

type Serialized<T> = { [K in keyof T]: T[K] extends bigint ? string : T[K] };
function serialize<T extends Record<string, bigint | number>>(values: T): Serialized<T> {
  return Object.fromEntries(Object.entries(values).map(([key, value]) =>
    [key, typeof value === "bigint" ? money(value) : value])) as Serialized<T>;
}
function count(value: bigint) {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new FinancialError("Contagem fora do intervalo seguro.", 409);
  return Number(value);
}

function realized(rows: Aggregate[]) {
  let grossReceipts = 0n, receiptReversals = 0n, grossPayments = 0n, paymentReversals = 0n;
  let settlements = 0n, reversals = 0n;
  for (const row of rows) {
    const amount = BigInt(row.amount);
    if (row.event === "SETTLEMENT") {
      settlements += row.count;
      if (row.direction === "PAYABLE") grossPayments += amount;
      else grossReceipts += amount;
    } else if (row.event === "REVERSAL") {
      reversals += row.count;
      if (row.direction === "PAYABLE") paymentReversals += amount;
      else receiptReversals += amount;
    }
  }
  const inflows = grossReceipts + paymentReversals;
  const outflows = grossPayments + receiptReversals;
  return {
    grossReceipts, receiptReversals, netReceipts: grossReceipts - receiptReversals,
    grossPayments, paymentReversals, netPayments: grossPayments - paymentReversals,
    inflows, outflows, netResult: inflows - outflows,
    settlementCount: count(settlements), reversalCount: count(reversals), transactionCount: count(settlements + reversals),
  };
}

function projected(rows: Aggregate[]) {
  let receivable = 0n, payable = 0n, entries = 0n;
  for (const row of rows) {
    const pending = BigInt(row.amount) - BigInt(row.settled);
    if (pending <= 0n) throw new FinancialError("Saldo pendente inconsistente.", 409);
    entries += row.count;
    if (row.direction === "PAYABLE") payable += pending;
    else receivable += pending;
  }
  return { receivable, payable, netResult: receivable - payable, entryCount: count(entries) };
}

function position(rows: Aggregate[]) {
  const current = {
    entryCount: 0, originalAmount: 0n, settledAmount: 0n, pendingAmount: 0n,
    overdueAmount: 0n, dueTodayAmount: 0n, futureAmount: 0n,
    openCount: 0, partiallySettledCount: 0, settledCount: 0, overdueCount: 0, dueTodayCount: 0,
    cancelledCount: 0, cancelledAmount: 0n,
  };
  for (const row of rows) {
    if (row.event === "REVERSAL" || row.event === "SETTLEMENT") continue;
    const n = count(row.count);
    const amount = BigInt(row.amount);
    if (row.event === "CANCELLED") {
      current.cancelledCount += n;
      current.cancelledAmount += amount;
      continue;
    }
    current.entryCount += n;
    current.originalAmount += amount;
    current.settledAmount += BigInt(row.settled);
    if (row.event === "SETTLED") {
      current.settledCount += n;
      continue;
    }
    if (row.event === "OPEN") current.openCount += n;
    else current.partiallySettledCount += n;
    const pending = amount - BigInt(row.settled);
    current.pendingAmount += pending;
    if (row.age === "past") {
      current.overdueCount += n;
      current.overdueAmount += pending;
    } else if (row.age === "today") {
      current.dueTodayCount += n;
      current.dueTodayAmount += pending;
    } else if (row.age === "future") current.futureAmount += pending;
  }
  if (current.originalAmount !== current.settledAmount + current.pendingAmount)
    throw new FinancialError("Posição financeira inconsistente.", 409);
  return serialize(current);
}

function category(rows: Aggregate[]) {
  const { entryCount, originalAmount, cancelledCount, cancelledAmount, settledAmount, pendingAmount } = position(rows);
  const r = realized(rows);
  return {
    issued: { issuedCount: entryCount + cancelledCount, originalAmount, cancelledCount, cancelledAmount, settledAmount, pendingAmount },
    realized: serialize({
      grossAmount: r.grossReceipts + r.grossPayments, reversedAmount: r.receiptReversals + r.paymentReversals,
      netAmount: r.netReceipts + r.netPayments, settlementCount: r.settlementCount, reversalCount: r.reversalCount,
    }),
  };
}

function byDirection<T>(rows: Aggregate[], calculate: (subset: Aggregate[]) => T): Record<FinancialEntryType, T> {
  return { PAYABLE: calculate(rows.filter(r => r.direction === "PAYABLE")),
    RECEIVABLE: calculate(rows.filter(r => r.direction === "RECEIVABLE")) };
}

function group(rows: Aggregate[]) {
  const groups = new Map<string, Aggregate[]>();
  for (const row of rows) {
    if (row.key === null) continue;
    const subset = groups.get(row.key) ?? [];
    subset.push(row);
    groups.set(row.key, subset);
  }
  return groups;
}

function flow<T extends Record<string, number | bigint> & { netResult: bigint }>(
  rows: Aggregate[], f: Filters, calculate: (subset: Aggregate[]) => T,
) {
  const groups = group(rows);
  const keys = new Set<string>();
  for (let time = Date.parse(f.startDate); time <= Date.parse(f.endDate); time += dayMs)
    keys.add(iso(new Date(time)).slice(0, f.groupBy === "DAY" ? 10 : 7));
  let cumulative = 0n;
  const series = Array.from(keys, period => {
    const values = calculate(groups.get(period) ?? []);
    cumulative += values.netResult;
    return { period, ...serialize(values), cumulativeNetResult: money(cumulative) };
  });
  return { groupBy: f.groupBy, totals: serialize(calculate(rows)), series };
}

export function readReport(context: AuthorizedCompanyContext, kind: Report, f: Filters, now: Date) {
  authorizeEntry(context, false);
  const company = context.company.id;
  const { page, limit, startDate, endDate } = f;
  const pagination = (total: number) => ({ page, limit, total, totalPages: Math.ceil(total / limit) });
  const meta = { period: { startDate, endDate }, referenceDate: f.today, generatedAt: now.toISOString(), timeZone: "America/Fortaleza" };
  return snapshot(async tx => {
    if (!await visible(tx, company, f)) throw new FinancialError("Cadastro não encontrado ou sem acesso.", 404);
    if (kind === "summary" && await inconsistentPosition(tx, company, f))
      throw new FinancialError("Histórico financeiro inconsistente.", 409);
    const rows = await aggregate(tx, company, kind, f);
    switch (kind) {
      case "summary":
        return { ...meta, currentPosition: byDirection(rows, position), realized: serialize(realized(rows)) };
      case "realized":
        return { ...meta, ...flow(rows, f, realized) };
      case "projected":
        return { ...meta, ...flow(rows.filter(r => r.key !== "prior"), f, projected),
          priorOverdue: serialize(projected(rows.filter(r => r.key === "prior"))) };
      case "upcoming": {
        const totals = serialize(projected(rows));
        return { ...meta, totals, rows: await upcoming(tx, company, f), pagination: pagination(totals.entryCount) };
      }
      default: {
        const totals = rows.filter(row => row.key === null);
        const items = Array.from(group(rows), ([id, subset]) => {
          const { name, kind: type, active } = subset[0];
          return { id, name, type, active, ...(kind === "categories" ? category(subset) : serialize(realized(subset))) };
        });
        return { ...meta, totals: kind === "categories" ? byDirection(totals, category) : serialize(realized(totals)),
          rows: items, pagination: pagination(count(rows[0]?.groups ?? 0n)) };
      }
    }
  });
}

export type ReportResponse = Awaited<ReturnType<typeof readReport>>;
