import { createHash, randomUUID } from "node:crypto";
import { Prisma, UserRole } from "../generated/prisma/client";
import { findReservation } from "../models/financialModel";
import * as model from "../models/payableModel";
import type { PayableFilters, PayableInput, PayableWrite } from "../utils/payableValidators";
import { assertCompanyRole, authorizeCompanyAccess, type AuthorizedCompanyContext } from "./companyService";
import { FinancialError } from "./financialService";

const calendar = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Fortaleza", year: "numeric", month: "2-digit", day: "2-digit",
});

// A meia-noite UTC representa o DATE do PostgreSQL, não o instante da virada local.
export function businessDay(now = new Date()) {
  return new Date(calendar.format(now) + "T00:00:00.000Z");
}

export function authorizePayable(context: AuthorizedCompanyContext, writing: boolean) {
  const roles: UserRole[] = [UserRole.OWNER, UserRole.ADMIN];
  if (!writing) roles.push(UserRole.MANAGER);
  assertCompanyRole(context.membership, roles);
}

function present(row: model.Payable, today: Date) {
  const pending = row.status === "OPEN" || row.status === "PARTIALLY_SETTLED";
  const remaining = pending ? row.originalAmount.minus(row.settledAmount) : new Prisma.Decimal(0);
  return {
    ...row, originalAmount: row.originalAmount.toFixed(2), settledAmount: row.settledAmount.toFixed(2),
    remainingAmount: remaining.toFixed(2), overdue: remaining.gt(0) && row.dueDate < today,
    issueDate: row.issueDate.toISOString().slice(0, 10), dueDate: row.dueDate.toISOString().slice(0, 10),
  };
}

export async function list(context: AuthorizedCompanyContext, filters: PayableFilters) {
  authorizePayable(context, false);
  const today = businessDay();
  const [rows, total] = await model.listPayables(context.company.id, filters, today);
  const { page, limit } = filters;
  return { payables: rows.map(row => present(row, today)),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

function missing(): never {
  throw new FinancialError("Título não encontrado ou sem acesso.", 404);
}

export async function details(context: AuthorizedCompanyContext, id: string) {
  authorizePayable(context, false);
  const row = await model.findPayable(context.company.id, id);
  return present(row ?? missing(), businessDay());
}

async function validateLinks(tx: Prisma.TransactionClient, companyId: string, data: PayableInput,
  previous?: PayableInput) {
  if (data.dueDate < data.issueDate) throw new FinancialError("Vencimento anterior à emissão.", 400);
  if (data.categoryId !== previous?.categoryId) {
    const category = await model.lockCategory(tx, companyId, data.categoryId);
    if (!category) throw new FinancialError("Categoria não encontrada ou sem acesso.", 404);
    if (!category.active || category.type !== "PAYABLE") {
      throw new FinancialError("Selecione uma categoria ativa de contas a pagar.", 409);
    }
  }
  if (data.supplierId && data.supplierId !== previous?.supplierId) {
    const supplier = await model.lockSupplier(tx, companyId, data.supplierId);
    if (!supplier) throw new FinancialError("Fornecedor não encontrado ou sem acesso.", 404);
    if (!supplier.active) throw new FinancialError("Fornecedor inativo.", 409);
  }
}

export async function save(context: AuthorizedCompanyContext, write: PayableWrite) {
  authorizePayable(context, true);
  const companyId = context.company.id;
  const { userId } = context.membership;
  const operation = "payable." + write.action;
  const id = write.action === "create" ? undefined : write.id;
  const requestFingerprint = createHash("sha256")
    .update(JSON.stringify({ operation, id, data: write.data })).digest("hex");
  const reservation = { companyId, operation, userId, requestId: write.requestId,
    requestFingerprint, resourceId: id ?? randomUUID() };
  const result = await model.reservePayable(reservation, async tx => {
    if (write.action === "create") {
      await validateLinks(tx, companyId, write.data);
      return model.createPayable(tx, companyId, reservation.resourceId, userId, write.data);
    }
    const row = await model.lockPayable(tx, companyId, write.id);
    if (!row) missing();
    if (row.origin !== "MANUAL" || row.status !== "OPEN" || !row.settledAmount.isZero()
      || row.transactions.length || row.purchaseId || row.saleId || row.installmentGroupId) {
      throw new FinancialError("O estado, a origem ou o histórico do título impede esta operação.", 409);
    }
    if (write.action === "cancel") {
      return model.updatePayable(tx, companyId, write.id, {
        status: "CANCELLED", cancelledAt: new Date(), cancelledById: userId, cancelReason: write.data.reason,
      });
    }
    const previous = { ...row, originalAmount: row.originalAmount.toFixed(2) };
    await validateLinks(tx, companyId, { ...previous, ...write.data }, previous);
    return model.updatePayable(tx, companyId, write.id, write.data);
  });
  if (result) return present(result, businessDay());

  const fresh = await authorizeCompanyAccess(userId, companyId);
  authorizePayable(fresh, true);
  const prior = await findReservation(reservation);
  if (!prior) throw new Error("Reserva financeira ausente.");
  if (prior.requestFingerprint !== requestFingerprint) {
    throw new FinancialError("Chave já utilizada com dados diferentes.", 409);
  }
  return details(fresh, prior.resourceId);
}
