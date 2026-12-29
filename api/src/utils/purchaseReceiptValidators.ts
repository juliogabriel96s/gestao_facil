import { validId, validRequestId } from "./financialValidators";
import { civilDate, text } from "./payableValidators";
import type { ValidationResult } from "./validators";

export interface ReceiptFinancial {
  requestId: string;
  categoryId: string;
  issueDate: Date;
  firstDueDate: Date;
  installmentCount: number;
  notes: string | null;
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function validateReceipt(body: unknown, key: string | undefined,
  flag: "generatePayable" | "generateReceivable" = "generatePayable"): ValidationResult<ReceiptFinancial | null> {
  const invalid = (message: string): ValidationResult<never> => ({ valid: false, errors: [message] });
  const traditional = { valid: true as const, data: null };
  if (body === undefined || (object(body) && !Object.keys(body).length)) return traditional;
  if (!object(body) || Object.keys(body).length !== 1 || !object(body.financial))
    return invalid("Informe apenas a configuração financeira.");
  const f = body.financial;
  if (f[flag] === false && Object.keys(f).length === 1) return traditional;
  const allowed = [flag, "categoryId", "issueDate", "firstDueDate", "installmentCount", "notes"];
  if (f[flag] !== true || Object.keys(f).some(k => !allowed.includes(k)))
    return invalid("Configuração financeira inválida.");
  if (!validRequestId(key)) return invalid("Idempotency-Key ausente ou inválida.");
  const { categoryId, installmentCount } = f;
  if (!validId(categoryId)) return invalid("Categoria inválida.");
  if (typeof installmentCount !== "number" || !Number.isInteger(installmentCount)
    || installmentCount < 1 || installmentCount > 120) return invalid("Informe de 1 a 120 parcelas.");
  const issueDate = civilDate(f.issueDate);
  const firstDueDate = civilDate(f.firstDueDate);
  if (!issueDate || !firstDueDate || firstDueDate < issueDate) return invalid("Emissão ou vencimento inválido.");
  const notes = f.notes == null ? null : text(f.notes, 2000);
  if (notes === undefined) return invalid("Observações inválidas (até 2000 caracteres).");
  return { valid: true, data: { requestId: key, categoryId, issueDate, firstDueDate, installmentCount, notes } };
}
