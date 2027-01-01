import {
  CashMovementType,
  Prisma,
  UserRole,
} from "../generated/prisma/client";
import {
  calculateSessionTotals,
  closeCashSessionTransaction,
  createCashRegisterInCompany,
  findAllMovementsBySession,
  findCashRegisterByIdInCompany,
  findCashRegistersByCompany,
  findCompletedSalesBySession,
  findMovementsBySession,
  findOpenSessionByRegister,
  findOpenSessionsForUserInCompany,
  findSessionByIdInCompany,
  findSessionsByCompany,
  openCashSessionTransaction,
  registerCashMovementOnOpenSession,
  type CashMovementRecord,
  type CashRegisterRecord,
  type CashSessionRecord,
  type SessionCashTotals,
} from "../models/cashModel";
import {
  assertCompanyRole,
  type AuthorizedCompanyContext,
} from "./companyService";
import type {
  CloseCashSessionInput,
  CreateCashMovementInput,
  CreateCashRegisterInput,
  ListCashMovementsQuery,
  ListCashSessionsQuery,
  OpenCashSessionInput,
} from "../utils/validators";

const OPERATE_CASH_ROLES: readonly UserRole[] = [
  UserRole.OWNER,
  UserRole.ADMIN,
  UserRole.MANAGER,
  UserRole.CASHIER,
];

const MANAGE_REGISTER_ROLES: readonly UserRole[] = [
  UserRole.OWNER,
  UserRole.ADMIN,
  UserRole.MANAGER,
];

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export class CashError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "CashError";
    this.statusCode = statusCode;
  }
}

function sessionStatus(session: CashSessionRecord): "OPEN" | "CLOSED" {
  return session.closedAt ? "CLOSED" : "OPEN";
}

function withTotals(session: CashSessionRecord, totals: SessionCashTotals) {
  return {
    ...session,
    status: sessionStatus(session),
    totals: {
      openingAmount: totals.openingAmount,
      cashIn: totals.cashSalesIn,
      supplies: totals.supplies,
      withdrawals: totals.withdrawals,
      cashOut: totals.cashRefundsOut,
      financial: totals.financial,
      expectedCash: totals.expectedCash,
      salesByPaymentMethod: totals.salesByPaymentMethod,
      totalSales: totals.totalSales,
    },
  };
}

export async function createCashRegister(
  context: AuthorizedCompanyContext,
  input: CreateCashRegisterInput
): Promise<CashRegisterRecord> {
  assertCompanyRole(context.membership, MANAGE_REGISTER_ROLES);

  try {
    return await createCashRegisterInCompany({
      companyId: context.company.id,
      name: input.name,
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new CashError("Já existe um caixa com este nome nesta empresa.", 409);
    }
    throw error;
  }
}

export async function listCashRegisters(
  context: AuthorizedCompanyContext
): Promise<CashRegisterRecord[]> {
  assertCompanyRole(context.membership, OPERATE_CASH_ROLES);
  return findCashRegistersByCompany(context.company.id);
}

export async function openCashSession(
  context: AuthorizedCompanyContext,
  userId: string,
  input: OpenCashSessionInput
): Promise<CashSessionRecord> {
  assertCompanyRole(context.membership, OPERATE_CASH_ROLES);

  const result = await openCashSessionTransaction({
    companyId: context.company.id,
    cashRegisterId: input.cashRegisterId,
    userId,
    openingAmount: new Prisma.Decimal(input.openingBalance),
    notes: input.notes,
  });

  switch (result.status) {
    case "REGISTER_NOT_FOUND":
      throw new CashError("Caixa não encontrado nesta empresa.", 404);
    case "REGISTER_INACTIVE":
      throw new CashError("O caixa selecionado está inativo.", 400);
    case "ALREADY_OPEN":
      throw new CashError(
        "Já existe uma sessão aberta neste caixa. Feche-a antes de abrir outra.",
        409
      );
    case "SUCCESS":
      return result.session;
  }
}

export async function getCurrentCashSession(
  context: AuthorizedCompanyContext,
  userId: string,
  cashRegisterId?: string
) {
  assertCompanyRole(context.membership, OPERATE_CASH_ROLES);
  const companyId = context.company.id;

  if (cashRegisterId) {
    const register = await findCashRegisterByIdInCompany(companyId, cashRegisterId);
    if (!register) {
      throw new CashError("Caixa não encontrado nesta empresa.", 404);
    }

    const session = await findOpenSessionByRegister(companyId, cashRegisterId);
    if (!session) {
      throw new CashError("Não há sessão aberta neste caixa.", 404);
    }

    const movements = await findAllMovementsBySession(companyId, session.id);
    return withTotals(session, calculateSessionTotals(session.openingAmount, movements));
  }

  const session = await uniqueCurrentSession(companyId, userId);
  if (!session) {
    throw new CashError(
      "Não há caixa aberto para o usuário autenticado nesta empresa.",
      404
    );
  }

  const movements = await findAllMovementsBySession(companyId, session.id);
  return withTotals(session, calculateSessionTotals(session.openingAmount, movements));
}

export async function registerWithdrawal(
  context: AuthorizedCompanyContext,
  userId: string,
  input: CreateCashMovementInput
) {
  assertCompanyRole(context.membership, OPERATE_CASH_ROLES);

  const result = await registerCashMovementOnOpenSession({
    companyId: context.company.id,
    userId,
    cashRegisterId: input.cashRegisterId,
    type: CashMovementType.WITHDRAWAL,
    amount: new Prisma.Decimal(input.amount),
    description: input.description,
    requestId: input.requestId,
    notes: input.notes,
  });

  return mapMovementResult(result, "sangria");
}

export async function registerSupply(
  context: AuthorizedCompanyContext,
  userId: string,
  input: CreateCashMovementInput
) {
  assertCompanyRole(context.membership, OPERATE_CASH_ROLES);

  const result = await registerCashMovementOnOpenSession({
    companyId: context.company.id,
    userId,
    cashRegisterId: input.cashRegisterId,
    type: CashMovementType.SUPPLY,
    amount: new Prisma.Decimal(input.amount),
    description: input.description,
    requestId: input.requestId,
    notes: input.notes,
  });

  return mapMovementResult(result, "suprimento");
}

function mapMovementResult(
  result: Awaited<ReturnType<typeof registerCashMovementOnOpenSession>>,
  label: string
) {
  switch (result.status) {
    case "MULTIPLE":
      throw new CashError("Informe cashRegisterId para escolher o caixa.", 409);
    case "NO_OPEN_SESSION":
      throw new CashError(
        "É necessário ter um caixa aberto para registrar esta movimentação.",
        400
      );
    case "SESSION_CLOSED":
      throw new CashError("Não é permitido alterar uma sessão de caixa já fechada.", 400);
    case "INSUFFICIENT_CASH":
      throw new CashError(
        `A sangria ultrapassa o dinheiro físico disponível (${result.available.toFixed(2)}).`,
        400
      );
    case "SUCCESS":
      return {
        movement: result.movement,
        expectedCash: result.expectedCash,
        message: `${label.charAt(0).toUpperCase()}${label.slice(1)} registrado com sucesso.`,
      };
  }
}

export async function closeCashSession(
  context: AuthorizedCompanyContext,
  userId: string,
  input: CloseCashSessionInput
) {
  assertCompanyRole(context.membership, OPERATE_CASH_ROLES);

  const result = await closeCashSessionTransaction({
    companyId: context.company.id,
    userId,
    cashRegisterId: input.cashRegisterId,
    closingAmount: new Prisma.Decimal(input.closingBalance),
    notes: input.notes,
  });

  switch (result.status) {
    case "MULTIPLE":
      throw new CashError("Informe cashRegisterId para escolher o caixa.", 409);
    case "NO_OPEN_SESSION":
      throw new CashError("Não há sessão de caixa aberta para fechar.", 409);
    case "SESSION_CLOSED":
      throw new CashError("Esta sessão de caixa já foi fechada.", 409);
    case "SUCCESS":
      return withTotals(result.session, result.totals);
  }
}

export async function listCashSessions(
  context: AuthorizedCompanyContext,
  query: ListCashSessionsQuery
) {
  assertCompanyRole(context.membership, OPERATE_CASH_ROLES);
  const { sessions, total } = await findSessionsByCompany(context.company.id, {
    userId: query.userId,
    status: query.status,
    startDate: query.startDate,
    endDate: query.endDate,
    page: query.page,
    limit: query.limit,
  });

  return {
    sessions: sessions.map((session) => ({
      ...session,
      status: sessionStatus(session),
    })),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
    } satisfies PaginationMeta,
  };
}

