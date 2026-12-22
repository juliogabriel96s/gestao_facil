import type { Request, Response } from "express";
import { CompanyError } from "../services/companyService";
import {
  getProductMovementHistory,
  getStockMovementDetails,
  listLowStockProducts,
  listStockMovements,
  registerStockAdjustment,
  registerStockEntry,
  registerStockExit,
  StockMovementError,
} from "../services/stockMovementService";
import {
  validateListStockMovementsQuery,
  validatePaginationQuery,
  validateStockAdjustmentInput,
  validateStockEntryInput,
  validateStockExitInput,
} from "../utils/validators";

function getStringParam(value: string | string[] | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function handleControllerError(
  res: Response,
  error: unknown,
  logContext: string
): void {
  if (error instanceof StockMovementError || error instanceof CompanyError) {
    res.status(error.statusCode).json({ error: error.message });
    return;
  }

  console.error(logContext, error);
  res.status(500).json({ error: "Erro interno do servidor." });
}

export async function registerEntry(req: Request, res: Response): Promise<void> {
  const userId = req.user?.id;
  const context = req.companyContext;
  if (!userId || !context) {
    res.status(401).json({ error: "Usuário ou contexto de empresa não autorizado." });
    return;
  }

  const validation = validateStockEntryInput(req.body);
  if (!validation.valid) {
    res.status(400).json({
      error: "Dados inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const result = await registerStockEntry(context, userId, validation.data);

    res.status(201).json({
      message: "Entrada de estoque registrada com sucesso.",
      ...result,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao registrar entrada de estoque:");
  }
}

export async function registerExit(req: Request, res: Response): Promise<void> {
  const userId = req.user?.id;
  const context = req.companyContext;
  if (!userId || !context) {
    res.status(401).json({ error: "Usuário ou contexto de empresa não autorizado." });
    return;
  }

  const validation = validateStockExitInput(req.body);
  if (!validation.valid) {
    res.status(400).json({
      error: "Dados inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const result = await registerStockExit(context, userId, validation.data);

    res.status(201).json({
      message: "Saída de estoque registrada com sucesso.",
      ...result,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao registrar saída de estoque:");
  }
}

export async function registerAdjustment(
  req: Request,
  res: Response
): Promise<void> {
  const userId = req.user?.id;
  const context = req.companyContext;
  if (!userId || !context) {
    res.status(401).json({ error: "Usuário ou contexto de empresa não autorizado." });
    return;
  }

  const validation = validateStockAdjustmentInput(req.body);
  if (!validation.valid) {
    res.status(400).json({
      error: "Dados inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const result = await registerStockAdjustment(context, userId, validation.data);

    if (!result.adjusted) {
      res.status(200).json({
        message:
          "Nenhuma diferença encontrada. O estoque já está igual à quantidade informada.",
        ...result,
      });
      return;
    }

    res.status(201).json({
      message: "Ajuste de estoque registrado com sucesso.",
      ...result,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao registrar ajuste de estoque:");
  }
}

export async function listMovements(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const validation = validateListStockMovementsQuery(req.query);
  if (!validation.valid) {
    res.status(400).json({
      error: "Filtros inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const result = await listStockMovements(context, validation.data);

    res.status(200).json(result);
  } catch (error) {
    handleControllerError(res, error, "Erro ao listar movimentações de estoque:");
  }
}

export async function getMovementById(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const movementId = getStringParam(req.params.id);
  if (!movementId) {
    res.status(400).json({ error: "ID da movimentação inválido." });
    return;
  }

  try {
    const movement = await getStockMovementDetails(context, movementId);

    res.status(200).json({ movement });
  } catch (error) {
    handleControllerError(res, error, "Erro ao buscar detalhes da movimentação:");
  }
}

export async function getProductHistory(
  req: Request,
  res: Response
): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const productId = getStringParam(req.params.productId);
  if (!productId) {
    res.status(400).json({ error: "ID do produto inválido." });
    return;
  }

  const validation = validatePaginationQuery(req.query);
  if (!validation.valid) {
    res.status(400).json({
      error: "Parâmetros de paginação inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const result = await getProductMovementHistory(
      context,
      productId,
      validation.data
    );

    res.status(200).json(result);
  } catch (error) {
    handleControllerError(
      res,
      error,
      "Erro ao buscar histórico de movimentações do produto:"
    );
  }
}

export async function getLowStock(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  try {
    const products = await listLowStockProducts(context);

    res.status(200).json({ products });
  } catch (error) {
    handleControllerError(res, error, "Erro ao consultar produtos com estoque baixo:");
  }
}
