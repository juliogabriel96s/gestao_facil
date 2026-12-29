import prisma from "../config/database";
import {
  calculateSessionTotals,
  findOpenCashSessionForFinalize,
  registerSalePaymentsInTransaction,
  registerSaleRefundsInTransaction,
} from "./cashModel";
import {
  PaymentMethod,
  PaymentStatus,
  Prisma,
  SaleStatus,
  StockMovementType,
} from "../generated/prisma/client";

export const saleItemSelect = {
  id: true,
  saleId: true,
  productId: true,
  quantity: true,
  unitPrice: true,
  discount: true,
  total: true,
  product: {
    select: {
      id: true,
      name: true,
      sku: true,
      barcode: true,
      active: true,
    },
  },
} as const;

export const paymentSelect = {
  id: true,
  saleId: true,
  method: true,
  status: true,
  amount: true,
  createdAt: true,
} as const;

export const saleSummarySelect = {
  id: true,
  companyId: true,
  customerId: true,
  cashSessionId: true,
  userId: true,
  subtotal: true,
  discount: true,
  total: true,
  status: true,
  notes: true,
  cancelReason: true,
  finalizedAt: true,
  createdAt: true,
  updatedAt: true,
  customer: {
    select: {
      id: true,
      name: true,
      document: true,
      phone: true,
      active: true,
    },
  },
  user: {
    select: {
      id: true,
      name: true,
      email: true,
    },
  },
} as const;

export const saleWithDetailsSelect = {
  ...saleSummarySelect,
  items: {
    select: saleItemSelect,
    orderBy: {
      id: "asc",
    },
  },
  payments: {
    select: paymentSelect,
    orderBy: {
      createdAt: "asc",
    },
  },
} as const;

export interface SaleItemRecord {
  id: string;
  saleId: string;
  productId: string;
  quantity: Prisma.Decimal;
  unitPrice: Prisma.Decimal;
  discount: Prisma.Decimal;
  total: Prisma.Decimal;
  product: {
    id: string;
    name: string;
    sku: string | null;
    barcode: string | null;
    active: boolean;
  };
}

export interface PaymentRecord {
  id: string;
  saleId: string;
  method: PaymentMethod;
  status: PaymentStatus;
  amount: Prisma.Decimal;
  createdAt: Date;
}

export interface SaleSummaryRecord {
  id: string;
  companyId: string;
  customerId: string | null;
  cashSessionId: string | null;
  userId: string;
  subtotal: Prisma.Decimal;
  discount: Prisma.Decimal;
  total: Prisma.Decimal;
  status: SaleStatus;
  notes: string | null;
  cancelReason: string | null;
  finalizedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  customer: {
    id: string;
    name: string;
    document: string | null;
    phone: string | null;
    active: boolean;
  } | null;
  user: {
    id: string;
    name: string;
    email: string;
  };
}

export interface SaleWithDetailsRecord extends SaleSummaryRecord {
  items: SaleItemRecord[];
  payments: PaymentRecord[];
}

export interface CreateSaleItemData {
  productId: string;
  quantity: Prisma.Decimal;
  unitPrice: Prisma.Decimal;
  discount: Prisma.Decimal;
  total: Prisma.Decimal;
}

export interface CreateSaleData {
  companyId: string;
  customerId?: string | null;
  userId: string;
  subtotal: Prisma.Decimal;
  discount: Prisma.Decimal;
  total: Prisma.Decimal;
  notes?: string | null;
  items: CreateSaleItemData[];
}

export interface UpdateSaleData {
  customerId?: string | null;
  subtotal?: Prisma.Decimal;
  discount?: Prisma.Decimal;
  total?: Prisma.Decimal;
  notes?: string | null;
  items?: CreateSaleItemData[];
}

export interface SaleFilter {
  customerId?: string;
  status?: SaleStatus;
  startDate?: Date;
  endDate?: Date;
  page: number;
  limit: number;
}

interface LockedSaleRow {
  id: string;
  status: SaleStatus;
  cashSessionId: string | null;
}

