import prisma from "../config/database";
import {
  Prisma,
  PurchaseStatus,
  StockMovementType,
} from "../generated/prisma/client";

export const purchaseItemSelect = {
  id: true,
  purchaseId: true,
  productId: true,
  quantity: true,
  unitCost: true,
  discount: true,
  total: true,
  createdAt: true,
  updatedAt: true,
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

export const purchaseSummarySelect = {
  id: true,
  companyId: true,
  supplierId: true,
  userId: true,
  receivedById: true,
  invoiceNumber: true,
  invoiceSeries: true,
  purchaseDate: true,
  expectedDeliveryDate: true,
  receivedAt: true,
  subtotal: true,
  discount: true,
  additionalExpenses: true,
  total: true,
  status: true,
  notes: true,
  cancelReason: true,
  createdAt: true,
  updatedAt: true,
  supplier: {
    select: {
      id: true,
      name: true,
      tradeName: true,
      document: true,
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
  receivedBy: {
    select: {
      id: true,
      name: true,
      email: true,
    },
  },
} as const;

export const purchaseWithItemsSelect = {
  ...purchaseSummarySelect,
  items: {
    select: purchaseItemSelect,
    orderBy: {
      createdAt: "asc",
    },
  },
} as const;

export interface PurchaseItemRecord {
  id: string;
  purchaseId: string;
  productId: string;
  quantity: Prisma.Decimal;
  unitCost: Prisma.Decimal;
  discount: Prisma.Decimal;
  total: Prisma.Decimal;
  createdAt: Date;
  updatedAt: Date;
  product: {
    id: string;
    name: string;
    sku: string | null;
    barcode: string | null;
    active: boolean;
  };
}

export interface PurchaseSummaryRecord {
  id: string;
  companyId: string;
  supplierId: string;
  userId: string;
  receivedById: string | null;
  invoiceNumber: string | null;
  invoiceSeries: string | null;
  purchaseDate: Date;
  expectedDeliveryDate: Date | null;
  receivedAt: Date | null;
  subtotal: Prisma.Decimal;
  discount: Prisma.Decimal;
  additionalExpenses: Prisma.Decimal;
  total: Prisma.Decimal;
  status: PurchaseStatus;
  notes: string | null;
  cancelReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  supplier: {
    id: string;
    name: string;
    tradeName: string | null;
    document: string | null;
    active: boolean;
  };
  user: {
    id: string;
    name: string;
    email: string;
  };
  receivedBy: {
    id: string;
    name: string;
    email: string;
  } | null;
}

export interface PurchaseWithItemsRecord extends PurchaseSummaryRecord {
  items: PurchaseItemRecord[];
}

export interface CreatePurchaseItemData {
  productId: string;
  quantity: Prisma.Decimal;
  unitCost: Prisma.Decimal;
  discount: Prisma.Decimal;
  total: Prisma.Decimal;
}

export interface CreatePurchaseData {
  companyId: string;
  supplierId: string;
  userId: string;
  invoiceNumber?: string | null;
  invoiceSeries?: string | null;
  purchaseDate?: Date;
  expectedDeliveryDate?: Date | null;
  subtotal: Prisma.Decimal;
  discount: Prisma.Decimal;
  additionalExpenses: Prisma.Decimal;
  total: Prisma.Decimal;
  status: PurchaseStatus;
  notes?: string | null;
  items: CreatePurchaseItemData[];
}

export interface UpdatePurchaseData {
  supplierId?: string;
  invoiceNumber?: string | null;
  invoiceSeries?: string | null;
  purchaseDate?: Date;
  expectedDeliveryDate?: Date | null;
  subtotal?: Prisma.Decimal;
  discount?: Prisma.Decimal;
  additionalExpenses?: Prisma.Decimal;
  total?: Prisma.Decimal;
  notes?: string | null;
  items?: CreatePurchaseItemData[];
}

export interface PurchaseFilter {
  supplierId?: string;
  status?: PurchaseStatus;
  startDate?: Date;
  endDate?: Date;
  page: number;
  limit: number;
}

interface LockedPurchaseRow {
  id: string;
  status: PurchaseStatus;
  invoiceNumber: string | null;
  invoiceSeries: string | null;
}

export interface ReceiptRow extends LockedPurchaseRow {
  companyId: string;
  supplierId: string;
  total: Prisma.Decimal;
}

export type ReceivePurchaseTxResult =
  | { status: "NOT_FOUND" }
  | { status: "ALREADY_RECEIVED" }
  | { status: "EXISTING_ENTRIES" }
  | { status: "INVALID_STATUS"; currentStatus: PurchaseStatus }
  | { status: "NO_ITEMS" }
  | { status: "PRODUCT_NOT_FOUND"; productId: string }
  | { status: "PRODUCT_INACTIVE"; productName: string }
  | {
      status: "SUCCESS";
      purchase: PurchaseWithItemsRecord;
      stockMovementsCount: number;
    };

export async function findPurchaseByIdInCompany(
  companyId: string,
  id: string
): Promise<PurchaseWithItemsRecord | null> {
  return prisma.purchase.findFirst({
    where: {
      id,
      companyId,
    },
    select: purchaseWithItemsSelect,
  });
}

export async function findPurchasesByCompany(
  companyId: string,
  filter: PurchaseFilter
): Promise<{ purchases: PurchaseSummaryRecord[]; total: number }> {
  const where: Prisma.PurchaseWhereInput = {
    companyId,
    ...(filter.supplierId ? { supplierId: filter.supplierId } : {}),
    ...(filter.status ? { status: filter.status } : {}),
    ...(filter.startDate || filter.endDate
      ? {
          purchaseDate: {
            ...(filter.startDate ? { gte: filter.startDate } : {}),
            ...(filter.endDate ? { lte: filter.endDate } : {}),
          },
        }
      : {}),
  };

  const skip = (filter.page - 1) * filter.limit;

  const [purchases, total] = await prisma.$transaction([
    prisma.purchase.findMany({
      where,
      select: purchaseSummarySelect,
      orderBy: {
        purchaseDate: "desc",
      },
      skip,
      take: filter.limit,
    }),
    prisma.purchase.count({ where }),
  ]);

  return { purchases, total };
}

export async function createPurchaseInCompany(
  data: CreatePurchaseData
): Promise<PurchaseWithItemsRecord> {
  return prisma.$transaction(async (tx) => {
    const purchase = await tx.purchase.create({
      data: {
        companyId: data.companyId,
        supplierId: data.supplierId,
        userId: data.userId,
        invoiceNumber: data.invoiceNumber ?? null,
        invoiceSeries: data.invoiceSeries ?? null,
        ...(data.purchaseDate ? { purchaseDate: data.purchaseDate } : {}),
        expectedDeliveryDate: data.expectedDeliveryDate ?? null,
        subtotal: data.subtotal,
        discount: data.discount,
        additionalExpenses: data.additionalExpenses,
        total: data.total,
        status: data.status,
        notes: data.notes ?? null,
        items: {
          create: data.items.map((item) => ({
            productId: item.productId,
            quantity: item.quantity,
            unitCost: item.unitCost,
            discount: item.discount,
            total: item.total,
          })),
        },
      },
      select: purchaseWithItemsSelect,
    });

    return purchase;
  });
}

export async function updateDraftPurchaseInCompany(
  companyId: string,
  id: string,
  data: UpdatePurchaseData
): Promise<PurchaseWithItemsRecord | null> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<LockedPurchaseRow[]>`
      SELECT id, status, "invoiceNumber", "invoiceSeries"
      FROM "Purchase"
      WHERE id = ${id}
        AND "companyId" = ${companyId}
      FOR UPDATE
    `;

    const locked = rows[0];
    if (!locked || locked.status !== PurchaseStatus.DRAFT) {
      return null;
    }

    if (data.items) {
      await tx.purchaseItem.deleteMany({
        where: { purchaseId: id },
      });
    }

    return tx.purchase.update({
      where: { id },
      data: {
        ...(data.supplierId !== undefined ? { supplierId: data.supplierId } : {}),
        ...(data.invoiceNumber !== undefined
          ? { invoiceNumber: data.invoiceNumber }
          : {}),
        ...(data.invoiceSeries !== undefined
          ? { invoiceSeries: data.invoiceSeries }
          : {}),
        ...(data.purchaseDate !== undefined
          ? { purchaseDate: data.purchaseDate }
          : {}),
        ...(data.expectedDeliveryDate !== undefined
          ? { expectedDeliveryDate: data.expectedDeliveryDate }
          : {}),
        ...(data.subtotal !== undefined ? { subtotal: data.subtotal } : {}),
        ...(data.discount !== undefined ? { discount: data.discount } : {}),
        ...(data.additionalExpenses !== undefined
          ? { additionalExpenses: data.additionalExpenses }
          : {}),
        ...(data.total !== undefined ? { total: data.total } : {}),
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
        ...(data.items
          ? {
              items: {
                create: data.items.map((item) => ({
                  productId: item.productId,
                  quantity: item.quantity,
                  unitCost: item.unitCost,
                  discount: item.discount,
                  total: item.total,
                })),
              },
            }
          : {}),
      },
      select: purchaseWithItemsSelect,
    });
  });
}

