import { Prisma } from "../generated/prisma/client";
import type { Request, Response } from "express";
import { CompanyError } from "../services/companyService";
import {
  addSalePayment,
  cancelSale,
  createSale,
  finalizeSale,
  getSaleDetails,
  listCustomerSales,
  listSalePayments,
  listSales,
  SaleError,
  updateDraftSale,
} from "../services/saleService";
import {
  validateCancelSaleInput,
  validateCreateSaleInput,
  validateCreateSalePaymentInput,
  validateListSalesQuery,
  validateUpdateSaleInput,
} from "../utils/validators";
import { FinancialError } from "../services/financialService";
import { validateReceipt } from "../utils/purchaseReceiptValidators";

function getIdParam(req: Request, paramName = "id"): string | null {
  const rawId = req.params[paramName];
  if (typeof rawId !== "string") {
    return null;
  }

  const trimmed = rawId.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function handleControllerError(
  res: Response,
  error: unknown,
  logContext: string
): void {
  if (error instanceof FinancialError || error instanceof SaleError || error instanceof CompanyError) {
    res.status(error.statusCode).json({ error: error.message });
    return;
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) {
    res.status(409).json({ error: "Requisição duplicada ou conflito de operações." });
    return;
  }
  console.error(logContext);
  res.status(500).json({ error: "Erro interno do servidor." });
}

export async function create(req: Request, res: Response): Promise<void> {
  const userId = req.user?.id;
  const context = req.companyContext;
  if (!userId || !context) {
    res.status(401).json({ error: "Usuário ou contexto de empresa não autorizado." });
    return;
  }

  const validation = validateCreateSaleInput(req.body);
  if (!validation.valid) {
    res.status(400).json({
      error: "Dados inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const sale = await createSale(context, userId, validation.data);

    res.status(201).json({
      message: "Venda registrada como rascunho.",
      sale,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao cadastrar venda:");
  }
}

export async function list(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const validation = validateListSalesQuery(req.query);
  if (!validation.valid) {
    res.status(400).json({
      error: "Filtros inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const result = await listSales(context, validation.data);

    res.status(200).json(result);
  } catch (error) {
    handleControllerError(res, error, "Erro ao listar vendas:");
  }
}

export async function getById(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const saleId = getIdParam(req);
  if (!saleId) {
    res.status(400).json({ error: "ID da venda inválido." });
    return;
  }

  try {
    const sale = await getSaleDetails(context, saleId);

    res.status(200).json({ sale });
  } catch (error) {
    handleControllerError(res, error, "Erro ao buscar detalhes da venda:");
  }
}

export async function getByCustomer(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const customerId = getIdParam(req);
  if (!customerId) {
    res.status(400).json({ error: "ID do cliente inválido." });
    return;
  }

  const validation = validateListSalesQuery(req.query);
  if (!validation.valid) {
    res.status(400).json({
      error: "Filtros inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const result = await listCustomerSales(context, customerId, validation.data);

    res.status(200).json(result);
  } catch (error) {
    handleControllerError(
      res,
      error,
      "Erro ao buscar histórico de vendas do cliente:"
    );
  }
}

export async function update(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const saleId = getIdParam(req);
  if (!saleId) {
    res.status(400).json({ error: "ID da venda inválido." });
    return;
  }

  const validation = validateUpdateSaleInput(req.body);
  if (!validation.valid) {
    res.status(400).json({
      error: "Dados inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const sale = await updateDraftSale(context, saleId, validation.data);

    res.status(200).json({
      message: "Venda atualizada com sucesso.",
      sale,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao atualizar venda:");
  }
}

export async function finalize(req: Request, res: Response): Promise<void> {
  const userId = req.user?.id;
  const context = req.companyContext;
  if (!userId || !context) {
    res.status(401).json({ error: "Usuário ou contexto de empresa não autorizado." });
    return;
  }

  const saleId = getIdParam(req);
  if (!saleId) {
    res.status(400).json({ error: "ID da venda inválido." });
    return;
  }

  const validation = validateReceipt(req.body, req.get("Idempotency-Key"), "generateReceivable");
  if (!validation.valid) {
    res.status(400).json({ error: "Dados inválidos.", details: validation.errors });
    return;
  }
  try {
    const result = await finalizeSale(context, userId, saleId, validation.data);

    res.status(200).json({
      message: "Venda finalizada e estoque atualizado com sucesso.",
      ...result,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao finalizar venda:");
  }
}

export async function cancel(req: Request, res: Response): Promise<void> {
  const userId = req.user?.id;
  const context = req.companyContext;
  if (!userId || !context) {
    res.status(401).json({ error: "Usuário ou contexto de empresa não autorizado." });
    return;
  }

  const saleId = getIdParam(req);
  if (!saleId) {
    res.status(400).json({ error: "ID da venda inválido." });
    return;
  }

  const validation = validateCancelSaleInput(req.body);
  if (!validation.valid) {
    res.status(400).json({
      error: "Dados inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const result = await cancelSale(context, userId, saleId, validation.data, req.get("Idempotency-Key"));

    res.status(200).json({
      message: result.stockRestored
        ? "Venda cancelada e estoque devolvido com sucesso."
        : "Venda em rascunho cancelada com sucesso.",
      ...result,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao cancelar venda:");
  }
}

export async function createPayment(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const saleId = getIdParam(req);
  if (!saleId) {
    res.status(400).json({ error: "ID da venda inválido." });
    return;
  }

  const validation = validateCreateSalePaymentInput(req.body);
  if (!validation.valid) {
    res.status(400).json({
      error: "Dados inválidos.",
      details: validation.errors,
    });
    return;
  }

  validation.data.requestId = req.get("Idempotency-Key");

  try {
    const result = await addSalePayment(context, saleId, validation.data);

    res.status(201).json({
      message: "Pagamento registrado com sucesso.",
      ...result,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao registrar pagamento da venda:");
  }
}

export async function getPayments(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const saleId = getIdParam(req);
  if (!saleId) {
    res.status(400).json({ error: "ID da venda inválido." });
    return;
  }

  try {
    const payments = await listSalePayments(context, saleId);

    res.status(200).json({ payments });
  } catch (error) {
    handleControllerError(res, error, "Erro ao listar pagamentos da venda:");
  }
}
