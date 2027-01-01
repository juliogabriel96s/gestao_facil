import prisma from "../config/database";
import {
  CashMovementType,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  SaleStatus,
} from "../generated/prisma/client";

export const cashRegisterSelect = {
  id: true,
  companyId: true,
  name: true,
  active: true,
  createdAt: true,
  updatedAt: true,
} as const;

export const cashUserSelect = {
  id: true,
  name: true,
  email: true,
} as const;

export const cashSessionSelect = {
  id: true,
  cashRegisterId: true,
  userId: true,
  closedById: true,
  openingAmount: true,
  closingAmount: true,
  expectedClosingAmount: true,
  difference: true,
  openingNotes: true,
  closingNotes: true,
  openedAt: true,
  closedAt: true,
  cashRegister: {
    select: cashRegisterSelect,
  },
  user: {
    select: cashUserSelect,
  },
  closedBy: {
    select: cashUserSelect,
  },
} as const;

export const cashMovementSelect = {
  id: true,
  companyId: true,
  cashSessionId: true,
  userId: true,
  saleId: true,
  paymentId: true,
  financialTransactionId: true,
  type: true,
  paymentMethod: true,
  amount: true,
  description: true,
  notes: true,
  createdAt: true,
  user: {
    select: cashUserSelect,
  },
  sale: {
    select: {
      id: true,
      total: true,
      status: true,
      finalizedAt: true,
    },
  },
} as const;

