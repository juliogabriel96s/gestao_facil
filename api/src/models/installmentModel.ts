import db from "../config/database";
import { Prisma, type FinancialEntryType } from "../generated/prisma/client";
import type { EntryFilters, EntryInput } from "../utils/payableValidators";
import { relations } from "./payableModel";

type Tx = Prisma.TransactionClient;
export type Scope = { companyId: string; type: FinancialEntryType; id: string };

function includeEntries({ companyId, type }: Omit<Scope, "id">) {
  return { entries: { where: { companyId, type }, orderBy: { installmentNumber: "asc" as const },
    include: relations(type) } };
}

export function load(tx: Tx, scope: Scope) {
  return tx.financialInstallmentGroup.findFirst({ where: scope, include: includeEntries(scope) });
}
export type Group = NonNullable<Awaited<ReturnType<typeof load>>>;

export function findGroup(scope: Scope) {
  return db.$transaction(tx => load(tx, scope), { isolationLevel: "RepeatableRead" });
}

export function listGroups(scope: Omit<Scope, "id">, f: EntryFilters, today: Date) {
  const { companyId, type } = scope;
  const { categoryId, supplierId, customerId, search, overdue, status, page, limit } = f;
  const pending: Prisma.FinancialEntryWhereInput = { status: { in: ["OPEN", "PARTIALLY_SETTLED"] } };
  const late = { ...scope, ...pending, dueDate: { lt: today } };
  const where: Prisma.FinancialInstallmentGroupWhereInput = {
    companyId, type,
    description: search ? { contains: search.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" } : undefined,
    issueDate: { gte: f.issueDateFrom, lte: f.issueDateTo },
    firstDueDate: { gte: f.dueDateFrom, lte: f.dueDateTo },
    AND: [
      categoryId || customerId || supplierId
        ? { entries: { some: { ...scope, categoryId, supplierId, customerId } } } : {},
      overdue === undefined ? {} : { entries: overdue ? { some: late } : { none: late } },
      ...(status === "PARTIALLY_SETTLED" ? [
        { entries: { some: { ...scope, settledAmount: { gt: 0 } } } },
        { entries: { some: { ...scope, ...pending } } },
      ] : status ? [{ entries: { every: { ...scope, status } } }] : []),
    ],
  };
  return db.$transaction([
    db.financialInstallmentGroup.findMany({ where, include: includeEntries(scope),
      orderBy: [{ firstDueDate: "asc" }, { id: "asc" }], skip: (page - 1) * limit, take: limit }),
    db.financialInstallmentGroup.count({ where }),
  ], { isolationLevel: "RepeatableRead" });
}

export async function insert(tx: Tx, scope: Scope, createdById: string, data: EntryInput,
  rows: { installmentNumber: number; originalAmount: string; dueDate: Date }[], documentId?: string) {
  const purchaseId = scope.type === "PAYABLE" ? documentId : undefined;
  const saleId = scope.type === "RECEIVABLE" ? documentId : undefined;
  const origin = purchaseId ? "PURCHASE" : saleId ? "SALE" : "MANUAL";
  const { originalAmount: totalAmount, dueDate: firstDueDate, ...fields } = data;
  const { companyId, type, id: installmentGroupId } = scope;
  await tx.financialInstallmentGroup.create({ data: { ...scope, origin, createdById, totalAmount,
    firstDueDate, description: data.description, issueDate: data.issueDate, installmentCount: rows.length } });
  await tx.financialEntry.createMany({ data: rows.map(row => ({
    ...fields, ...row, companyId, type, origin, purchaseId, saleId, installmentGroupId, createdById,
  })) });
}

export async function lockGroup(tx: Tx, scope: Scope) {
  const { companyId, type, id } = scope;
  const groups = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "FinancialInstallmentGroup" WHERE "companyId" = ${companyId}
      AND type = ${type}::"FinancialEntryType" AND id = ${id} FOR UPDATE`;
  if (!groups.length) return null;
  await tx.$queryRaw`SELECT id FROM "FinancialEntry" WHERE "companyId" = ${companyId}
    AND type = ${type}::"FinancialEntryType" AND "installmentGroupId" = ${id} ORDER BY id FOR UPDATE`;
  return load(tx, scope);
}

export async function cancel(tx: Tx, scope: Scope, cancelledById: string, cancelReason: string) {
  const { companyId, type, id: installmentGroupId } = scope;
  return tx.financialEntry.updateMany({
    where: { companyId, type, installmentGroupId, origin: "MANUAL", status: "OPEN", settledAmount: 0,
      transactions: { none: { companyId } } },
    data: { status: "CANCELLED", cancelledAt: new Date(), cancelledById, cancelReason },
  });
}
