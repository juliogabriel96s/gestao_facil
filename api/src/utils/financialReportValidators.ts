import { FinancialAccountType, FinancialEntryOrigin, FinancialEntryType, PaymentMethod } from "../generated/prisma/client";
import { validId } from "./financialValidators";
import { civilDate } from "./payableValidators";
import { validatePaginationQuery, type ValidationResult } from "./validators";

const period = ["startDate", "endDate"];
const payment = ["financialAccountId", "paymentMethod"];
const pages = ["page", "limit"];
const allowed = {
  summary: period,
  realized: [...period, "groupBy", ...payment],
  projected: [...period, "groupBy"],
  upcoming: ["days", "type", ...pages],
  accounts: [...period, ...payment, "accountType", ...pages],
  categories: [...period, "type", ...pages],
};
export type Report = keyof typeof allowed;
export interface Filters {
  startDate: string;
  endDate: string;
  today: string;
  groupBy: "DAY" | "MONTH";
  page: number;
  limit: number;
  categoryId?: string;
  financialAccountId?: string;
  type?: FinancialEntryType;
  origin?: FinancialEntryOrigin;
  accountType?: FinancialAccountType;
  paymentMethod?: PaymentMethod;
}
const enums: Record<string, string[]> = {
  type: Object.values(FinancialEntryType), origin: Object.values(FinancialEntryOrigin),
  accountType: Object.values(FinancialAccountType), paymentMethod: Object.values(PaymentMethod),
  groupBy: ["DAY", "MONTH"],
};
export const dayMs = 86400000;
export const iso = (date: Date) => date.toISOString().slice(0, 10);

export function validateReport(kind: Report, input: Record<string, unknown>, date: Date): ValidationResult<Filters> {
  const invalid: ValidationResult<never> = { valid: false, errors: ["Filtros ou período inválidos."] };
  const fields = [...allowed[kind], "categoryId", "origin"];
  for (const [key, value] of Object.entries(input)) {
    if (!fields.includes(key) || typeof value !== "string" || !value
      || (enums[key] && !enums[key].includes(value))
      || (key.endsWith("Id") && !validId(value))
      || (["page", "limit", "days"].includes(key) && !/^(0|[1-9]\d*)$/.test(value))) return invalid;
  }
  const pagination = validatePaginationQuery(input);
  if (!pagination.valid) return pagination;
  const { page, limit } = pagination.data;
  if ((page - 1) * limit > 2147483647) return invalid;
  const today = iso(date);
  const forward = kind === "projected" || kind === "upcoming";
  const days = Number(input.days ?? 30);
  if (days > 90 || (input.startDate === undefined) !== (input.endDate === undefined)) return invalid;
  const start = civilDate(input.startDate ?? (forward ? today : today.slice(0, 8) + "01"));
  const end = civilDate(input.endDate ?? (forward ? iso(new Date(date.getTime() + days * dayMs)) : today));
  if (!start || !end || end < start || end.getTime() - start.getTime() >= 366 * dayMs) return invalid;
  return { valid: true, data: { groupBy: "DAY", ...input, page, limit, today,
    startDate: iso(start), endDate: iso(end) } };
}