export type FinalizeSaleTxResult =
  | { status: "NOT_FOUND" }
  | { status: "ALREADY_FINALIZED" }
  | { status: "ALREADY_CANCELLED" }
  | { status: "INVALID_STATUS"; currentStatus: SaleStatus }
  | { status: "NO_ITEMS" }
  | { status: "INSUFFICIENT_PAYMENT"; total: Prisma.Decimal; paid: Prisma.Decimal }
  | { status: "PRODUCT_NOT_FOUND"; productId: string }
  | { status: "PRODUCT_INACTIVE"; productName: string }
  | { status: "INSUFFICIENT_STOCK"; productName: string }
  | { status: "ALREADY_DEDUCTED" }
  | { status: "NO_OPEN_CASH_SESSION" }
  | { status: "MULTIPLE_OPEN_CASH_SESSIONS" }
  | { status: "CASH_SESSION_CLOSED" }
  | { status: "DUPLICATE_CASH_MOVEMENT" }
  | {
      status: "SUCCESS";
      sale: SaleWithDetailsRecord;
      stockMovementsCount: number;
      cashMovementsCount: number;
    };

export type CancelSaleTxResult =
  | { status: "REFUND_UNAVAILABLE" }
  | { status: "NOT_FOUND" }
  | { status: "ALREADY_CANCELLED" }
  | { status: "INVALID_STATUS"; currentStatus: SaleStatus }
  | {
      status: "SUCCESS";
      sale: SaleWithDetailsRecord;
      stockRestored: boolean;
      stockMovementsCount: number;
      approvedPaymentsTotal: Prisma.Decimal;
      cashRefundsRegistered: number;
      cashSessionWasOpen: boolean;
      cashSessionWasClosed: boolean;
    };

export type AddPaymentTxResult =
  | { status: "NOT_FOUND" }
  | { status: "INVALID_STATUS"; currentStatus: SaleStatus }
  | { status: "AMOUNT_EXCEEDS_REMAINING"; remaining: Prisma.Decimal }
  | { status: "SUCCESS"; payment: PaymentRecord; sale: SaleWithDetailsRecord };

export async function findSaleByIdInCompany(
  companyId: string,
  id: string
): Promise<SaleWithDetailsRecord | null> {
  return prisma.sale.findFirst({
    where: {
      id,
      companyId,
    },
    select: saleWithDetailsSelect,
  });
}

export async function findSalesByCompany(
  companyId: string,
  filter: SaleFilter
): Promise<{ sales: SaleSummaryRecord[]; total: number }> {
  const where: Prisma.SaleWhereInput = {
    companyId,
    ...(filter.customerId ? { customerId: filter.customerId } : {}),
    ...(filter.status ? { status: filter.status } : {}),
    ...(filter.startDate || filter.endDate
      ? {
          createdAt: {
            ...(filter.startDate ? { gte: filter.startDate } : {}),
            ...(filter.endDate ? { lte: filter.endDate } : {}),
          },
        }
      : {}),
  };

  const skip = (filter.page - 1) * filter.limit;

  const [sales, total] = await prisma.$transaction([
    prisma.sale.findMany({
      where,
      select: saleSummarySelect,
      orderBy: {
        createdAt: "desc",
      },
      skip,
      take: filter.limit,
    }),
    prisma.sale.count({ where }),
  ]);

  return { sales, total };
}

export async function createSaleInCompany(
  data: CreateSaleData
): Promise<SaleWithDetailsRecord> {
  return prisma.sale.create({
    data: {
      companyId: data.companyId,
      customerId: data.customerId ?? null,
      userId: data.userId,
      subtotal: data.subtotal,
      discount: data.discount,
      total: data.total,
      status: SaleStatus.DRAFT,
      notes: data.notes ?? null,
      items: {
        create: data.items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          discount: item.discount,
          total: item.total,
        })),
      },
    },
    select: saleWithDetailsSelect,
  });
}

