import type { Request, Response } from "express";
import { CompanyError } from "../services/companyService";
import {
  activateProduct,
  createProduct,
  deactivateProduct,
  getProductDetails,
  listProducts,
  ProductError,
  updateProduct,
} from "../services/productService";
import {
  validateCreateProductInput,
  validateListProductsQuery,
  validateUpdateProductInput,
} from "../utils/validators";

function getProductIdParam(req: Request): string | null {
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
  if (error instanceof ProductError || error instanceof CompanyError) {
    res.status(error.statusCode).json({ error: error.message });
    return;
  }

  console.error(logContext, error);
  res.status(500).json({ error: "Erro interno do servidor." });
}

export async function create(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const validation = validateCreateProductInput(req.body);
  if (!validation.valid) {
    res.status(400).json({
      error: "Dados inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const product = await createProduct(context, validation.data);

    res.status(201).json({
      message: "Produto criado com sucesso.",
      product,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao criar produto:");
  }
}

export async function list(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const validation = validateListProductsQuery(req.query);
  if (!validation.valid) {
    res.status(400).json({
      error: "Filtros inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const result = await listProducts(context, validation.data);

    res.status(200).json(result);
  } catch (error) {
    handleControllerError(res, error, "Erro ao listar produtos:");
  }
}

export async function getById(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const productId = getProductIdParam(req);
  if (!productId) {
    res.status(400).json({ error: "ID do produto inválido." });
    return;
  }

  try {
    const product = await getProductDetails(context, productId);

    res.status(200).json({ product });
  } catch (error) {
    handleControllerError(res, error, "Erro ao buscar detalhes do produto:");
  }
}

export async function update(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const productId = getProductIdParam(req);
  if (!productId) {
    res.status(400).json({ error: "ID do produto inválido." });
    return;
  }

  const validation = validateUpdateProductInput(req.body);
  if (!validation.valid) {
    res.status(400).json({
      error: "Dados inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const product = await updateProduct(context, productId, validation.data);

    res.status(200).json({
      message: "Produto atualizado com sucesso.",
      product,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao atualizar produto:");
  }
}

export async function deactivate(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const productId = getProductIdParam(req);
  if (!productId) {
    res.status(400).json({ error: "ID do produto inválido." });
    return;
  }

  try {
    const product = await deactivateProduct(context, productId);

    res.status(200).json({
      message: "Produto desativado com sucesso.",
      product,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao desativar produto:");
  }
}

export async function activate(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const productId = getProductIdParam(req);
  if (!productId) {
    res.status(400).json({ error: "ID do produto inválido." });
    return;
  }

  try {
    const product = await activateProduct(context, productId);

    res.status(200).json({
      message: "Produto reativado com sucesso.",
      product,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao reativar produto:");
  }
}
