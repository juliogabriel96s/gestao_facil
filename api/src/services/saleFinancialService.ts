import { createHash, randomUUID } from "node:crypto";
import type { Prisma, SaleStatus } from "../generated/prisma/client";
import type { SaleFinancing } from "../models/saleModel";
import { insert } from "../models/installmentModel";
import { validRequestId } from "../utils/financialValidators";
import { text } from "../utils/payableValidators";
import { schedule } from "../utils/installmentValidators";
import type { ReceiptFinancial } from "../utils/purchaseReceiptValidators";
import type { CancelSaleInput } from "../utils/validators";
import type { AuthorizedCompanyContext } from "./companyService";
import { FinancialError } from "./financialService";
import { authorizeEntry, validateLinks } from "./payableService";

type Tx = Prisma.TransactionClient;

// A venda está travada. A chave só se torna visível no commit da operação comercial.
async function replay(tx: Tx, companyId: string, userId: string, resourceId: string,
  operation: string, requestId: string, config: object) {
  const requestFingerprint = createHash("sha256")
    .update(JSON.stringify({ companyId, operation, resourceId, config })).digest("hex");
  const key = { companyId, operation, requestId };
  const result = await tx.financialRequest.createMany({
    data: [{ ...key, userId, resourceId, requestFingerprint }], skipDuplicates: true,
  });
  if (result.count) return false;
  const prior = await tx.financialRequest.findUnique({ where: { companyId_operation_requestId: key } });
  if (prior?.resourceId !== resourceId || prior.requestFingerprint !== requestFingerprint)
    throw new FinancialError("Chave já utilizada com dados diferentes.", 409);
  return true;
}

export function financing(context: AuthorizedCompanyContext, userId: string, saleId: string,
  financial: ReceiptFinancial): SaleFinancing {
  authorizeEntry(context, true);
  const companyId = context.company.id;
  const { requestId, ...config } = financial;
  return {
    replay: tx => replay(tx, companyId, userId, saleId, "sale.finalize.financial", requestId, config),
    async prepare(tx, customerId, balance) {
      if (!customerId) throw new FinancialError("Informe o cliente na venda a prazo.", 400);
      if (!balance.isFinite() || !balance.gt(0) || balance.gt("9999999999.99"))
        throw new FinancialError("Saldo inválido para venda a prazo.", 400);
      const { categoryId, issueDate, firstDueDate, installmentCount, notes } = config;
      const data = { categoryId, issueDate, dueDate: firstDueDate, notes, customerId,
        description: "Venda " + saleId, originalAmount: balance.toFixed(2) };
      const rows = schedule(data.originalAmount, installmentCount, firstDueDate);
      if (rows[0].originalAmount === "0.00" || rows[installmentCount - 1].dueDate.getUTCFullYear() > 9999)
        throw new FinancialError("Datas ou valor insuficiente para o parcelamento.", 400);
      await validateLinks(tx, "RECEIVABLE", companyId, data);
      if (await tx.financialEntry.count({ where: { companyId, saleId } }))
        throw new FinancialError("Venda já possui títulos.", 409);
      return async () => {
        if (installmentCount === 1) {
          await tx.financialEntry.create({ data: { ...data, companyId, saleId, createdById: userId,
            type: "RECEIVABLE", origin: "SALE" } });
        } else {
          await insert(tx, { companyId, type: "RECEIVABLE", id: randomUUID() }, userId, data, rows, saleId);
        }
      };
    },
  };
}

export function cancelReceivables(context: AuthorizedCompanyContext, userId: string, saleId: string,
  input: CancelSaleInput, requestId?: string) {
  const companyId = context.company.id;
  return async (tx: Tx, state: SaleStatus) => {
    const where = { companyId, saleId, origin: "SALE", type: "RECEIVABLE" } as const;
    if (!await tx.financialEntry.findFirst({ where, select: { id: true } })) return false;
    authorizeEntry(context, true);
    if (!validRequestId(requestId)) throw new FinancialError("Idempotency-Key ausente ou inválida.", 400);
    const reason = text(input.reason, 2000);
    if (!reason)
      throw new FinancialError("Informe o motivo do cancelamento (até 2000 caracteres).", 400);
    const config = { reason, cashRefundConfirmed: input.cashRefundConfirmed === true };
    if (await replay(tx, companyId, userId, saleId, "sale.cancel.financial", requestId, config))
      return true;
    if (state !== "COMPLETED") throw new FinancialError("Venda não está concluída.", 409);

    // A consulta de histórico precisa de um novo snapshot depois de aguardar as travas.
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "FinancialEntry" WHERE "companyId" = ${companyId} AND "saleId" = ${saleId}
      ORDER BY id FOR UPDATE`;
    const entries = await tx.financialEntry.findMany({ where, orderBy: { installmentNumber: "asc" },
      select: { installmentNumber: true, installmentGroupId: true,
        installmentGroup: { select: { installmentCount: true } } } });
    const first = entries[0];
    const conflict = new FinancialError("Histórico ou situação dos títulos impede o cancelamento.", 409);
    if (!first || entries.length !== locked.length || (first.installmentGroup?.installmentCount ?? 1) !== entries.length
      || entries.some((e, i) => e.installmentGroupId !== first.installmentGroupId || e.installmentNumber !== i + 1))
      throw conflict;
    const result = await tx.financialEntry.updateMany({
      where: { ...where, status: "OPEN", settledAmount: 0, transactions: { none: { companyId } } },
      data: { status: "CANCELLED", cancelledById: userId, cancelledAt: new Date(), cancelReason: reason },
    });
    if (result.count !== locked.length) throw conflict;
    return false;
  };
}