export async function updateDraftSaleInCompany(
  companyId: string,
  id: string,
  data: UpdateSaleData
): Promise<SaleWithDetailsRecord | null> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<LockedSaleRow[]>`
      SELECT id, status, "cashSessionId"
      FROM "Sale"
      WHERE id = ${id}
        AND "companyId" = ${companyId}
      FOR UPDATE
    `;

    const locked = rows[0];
    if (!locked || locked.status !== SaleStatus.DRAFT) {
      return null;
    }

    if (data.total !== undefined) {
      const approved = await tx.payment.aggregate({
        where: { saleId: id, status: PaymentStatus.APPROVED },
        _sum: { amount: true },
      });
      if (approved._sum.amount?.gt(data.total)) return null;
    }

    if (data.items) {
      await tx.saleItem.deleteMany({
        where: { saleId: id },
      });
    }

    return tx.sale.update({
      where: { id },
      data: {
        ...(data.customerId !== undefined ? { customerId: data.customerId } : {}),
        ...(data.subtotal !== undefined ? { subtotal: data.subtotal } : {}),
        ...(data.discount !== undefined ? { discount: data.discount } : {}),
        ...(data.total !== undefined ? { total: data.total } : {}),
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
        ...(data.items
          ? {
              items: {
                create: data.items.map((item) => ({
                  productId: item.productId,
                  quantity: item.quantity,
                  unitPrice: item.unitPrice,
                  discount: item.discount,
                  total: item.total,
                })),
              },
            }
          : {}),
      },
      select: saleWithDetailsSelect,
    });
  });
}

export async function findPaymentsBySaleInCompany(
  companyId: string,
  saleId: string
): Promise<PaymentRecord[] | null> {
  const sale = await prisma.sale.findFirst({
    where: {
      id: saleId,
      companyId,
    },
    select: { id: true },
  });

  if (!sale) {
    return null;
  }

  return prisma.payment.findMany({
    where: { saleId },
    select: paymentSelect,
    orderBy: { createdAt: "asc" },
  });
}

export async function addPaymentToDraftSale(
  companyId: string,
  saleId: string,
  method: PaymentMethod,
  amount: Prisma.Decimal,
  requestId?: string
): Promise<AddPaymentTxResult> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<LockedSaleRow[]>`
      SELECT id, status, "cashSessionId"
      FROM "Sale"
      WHERE id = ${saleId}
        AND "companyId" = ${companyId}
      FOR UPDATE
    `;

    const locked = rows[0];
    if (!locked) {
      return { status: "NOT_FOUND" };
    }

    if (locked.status !== SaleStatus.DRAFT) {
      return { status: "INVALID_STATUS", currentStatus: locked.status };
    }

    const sale = await tx.sale.findFirst({
      where: { id: saleId, companyId },
      select: saleWithDetailsSelect,
    });

    if (!sale) {
      return { status: "NOT_FOUND" };
    }

    const paid = sale.payments
      .filter((payment) => payment.status === PaymentStatus.APPROVED)
      .reduce((sum, payment) => sum.plus(payment.amount), new Prisma.Decimal(0));

    const remaining = sale.total.minus(paid);

    if (amount.greaterThan(remaining)) {
      return { status: "AMOUNT_EXCEEDS_REMAINING", remaining };
    }

    const payment = await tx.payment.create({
      data: {
        requestId,
        saleId,
        method,
        status: PaymentStatus.APPROVED,
        amount,
      },
      select: paymentSelect,
    });

    const updatedSale = await tx.sale.findFirst({
      where: { id: saleId, companyId },
      select: saleWithDetailsSelect,
    });

    if (!updatedSale) {
      return { status: "NOT_FOUND" };
    }

    return { status: "SUCCESS", payment, sale: updatedSale };
  });
}

function aggregateItemQuantities(
  items: Array<{ productId: string; quantity: Prisma.Decimal }>
): Map<string, Prisma.Decimal> {
  const aggregated = new Map<string, Prisma.Decimal>();

  for (const item of items) {
    const current = aggregated.get(item.productId) ?? new Prisma.Decimal(0);
    aggregated.set(item.productId, current.plus(item.quantity));
  }

  return aggregated;
}

// Prisma commits a resolved callback, including a domain error returned after writes.
class SaleRollback extends Error {
  constructor(readonly result: Exclude<FinalizeSaleTxResult | CancelSaleTxResult, { status: "SUCCESS" }>) {
    super(result.status);
  }
}

async function runSaleTransaction<T extends FinalizeSaleTxResult | CancelSaleTxResult>(
  operation: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  try {
    return await prisma.$transaction(async tx => {
      const result = await operation(tx);
      if (result.status !== "SUCCESS") throw new SaleRollback(result);
      return result;
    });
  } catch (error) {
    if (error instanceof SaleRollback) return error.result as T;
    throw error;
  }
}

