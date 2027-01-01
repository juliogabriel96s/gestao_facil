import { FinancialEntryStatus, type FinancialEntryType, PaymentMethod, Prisma } from "../generated/prisma/client";
import { validatePaginationQuery, type PaginationQuery, type ValidationResult } from "./validators";
import { validId, validRequestId } from "./financialValidators";

export interface EntryInput {
  description: string;
  notes?: string | null;
  originalAmount: string;
  issueDate: Date;
  dueDate: Date;
  categoryId: string;
  supplierId?: string | null;
  customerId?: string | null;
}
export type EntryWrite = { requestId: string } & (
  | { action: "create"; data: EntryInput }
  | { action: "update"; id: string; data: Partial<EntryInput> }
  | { action: "cancel"; id: string; data: { reason: string } }
);
export interface EntryFilters extends PaginationQuery {
  purchaseId?: string;
  saleId?: string;
  status?: FinancialEntryStatus;
  origin?: "MANUAL" | "PURCHASE" | "SALE";
  overdue?: boolean;
  categoryId?: string;
  supplierId?: string;
  customerId?: string;
  search?: string;
  issueDateFrom?: Date;
  issueDateTo?: Date;
  dueDateFrom?: Date;
  dueDateTo?: Date;
}

function invalid(message: string): ValidationResult<never> {
  return { valid: false, errors: [message] };
}

export function civilDate(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d$/.test(value) || value.startsWith("0000")) return;
  const day = new Date(value + "T00:00:00.000Z");
  if (Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === value) return day;
}

export function text(value: unknown, limit: number) {
  if (typeof value !== "string" || /[\0\uD800-\uDFFF]/u.test(value)) return;
  const normalized = value.trim();
  if (normalized.length && normalized.length <= limit) return normalized;
}

function money(amount: unknown): ValidationResult<string> {
  if (typeof amount !== "string" || !/^\d{1,10}(?:\.\d{1,2})?$/.test(amount)) {
    return invalid("Informe um valor decimal em texto com até 10 inteiros e 2 casas decimais.");
  }
  const decimal = new Prisma.Decimal(amount);
  if (!decimal.gt(0)) return invalid("O valor deve ser positivo.");
  return { valid: true, data: decimal.toFixed(2) };
}

export interface Reversal {
  requestId: string;
  transactionId: string;
  reason: string;
}

export function validateReversal(transactionId: unknown, requestId: string | undefined,
  body: unknown): ValidationResult<Reversal> {
  if (!validId(transactionId)) return invalid("Identificador de transação inválido.");
  if (!validRequestId(requestId)) return invalid("Idempotency-Key ausente ou inválida.");
  if (!body || typeof body !== "object" || Array.isArray(body)
    || Object.keys(body).length !== 1 || !Object.hasOwn(body, "reason")) {
    return invalid("Informe apenas o motivo do estorno.");
  }
  const reason = text((body as Record<string, unknown>).reason, 500);
  if (!reason) return invalid("Motivo do estorno inválido (até 500 caracteres).");
  return { valid: true, data: { requestId, transactionId, reason } };
}

export interface Settlement {
  requestId: string;
  amount: string;
  financialAccountId: string;
  paymentMethod: PaymentMethod;
  cashSessionId?: string;
  notes: string | null;
}

export function validateSettlement(requestId: string | undefined, body: unknown): ValidationResult<Settlement> {
  if (!validRequestId(requestId)) return invalid("Idempotency-Key ausente ou inválida.");
  if (!body || typeof body !== "object" || Array.isArray(body)
    || Object.keys(body).some(k => !["amount", "financialAccountId", "paymentMethod", "cashSessionId", "notes"].includes(k))) {
    return invalid("Corpo ou campos inválidos.");
  }
  const input = body as Record<string, unknown>;
  const amount = money(input.amount);
  if (!amount.valid) return amount;
  const { financialAccountId, cashSessionId } = input;
  if (cashSessionId !== undefined && (!validId(cashSessionId) || input.paymentMethod !== "CASH"))
    return invalid("A sessão de caixa exige identificação válida e pagamento em dinheiro.");
  if (!validId(financialAccountId)) return invalid("Conta financeira inválida.");
  const paymentMethod = Object.values(PaymentMethod).find(method => method === input.paymentMethod);
  if (!paymentMethod) return invalid("Forma de pagamento inválida.");
  const notes = input.notes == null ? null : text(input.notes, 2000);
  if (notes === undefined) return invalid("Observações inválidas (até 2000 caracteres).");
  return { valid: true, data: { requestId, amount: amount.data, financialAccountId, paymentMethod, notes, cashSessionId } };
}

export function validateHistory(query: Record<string, unknown>): ValidationResult<PaginationQuery> {
  const page = validatePaginationQuery(query);
  if (!page.valid) return page;
  if (Object.keys(query).some(k => k !== "page" && k !== "limit")
    || (page.data.page - 1) * page.data.limit > 2147483647) return invalid("Paginação inválida.");
  return page;
}

const editable = ["description", "notes", "originalAmount", "issueDate", "dueDate", "categoryId"];