export interface CashRegisterRecord {
  id: string;
  companyId: string;
  name: string;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CashUserSummary {
  id: string;
  name: string;
  email: string;
}

export interface CashSessionRecord {
  id: string;
  cashRegisterId: string;
  userId: string;
  closedById: string | null;
  openingAmount: Prisma.Decimal;
  closingAmount: Prisma.Decimal | null;
  expectedClosingAmount: Prisma.Decimal | null;
  difference: Prisma.Decimal | null;
  openingNotes: string | null;
  closingNotes: string | null;
  openedAt: Date;
  closedAt: Date | null;
  cashRegister: CashRegisterRecord;
  user: CashUserSummary;
  closedBy: CashUserSummary | null;
}

export interface CashMovementRecord {
  id: string;
  companyId: string;
  cashSessionId: string;
  userId: string;
  saleId: string | null;
  paymentId: string | null;
  financialTransactionId: string | null;
  type: CashMovementType;
  paymentMethod: PaymentMethod | null;
  amount: Prisma.Decimal;
  description: string | null;
  notes: string | null;
  createdAt: Date;
  user: CashUserSummary;
  sale: {
    id: string;
    total: Prisma.Decimal;
    status: SaleStatus;
    finalizedAt: Date | null;
  } | null;
}

export interface CashSessionFilter {
  userId?: string;
  status?: "OPEN" | "CLOSED";
  startDate?: Date;
  endDate?: Date;
  page: number;
  limit: number;
}

export interface CashMovementFilter {
  cashSessionId?: string;
  type?: CashMovementType;
  page: number;
  limit: number;
}

export interface PaymentTotalsByMethod {
  method: PaymentMethod;
  total: Prisma.Decimal;
  count: number;
}

export interface SessionCashTotals {
  financial: {
    receipts: Prisma.Decimal;
    payments: Prisma.Decimal;
    receiptReversals: Prisma.Decimal;
    paymentReversals: Prisma.Decimal;
  };
  openingAmount: Prisma.Decimal;
  cashSalesIn: Prisma.Decimal;
  supplies: Prisma.Decimal;
  withdrawals: Prisma.Decimal;
  cashRefundsOut: Prisma.Decimal;
  expectedCash: Prisma.Decimal;
  salesByPaymentMethod: PaymentTotalsByMethod[];
  totalSales: Prisma.Decimal;
}

interface LockedRegisterRow {
  id: string;
  companyId: string;
  name: string;
  active: boolean;
}

interface LockedSessionRow {
  id: string;
  closedAt: Date | null;
}

const PHYSICAL_CASH_METHODS = new Set<PaymentMethod>([PaymentMethod.CASH]);

export function movementAffectsPhysicalCash(
  type: CashMovementType,
  paymentMethod: PaymentMethod | null
): boolean {
  if (type.startsWith("FINANCIAL_")) return paymentMethod === PaymentMethod.CASH;
  if (type === CashMovementType.SUPPLY || type === CashMovementType.WITHDRAWAL) {
    return true;
  }

  return (
    (type === CashMovementType.SALE_PAYMENT ||
      type === CashMovementType.SALE_REFUND) &&
    paymentMethod !== null &&
    PHYSICAL_CASH_METHODS.has(paymentMethod)
  );
}

export function paymentMethodLabel(method: PaymentMethod): string {
  switch (method) {
    case PaymentMethod.CASH:
      return "Dinheiro";
    case PaymentMethod.PIX:
      return "Pix";
    case PaymentMethod.CREDIT_CARD:
      return "Cartão de crédito";
    case PaymentMethod.DEBIT_CARD:
      return "Cartão de débito";
    case PaymentMethod.TRANSFER:
      return "Transferência";
    case PaymentMethod.OTHER:
      return "Outro";
    default:
      return method;
  }
}

export function calculateSessionTotals(
  openingAmount: Prisma.Decimal,
  movements: Array<{
    type: CashMovementType;
    paymentMethod: PaymentMethod | null;
    amount: Prisma.Decimal;
  }>
): SessionCashTotals {
  let cashSalesIn = new Prisma.Decimal(0);
  let supplies = new Prisma.Decimal(0);
  let withdrawals = new Prisma.Decimal(0);
  let cashRefundsOut = new Prisma.Decimal(0);
  let totalSales = new Prisma.Decimal(0);

  const zero = new Prisma.Decimal(0);
  const financial = { receipts: zero, payments: zero, receiptReversals: zero, paymentReversals: zero };
  const methodMap = new Map<PaymentMethod, { total: Prisma.Decimal; count: number }>();

  for (const movement of movements) {
    switch (movement.type) {
      case "FINANCIAL_RECEIPT":
        financial.receipts = financial.receipts.plus(movement.amount);
        continue;
      case "FINANCIAL_PAYMENT":
        financial.payments = financial.payments.plus(movement.amount);
        continue;
      case "FINANCIAL_RECEIPT_REVERSAL":
        financial.receiptReversals = financial.receiptReversals.plus(movement.amount);
        continue;
      case "FINANCIAL_PAYMENT_REVERSAL":
        financial.paymentReversals = financial.paymentReversals.plus(movement.amount);
        continue;
    }
    if (movement.type === CashMovementType.SUPPLY) {
      supplies = supplies.plus(movement.amount);
      continue;
    }

    if (movement.type === CashMovementType.WITHDRAWAL) {
      withdrawals = withdrawals.plus(movement.amount);
      continue;
    }

    if (movement.type === CashMovementType.SALE_PAYMENT && movement.paymentMethod) {
      totalSales = totalSales.plus(movement.amount);
      const current = methodMap.get(movement.paymentMethod) ?? {
        total: new Prisma.Decimal(0),
        count: 0,
      };
      methodMap.set(movement.paymentMethod, {
        total: current.total.plus(movement.amount),
        count: current.count + 1,
      });

      if (movementAffectsPhysicalCash(movement.type, movement.paymentMethod)) {
        cashSalesIn = cashSalesIn.plus(movement.amount);
      }
      continue;
    }

    if (
      movement.type === CashMovementType.SALE_REFUND &&
      movementAffectsPhysicalCash(movement.type, movement.paymentMethod)
    ) {
      cashRefundsOut = cashRefundsOut.plus(movement.amount);
    }
  }

  const expectedCash = openingAmount
    .plus(cashSalesIn)
    .plus(supplies)
    .minus(withdrawals)
    .minus(cashRefundsOut)
    .plus(financial.receipts)
    .minus(financial.payments)
    .minus(financial.receiptReversals)
    .plus(financial.paymentReversals)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

  const salesByPaymentMethod: PaymentTotalsByMethod[] = Array.from(
    methodMap.entries()
  ).map(([method, data]) => ({
    method,
    total: data.total.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP),
    count: data.count,
  }));

