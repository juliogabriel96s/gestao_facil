import type { FinancialEntryType } from "../generated/prisma/client";
import type { ValidationResult } from "./validators";
import { validateEntryFilters, validateEntryWrite, type EntryInput } from "./payableValidators";

export type GroupWrite = { requestId: string } & (
  | { action: "create"; data: EntryInput; installmentCount: number }
  | { action: "cancel"; id: string; data: { reason: string } }
);

export function schedule(total: string, count: number, first: Date) {
  const cents = BigInt(total.replace(".", ""));
  const divisor = BigInt(count);
  const base = cents / divisor;
  return Array.from({ length: count }, (_, index) => {
    const amount = base + (index === count - 1 ? cents % divisor : 0n);
    const dueDate = new Date(first);
    dueDate.setUTCMonth(first.getUTCMonth() + index + 1, 0);
    dueDate.setUTCDate(Math.min(first.getUTCDate(), dueDate.getUTCDate()));
    return { installmentNumber: index + 1, dueDate,
      originalAmount: String(amount / 100n) + "." + String(amount % 100n).padStart(2, "0") };
  });
}

export function validateGroupWrite(type: FinancialEntryType, action: "create" | "cancel",
  id: string | undefined, key: string | undefined, body: unknown): ValidationResult<GroupWrite> {
  const invalid = (message: string): ValidationResult<never> => ({ valid: false, errors: [message] });
  if (!body || typeof body !== "object" || Array.isArray(body)) return invalid("Informe um objeto.");
  const input = body as Record<string, unknown>;
  if (action === "cancel") {
    const result = validateEntryWrite(type, action, id, key, input);
    if (!result.valid) return result;
    return result.data.action === "cancel" ? { valid: true, data: result.data } : invalid("Cancelamento inválido.");
  }
  const { totalAmount, firstDueDate, installmentCount, ...fields } = input;
  if (typeof installmentCount !== "number" || !Number.isInteger(installmentCount)
    || installmentCount < 2 || installmentCount > 120 || "originalAmount" in fields || "dueDate" in fields) {
    return invalid("Verifique os campos e informe de 2 a 120 parcelas.");
  }
  const result = validateEntryWrite(type, action, undefined, key,
    { ...fields, originalAmount: totalAmount, dueDate: firstDueDate });
  if (!result.valid) return result;
  if (result.data.action !== "create") return invalid("Operação inválida.");
  const { data, requestId } = result.data;
  const rows = schedule(data.originalAmount, installmentCount, data.dueDate);
  if (data.issueDate > data.dueDate || rows[installmentCount - 1].dueDate.getUTCFullYear() > 9999
    || rows[0].originalAmount === "0.00") return invalid("Datas ou valor insuficiente para o parcelamento.");
  return { valid: true, data: { action, data, requestId, installmentCount } };
}

export function validateGroupFilters(type: FinancialEntryType, query: Record<string, unknown>) {
  const { firstDueDateFrom, firstDueDateTo, ...rest } = query;
  if ("saleId" in rest || "purchaseId" in rest || "origin" in rest || "dueDateFrom" in rest || "dueDateTo" in rest) {
    return { valid: false as const, errors: ["Filtros inválidos."] };
  }
  return validateEntryFilters(type, { ...rest, dueDateFrom: firstDueDateFrom, dueDateTo: firstDueDateTo });
}