export async function getCashSessionDetails(
  context: AuthorizedCompanyContext,
  sessionId: string
) {
  assertCompanyRole(context.membership, OPERATE_CASH_ROLES);
  const companyId = context.company.id;
  const session = await findSessionByIdInCompany(companyId, sessionId);

  if (!session) {
    throw new CashError("Sessão de caixa não encontrada ou sem acesso.", 404);
  }

  const [movements, sales] = await Promise.all([
    findAllMovementsBySession(companyId, session.id),
    findCompletedSalesBySession(companyId, session.id),
  ]);

  const totals = calculateSessionTotals(session.openingAmount, movements);
  const expectedCash =
    session.expectedClosingAmount ?? totals.expectedCash;
  const counted = session.closingAmount;
  const difference =
    session.difference ??
    (counted ? counted.minus(expectedCash) : null);

  return {
    ...session,
    status: sessionStatus(session),
    totals: {
      openingAmount: totals.openingAmount,
      cashIn: totals.cashSalesIn,
      supplies: totals.supplies,
      withdrawals: totals.withdrawals,
      cashOut: totals.cashRefundsOut,
      expectedCash,
      financial: totals.financial,
      countedCash: counted,
      difference,
      salesByPaymentMethod: totals.salesByPaymentMethod,
      totalSales: totals.totalSales,
    },
    movements,
    sales,
  };
}

export async function listCashMovements(
  context: AuthorizedCompanyContext,
  userId: string,
  query: ListCashMovementsQuery
): Promise<{ movements: CashMovementRecord[]; pagination: PaginationMeta }> {
  assertCompanyRole(context.membership, OPERATE_CASH_ROLES);
  const companyId = context.company.id;
  let sessionId = query.cashSessionId;

  if (!sessionId) {
    const current = await uniqueCurrentSession(companyId, userId);
    if (!current) {
      throw new CashError(
        "Informe cashSessionId ou abra um caixa para consultar as movimentações.",
        400
      );
    }
    sessionId = current.id;
  } else {
    const session = await findSessionByIdInCompany(companyId, sessionId);
    if (!session) {
      throw new CashError("Sessão de caixa não encontrada ou sem acesso.", 404);
    }
  }

  const { movements, total } = await findMovementsBySession(companyId, {
    cashSessionId: sessionId,
    type: query.type as CashMovementType | undefined,
    page: query.page,
    limit: query.limit,
  });

  return {
    movements,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
    },
  };
}

async function uniqueCurrentSession(companyId: string, userId: string) {
  const sessions = await findOpenSessionsForUserInCompany(companyId, userId);
  if (sessions.length > 1) {
    throw new CashError("Há mais de um caixa aberto. Informe o caixa ou a sessão.", 409);
  }
  return sessions[0] ?? null;
}
