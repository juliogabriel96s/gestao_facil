import type { PaginationQuery } from "../utils/validators";
import type { Settlement, Reversal } from "../utils/payableValidators";
import { createHash, randomUUID } from "node:crypto";
import { Prisma, UserRole, type FinancialEntryType } from "../generated/prisma/client";
import { findReservation } from "../models/financialModel";
import { availableCash, lockFinancialSession } from "../models/cashModel";
import * as model from "../models/payableModel";
import type { EntryFilters, EntryInput, EntryWrite } from "../utils/payableValidators";
import { assertCompanyRole, authorizeCompanyAccess, type AuthorizedCompanyContext } from "./companyService";
import { FinancialError } from "./financialService";

const calendar = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Fortaleza", year: "numeric", month: "2-digit", day: "2-digit",
});

// A meia-noite UTC representa o DATE do PostgreSQL, não o instante da virada local.
export function businessDay(now = new Date()) {
  return new Date(calendar.format(now) + "T00:00:00.000Z");
}

export function authorizeEntry(context: AuthorizedCompanyContext, writing: boolean) {
  const roles: UserRole[] = [UserRole.OWNER, UserRole.ADMIN];
  if (!writing) roles.push(UserRole.MANAGER);
  assertCompanyRole(context.membership, roles);
}

export function present(row: model.Entry, today: Date) {
  const pending = row.status === "OPEN" || row.status === "PARTIALLY_SETTLED";
  const remaining = pending ? row.originalAmount.minus(row.settledAmount) : new Prisma.Decimal(0);
  return {
    ...row, originalAmount: row.originalAmount.toFixed(2), settledAmount: row.settledAmount.toFixed(2),
    remainingAmount: remaining.toFixed(2), overdue: remaining.gt(0) && row.dueDate < today,
    issueDate: row.issueDate.toISOString().slice(0, 10), dueDate: row.dueDate.toISOString().slice(0, 10),
  };
}

