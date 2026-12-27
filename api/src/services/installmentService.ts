import { createHash, randomUUID } from "node:crypto";
import { Prisma, type FinancialEntryType } from "../generated/prisma/client";
import { findReservation } from "../models/financialModel";
import * as model from "../models/installmentModel";
import { reserveEntry } from "../models/payableModel";
import { schedule, type GroupWrite } from "../utils/installmentValidators";
import type { EntryFilters } from "../utils/payableValidators";
import { authorizeCompanyAccess, type AuthorizedCompanyContext } from "./companyService";
import { FinancialError } from "./financialService";
import { authorizeEntry, businessDay, present, validateLinks } from "./payableService";

function inconsistent(): never {
  throw new FinancialError("Estrutura ou saldo do parcelamento inconsistente.", 409);
}

function describe(group: model.Group | null, today: Date, detail = true) {
  if (!group) throw new FinancialError("Parcelamento não encontrado ou sem acesso.", 404);
  const { entries, ...fields } = group;
  const { installmentCount, totalAmount, firstDueDate, issueDate } = group;
  if (installmentCount < 2 || installmentCount > 120 || entries.length !== installmentCount
    || firstDueDate < issueDate || !totalAmount.isFinite() || !totalAmount.gt(0)) inconsistent();
  const expected = schedule(totalAmount.toFixed(2), installmentCount, firstDueDate);
  const first = entries[0];
  const counts = { OPEN: 0, PARTIALLY_SETTLED: 0, CANCELLED: 0, SETTLED: 0 };
  let settled = new Prisma.Decimal(0);
  let remaining = new Prisma.Decimal(0);
  let overdue = new Prisma.Decimal(0);
  let overdueCount = 0;
  const installments = entries.map((row, i) => {
    if (row.installmentNumber !== i + 1 || !row.originalAmount.eq(expected[i].originalAmount)
      || +row.dueDate !== +expected[i].dueDate || +row.issueDate !== +issueDate
      || row.categoryId !== first.categoryId || row.supplierId !== first.supplierId
      || row.customerId !== first.customerId || row.createdById !== group.createdById
      || row.description !== group.description || row.notes !== first.notes
      || row.origin !== group.origin || row.type !== group.type || row.companyId !== group.companyId
      || row.dueDate.getUTCFullYear() > 9999) inconsistent();
    counts[row.status]++;
    const entry = present(row, today);
    settled = settled.plus(row.settledAmount);
    remaining = remaining.plus(entry.remainingAmount);
    if (entry.overdue) {
      overdueCount++;
      overdue = overdue.plus(entry.remainingAmount);
    }
    return entry;
  });
  if (counts.CANCELLED && counts.CANCELLED !== installmentCount) inconsistent();
  const cancelled = counts.CANCELLED ? totalAmount : new Prisma.Decimal(0);
  if (!settled.plus(remaining).plus(cancelled).eq(totalAmount)) inconsistent();
  const status = counts.CANCELLED ? "CANCELLED" : settled.isZero() ? "OPEN"
    : remaining.isZero() ? "SETTLED" : "PARTIALLY_SETTLED";
  return {
    ...fields, notes: first.notes, category: first.category,
    ...(group.type === "PAYABLE" && "supplier" in first ? { supplier: first.supplier } : {}),
    ...(group.type === "RECEIVABLE" && "customer" in first ? { customer: first.customer } : {}),
    issueDate: installments[0].issueDate, firstDueDate: installments[0].dueDate,
    status, totalAmount: totalAmount.toFixed(2), settledAmount: settled.toFixed(2),
    remainingAmount: remaining.toFixed(2), cancelledAmount: cancelled.toFixed(2),
    overdueAmount: overdue.toFixed(2), overdueCount, openCount: counts.OPEN,
    partiallySettledCount: counts.PARTIALLY_SETTLED, settledCount: counts.SETTLED,
    cancelledCount: counts.CANCELLED, ...(detail ? { installments } : {}),
  };
}

export async function list(context: AuthorizedCompanyContext, type: FinancialEntryType, filters: EntryFilters) {
  authorizeEntry(context, false);
  const today = businessDay();
  const [groups, total] = await model.listGroups({ companyId: context.company.id, type }, filters, today);
  const { page, limit } = filters;
  return { installmentGroups: groups.map(group => describe(group, today, false)),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

export async function details(context: AuthorizedCompanyContext, type: FinancialEntryType, id: string) {
  authorizeEntry(context, false);
  return describe(await model.findGroup({ companyId: context.company.id, type, id }), businessDay());
}

export async function save(context: AuthorizedCompanyContext, type: FinancialEntryType, write: GroupWrite) {
  authorizeEntry(context, true);
  const companyId = context.company.id;
  const { userId } = context.membership;
  const operation = (type === "PAYABLE" ? "payable" : "receivable") + ".installment." + write.action;
  const { requestId, ...payload } = write;
  const requestFingerprint = createHash("sha256").update(JSON.stringify({ operation, ...payload })).digest("hex");
  const resourceId = write.action === "create" ? randomUUID() : write.id;
  const reservation = { companyId, userId, operation, requestId, requestFingerprint, resourceId };
  const scope = { companyId, type, id: resourceId };
  const result = await reserveEntry(reservation, async tx => {
    if (write.action === "create") {
      const { data, installmentCount } = write;
      await validateLinks(tx, type, companyId, data);
      await model.insert(tx, scope, userId, data, schedule(data.originalAmount, installmentCount, data.dueDate));
    } else {
      const group = describe(await model.lockGroup(tx, scope), businessDay());
      if (group.origin !== "MANUAL" || group.status !== "OPEN" || group.openCount !== group.installmentCount) {
        throw new FinancialError("Apenas grupos manuais com todas as parcelas abertas podem ser cancelados.", 409);
      }
      const updated = await model.cancel(tx, scope, userId, write.data.reason);
      if (updated.count !== group.installmentCount) {
        throw new FinancialError("Histórico financeiro ou estado impede o cancelamento.", 409);
      }
    }
    return describe(await model.load(tx, scope), businessDay());
  });
  if (result) return result;
  const fresh = await authorizeCompanyAccess(userId, companyId);
  authorizeEntry(fresh, true);
  const prior = await findReservation(reservation);
  if (!prior) throw new Error("Reserva financeira ausente.");
  if (prior.requestFingerprint !== requestFingerprint) throw new FinancialError("Chave já utilizada com outros dados.", 409);
  return details(fresh, type, prior.resourceId);
}