type Tx = Prisma.TransactionClient;

export interface SaleFinancing {
  replay(tx: Tx): Promise<boolean>;
  prepare(tx: Tx, customerId: string | null, balance: Prisma.Decimal): Promise<() => Promise<void>>;
}

async function saleSnapshot(tx: Tx, companyId: string, id: string) {
  const sale = await tx.sale.findFirstOrThrow({ where: { id, companyId }, select: saleWithDetailsSelect });
  const where = { companyId, saleId: id };
  const stockMovementsCount = await tx.stockMovement.count({ where: { ...where, type: "EXIT" } });
  return { sale, stockMovementsCount };
}

export async function finalizeSaleTransaction(
  companyId: string,
  id: string,
  userId: string,
  financing?: SaleFinancing
): Promise<FinalizeSaleTxResult> {
  return runSaleTransaction<FinalizeSaleTxResult>(async (tx) => {
    const rows = await tx.$queryRaw<LockedSaleRow[]>`
      SELECT id, status, "cashSessionId"
      FROM "Sale"
      WHERE id = ${id}
        AND "companyId" = ${companyId}
      FOR UPDATE
    `;

    const lockedSale = rows[0];
    if (!lockedSale) {
      return { status: "NOT_FOUND" };
    }

    if (await financing?.replay(tx)) {
      const snapshot = await saleSnapshot(tx, companyId, id);
      const cashMovementsCount = await tx.cashMovement.count({ where: { companyId, saleId: id, type: "SALE_PAYMENT" } });
      return { status: "SUCCESS", ...snapshot, cashMovementsCount };
    }
    if (lockedSale.status === SaleStatus.COMPLETED) {
      return { status: "ALREADY_FINALIZED" };
    }

    if (lockedSale.status === SaleStatus.CANCELLED) {
      return { status: "ALREADY_CANCELLED" };
    }

    if (lockedSale.status !== SaleStatus.DRAFT) {
      return {
        status: "INVALID_STATUS",
        currentStatus: lockedSale.status,
      };
    }

    const existingExits = await tx.stockMovement.count({
      where: {
        saleId: id,
        companyId,
        type: StockMovementType.EXIT,
      },
    });

    if (existingExits > 0) {
      return { status: "ALREADY_DEDUCTED" };
    }

    const items = await tx.saleItem.findMany({
      where: { saleId: id },
      select: {
        productId: true,
        quantity: true,
      },
    });

    if (items.length === 0) {
      return { status: "NO_ITEMS" };
    }

    const saleTotals = await tx.sale.findFirst({
      where: { id, companyId },
      select: {
        total: true,
        customerId: true,
        payments: {
          select: {
            id: true,
            method: true,
            amount: true,
            status: true,
          },
        },
      },
    });

    if (!saleTotals) {
      return { status: "NOT_FOUND" };
    }

    const paid = saleTotals.payments
      .filter((payment) => payment.status === PaymentStatus.APPROVED)
      .reduce((sum, payment) => sum.plus(payment.amount), new Prisma.Decimal(0));

    const issue = await financing?.prepare(tx, saleTotals.customerId, saleTotals.total.minus(paid));
    if (!financing && !paid.equals(saleTotals.total)) {
      return {
        status: "INSUFFICIENT_PAYMENT",
        total: saleTotals.total,
        paid,
      };
    }

    const quantitiesByProduct = aggregateItemQuantities(items);
    const productIds = Array.from(quantitiesByProduct.keys()).sort();

    for (const productId of productIds) {
      const quantity = quantitiesByProduct.get(productId);
      if (!quantity) {
        continue;
      }

      const productRows = await tx.$queryRaw<
        Array<{ id: string; name: string; active: boolean; stock: Prisma.Decimal }>
      >`
        SELECT id, name, active, stock
        FROM "Product"
        WHERE id = ${productId}
          AND "companyId" = ${companyId}
        FOR UPDATE
      `;

      const product = productRows[0];
      if (!product) {
        return { status: "PRODUCT_NOT_FOUND", productId };
      }

      if (!product.active) {
        return { status: "PRODUCT_INACTIVE", productName: product.name };
      }

      const updated = await tx.product.updateMany({
        where: {
          id: productId,
          companyId,
          active: true,
          stock: {
            gte: quantity,
          },
        },
        data: {
          stock: {
            decrement: quantity,
          },
        },
      });

      if (updated.count === 0) {
        return { status: "INSUFFICIENT_STOCK", productName: product.name };
      }

      await tx.stockMovement.create({
        data: {
          companyId,
          productId,
          userId,
          saleId: id,
          type: StockMovementType.EXIT,
          quantity,
          reason: "Baixa de estoque por finalização de venda",
        },
      });
    }

    const cashSession = await findOpenCashSessionForFinalize(tx, companyId, userId);

    if (cashSession.status === "NONE") {
      return { status: "NO_OPEN_CASH_SESSION" };
    }

    if (cashSession.status === "MULTIPLE") {
      return { status: "MULTIPLE_OPEN_CASH_SESSIONS" };
    }

    if (cashSession.status === "CLOSED") {
      return { status: "CASH_SESSION_CLOSED" };
    }

    const cashResult = await registerSalePaymentsInTransaction(tx, {
      companyId,
      userId,
      saleId: id,
      cashSessionId: cashSession.sessionId,
      payments: saleTotals.payments,
    });

    if (cashResult.status === "DUPLICATE") {
      return { status: "DUPLICATE_CASH_MOVEMENT" };
    }

    await issue?.();
    const sale = await tx.sale.update({
      where: { id },
      data: {
        status: SaleStatus.COMPLETED,
        finalizedAt: new Date(),
        cashSessionId: cashSession.sessionId,
      },
      select: saleWithDetailsSelect,
    });

    return {
      status: "SUCCESS",
      sale,
      stockMovementsCount: productIds.length,
      cashMovementsCount: cashResult.count,
    };
  });
}

