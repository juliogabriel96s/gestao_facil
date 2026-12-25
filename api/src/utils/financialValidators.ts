import { FinancialAccountType, FinancialEntryType } from "../generated/prisma/client";
import { validatePaginationQuery, type PaginationQuery, type ValidationResult } from "./validators";

export type Resource = "category" | "account";
export type Action = "create" | "update" | "activate" | "deactivate";
type Kind = FinancialEntryType | FinancialAccountType;
export interface Filters extends PaginationQuery {
  search?: string;
  active?: boolean;
  type?: Kind;
}
export interface Changes {
  name?: string;
  description?: string | null;
  type?: Kind;
}
export interface Write {
  requestId: string;
  action: Action;
  id?: string;
  changes: Changes;
}

function invalid(message: string): ValidationResult<never> {
  return { valid: false, errors: [message] };
}

function validType(resource: Resource, value: unknown): value is Kind {
  const types: string[] = Object.values(resource === "category" ? FinancialEntryType : FinancialAccountType);
  return typeof value === "string" && types.includes(value);
}

function clean(value: unknown): string | undefined {
  if (typeof value !== "string" || /[\0\uD800-\uDFFF]/u.test(value)) return undefined;
  return value.trim().replace(/\s+/g, " ");
}

export function validId(id: unknown): id is string {
  return typeof id === "string" && /^(?:c[a-z0-9]{24}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/.test(id);
}

export function validateFilters(resource: Resource, query: Record<string, unknown>): ValidationResult<Filters> {
  const pagination = validatePaginationQuery(query);
  if (!pagination.valid) return pagination;
  const data: Filters = pagination.data;
  if (Object.keys(query).some(k => !["page", "limit", "search", "active", "type"].includes(k))
    || (data.page - 1) * data.limit > 2147483647) return invalid("Parâmetros de consulta inválidos.");
  if (query.search !== undefined) {
    data.search = clean(query.search);
    if (!data.search || data.search.length > 120) return invalid("Busca inválida.");
  }
  if (query.type !== undefined) {
    if (!validType(resource, query.type)) return invalid("Tipo inválido.");
    data.type = query.type;
  }
  if (query.active !== undefined) {
    if (query.active !== "true" && query.active !== "false") return invalid("Situação inválida.");
    data.active = query.active === "true";
  }
  return { valid: true, data };
}

export function validRequestId(value: string | undefined): value is string {
  return !!value && /^[a-zA-Z0-9._:-]{1,128}$/.test(value);
}

export function validateWrite(resource: Resource, action: Action, id: string | undefined,
  requestId: string | undefined, body: unknown): ValidationResult<Write> {
  if (!validRequestId(requestId)) {
    return invalid("Idempotency-Key obrigatória ou inválida.");
  }
  const status = action === "activate" || action === "deactivate";
  if (status && body === undefined) body = {};
  if (!body || typeof body !== "object" || Array.isArray(body)
    || Object.keys(body).some(k => status || !["name", "description", "type"].includes(k))) {
    return invalid("Corpo ou campos inválidos.");
  }
  const { name, description, type } = body as Record<string, unknown>;
  const changes: Changes = {};
  if (action === "create" || name !== undefined) {
    changes.name = clean(name);
    if (!changes.name || changes.name.length > 120) return invalid("Informe um nome de até 120 caracteres.");
  }
  if (action === "create" || description !== undefined) {
    const value = description == null ? "" : clean(description);
    if (value === undefined || value.length > 500) return invalid("Descrição inválida. Limite de 500 caracteres.");
    changes.description = value || null;
  }
  if (action === "create" || type !== undefined) {
    if (!validType(resource, type)) return invalid("Tipo inválido.");
    changes.type = type;
  }
  if (!status && !Object.keys(changes).length) return invalid("Informe pelo menos um campo.");
  return { valid: true, data: { action, changes, id, requestId } };
}