export async function confirmPurchaseInCompany(
  companyId: string,
  id: string
): Promise<PurchaseWithItemsRecord | null> {
  return prisma.$transaction(async (tx) => {
    const updated = await tx.purchase.updateMany({
      where: {
        id,
        companyId,
        status: PurchaseStatus.DRAFT,
      },
      data: {
        status: PurchaseStatus.PENDING,
      },
    });

    if (updated.count === 0) {
      return null;
    }

    return tx.purchase.findFirst({
      where: { id, companyId },
      select: purchaseWithItemsSelect,
    });
  });
}

export async function cancelPurchaseInCompany(
  companyId: string,
  id: string,
  reason?: string | null
): Promise<PurchaseWithItemsRecord | null> {
  return prisma.$transaction(async (tx) => {
    const updated = await tx.purchase.updateMany({
      where: {
        id,
        companyId,
        status: {
          in: [PurchaseStatus.DRAFT, PurchaseStatus.PENDING],
        },
      },
      data: {
        status: PurchaseStatus.CANCELLED,
        ...(reason !== undefined ? { cancelReason: reason } : {}),
      },
    });

    if (updated.count === 0) {
      return null;
    }

    return tx.purchase.findFirst({
      where: { id, companyId },
      select: purchaseWithItemsSelect,
    });
  });
}