export async function list(context: AuthorizedCompanyContext, type: FinancialEntryType, filters: EntryFilters) {
  authorizeEntry(context, false);
  const today = businessDay();
  const [rows, total] = await model.listEntries(type, context.company.id, filters, today);
  const { page, limit } = filters;
  return { [type === "PAYABLE" ? "payables" : "receivables"]: rows.map(row => present(row, today)),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

function missing(): never {
  throw new FinancialError("Título não encontrado ou sem acesso.", 404);
}

export async function details(context: AuthorizedCompanyContext, type: FinancialEntryType, id: string) {
  authorizeEntry(context, false);
  const row = await model.findEntry(type, context.company.id, id);
  return present(row ?? missing(), businessDay());
}

export async function validateLinks(tx: Prisma.TransactionClient, type: FinancialEntryType, companyId: string, data: EntryInput,
  previous?: EntryInput) {
  if (data.dueDate < data.issueDate) throw new FinancialError("Vencimento anterior à emissão.", 400);
  if (data.categoryId !== previous?.categoryId) {
    const category = await model.lockCategory(tx, companyId, data.categoryId);
    if (!category) throw new FinancialError("Categoria não encontrada ou sem acesso.", 404);
    if (!category.active || category.type !== type) {
      throw new FinancialError(type === "PAYABLE" ? "Selecione uma categoria ativa de contas a pagar."
        : "Selecione uma categoria ativa de contas a receber.", 409);
    }
  }
  if (type === "RECEIVABLE" && data.customerId && data.customerId !== previous?.customerId) {
    const customer = await model.lockCustomer(tx, companyId, data.customerId);
    if (!customer) throw new FinancialError("Cliente não encontrado ou sem acesso.", 404);
    if (!customer.active) throw new FinancialError("Cliente inativo.", 409);
  }
  if (type === "PAYABLE" && data.supplierId && data.supplierId !== previous?.supplierId) {
    const supplier = await model.lockSupplier(tx, companyId, data.supplierId);
    if (!supplier) throw new FinancialError("Fornecedor não encontrado ou sem acesso.", 404);
    if (!supplier.active) throw new FinancialError("Fornecedor inativo.", 409);
  }
}

export async function save(context: AuthorizedCompanyContext, type: FinancialEntryType, write: EntryWrite) {
  authorizeEntry(context, true);
  const companyId = context.company.id;
  const { userId } = context.membership;
  const operation = (type === "PAYABLE" ? "payable." : "receivable.") + write.action;
  const id = write.action === "create" ? undefined : write.id;
  const requestFingerprint = createHash("sha256")
    .update(JSON.stringify({ operation, id, data: write.data })).digest("hex");
  const reservation = { companyId, operation, userId, requestId: write.requestId,
    requestFingerprint, resourceId: id ?? randomUUID() };
  const result = await model.reserveEntry(reservation, async tx => {
    if (write.action === "create") {
      await validateLinks(tx, type, companyId, write.data);
      return model.createEntry(tx, type, companyId, reservation.resourceId, userId, write.data);
    }
    const row = await model.lockEntry(tx, type, companyId, write.id);
    if (!row) missing();
    if (row.origin !== "MANUAL" || row.status !== "OPEN" || !row.settledAmount.isZero()
      || row.transactions.length || row.purchaseId || row.saleId || row.installmentGroupId) {
      throw new FinancialError("O estado, a origem ou o histórico do título impede esta operação.", 409);
    }
    if (write.action === "cancel") {
      return model.updateEntry(tx, type, companyId, write.id, {
        status: "CANCELLED", cancelledAt: new Date(), cancelledById: userId, cancelReason: write.data.reason,
      });
    }
    const previous = { ...row, originalAmount: row.originalAmount.toFixed(2) };
    await validateLinks(tx, type, companyId, { ...previous, ...write.data }, previous);
    return model.updateEntry(tx, type, companyId, write.id, write.data);
  });
  if (result) return present(result, businessDay());

  const fresh = await authorizeCompanyAccess(userId, companyId);
  authorizeEntry(fresh, true);
  const prior = await findReservation(reservation);
  if (!prior) throw new Error("Reserva financeira ausente.");
  if (prior.requestFingerprint !== requestFingerprint) {
    throw new FinancialError("Chave já utilizada com dados diferentes.", 409);
  }
  return details(fresh, type, prior.resourceId);
}

function presentTransaction(row: Awaited<ReturnType<typeof model.createSettlement>>) {
  const { performedBy, ...transaction } = row;
  return { ...transaction, amount: row.amount.toFixed(2), user: performedBy.user };
}

export async function history(context: AuthorizedCompanyContext, type: FinancialEntryType, id: string,
  query: PaginationQuery) {
  authorizeEntry(context, false);
  const result = await model.listTransactions(type, context.company.id, id, query);
  if (!result) missing();
  const { rows, total } = result;
  const { page, limit } = query;
  return { transactions: rows.map(presentTransaction), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

function balanceStatus(settled: Prisma.Decimal, original: Prisma.Decimal) {
  if (!settled.isFinite() || settled.lt(0) || settled.gt(original) || !original.gt(0)) {
    throw new FinancialError("Saldo financeiro inválido.", 409);
  }
  if (settled.isZero()) return "OPEN";
  return settled.eq(original) ? "SETTLED" : "PARTIALLY_SETTLED";
}

async function prepareCash(tx: Prisma.TransactionClient, companyId: string, userId: string,
  cashSessionId: string, direction: FinancialEntryType, reversal: boolean, amount: Prisma.Decimal) {
  const session = await lockFinancialSession(tx, companyId, cashSessionId);
  if (!session) throw new FinancialError("Sessão de caixa não encontrada ou sem acesso.", 404);
  if (session.closedAt) throw new FinancialError("Sessão de caixa encerrada. A operação física foi bloqueada.", 409);
  if (session.userId !== userId) throw new FinancialError("Utilize a sessão do próprio operador.", 403);
  if (!session.active) throw new FinancialError("Caixa físico inativo.", 409);
  const type = direction === "RECEIVABLE"
    ? (reversal ? "FINANCIAL_RECEIPT_REVERSAL" : "FINANCIAL_RECEIPT")
    : (reversal ? "FINANCIAL_PAYMENT_REVERSAL" : "FINANCIAL_PAYMENT");
  if (type === "FINANCIAL_PAYMENT" || type === "FINANCIAL_RECEIPT_REVERSAL") {
    const balance = await availableCash(tx, companyId, cashSessionId, session.openingAmount);
    if (amount.gt(balance)) throw new FinancialError("Saldo físico insuficiente no caixa.", 409);
  }
  return (financialTransactionId: string) => tx.cashMovement.create({
    data: { companyId, cashSessionId, userId, financialTransactionId, type, amount, paymentMethod: "CASH" },
    select: { id: true, cashSessionId: true, type: true },
  });
}

async function reverseOriginal(tx: Prisma.TransactionClient, companyId: string, id: string,
  userId: string, resourceId: string, input: Reversal, current: Prisma.Decimal, direction: FinancialEntryType) {
  const original = await model.findOriginal(tx, companyId, id, input.transactionId);
  if (!original) throw new FinancialError("Transação não encontrada ou sem acesso.", 404);
  if (original.type !== "SETTLEMENT") throw new FinancialError("Não é possível estornar um estorno.", 409);
  if (original.reversals.length) throw new FinancialError("Liquidação já estornada.", 409);
  if (!original.amount.isFinite() || !original.amount.gt(0) || original.amount.gt(current)) {
    throw new FinancialError("Valor incompatível com o saldo liquidado.", 409);
  }
  if ((original.account.type === "PHYSICAL_CASH") !== !!original.cashMovement)
    throw new FinancialError("Vínculo físico inconsistente.", 409);
  const move = original.cashMovement
    ? await prepareCash(tx, companyId, userId, original.cashMovement.cashSessionId, direction, true, original.amount)
    : undefined;
  // A FK composta preserva a conta histórica, mesmo após desativação.
  try {
    const transaction = await model.createReversal(tx, resourceId, userId, input.reason, original);
    return { transaction, move };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"
      && String(error.meta?.target).includes("reversalOfId")) {
      throw new FinancialError("Liquidação já estornada.", 409);
    }
    throw error;
  }
}

export async function postTransaction(context: AuthorizedCompanyContext, type: FinancialEntryType, id: string,
  input: Settlement | Reversal) {
  authorizeEntry(context, true);
  const companyId = context.company.id;
  const { userId } = context.membership;
  const reversal = "transactionId" in input ? input : undefined;
  const operation = (type === "PAYABLE" ? "payable." : "receivable.")
    + (reversal ? "reversal.create" : "settlement.create");
  // A ordem dos campos das liquidações mantém compatibilidade com as reservas da Etapa 5.
  const payload = "transactionId" in input
    ? { operation, id, transactionId: input.transactionId, reason: input.reason }
    : { operation, id, amount: input.amount, financialAccountId: input.financialAccountId,
        paymentMethod: input.paymentMethod, notes: input.notes, cashSessionId: input.cashSessionId };
  const requestFingerprint = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  const reservation = { companyId, operation, userId, requestId: input.requestId, requestFingerprint, resourceId: randomUUID() };
  const result = await model.reserveEntry(reservation, async tx => {
    const row = await model.lockEntry(tx, type, companyId, id);
    if (!row) missing();
    if (row.status === "CANCELLED" || (!reversal && row.status === "SETTLED")) {
      throw new FinancialError("Título cancelado ou já liquidado.", 409);
    }
    const net = await model.netHistory(tx, companyId, id);
    if (!net.eq(row.settledAmount) || balanceStatus(net, row.originalAmount) !== row.status) {
      console.warn("Histórico financeiro inconsistente.", { companyId, financialEntryId: id });
      throw new FinancialError("Histórico financeiro inconsistente.", 409);
    }

    let transaction;
    let move: Awaited<ReturnType<typeof prepareCash>> | undefined;
    if ("transactionId" in input) {
      ({ transaction, move } = await reverseOriginal(tx, companyId, id, userId, reservation.resourceId, input, net, type));
    } else {
      const account = await model.lockAccount(tx, companyId, input.financialAccountId);
      if (!account) throw new FinancialError("Conta financeira não encontrada ou sem acesso.", 404);
      if (!account.active) throw new FinancialError("Conta financeira inativa.", 409);
      if (row.originalAmount.minus(net).lt(input.amount)) {
        throw new FinancialError("Valor superior ao saldo pendente.", 409);
      }
      if ((account.type === "PHYSICAL_CASH") !== !!input.cashSessionId)
        throw new FinancialError("A conta de caixa físico e a sessão devem ser informadas juntas.", 400);
      if (input.cashSessionId) {
        move = await prepareCash(tx, companyId, userId, input.cashSessionId, type, false, new Prisma.Decimal(input.amount));
      }
      transaction = await model.createSettlement(tx, reservation, id, input);
    }
    const settledAmount = reversal ? net.minus(transaction.amount) : net.plus(transaction.amount);
    const entry = await model.updateEntry(tx, type, companyId, id, {
      settledAmount, status: balanceStatus(settledAmount, row.originalAmount),
    });
    if (move) transaction.cashMovement = await move(transaction.id);
    return { transaction: presentTransaction(transaction), entry: present(entry, businessDay()) };
  });
  if (result) return result;

  const fresh = await authorizeCompanyAccess(userId, companyId);
  authorizeEntry(fresh, true);
  const prior = await findReservation(reservation);
  if (!prior) throw new Error("Reserva financeira ausente.");
  if (prior.requestFingerprint !== requestFingerprint) {
    throw new FinancialError("Chave já utilizada com dados diferentes.", 409);
  }
  const original = await model.findPostedTransaction(companyId, id, prior.resourceId, type, reversal?.transactionId);
  if (!original) missing();
  if (original.cashMovement && original.userId !== userId)
    throw new FinancialError("Somente o operador original pode repetir a operação física.", 403);
  return { transaction: presentTransaction(original), entry: await details(fresh, type, id) };
}
