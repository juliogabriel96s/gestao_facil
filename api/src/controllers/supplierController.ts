import type { Request, Response } from "express";
import { CompanyError } from "../services/companyService";
import {
  activateSupplier,
  createSupplier,
  deactivateSupplier,
  getSupplierDetails,
  listSuppliers,
  SupplierError,
  updateSupplier,
} from "../services/supplierService";
import {
  validateCreateSupplierInput,
  validateListSuppliersQuery,
  validateUpdateSupplierInput,
} from "../utils/validators";

function getSupplierIdParam(req: Request): string | null {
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
  if (error instanceof SupplierError || error instanceof CompanyError) {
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

  const validation = validateCreateSupplierInput(req.body);
  if (!validation.valid) {
    res.status(400).json({
      error: "Dados inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const supplier = await createSupplier(context, validation.data);

    res.status(201).json({
      message: "Fornecedor cadastrado com sucesso.",
      supplier,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao cadastrar fornecedor:");
  }
}

export async function list(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const validation = validateListSuppliersQuery(req.query);
  if (!validation.valid) {
    res.status(400).json({
      error: "Filtros inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const result = await listSuppliers(context, validation.data);

    res.status(200).json(result);
  } catch (error) {
    handleControllerError(res, error, "Erro ao listar fornecedores:");
  }
}

export async function getById(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const supplierId = getSupplierIdParam(req);
  if (!supplierId) {
    res.status(400).json({ error: "ID do fornecedor inválido." });
    return;
  }

  try {
    const supplier = await getSupplierDetails(context, supplierId);

    res.status(200).json({ supplier });
  } catch (error) {
    handleControllerError(res, error, "Erro ao buscar detalhes do fornecedor:");
  }
}

export async function update(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const supplierId = getSupplierIdParam(req);
  if (!supplierId) {
    res.status(400).json({ error: "ID do fornecedor inválido." });
    return;
  }

  const validation = validateUpdateSupplierInput(req.body);
  if (!validation.valid) {
    res.status(400).json({
      error: "Dados inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const supplier = await updateSupplier(context, supplierId, validation.data);

    res.status(200).json({
      message: "Fornecedor atualizado com sucesso.",
      supplier,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao atualizar fornecedor:");
  }
}

export async function deactivate(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const supplierId = getSupplierIdParam(req);
  if (!supplierId) {
    res.status(400).json({ error: "ID do fornecedor inválido." });
    return;
  }

  try {
    const supplier = await deactivateSupplier(context, supplierId);

    res.status(200).json({
      message: "Fornecedor desativado com sucesso.",
      supplier,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao desativar fornecedor:");
  }
}

export async function activate(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const supplierId = getSupplierIdParam(req);
  if (!supplierId) {
    res.status(400).json({ error: "ID do fornecedor inválido." });
    return;
  }

  try {
    const supplier = await activateSupplier(context, supplierId);

    res.status(200).json({
      message: "Fornecedor reativado com sucesso.",
      supplier,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao reativar fornecedor:");
  }
}