export function validateEntryWrite(type: FinancialEntryType, action: EntryWrite["action"], id: string | undefined,
  requestId: string | undefined, body: unknown): ValidationResult<EntryWrite> {
  if (!validRequestId(requestId)) return invalid("Idempotency-Key ausente ou inválida.");
  if (!body || typeof body !== "object" || Array.isArray(body)) return invalid("Informe um objeto.");
  const input = body as Record<string, unknown>;
  const keys = Object.keys(input);
  if (action === "cancel") {
    const reason = text(input.reason, 500);
    if (!validId(id) || !reason || keys.length !== 1) return invalid("Informe apenas o motivo (até 500 caracteres).");
    return { valid: true, data: { action, id, requestId, data: { reason } } };
  }
  const party = type === "PAYABLE" ? "supplierId" : "customerId";
  if (!keys.length || keys.some(k => k !== party && !editable.includes(k))) return invalid("Campos inválidos.");
  // A ordem é fixa para a representação usada na idempotência.
  const data: Partial<EntryInput> = {};
  if (input.description !== undefined) {
    data.description = text(input.description, 255);
    if (!data.description) return invalid("Descrição inválida (até 255 caracteres).");
  }
  if (input.notes !== undefined || action === "create") {
    data.notes = input.notes == null ? null : text(input.notes, 2000);
    if (data.notes === undefined) return invalid("Observações inválidas (até 2000 caracteres).");
  }
  if (input.originalAmount !== undefined) {
    const amount = money(input.originalAmount);
    if (!amount.valid) return amount;
    data.originalAmount = amount.data;
  }
  for (const field of ["issueDate", "dueDate"] as const) {
    if (input[field] === undefined) continue;
    data[field] = civilDate(input[field]);
    if (!data[field]) return invalid("Data inválida. Use YYYY-MM-DD.");
  }
  if (input.categoryId !== undefined) {
    if (!validId(input.categoryId)) return invalid("Categoria inválida.");
    data.categoryId = input.categoryId;
  }
  const partyId = input[party];
  if (partyId !== undefined || action === "create") {
    if (partyId != null && !validId(partyId)) {
      return invalid(type === "PAYABLE" ? "Fornecedor inválido." : "Cliente inválido.");
    }
    data[party] = partyId ?? null;
  }
  if (action === "update") {
    if (!validId(id)) return invalid("Identificador inválido.");
    return { valid: true, data: { action, requestId, id, data } };
  }
  const { description, originalAmount, issueDate, dueDate, categoryId } = data;
  if (!description || !originalAmount || !issueDate || !dueDate || !categoryId) {
    return invalid("Informe descrição, valor, emissão, vencimento e categoria.");
  }
  return { valid: true, data: { action, requestId, data: {
    ...data, description, originalAmount, issueDate, dueDate, categoryId,
  } } };
}

const ranges = ["issueDateFrom", "issueDateTo", "dueDateFrom", "dueDateTo"] as const;
const filters = ["page", "limit", "status", "origin", "overdue", "categoryId", "search", ...ranges];

export function validateEntryFilters(type: FinancialEntryType, query: Record<string, unknown>): ValidationResult<EntryFilters> {
  const pagination = validatePaginationQuery(query);
  if (!pagination.valid) return pagination;
  const data: EntryFilters = pagination.data;
  const party = type === "PAYABLE" ? "supplierId" : "customerId";
  if (query.saleId !== undefined) {
    if (type !== "RECEIVABLE" || !validId(query.saleId) || (query.origin && query.origin !== "SALE"))
      return invalid("Filtro de venda inválido.");
    data.saleId = query.saleId;
  }
  if (query.purchaseId !== undefined) {
    if (type !== "PAYABLE" || !validId(query.purchaseId) || (query.origin && query.origin !== "PURCHASE"))
      return invalid("Filtro de compra inválido.");
    data.purchaseId = query.purchaseId;
  }
  if (Object.keys(query).some(k => k !== party && k !== "purchaseId" && k !== "saleId" && !filters.includes(k)) || (data.page - 1) * data.limit > 2147483647) {
    return invalid("Parâmetros inválidos.");
  }
  if (query.status !== undefined) {
    data.status = Object.values(FinancialEntryStatus).find(s => s === query.status);
    if (!data.status) return invalid("Situação inválida.");
  }
  if (query.origin !== undefined) {
    const commercial = type === "PAYABLE" ? "PURCHASE" : "SALE";
    if (query.origin !== "MANUAL" && query.origin !== commercial) return invalid("Origem inválida.");
    data.origin = query.origin === "MANUAL" ? "MANUAL" : commercial;
  }
  if (query.overdue !== undefined) {
    if (query.overdue !== "true" && query.overdue !== "false") return invalid("Indicador de atraso inválido.");
    data.overdue = query.overdue === "true";
  }
  if (query.search !== undefined) {
    data.search = text(query.search, 255);
    if (!data.search) return invalid("Busca inválida.");
  }
  for (const field of ["categoryId", party] as const) {
    const id = query[field];
    if (id === undefined) continue;
    if (!validId(id)) return invalid("Identificador inválido.");
    data[field] = id;
  }
  for (const field of ranges) {
    if (query[field] === undefined) continue;
    data[field] = civilDate(query[field]);
    if (!data[field]) return invalid("Data inválida.");
  }
  if ((data.issueDateFrom && data.issueDateTo && data.issueDateFrom > data.issueDateTo)
    || (data.dueDateFrom && data.dueDateTo && data.dueDateFrom > data.dueDateTo)) {
    return invalid("Intervalo de datas invertido.");
  }
  return { valid: true, data };
}