  return {
    openingAmount,
    cashSalesIn: cashSalesIn.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP),
    supplies: supplies.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP),
    withdrawals: withdrawals.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP),
    cashRefundsOut: cashRefundsOut.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP),
    expectedCash,
    financial,
    salesByPaymentMethod,
    totalSales: totalSales.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP),
  };
}

// A mesma linha serializa vendas, devoluções, movimentos manuais e fechamento.
export async function lockFinancialSession(tx: Prisma.TransactionClient, companyId: string, cashSessionId: string) {
  const [session] = await tx.$queryRaw<Array<LockedSessionRow & {
    userId: string; active: boolean; openingAmount: Prisma.Decimal;
  }>>`
    SELECT s.id, s."closedAt", s."userId", s."openingAmount", r.active
    FROM "CashSession" s JOIN "CashRegister" r ON r.id = s."cashRegisterId"
    WHERE s.id = ${cashSessionId} AND r."companyId" = ${companyId}
    FOR UPDATE OF s`;
  return session;
}

export async function availableCash(tx: Prisma.TransactionClient, companyId: string,
  cashSessionId: string, openingAmount: Prisma.Decimal) {
  const movements = await tx.cashMovement.findMany({
    where: { companyId, cashSessionId }, select: { type: true, paymentMethod: true, amount: true },
  });
  return calculateSessionTotals(openingAmount, movements).expectedCash;
}

export async function findCashRegisterByIdInCompany(
  companyId: string,
  id: string
): Promise<CashRegisterRecord | null> {
  return prisma.cashRegister.findFirst({
    where: { id, companyId },
    select: cashRegisterSelect,
  });
}

export async function findCashRegistersByCompany(
  companyId: string
): Promise<CashRegisterRecord[]> {
  return prisma.cashRegister.findMany({
    where: { companyId },
    select: cashRegisterSelect,
    orderBy: { name: "asc" },
  });
}

export async function createCashRegisterInCompany(data: {
  companyId: string;
  name: string;
}): Promise<CashRegisterRecord> {
  return prisma.cashRegister.create({
    data: {
      companyId: data.companyId,
      name: data.name,
      active: true,
    },
    select: cashRegisterSelect,
  });
}

export async function findOpenSessionByRegister(
  companyId: string,
  cashRegisterId: string
): Promise<CashSessionRecord | null> {
  return prisma.cashSession.findFirst({
    where: {
      cashRegisterId,
      closedAt: null,
      cashRegister: { companyId },
    },
    select: cashSessionSelect,
  });
}

export async function findOpenSessionsForUserInCompany(
  companyId: string,
  userId: string
): Promise<CashSessionRecord[]> {
  return prisma.cashSession.findMany({
    where: { userId, closedAt: null, cashRegister: { companyId } },
    select: cashSessionSelect,
    take: 2,
  });
}

export async function findSessionByIdInCompany(
  companyId: string,
  id: string
): Promise<CashSessionRecord | null> {
  return prisma.cashSession.findFirst({
    where: {
      id,
      cashRegister: { companyId },
    },
    select: cashSessionSelect,
  });
}

export async function findSessionsByCompany(
  companyId: string,
  filter: CashSessionFilter
): Promise<{ sessions: CashSessionRecord[]; total: number }> {
  const where: Prisma.CashSessionWhereInput = {
    cashRegister: { companyId },
    ...(filter.userId ? { userId: filter.userId } : {}),
    ...(filter.status === "OPEN" ? { closedAt: null } : {}),
    ...(filter.status === "CLOSED" ? { closedAt: { not: null } } : {}),
    ...(filter.startDate || filter.endDate
      ? {
          openedAt: {
            ...(filter.startDate ? { gte: filter.startDate } : {}),
            ...(filter.endDate ? { lte: filter.endDate } : {}),
          },
        }
      : {}),
  };

  const skip = (filter.page - 1) * filter.limit;

  const [sessions, total] = await prisma.$transaction([
    prisma.cashSession.findMany({
      where,
      select: cashSessionSelect,
      orderBy: [{ openedAt: "desc" }, { id: "desc" }],
      skip,
      take: filter.limit,
    }),
    prisma.cashSession.count({ where }),
  ]);

  return { sessions, total };
}

