import { validateReceipt } from "../utils/purchaseReceiptValidators";
import { FinancialError } from "../services/financialService";
import type { Request, Response } from "express";
import { CompanyError } from "../services/companyService";
import {
  cancelPurchase,
  confirmPurchase,
  createPurchase,
  getPurchaseDetails,
  getPurchaseItems,
  listPurchases,
  listSupplierPurchases,
  PurchaseError,
  receivePurchase,
  updateDraftPurchase,
} from "../services/purchaseService";
import {
  validateCancelPurchaseInput,
  validateCreatePurchaseInput,
  validateListPurchasesQuery,
  validateUpdatePurchaseInput,
} from "../utils/validators";

function getIdParam(req: Request): string | null {
  const rawId = req.params.id;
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
  if (error instanceof PurchaseError || error instanceof CompanyError) {
    res.status(error.statusCode).json({ error: error.message });
    return;
  }

  console.error(logContext, error);
  res.status(500).json({ error: "Erro interno do servidor." });
}

export async function create(req: Request, res: Response): Promise<void> {
  const userId = req.user?.id;
  const context = req.companyContext;
  if (!userId || !context) {
    res.status(401).json({ error: "Usuário ou contexto de empresa não autorizado." });
    return;
  }

  const validation = validateCreatePurchaseInput(req.body);
  if (!validation.valid) {
    res.status(400).json({
      error: "Dados inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const purchase = await createPurchase(context, userId, validation.data);

    res.status(201).json({
      message: "Compra registrada com sucesso.",
      purchase,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao cadastrar compra:");
  }
}

export async function list(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const validation = validateListPurchasesQuery(req.query);
  if (!validation.valid) {
    res.status(400).json({
      error: "Filtros inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const result = await listPurchases(context, validation.data);

    res.status(200).json(result);
  } catch (error) {
    handleControllerError(res, error, "Erro ao listar compras:");
  }
}

export async function getById(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const purchaseId = getIdParam(req);
  if (!purchaseId) {
    res.status(400).json({ error: "ID da compra inválido." });
    return;
  }

  try {
    const purchase = await getPurchaseDetails(context, purchaseId);

    res.status(200).json({ purchase });
  } catch (error) {
    handleControllerError(res, error, "Erro ao buscar detalhes da compra:");
  }
}

export async function getItems(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const purchaseId = getIdParam(req);
  if (!purchaseId) {
    res.status(400).json({ error: "ID da compra inválido." });
    return;
  }

  try {
    const items = await getPurchaseItems(context, purchaseId);

    res.status(200).json({ items });
  } catch (error) {
    handleControllerError(res, error, "Erro ao buscar itens da compra:");
  }
}

export async function getBySupplier(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const supplierId = getIdParam(req);
  if (!supplierId) {
    res.status(400).json({ error: "ID do fornecedor inválido." });
    return;
  }

  const validation = validateListPurchasesQuery(req.query);
  if (!validation.valid) {
    res.status(400).json({
      error: "Filtros inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const result = await listSupplierPurchases(
      context,
      supplierId,
      validation.data
    );

    res.status(200).json(result);
  } catch (error) {
    handleControllerError(
      res,
      error,
      "Erro ao buscar histórico de compras do fornecedor:"
    );
  }
}

export async function update(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const purchaseId = getIdParam(req);
  if (!purchaseId) {
    res.status(400).json({ error: "ID da compra inválido." });
    return;
  }

  const validation = validateUpdatePurchaseInput(req.body);
  if (!validation.valid) {
    res.status(400).json({
      error: "Dados inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const purchase = await updateDraftPurchase(
      context,
      purchaseId,
      validation.data
    );

    res.status(200).json({
      message: "Compra atualizada com sucesso.",
      purchase,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao atualizar compra:");
  }
}

export async function confirm(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const purchaseId = getIdParam(req);
  if (!purchaseId) {
    res.status(400).json({ error: "ID da compra inválido." });
    return;
  }

  try {
    const purchase = await confirmPurchase(context, purchaseId);

    res.status(200).json({
      message: "Compra confirmada e marcada como pendente de recebimento.",
      purchase,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao confirmar compra:");
  }
}

export async function receive(req: Request, res: Response): Promise<void> {
  const userId = req.user?.id;
  const context = req.companyContext;
  if (!userId || !context) {
    res.status(401).json({ error: "Usuário ou contexto de empresa não autorizado." });
    return;
  }

  const purchaseId = getIdParam(req);
  if (!purchaseId) {
    res.status(400).json({ error: "ID da compra inválido." });
    return;
  }

  try {
    // Um corpo com mídia incorreta não pode virar um recebimento tradicional.
    if (req.body === undefined && (req.get("Transfer-Encoding") || Number(req.get("Content-Length")) > 0)) {
      res.status(400).json({ error: "Envie o corpo em JSON." });
      return;
    }
    const input = validateReceipt(req.body, req.get("Idempotency-Key"));
    if (!input.valid || Object.keys(req.query).length) {
      res.status(400).json({ error: "Dados inválidos.", details: input.valid ? ["Consulta inválida."] : input.errors });
      return;
    }
    const result = await receivePurchase(context, userId, purchaseId, input.data);

    res.status(200).json({
      message: "Compra recebida e estoque atualizado com sucesso.",
      ...result,
    });
  } catch (error) {
    if (error instanceof FinancialError || error instanceof PurchaseError || error instanceof CompanyError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: "Erro interno do servidor." });
  }
}

export async function cancel(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const purchaseId = getIdParam(req);
  if (!purchaseId) {
    res.status(400).json({ error: "ID da compra inválido." });
    return;
  }

  const validation = validateCancelPurchaseInput(req.body);
  if (!validation.valid) {
    res.status(400).json({
      error: "Dados inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const purchase = await cancelPurchase(context, purchaseId, validation.data);

    res.status(200).json({
      message: "Compra cancelada com sucesso.",
      purchase,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao cancelar compra:");
  }
}
