import type { Request, Response } from "express";
import { CompanyError } from "../services/companyService";
import {
  activateCustomer,
  createCustomer,
  CustomerError,
  deactivateCustomer,
  getCustomerDetails,
  getCustomerPurchases,
  listCustomers,
  updateCustomer,
} from "../services/customerService";
import {
  validateCreateCustomerInput,
  validateListCustomersQuery,
  validatePaginationQuery,
  validateUpdateCustomerInput,
} from "../utils/validators";

function getCustomerIdParam(req: Request): string | null {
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
  if (error instanceof CustomerError || error instanceof CompanyError) {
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

  const validation = validateCreateCustomerInput(req.body);
  if (!validation.valid) {
    res.status(400).json({
      error: "Dados inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const customer = await createCustomer(context, validation.data);

    res.status(201).json({
      message: "Cliente cadastrado com sucesso.",
      customer,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao cadastrar cliente:");
  }
}

export async function list(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const validation = validateListCustomersQuery(req.query);
  if (!validation.valid) {
    res.status(400).json({
      error: "Filtros inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const result = await listCustomers(context, validation.data);

    res.status(200).json(result);
  } catch (error) {
    handleControllerError(res, error, "Erro ao listar clientes:");
  }
}

export async function getById(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const customerId = getCustomerIdParam(req);
  if (!customerId) {
    res.status(400).json({ error: "ID do cliente inválido." });
    return;
  }

  try {
    const customer = await getCustomerDetails(context, customerId);

    res.status(200).json({ customer });
  } catch (error) {
    handleControllerError(res, error, "Erro ao buscar detalhes do cliente:");
  }
}

export async function update(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const customerId = getCustomerIdParam(req);
  if (!customerId) {
    res.status(400).json({ error: "ID do cliente inválido." });
    return;
  }

  const validation = validateUpdateCustomerInput(req.body);
  if (!validation.valid) {
    res.status(400).json({
      error: "Dados inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const customer = await updateCustomer(context, customerId, validation.data);

    res.status(200).json({
      message: "Cliente atualizado com sucesso.",
      customer,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao atualizar cliente:");
  }
}

export async function deactivate(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const customerId = getCustomerIdParam(req);
  if (!customerId) {
    res.status(400).json({ error: "ID do cliente inválido." });
    return;
  }

  try {
    const customer = await deactivateCustomer(context, customerId);

    res.status(200).json({
      message: "Cliente desativado com sucesso.",
      customer,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao desativar cliente:");
  }
}

export async function activate(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const customerId = getCustomerIdParam(req);
  if (!customerId) {
    res.status(400).json({ error: "ID do cliente inválido." });
    return;
  }

  try {
    const customer = await activateCustomer(context, customerId);

    res.status(200).json({
      message: "Cliente reativado com sucesso.",
      customer,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao reativar cliente:");
  }
}

export async function getPurchases(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const customerId = getCustomerIdParam(req);
  if (!customerId) {
    res.status(400).json({ error: "ID do cliente inválido." });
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
    const result = await getCustomerPurchases(
      context,
      customerId,
      validation.data
    );

    res.status(200).json(result);
  } catch (error) {
    handleControllerError(
      res,
      error,
      "Erro ao buscar histórico de compras do cliente:"
    );
  }
}