export async function findMovementsBySession(
  companyId: string,
  filter: CashMovementFilter & { cashSessionId: string }
): Promise<{ movements: CashMovementRecord[]; total: number }> {
  const where: Prisma.CashMovementWhereInput = {
    companyId,
    cashSessionId: filter.cashSessionId,
    ...(filter.type ? { type: filter.type } : {}),
  };

  const skip = (filter.page - 1) * filter.limit;

  const [movements, total] = await prisma.$transaction([
    prisma.cashMovement.findMany({
      where,
      select: cashMovementSelect,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip,
      take: filter.limit,
    }),
    prisma.cashMovement.count({ where }),
  ]);

  return { movements, total };
}

export async function findAllMovementsBySession(
  companyId: string,
  cashSessionId: string
): Promise<CashMovementRecord[]> {
  return prisma.cashMovement.findMany({
    where: { companyId, cashSessionId },
    select: cashMovementSelect,
    orderBy: { createdAt: "asc" },
  });
}

export async function findCompletedSalesBySession(
  companyId: string,
  cashSessionId: string
) {
  return prisma.sale.findMany({
    where: {
      companyId,
      cashSessionId,
      status: {
        in: [SaleStatus.COMPLETED, SaleStatus.CANCELLED],
      },
    },
    select: {
      id: true,
      total: true,
      status: true,
      finalizedAt: true,
      createdAt: true,
      customer: {
        select: {
          id: true,
          name: true,
        },
      },
      payments: {
        select: {
          id: true,
          method: true,
          status: true,
          amount: true,
        },
      },
    },
    orderBy: { finalizedAt: "desc" },
  });
}

export type OpenCashSessionTxResult =
  | { status: "REGISTER_NOT_FOUND" }
  | { status: "REGISTER_INACTIVE" }
  | { status: "ALREADY_OPEN"; sessionId: string }
  | { status: "SUCCESS"; session: CashSessionRecord };