export async function cancelSaleTransaction(
  companyId: string,
  id: string,
  userId: string,
  expectedStatus: SaleStatus,
  confirmed: boolean,
  reason: string | null | undefined,
  cancelLinked: (tx: Tx, state: SaleStatus) => Promise<boolean>
): Promise<CancelSaleTxResult> {
  return runSaleTransaction<CancelSaleTxResult>(async (tx) => {
    const rows = await tx.$queryRaw<LockedSaleRow[]>`
      SELECT id, status, "cashSessionId"
      FROM "Sale"
      WHERE id = ${id}
        AND "companyId" = ${companyId}
      FOR UPDATE
    `;

    const lockedSale = rows[0];
    if (!lockedSale) {
      return { status: "NOT_FOUND" };
    }

    if (await cancelLinked(tx, lockedSale.status)) {
      const snapshot = await saleSnapshot(tx, companyId, id);
      const approvedPaymentsTotal = snapshot.sale.payments
        .filter(p => p.status === PaymentStatus.APPROVED)
        .reduce((sum, p) => sum.plus(p.amount), new Prisma.Decimal(0));
      const cashRefundsRegistered = await tx.cashMovement.count({ where: { companyId, saleId: id, type: "SALE_REFUND" } });
      const session = await tx.cashSession.findFirst({
        where: { id: lockedSale.cashSessionId!, cashRegister: { companyId } }, select: { closedAt: true },
      });
      return { status: "SUCCESS", ...snapshot, stockRestored: true, approvedPaymentsTotal,
        cashRefundsRegistered, cashSessionWasOpen: !session?.closedAt, cashSessionWasClosed: !!session?.closedAt };
    }

    if (lockedSale.status === SaleStatus.CANCELLED) {
      return { status: "ALREADY_CANCELLED" };
    }

    if (
      lockedSale.status !== SaleStatus.DRAFT &&
      lockedSale.status !== SaleStatus.COMPLETED
    ) {
      return {
        status: "INVALID_STATUS",
        currentStatus: lockedSale.status,
      };
    }

    if (lockedSale.status !== expectedStatus) {
      return { status: "INVALID_STATUS", currentStatus: lockedSale.status };
    }

    const shouldRestoreStock = lockedSale.status === SaleStatus.COMPLETED;
    let stockMovementsCount = 0;

    if (shouldRestoreStock) {
      const items = await tx.saleItem.findMany({
        where: { saleId: id },
        select: {
          productId: true,
          quantity: true,
        },
      });

      const quantitiesByProduct = aggregateItemQuantities(items);
      const productIds = Array.from(quantitiesByProduct.keys()).sort();

      for (const productId of productIds) {
        const quantity = quantitiesByProduct.get(productId);
        if (!quantity) {
          continue;
        }

        await tx.$queryRaw`
          SELECT id
          FROM "Product"
          WHERE id = ${productId}
            AND "companyId" = ${companyId}
          FOR UPDATE
        `;

        const restored = await tx.product.updateMany({
          where: {
            id: productId,
            companyId,
          },
          data: {
            stock: {
              increment: quantity,
            },
          },
        });

        if (!restored.count) return { status: "NOT_FOUND" };
        await tx.stockMovement.create({
          data: {
            companyId,
            productId,
            userId,
            saleId: id,
            type: StockMovementType.ENTRY,
            quantity,
            reason: "Devolução de estoque por cancelamento de venda",
          },
        });

        stockMovementsCount += 1;
      }
    }

    let cashRefundsRegistered = 0;
    let cashSessionWasOpen = false;
    let cashSessionWasClosed = false;

    if (shouldRestoreStock && lockedSale.cashSessionId) {
      const sessionRows = await tx.$queryRaw<
        Array<{ id: string; closedAt: Date | null; companyId: string }>
      >`
        SELECT cs.id, cs."closedAt", cr."companyId"
        FROM "CashSession" cs
        INNER JOIN "CashRegister" cr ON cr.id = cs."cashRegisterId"
        WHERE cs.id = ${lockedSale.cashSessionId}
        FOR UPDATE OF cs
      `;

      const cashSession = sessionRows[0];
      if (cashSession && cashSession.companyId === companyId) {
        if (cashSession.closedAt) {
          cashSessionWasClosed = true;
        } else {
          cashSessionWasOpen = true;
          if (confirmed) {
            const session = await tx.cashSession.findUniqueOrThrow({
              where: { id: cashSession.id },
              select: { openingAmount: true },
            });
            const movements = await tx.cashMovement.findMany({
              where: { companyId, cashSessionId: cashSession.id },
              select: { type: true, amount: true, paymentMethod: true, paymentId: true, saleId: true },
            });
            const payments = await tx.payment.findMany({
              where: { saleId: id, method: PaymentMethod.CASH, status: PaymentStatus.APPROVED },
            });
            const refund = payments.reduce((sum, p) => sum.plus(p.amount), new Prisma.Decimal(0));
            const available = calculateSessionTotals(session.openingAmount, movements).expectedCash;
            const matched = payments.every(p => movements.some(m =>
              m.saleId === id && m.paymentId === p.id && m.type === "SALE_PAYMENT" &&
              m.paymentMethod === p.method && m.amount.equals(p.amount)
            ));
            if (!matched || refund.gt(available)) return { status: "REFUND_UNAVAILABLE" };
            cashRefundsRegistered = await registerSaleRefundsInTransaction(tx, {
              companyId, userId, saleId: id, cashSessionId: cashSession.id, payments,
            });
            if (cashRefundsRegistered !== payments.length) return { status: "REFUND_UNAVAILABLE" };
          }
        }
      }
    }

    if (confirmed && !cashRefundsRegistered) return { status: "REFUND_UNAVAILABLE" };

    const sale = await tx.sale.update({
      where: { id },
      data: {
        status: SaleStatus.CANCELLED,
        ...(reason !== undefined ? { cancelReason: reason } : {}),
      },
      select: saleWithDetailsSelect,
    });

    const approvedPaymentsTotal = sale.payments
      .filter((payment) => payment.status === PaymentStatus.APPROVED)
      .reduce((sum, payment) => sum.plus(payment.amount), new Prisma.Decimal(0));

    return {
      status: "SUCCESS",
      sale,
      stockRestored: shouldRestoreStock,
      stockMovementsCount,
      approvedPaymentsTotal,
      cashRefundsRegistered,
      cashSessionWasOpen,
      cashSessionWasClosed,
    };
  });
}
