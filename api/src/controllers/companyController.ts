import type { Request, Response } from "express";
import {
  activateCompany,
  CompanyError,
  createCompany,
  deactivateCompany,
  getCompanyDetails,
  listUserCompanies,
  updateCompany,
} from "../services/companyService";
import {
  validateCreateCompanyInput,
  validateUpdateCompanyInput,
} from "../utils/validators";

function getCompanyIdParam(req: Request): string | null {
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
  if (error instanceof CompanyError) {
    res.status(error.statusCode).json({ error: error.message });
    return;
  }

  console.error(logContext, error);
  res.status(500).json({ error: "Erro interno do servidor." });
}

export async function create(req: Request, res: Response): Promise<void> {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ error: "Usuário não autenticado." });
    return;
  }

  const validation = validateCreateCompanyInput(req.body);
  if (!validation.valid) {
    res.status(400).json({
      error: "Dados inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const company = await createCompany(userId, validation.data);

    res.status(201).json({
      message: "Empresa criada com sucesso.",
      company,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao criar empresa:");
  }
}

export async function list(req: Request, res: Response): Promise<void> {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ error: "Usuário não autenticado." });
    return;
  }

  try {
    const companies = await listUserCompanies(userId);

    res.status(200).json({ companies });
  } catch (error) {
    handleControllerError(res, error, "Erro ao listar empresas:");
  }
}

export async function getById(req: Request, res: Response): Promise<void> {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ error: "Usuário não autenticado." });
    return;
  }

  const companyId = getCompanyIdParam(req);
  if (!companyId) {
    res.status(400).json({ error: "ID da empresa inválido." });
    return;
  }

  try {
    const company = await getCompanyDetails(userId, companyId);

    res.status(200).json({ company });
  } catch (error) {
    handleControllerError(res, error, "Erro ao buscar detalhes da empresa:");
  }
}

export async function update(req: Request, res: Response): Promise<void> {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ error: "Usuário não autenticado." });
    return;
  }

  const companyId = getCompanyIdParam(req);
  if (!companyId) {
    res.status(400).json({ error: "ID da empresa inválido." });
    return;
  }

  const validation = validateUpdateCompanyInput(req.body);
  if (!validation.valid) {
    res.status(400).json({
      error: "Dados inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const company = await updateCompany(userId, companyId, validation.data);

    res.status(200).json({
      message: "Empresa atualizada com sucesso.",
      company,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao atualizar empresa:");
  }
}

export async function deactivate(req: Request, res: Response): Promise<void> {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ error: "Usuário não autenticado." });
    return;
  }

  const companyId = getCompanyIdParam(req);
  if (!companyId) {
    res.status(400).json({ error: "ID da empresa inválido." });
    return;
  }

  try {
    const company = await deactivateCompany(userId, companyId);

    res.status(200).json({
      message: "Empresa desativada com sucesso.",
      company,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao desativar empresa:");
  }
}

export async function activate(req: Request, res: Response): Promise<void> {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ error: "Usuário não autenticado." });
    return;
  }

  const companyId = getCompanyIdParam(req);
  if (!companyId) {
    res.status(400).json({ error: "ID da empresa inválido." });
    return;
  }

  try {
    const company = await activateCompany(userId, companyId);

    res.status(200).json({
      message: "Empresa reativada com sucesso.",
      company,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao reativar empresa:");
  }
}
