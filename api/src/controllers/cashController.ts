import { Prisma } from "../generated/prisma/client";
import type { Request, Response } from "express";
import { CompanyError } from "../services/companyService";
import {
  CashError,
  closeCashSession,
  createCashRegister,
  getCashSessionDetails,
  getCurrentCashSession,
  listCashMovements,
  listCashRegisters,
  listCashSessions,
  openCashSession,
  registerSupply,
  registerWithdrawal,
} from "../services/cashService";
import {
  validateCloseCashSessionInput,
  validateCreateCashMovementInput,
  validateCreateCashRegisterInput,
  validateListCashMovementsQuery,
  validateListCashSessionsQuery,
  validateOpenCashSessionInput,
} from "../utils/validators";

function getIdParam(req: Request): string | null {
  const rawId = req.params.id;
  if (typeof rawId !== "string") {
    return null;
  }

  const trimmed = rawId.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function optionalQueryString(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function handleControllerError(
  res: Response,
  error: unknown,
  logContext: string
): void {
  if (error instanceof CashError || error instanceof CompanyError) {
    res.status(error.statusCode).json({ error: error.message });
    return;
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) {
    res.status(409).json({ error: "Requisição duplicada ou conflito de operações." });
    return;
  }
  console.error(logContext, error);
  res.status(500).json({ error: "Erro interno do servidor." });
}

export async function createRegister(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const validation = validateCreateCashRegisterInput(req.body);
  if (!validation.valid) {
    res.status(400).json({ error: "Dados inválidos.", details: validation.errors });
    return;
  }

  try {
    const cashRegister = await createCashRegister(context, validation.data);
    res.status(201).json({
      message: "Caixa cadastrado com sucesso.",
      cashRegister,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao cadastrar caixa:");
  }
}

export async function listRegisters(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  try {
    const cashRegisters = await listCashRegisters(context);
    res.status(200).json({ cashRegisters });
  } catch (error) {
    handleControllerError(res, error, "Erro ao listar caixas:");
  }
}

export async function open(req: Request, res: Response): Promise<void> {
  const userId = req.user?.id;
  const context = req.companyContext;
  if (!userId || !context) {
    res.status(401).json({ error: "Usuário ou contexto de empresa não autorizado." });
    return;
  }

  const validation = validateOpenCashSessionInput(req.body);
  if (!validation.valid) {
    res.status(400).json({ error: "Dados inválidos.", details: validation.errors });
    return;
  }

  try {
    const session = await openCashSession(context, userId, validation.data);
    res.status(201).json({
      message: "Caixa aberto com sucesso.",
      session,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao abrir caixa:");
  }
}

export async function current(req: Request, res: Response): Promise<void> {
  const userId = req.user?.id;
  const context = req.companyContext;
  if (!userId || !context) {
    res.status(401).json({ error: "Usuário ou contexto de empresa não autorizado." });
    return;
  }

  try {
    const registerId = optionalQueryString(req.query.cashRegisterId);
    if (req.query.cashRegisterId !== undefined && !registerId) {
      res.status(400).json({ error: "cashRegisterId inválido." });
      return;
    }
    const session = await getCurrentCashSession(
      context,
      userId,
      registerId
    );
    res.status(200).json({ session });
  } catch (error) {
    handleControllerError(res, error, "Erro ao consultar caixa aberto:");
  }
}

export async function withdraw(req: Request, res: Response): Promise<void> {
  const userId = req.user?.id;
  const context = req.companyContext;
  if (!userId || !context) {
    res.status(401).json({ error: "Usuário ou contexto de empresa não autorizado." });
    return;
  }

  const validation = validateCreateCashMovementInput(req.body, "sangria");
  if (!validation.valid) {
    res.status(400).json({ error: "Dados inválidos.", details: validation.errors });
    return;
  }

  validation.data.requestId = req.get("Idempotency-Key");

  try {
    const result = await registerWithdrawal(context, userId, validation.data);
    res.status(201).json(result);
  } catch (error) {
    handleControllerError(res, error, "Erro ao registrar sangria:");
  }
}

export async function supply(req: Request, res: Response): Promise<void> {
  const userId = req.user?.id;
  const context = req.companyContext;
  if (!userId || !context) {
    res.status(401).json({ error: "Usuário ou contexto de empresa não autorizado." });
    return;
  }

  const validation = validateCreateCashMovementInput(req.body, "suprimento");
  if (!validation.valid) {
    res.status(400).json({ error: "Dados inválidos.", details: validation.errors });
    return;
  }

  validation.data.requestId = req.get("Idempotency-Key");

  try {
    const result = await registerSupply(context, userId, validation.data);
    res.status(201).json(result);
  } catch (error) {
    handleControllerError(res, error, "Erro ao registrar suprimento:");
  }
}

export async function close(req: Request, res: Response): Promise<void> {
  const userId = req.user?.id;
  const context = req.companyContext;
  if (!userId || !context) {
    res.status(401).json({ error: "Usuário ou contexto de empresa não autorizado." });
    return;
  }

  const validation = validateCloseCashSessionInput(req.body);
  if (!validation.valid) {
    res.status(400).json({ error: "Dados inválidos.", details: validation.errors });
    return;
  }

  try {
    const session = await closeCashSession(context, userId, validation.data);
    res.status(200).json({
      message: "Caixa fechado com sucesso.",
      session,
    });
  } catch (error) {
    handleControllerError(res, error, "Erro ao fechar caixa:");
  }
}

export async function listSessions(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const validation = validateListCashSessionsQuery(req.query);
  if (!validation.valid) {
    res.status(400).json({ error: "Filtros inválidos.", details: validation.errors });
    return;
  }

  try {
    const result = await listCashSessions(context, validation.data);
    res.status(200).json(result);
  } catch (error) {
    handleControllerError(res, error, "Erro ao listar sessões de caixa:");
  }
}

export async function getSessionById(req: Request, res: Response): Promise<void> {
  const context = req.companyContext;
  if (!context) {
    res.status(401).json({ error: "Contexto de empresa não autorizado." });
    return;
  }

  const sessionId = getIdParam(req);
  if (!sessionId) {
    res.status(400).json({ error: "ID da sessão inválido." });
    return;
  }

  try {
    const session = await getCashSessionDetails(context, sessionId);
    res.status(200).json({ session });
  } catch (error) {
    handleControllerError(res, error, "Erro ao buscar sessão de caixa:");
  }
}

export async function listMovements(req: Request, res: Response): Promise<void> {
  const userId = req.user?.id;
  const context = req.companyContext;
  if (!userId || !context) {
    res.status(401).json({ error: "Usuário ou contexto de empresa não autorizado." });
    return;
  }

  const validation = validateListCashMovementsQuery(req.query);
  if (!validation.valid) {
    res.status(400).json({ error: "Filtros inválidos.", details: validation.errors });
    return;
  }

  try {
    const result = await listCashMovements(context, userId, validation.data);
    res.status(200).json(result);
  } catch (error) {
    handleControllerError(res, error, "Erro ao listar movimentações de caixa:");
  }
}
