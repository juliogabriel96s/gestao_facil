import db from "../config/database";
import { Prisma, type FinancialEntryType } from "../generated/prisma/client";
import type { EntryFilters, EntryInput } from "../utils/payableValidators";
import type { Reservation } from "./financialModel";

const party = { select: { id: true, name: true, active: true } };
function relations(type: FinancialEntryType) {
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
    companyId, type, status, origin, categoryId, supplierId, customerId,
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

export function reserveEntry(reservation: Reservation, apply: (tx: Tx) => Promise<Entry>) {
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

export function updateEntry(tx: Tx, type: FinancialEntryType, companyId: string, id: string, data: Partial<EntryInput> | Cancellation) {
  return tx.financialEntry.update({ where: { id, companyId, type }, data, include: relations(type) });
}
