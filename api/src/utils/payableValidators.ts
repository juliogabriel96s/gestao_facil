import { FinancialEntryStatus, Prisma } from "../generated/prisma/client";
import { validatePaginationQuery, type PaginationQuery, type ValidationResult } from "./validators";
import { validId, validRequestId } from "./financialValidators";

export interface PayableInput {
  description: string;
  notes?: string | null;
  originalAmount: string;
  issueDate: Date;
  dueDate: Date;
  categoryId: string;
  supplierId?: string | null;
}
export type PayableWrite = { requestId: string } & (
  | { action: "create"; data: PayableInput }
  | { action: "update"; id: string; data: Partial<PayableInput> }
  | { action: "cancel"; id: string; data: { reason: string } }
);
export interface PayableFilters extends PaginationQuery {
  status?: FinancialEntryStatus;
  origin?: "MANUAL" | "PURCHASE";
  overdue?: boolean;
  categoryId?: string;
  supplierId?: string;
  search?: string;
  issueDateFrom?: Date;
  issueDateTo?: Date;
  dueDateFrom?: Date;
  dueDateTo?: Date;
}

function invalid(message: string): ValidationResult<never> {
  return { valid: false, errors: [message] };
}

function civilDate(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d$/.test(value) || value.startsWith("0000")) return;
  const day = new Date(value + "T00:00:00.000Z");
  if (Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === value) return day;
}

function text(value: unknown, limit: number) {
  if (typeof value !== "string" || /[\0\uD800-\uDFFF]/u.test(value)) return;
  const normalized = value.trim();
  if (normalized.length && normalized.length <= limit) return normalized;
}

const editable = ["description", "notes", "originalAmount", "issueDate", "dueDate", "categoryId", "supplierId"];

export function validatePayableWrite(action: PayableWrite["action"], id: string | undefined,
  requestId: string | undefined, body: unknown): ValidationResult<PayableWrite> {
  if (!validRequestId(requestId)) return invalid("Idempotency-Key ausente ou inválida.");
  if (!body || typeof body !== "object" || Array.isArray(body)) return invalid("Informe um objeto.");
  const input = body as Record<string, unknown>;
  const keys = Object.keys(input);
  if (action === "cancel") {
    const reason = text(input.reason, 500);
    if (!validId(id) || !reason || keys.length !== 1) return invalid("Informe apenas o motivo (até 500 caracteres).");
    return { valid: true, data: { action, id, requestId, data: { reason } } };
  }
  if (!keys.length || keys.some(k => !editable.includes(k))) return invalid("Campos inválidos.");
  // A ordem é fixa para a representação usada na idempotência.
  const data: Partial<PayableInput> = {};
  if (input.description !== undefined) {
    data.description = text(input.description, 255);
    if (!data.description) return invalid("Descrição inválida (até 255 caracteres).");
  }
  if (input.notes !== undefined || action === "create") {
    data.notes = input.notes == null ? null : text(input.notes, 2000);
    if (data.notes === undefined) return invalid("Observações inválidas (até 2000 caracteres).");
  }
  if (input.originalAmount !== undefined) {
    const amount = input.originalAmount;
    if (typeof amount !== "string" || !/^\d{1,10}(?:\.\d{1,2})?$/.test(amount)) {
      return invalid("Informe um valor decimal em texto com até 10 inteiros e 2 casas decimais.");
    }
    const decimal = new Prisma.Decimal(amount);
    if (!decimal.gt(0)) return invalid("O valor deve ser positivo.");
    data.originalAmount = decimal.toFixed(2);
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
  if (input.supplierId !== undefined || action === "create") {
    if (input.supplierId != null && !validId(input.supplierId)) return invalid("Fornecedor inválido.");
    data.supplierId = input.supplierId ?? null;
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
const filters = ["page", "limit", "status", "origin", "overdue", "categoryId", "supplierId", "search", ...ranges];

export function validatePayableFilters(query: Record<string, unknown>): ValidationResult<PayableFilters> {
  const pagination = validatePaginationQuery(query);
  if (!pagination.valid) return pagination;
  const data: PayableFilters = pagination.data;
  if (Object.keys(query).some(k => !filters.includes(k)) || (data.page - 1) * data.limit > 2147483647) {
    return invalid("Parâmetros inválidos.");
  }
  if (query.status !== undefined) {
    data.status = Object.values(FinancialEntryStatus).find(s => s === query.status);
    if (!data.status) return invalid("Situação inválida.");
  }
  if (query.origin !== undefined) {
    if (query.origin !== "MANUAL" && query.origin !== "PURCHASE") return invalid("Origem inválida.");
    data.origin = query.origin;
  }
  if (query.overdue !== undefined) {
    if (query.overdue !== "true" && query.overdue !== "false") return invalid("Indicador de atraso inválido.");
    data.overdue = query.overdue === "true";
  }
  if (query.search !== undefined) {
    data.search = text(query.search, 255);
    if (!data.search) return invalid("Busca inválida.");
  }
  for (const field of ["categoryId", "supplierId"] as const) {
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
