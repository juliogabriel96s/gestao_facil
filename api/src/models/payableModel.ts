import db from "../config/database";
import { Prisma } from "../generated/prisma/client";
import type { PayableFilters, PayableInput } from "../utils/payableValidators";
import type { Reservation } from "./financialModel";

const include = {
  category: { select: { id: true, name: true, active: true, type: true } },
  supplier: { select: { id: true, name: true, active: true } },
};
export type Payable = Prisma.FinancialEntryGetPayload<{ include: typeof include }>;
type Tx = Prisma.TransactionClient;

export function findPayable(companyId: string, id: string) {
  return db.financialEntry.findFirst({ where: { companyId, id, type: "PAYABLE" }, include });
}

export function listPayables(companyId: string, filters: PayableFilters, today: Date) {
  const { status, origin, categoryId, supplierId, overdue, search, page, limit } = filters;
  // Os CHECKs de valor e situação garantem saldo positivo nestes dois estados.
  const late: Prisma.FinancialEntryWhereInput = {
    status: { in: ["OPEN", "PARTIALLY_SETTLED"] }, dueDate: { lt: today },
  };
  const where: Prisma.FinancialEntryWhereInput = {
    companyId, type: "PAYABLE", status, origin, categoryId, supplierId,
    description: search ? { contains: search.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" } : undefined,
    issueDate: { gte: filters.issueDateFrom, lte: filters.issueDateTo },
    dueDate: { gte: filters.dueDateFrom, lte: filters.dueDateTo },
    AND: overdue === undefined ? undefined : overdue ? late : { NOT: late },
  };
  return db.$transaction([
    db.financialEntry.findMany({
      where, include, take: limit, skip: (page - 1) * limit, orderBy: [{ dueDate: "asc" }, { id: "asc" }],
    }),
    db.financialEntry.count({ where }),
  ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

export function reservePayable(reservation: Reservation, apply: (tx: Tx) => Promise<Payable>) {
  return db.$transaction(async tx => {
    const reserved = await tx.financialRequest.createMany({ data: [reservation], skipDuplicates: true });
    return reserved.count ? apply(tx) : null;
  });
}

export async function lockPayable(tx: Tx, companyId: string, id: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "FinancialEntry"
    WHERE "companyId" = ${companyId} AND id = ${id} AND type = 'PAYABLE' FOR UPDATE
  `;
  if (!rows.length) return null;
  return tx.financialEntry.findFirst({
    where: { companyId, id, type: "PAYABLE" },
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

export function createPayable(tx: Tx, companyId: string, id: string, createdById: string, input: PayableInput) {
  return tx.financialEntry.create({
    data: { ...input, id, companyId, createdById, type: "PAYABLE", origin: "MANUAL",
      status: "OPEN", settledAmount: "0.00", installmentNumber: 1 },
    include,
  });
}

type Cancellation = { status: "CANCELLED"; cancelledAt: Date; cancelledById: string; cancelReason: string };

export function updatePayable(tx: Tx, companyId: string, id: string, data: Partial<PayableInput> | Cancellation) {
  return tx.financialEntry.update({ where: { id, companyId, type: "PAYABLE" }, data, include });
}
