import type { PaginationQuery } from "../utils/validators";
import type { Settlement } from "../utils/payableValidators";
import db from "../config/database";
import { Prisma, type FinancialEntryType } from "../generated/prisma/client";
import type { EntryFilters, EntryInput } from "../utils/payableValidators";
import type { Reservation } from "./financialModel";

const party = { select: { id: true, name: true, active: true } };
export function relations(type: FinancialEntryType) {
  return {
    category: { select: { id: true, name: true, active: true, type: true } },
    ...(type === "PAYABLE" ? { supplier: party } : { customer: party }),
  };
}
export type Entry = Prisma.FinancialEntryGetPayload<{ include: ReturnType<typeof relations> }>;
type Tx = Prisma.TransactionClient;

export function findEntry(type: FinancialEntryType, companyId: string, id: string) {
  return db.financialEntry.findFirst({ where: { companyId, id, type }, include: relations(type) });
}

export function listEntries(type: FinancialEntryType, companyId: string, filters: EntryFilters, today: Date) {
  const { status, origin, categoryId, supplierId, customerId, overdue, search, page, limit } = filters;
  // Os CHECKs de valor e situação garantem saldo positivo nestes dois estados.
  const late: Prisma.FinancialEntryWhereInput = {
    status: { in: ["OPEN", "PARTIALLY_SETTLED"] }, dueDate: { lt: today },
  };
  const where: Prisma.FinancialEntryWhereInput = {
    companyId, type, status, origin, categoryId, supplierId, customerId, purchaseId: filters.purchaseId, saleId: filters.saleId,
    description: search ? { contains: search.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" } : undefined,
    issueDate: { gte: filters.issueDateFrom, lte: filters.issueDateTo },
    dueDate: { gte: filters.dueDateFrom, lte: filters.dueDateTo },
    AND: overdue === undefined ? undefined : overdue ? late : { NOT: late },
  };
  return db.$transaction([
    db.financialEntry.findMany({
      where, include: relations(type), take: limit, skip: (page - 1) * limit, orderBy: [{ dueDate: "asc" }, { id: "asc" }],
    }),
    db.financialEntry.count({ where }),
  ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

export function reserveEntry<T>(reservation: Reservation, apply: (tx: Tx) => Promise<T>) {
  return db.$transaction(async tx => {
    const reserved = await tx.financialRequest.createMany({ data: [reservation], skipDuplicates: true });
    return reserved.count ? apply(tx) : null;
  });
}

export async function lockEntry(tx: Tx, type: FinancialEntryType, companyId: string, id: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "FinancialEntry"
    WHERE "companyId" = ${companyId} AND id = ${id} AND type = ${type}::"FinancialEntryType" FOR UPDATE
  `;
  if (!rows.length) return null;
  return tx.financialEntry.findFirst({
    where: { companyId, id, type },
    include: { transactions: { where: { companyId }, select: { id: true }, take: 1 } },
  });
}

export async function lockCategory(tx: Tx, companyId: string, id: string) {
  const [row] = await tx.$queryRaw<{ active: boolean; type: string }[]>`
    SELECT active, type FROM "FinancialCategory"
    WHERE "companyId" = ${companyId} AND id = ${id} FOR SHARE
  `;
  return row;
}

export async function lockSupplier(tx: Tx, companyId: string, id: string) {
  const [row] = await tx.$queryRaw<{ active: boolean }[]>`
    SELECT active FROM "Supplier" WHERE "companyId" = ${companyId} AND id = ${id} FOR SHARE
  `;
  return row;
}

export async function lockCustomer(tx: Tx, companyId: string, id: string) {
  const [row] = await tx.$queryRaw<{ active: boolean }[]>`
    SELECT active FROM "Customer" WHERE "companyId" = ${companyId} AND id = ${id} FOR SHARE
  `;
  return row;
}

export function createEntry(tx: Tx, type: FinancialEntryType, companyId: string, id: string, createdById: string, input: EntryInput) {
  return tx.financialEntry.create({
    data: { ...input, id, companyId, createdById, type, origin: "MANUAL",
      status: "OPEN", settledAmount: "0.00", installmentNumber: 1 },
    include: relations(type),
  });
}

type Cancellation = { status: "CANCELLED"; cancelledAt: Date; cancelledById: string; cancelReason: string };

export function updateEntry(tx: Tx, type: FinancialEntryType, companyId: string, id: string, data: Partial<EntryInput> | Cancellation | SettlementUpdate) {
  return tx.financialEntry.update({ where: { id, companyId, type }, data, include: relations(type) });
}

type SettlementUpdate = { settledAmount: Prisma.Decimal; status: "OPEN" | "SETTLED" | "PARTIALLY_SETTLED" };

const transactionRelations = {
  cashMovement: { select: { id: true, cashSessionId: true, type: true } },
  account: { select: { id: true, name: true, type: true, active: true } },
  performedBy: { select: { user: { select: { id: true, name: true } } } },
} as const;

export function listTransactions(type: FinancialEntryType, companyId: string, financialEntryId: string,
  { page, limit }: PaginationQuery) {
  const where = { companyId, financialEntryId };
  return db.$transaction(async tx => {
    const entry = await tx.financialEntry.findFirst({
      where: { companyId, id: financialEntryId, type }, select: { id: true },
    });
    if (!entry) return null;
    const rows = await tx.financialTransaction.findMany({
      where, include: transactionRelations, take: limit, skip: (page - 1) * limit,
      orderBy: [{ transactionDate: "desc" }, { id: "desc" }],
    });
    return { rows, total: await tx.financialTransaction.count({ where }) };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

export function findPostedTransaction(companyId: string, financialEntryId: string, id: string,
  type: FinancialEntryType, reversalOfId?: string) {
  return db.financialTransaction.findFirst({
    where: { companyId, financialEntryId, id, entry: { companyId, type },
      type: reversalOfId ? "REVERSAL" : "SETTLEMENT", reversalOfId },
    include: transactionRelations,
  });
}

export function findOriginal(tx: Tx, companyId: string, financialEntryId: string, id: string) {
  return tx.financialTransaction.findFirst({
    where: { companyId, financialEntryId, id },
    select: { id: true, companyId: true, financialEntryId: true, type: true, amount: true,
      financialAccountId: true, paymentMethod: true,
      account: { select: { type: true } },
      cashMovement: transactionRelations.cashMovement,
      reversals: { where: { companyId, financialEntryId }, select: { id: true }, take: 1 } },
  });
}

export function createReversal(tx: Tx, id: string, userId: string, reason: string,
  original: NonNullable<Awaited<ReturnType<typeof findOriginal>>>) {
  const { companyId, financialEntryId, amount, paymentMethod, financialAccountId } = original;
  return tx.financialTransaction.create({
    data: { id, userId, reason, companyId, financialEntryId, amount, paymentMethod, financialAccountId,
      type: "REVERSAL", reversalOfId: original.id, reversalOfType: "SETTLEMENT", transactionDate: new Date() },
    include: transactionRelations,
  });
}

export async function netHistory(tx: Tx, companyId: string, financialEntryId: string) {
  const [row] = await tx.$queryRaw<{ net: Prisma.Decimal }[]>`
    SELECT COALESCE(SUM(CASE WHEN type = 'SETTLEMENT' THEN amount ELSE -amount END), 0) AS net
    FROM "FinancialTransaction" WHERE "companyId" = ${companyId} AND "financialEntryId" = ${financialEntryId}
  `;
  return row.net;
}

export async function lockAccount(tx: Tx, companyId: string, id: string) {
  const [row] = await tx.$queryRaw<{ active: boolean; type: string }[]>`
    SELECT active, type FROM "FinancialAccount" WHERE "companyId" = ${companyId} AND id = ${id} FOR SHARE
  `;
  return row;
}

export function createSettlement(tx: Tx, reservation: Reservation & { userId: string }, financialEntryId: string, input: Settlement) {
  const { companyId, userId, resourceId: id } = reservation;
  const { amount, paymentMethod, financialAccountId, notes } = input;
  return tx.financialTransaction.create({
    data: { companyId, userId, id, financialEntryId, amount, paymentMethod, financialAccountId, notes,
      type: "SETTLEMENT", transactionDate: new Date() },
    include: transactionRelations,
  });
}