export async function receivePurchaseTransaction(
  companyId: string,
  id: string,
  receivedByUserId: string
): Promise<ReceivePurchaseTxResult> {
  return prisma.$transaction(tx => receiveLocked(tx, companyId, id, receivedByUserId));
}

export async function receiveLocked(
  tx: Prisma.TransactionClient, companyId: string, id: string, receivedByUserId: string,
  prepare?: (purchase: ReceiptRow) => Promise<() => Promise<void>>,
): Promise<ReceivePurchaseTxResult> {
    // A compra serializa tentativas tradicionais e integradas.
    const rows = await tx.$queryRaw<ReceiptRow[]>`
      SELECT id, status, "invoiceNumber", "invoiceSeries", "companyId", "supplierId", total
      FROM "Purchase"
      WHERE id = ${id}
        AND "companyId" = ${companyId}
      FOR UPDATE
    `;

    const lockedPurchase = rows[0];
    if (!lockedPurchase) {
      return { status: "NOT_FOUND" };
    }

    if (lockedPurchase.status === PurchaseStatus.RECEIVED) {
      return { status: "ALREADY_RECEIVED" };
    }

    if (lockedPurchase.status !== PurchaseStatus.PENDING) {
      return {
        status: "INVALID_STATUS",
        currentStatus: lockedPurchase.status,
      };
    }

    // Uma tentativa anterior à correção pode ter gravado só parte das entradas.
    const existingEntry = await tx.stockMovement.findFirst({
      where: { companyId, purchaseId: id, type: StockMovementType.ENTRY },
      select: { id: true },
    });
    if (existingEntry) {
      return { status: "EXISTING_ENTRIES" };
    }

    const items = await tx.purchaseItem.findMany({
      where: { purchaseId: id },
      select: {
        productId: true,
        quantity: true,
      },
    });

    if (items.length === 0) {
      return { status: "NO_ITEMS" };
    }

    const invoiceNote = lockedPurchase.invoiceNumber
      ? `NF ${lockedPurchase.invoiceNumber}${
          lockedPurchase.invoiceSeries ? `-${lockedPurchase.invoiceSeries}` : ""
        }`
      : null;

    // Mesma ordem de bloqueio das vendas, mesmo com itens repetidos ou invertidos.
    const productIds = Array.from(new Set(items.map(item => item.productId))).sort();
    for (const productId of productIds) {
      const [product] = await tx.$queryRaw<Array<{ name: string; active: boolean }>>`
        SELECT name, active
        FROM "Product"
        WHERE id = ${productId} AND "companyId" = ${companyId}
        FOR UPDATE
      `;

      if (!product) {
        return { status: "PRODUCT_NOT_FOUND", productId };
      }

      if (!product.active) {
        return { status: "PRODUCT_INACTIVE", productName: product.name };
      }
    }

    const generate = await prepare?.(lockedPurchase);
    // Após a primeira escrita de estoque, qualquer falha deve lançar exceção para reverter tudo.
    for (const item of items) {
      const updated = await tx.product.updateMany({
        where: {
          id: item.productId,
          companyId,
          active: true,
        },
        data: {
          stock: {
            increment: item.quantity,
          },
        },
      });
      if (updated.count !== 1) {
        throw new Error("Falha ao atualizar o estoque do produto bloqueado.");
      }

      await tx.stockMovement.create({
        data: {
          companyId,
          productId: item.productId,
          userId: receivedByUserId,
          purchaseId: id,
          type: StockMovementType.ENTRY,
          quantity: item.quantity,
          reason: "Recebimento de compra",
          notes: invoiceNote,
        },
      });
    }

    await generate?.();
    const purchase = await tx.purchase.update({
      where: { id, companyId, status: PurchaseStatus.PENDING },
      data: {
        status: PurchaseStatus.RECEIVED,
        receivedAt: new Date(),
        receivedById: receivedByUserId,
      },
      select: purchaseWithItemsSelect,
    });

    return {
      status: "SUCCESS",
      purchase,
      stockMovementsCount: items.length,
    };
}