export async function openCashSessionTransaction(params: {
  companyId: string;
  cashRegisterId: string;
  userId: string;
  openingAmount: Prisma.Decimal;
  notes?: string | null;
}): Promise<OpenCashSessionTxResult> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<LockedRegisterRow[]>`
      SELECT id, "companyId", name, active
      FROM "CashRegister"
      WHERE id = ${params.cashRegisterId}
        AND "companyId" = ${params.companyId}
      FOR UPDATE
    `;

    const register = rows[0];
    if (!register) {
      return { status: "REGISTER_NOT_FOUND" };
    }

    if (!register.active) {
      return { status: "REGISTER_INACTIVE" };
    }

    const openRows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id
      FROM "CashSession"
      WHERE "cashRegisterId" = ${params.cashRegisterId}
        AND "closedAt" IS NULL
      FOR UPDATE
    `;

    if (openRows.length > 0) {
      return { status: "ALREADY_OPEN", sessionId: openRows[0].id };
    }

    const session = await tx.cashSession.create({
      data: {
        cashRegisterId: params.cashRegisterId,
        userId: params.userId,
        openingAmount: params.openingAmount,
        openingNotes: params.notes ?? null,
      },
      select: cashSessionSelect,
    });

    return { status: "SUCCESS", session };
  });
}

export type CashMovementTxResult =
  | { status: "MULTIPLE" }
  | { status: "NO_OPEN_SESSION" }
  | { status: "SESSION_CLOSED" }
  | { status: "INSUFFICIENT_CASH"; available: Prisma.Decimal }
  | { status: "SUCCESS"; movement: CashMovementRecord; expectedCash: Prisma.Decimal };

export async function registerCashMovementOnOpenSession(params: {
  companyId: string;
  userId: string;
  cashRegisterId?: string;
  type: "SUPPLY" | "WITHDRAWAL";
  requestId?: string;
  amount: Prisma.Decimal;
  description: string;
  notes?: string | null;
}): Promise<CashMovementTxResult> {
  return prisma.$transaction(async (tx) => {
    const session = await lockUserOpenSession(
      tx,
      params.companyId,
      params.userId,
      params.cashRegisterId
    );

    if (session.status !== "LOCKED") {
      return session;
    }

    const movements = await tx.cashMovement.findMany({
      where: { cashSessionId: session.row.id, companyId: params.companyId },
      select: {
        type: true,
        paymentMethod: true,
        amount: true,
      },
    });

    const totals = calculateSessionTotals(session.openingAmount, movements);

    if (
      params.type === CashMovementType.WITHDRAWAL &&
      params.amount.greaterThan(totals.expectedCash)
    ) {
      return { status: "INSUFFICIENT_CASH", available: totals.expectedCash };
    }

    const movement = await tx.cashMovement.create({
      data: {
        companyId: params.companyId,
        cashSessionId: session.row.id,
        userId: params.userId,
        type: params.type,
        requestId: params.requestId,
        amount: params.amount,
        description: params.description,
        notes: params.notes ?? null,
      },
      select: cashMovementSelect,
    });

    const updatedTotals = calculateSessionTotals(session.openingAmount, [
      ...movements,
      {
        type: movement.type,
        paymentMethod: movement.paymentMethod,
        amount: movement.amount,
      },
    ]);

    return {
      status: "SUCCESS",
      movement,
      expectedCash: updatedTotals.expectedCash,
    };
  });
}

export type CloseCashSessionTxResult =
  | { status: "MULTIPLE" }
  | { status: "NO_OPEN_SESSION" }
  | { status: "SESSION_CLOSED" }
  | {
      status: "SUCCESS";
      session: CashSessionRecord;
      totals: SessionCashTotals;
    };

export async function closeCashSessionTransaction(params: {
  companyId: string;
  userId: string;
  cashRegisterId?: string;
  closingAmount: Prisma.Decimal;
  notes?: string | null;
}): Promise<CloseCashSessionTxResult> {
  return prisma.$transaction(async (tx) => {
    const session = await lockUserOpenSession(
      tx,
      params.companyId,
      params.userId,
      params.cashRegisterId
    );

    if (session.status !== "LOCKED") {
      return session;
    }

    const movements = await tx.cashMovement.findMany({
      where: { cashSessionId: session.row.id, companyId: params.companyId },
      select: {
        type: true,
        paymentMethod: true,
        amount: true,
      },
    });

    const totals = calculateSessionTotals(session.openingAmount, movements);
    const difference = params.closingAmount
      .minus(totals.expectedCash)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

    const closed = await tx.cashSession.updateMany({
      where: {
        id: session.row.id,
        closedAt: null,
      },
      data: {
        closedAt: new Date(),
        closedById: params.userId,
        closingAmount: params.closingAmount,
        expectedClosingAmount: totals.expectedCash,
        difference,
        closingNotes: params.notes ?? null,
      },
    });

    if (closed.count === 0) {
      return { status: "SESSION_CLOSED" };
    }

    const updated = await tx.cashSession.findFirst({
      where: { id: session.row.id },
      select: cashSessionSelect,
    });

    if (!updated) {
      return { status: "NO_OPEN_SESSION" };
    }

    return { status: "SUCCESS", session: updated, totals };
  });
}

type LockSessionResult =
  | { status: "MULTIPLE" }
  | { status: "NO_OPEN_SESSION" }
  | { status: "SESSION_CLOSED" }
  | {
      status: "LOCKED";
      row: LockedSessionRow;
      openingAmount: Prisma.Decimal;
    };

async function lockUserOpenSession(
  tx: Prisma.TransactionClient,
  companyId: string,
  userId: string,
  cashRegisterId?: string
): Promise<LockSessionResult> {
  const sessions = await tx.cashSession.findMany({
    where: {
      userId,
      closedAt: null,
      cashRegister: { companyId },
      ...(cashRegisterId ? { cashRegisterId } : {}),
    },
    select: {
      id: true,
      openingAmount: true,
    },
    orderBy: [{ openedAt: "desc" }, { id: "desc" }],
  });

  if (sessions.length > 1) return { status: "MULTIPLE" };
  const current = sessions[0];
  if (!current) {
    return { status: "NO_OPEN_SESSION" };
  }

  const rows = await tx.$queryRaw<LockedSessionRow[]>`
    SELECT id, "closedAt"
    FROM "CashSession"
    WHERE id = ${current.id}
    FOR UPDATE
  `;

  const locked = rows[0];
  if (!locked) {
    return { status: "NO_OPEN_SESSION" };
  }

  if (locked.closedAt) {
    return { status: "SESSION_CLOSED" };
  }

  return {
    status: "LOCKED",
    row: locked,
    openingAmount: current.openingAmount,
  };
}

export async function registerSalePaymentsInTransaction(
  tx: Prisma.TransactionClient,
  params: {
    companyId: string;
    userId: string;
    saleId: string;
    cashSessionId: string;
    payments: Array<{
      id: string;
      method: PaymentMethod;
      status: PaymentStatus;
      amount: Prisma.Decimal;
    }>;
  }
): Promise<{ status: "OK"; count: number } | { status: "DUPLICATE" }> {
  const approved = params.payments.filter(
    (payment) => payment.status === PaymentStatus.APPROVED
  );

  let count = 0;

  for (const payment of approved) {
    const existing = await tx.cashMovement.findFirst({
      where: {
        paymentId: payment.id,
        type: CashMovementType.SALE_PAYMENT,
      },
      select: { id: true },
    });

    if (existing) {
      return { status: "DUPLICATE" };
    }

    await tx.cashMovement.create({
      data: {
        companyId: params.companyId,
        cashSessionId: params.cashSessionId,
        userId: params.userId,
        saleId: params.saleId,
        paymentId: payment.id,
        type: CashMovementType.SALE_PAYMENT,
        paymentMethod: payment.method,
        amount: payment.amount,
        description: `Recebimento de venda (${paymentMethodLabel(payment.method)})`,
      },
    });

    count += 1;
  }

  return { status: "OK", count };
}

export async function registerSaleRefundsInTransaction(
  tx: Prisma.TransactionClient,
  params: {
    companyId: string;
    userId: string;
    saleId: string;
    cashSessionId: string;
    payments: Array<{
      id: string;
      method: PaymentMethod;
      status: PaymentStatus;
      amount: Prisma.Decimal;
    }>;
  }
): Promise<number> {
  const approved = params.payments.filter(
    (payment) => payment.status === PaymentStatus.APPROVED
  );

  let count = 0;

  for (const payment of approved) {
    const existingRefund = await tx.cashMovement.findFirst({
      where: {
        paymentId: payment.id,
        type: CashMovementType.SALE_REFUND,
      },
      select: { id: true },
    });

    if (existingRefund) {
      continue;
    }

    await tx.cashMovement.create({
      data: {
        companyId: params.companyId,
        cashSessionId: params.cashSessionId,
        userId: params.userId,
        saleId: params.saleId,
        paymentId: payment.id,
        type: CashMovementType.SALE_REFUND,
        paymentMethod: payment.method,
        amount: payment.amount,
        description: `Estorno compensatório de venda (${paymentMethodLabel(payment.method)})`,
      },
    });

    count += 1;
  }

  return count;
}

export async function findOpenCashSessionForFinalize(
  tx: Prisma.TransactionClient,
  companyId: string,
  userId: string
): Promise<
  | { status: "NONE" }
  | { status: "MULTIPLE" }
  | { status: "CLOSED" }
  | { status: "OK"; sessionId: string }
> {
  const session = await lockUserOpenSession(tx, companyId, userId);
  switch (session.status) {
    case "NO_OPEN_SESSION": return { status: "NONE" };
    case "SESSION_CLOSED": return { status: "CLOSED" };
    case "MULTIPLE": return session;
    case "LOCKED": return { status: "OK", sessionId: session.row.id };
  }
}
