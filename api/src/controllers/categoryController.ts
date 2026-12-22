import type { Request, Response } from "express";
import {
  activateCategory,
  CategoryError,
  createCategory,
  deactivateCategory,
  getCategoryDetails,
  listCategories,
  updateCategory,
} from "../services/categoryService";
import { CompanyError } from "../services/companyService";
import {
  validateCreateCategoryInput,
  validateListCategoriesQuery,
  validateUpdateCategoryInput,
} from "../utils/validators";

function getCategoryIdParam(req: Request): string | null {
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
  if (error instanceof CategoryError || error instanceof CompanyError) {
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

  const validation = validateCreateCategoryInput(req.body);
  if (!validation.valid) {
    res.status(400).json({
      error: "Dados inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const category = await createCategory(context, validation.data);

    res.status(201).json({
      message: "Categoria criada com sucesso.",
      category,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao criar categoria:");
  }
}

export async function list(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const validation = validateListCategoriesQuery(req.query);
  if (!validation.valid) {
    res.status(400).json({
      error: "Filtros inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const categories = await listCategories(context, validation.data);

    res.status(200).json({ categories });
  } catch (error) {
    handleControllerError(res, error, "Erro ao listar categorias:");
  }
}

export async function getById(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const categoryId = getCategoryIdParam(req);
  if (!categoryId) {
    res.status(400).json({ error: "ID da categoria inválido." });
    return;
  }

  try {
    const category = await getCategoryDetails(context, categoryId);

    res.status(200).json({ category });
  } catch (error) {
    handleControllerError(res, error, "Erro ao buscar detalhes da categoria:");
  }
}

export async function update(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const categoryId = getCategoryIdParam(req);
  if (!categoryId) {
    res.status(400).json({ error: "ID da categoria inválido." });
    return;
  }

  const validation = validateUpdateCategoryInput(req.body);
  if (!validation.valid) {
    res.status(400).json({
      error: "Dados inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const category = await updateCategory(context, categoryId, validation.data);

    res.status(200).json({
      message: "Categoria atualizada com sucesso.",
      category,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao atualizar categoria:");
  }
}

export async function deactivate(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const categoryId = getCategoryIdParam(req);
  if (!categoryId) {
    res.status(400).json({ error: "ID da categoria inválido." });
    return;
  }

  try {
    const { category, linkedProductsCount } = await deactivateCategory(
      context,
      categoryId
    );

    const message =
      linkedProductsCount > 0
        ? `Categoria desativada com sucesso. Os ${linkedProductsCount} produto(s) vinculado(s) foram preservados.`
        : "Categoria desativada com sucesso.";

    res.status(200).json({
      message,
      linkedProductsCount,
      category,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao desativar categoria:");
  }
}

export async function activate(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const categoryId = getCategoryIdParam(req);
  if (!categoryId) {
    res.status(400).json({ error: "ID da categoria inválido." });
    return;
  }

  try {
    const category = await activateCategory(context, categoryId);

    res.status(200).json({
      message: "Categoria reativada com sucesso.",
      category,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao reativar categoria:");
  }
}
