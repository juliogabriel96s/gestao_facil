import db from "../config/database";
import { Prisma, type FinancialAccountType, type FinancialEntryType } from "../generated/prisma/client";
import type { Resource, Filters, Write } from "../utils/financialValidators";

export function findResource(resource: Resource, companyId: string, id: string) {
  const where = { id, companyId };
  return resource === "category"
    ? db.financialCategory.findFirst({ where })
    : db.financialAccount.findFirst({ where });
}

export async function listResources(resource: Resource, companyId: string, filters: Filters) {
  const { page, limit, active, search, type } = filters;
  const where = {
    companyId, active,
    name: search ? { contains: search.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const } : undefined,
  };
  const options = {
    take: limit, skip: (page - 1) * limit,
    orderBy: [{ name: "asc" as const }, { id: "asc" as const }],
  };
  const snapshot = { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead };
  if (resource === "category") {
    const filter = { ...where, type: type as FinancialEntryType | undefined };
    return db.$transaction([
      db.financialCategory.findMany({ ...options, where: filter }),
      db.financialCategory.count({ where: filter }),
    ], snapshot);
  }
  const filter = { ...where, type: type as FinancialAccountType | undefined };
  return db.$transaction([
    db.financialAccount.findMany({ ...options, where: filter }),
    db.financialAccount.count({ where: filter }),
  ], snapshot);
}

export type Reservation = Required<Pick<Prisma.FinancialRequestUncheckedCreateInput,
  "companyId" | "userId" | "operation" | "requestId" | "resourceId" | "requestFingerprint">>;

export function findReservation({ companyId, operation, requestId }: Reservation) {
  return db.financialRequest.findUnique({
    where: { companyId_operation_requestId: { companyId, operation, requestId } },
  });
}

export function persistResource(resource: Resource, write: Write, reservation: Reservation,
  checkHistory: (linked: boolean | null) => void) {
  return db.$transaction(async tx => {
    const reserved = await tx.financialRequest.createMany({ data: [reservation], skipDuplicates: true });
    if (!reserved.count) return null;

    const { companyId, resourceId: id } = reservation;
    const where = { companyId, id };
    const { action, changes } = write;
    const { name, description, type } = changes;
    if (action === "create") {
      const data = { ...where, name: name!, description, active: true };
      return resource === "category"
        ? tx.financialCategory.create({ data: { ...data, type: type as FinancialEntryType } })
        : tx.financialAccount.create({ data: { ...data, type: type as FinancialAccountType } });
    }

    const table = resource === "category" ? Prisma.sql`"FinancialCategory"` : Prisma.sql`"FinancialAccount"`;
    const [current] = await tx.$queryRaw<{ type: string }[]>`
      SELECT type FROM ${table} WHERE "companyId" = ${companyId} AND id = ${id} FOR UPDATE
    `;
    if (!current) checkHistory(null);
    if (type && type !== current.type) {
      const linked = resource === "category"
        ? await tx.financialEntry.findFirst({ where: { companyId, categoryId: id }, select: { id: true } })
        : await tx.financialTransaction.findFirst({
            where: { companyId, financialAccountId: id }, select: { id: true },
          });
      checkHistory(Boolean(linked));
    }
    const active = action === "update" ? undefined : action === "activate";
    const data = { name, description, active };
    return resource === "category"
      ? tx.financialCategory.update({ where, data: { ...data, type: type as FinancialEntryType | undefined } })
      : tx.financialAccount.update({ where, data: { ...data, type: type as FinancialAccountType | undefined } });
  });
}
