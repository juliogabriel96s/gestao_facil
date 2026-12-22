import prisma from "../config/database";
import { Prisma, StockMovementType } from "../generated/prisma/client";

export const stockMovementSelect = {
  id: true,
  companyId: true,
  productId: true,
  userId: true,
  type: true,
  quantity: true,
  reason: true,
  notes: true,
  description: true,
  createdAt: true,
  product: {
    select: {
      id: true,
      name: true,
      sku: true,
      barcode: true,
      stock: true,
      minStock: true,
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

export const stockProductSummarySelect = {
  id: true,
  name: true,
  sku: true,
  barcode: true,
  stock: true,
  minStock: true,
  active: true,
} as const;

export interface StockMovementProductSummary {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  stock: Prisma.Decimal;
  minStock: Prisma.Decimal;
  active: boolean;
}

export interface StockMovementUserSummary {
  id: string;
  name: string;
  email: string;
}

export interface StockMovementRecord {
  id: string;
  companyId: string;
  productId: string;
  userId: string | null;
  type: StockMovementType;
  quantity: Prisma.Decimal;
  reason: string | null;
  notes: string | null;
  description: string | null;
  createdAt: Date;
  product: StockMovementProductSummary;
  user: StockMovementUserSummary | null;
}

export interface StockMovementFilter {
  productId?: string;
  type?: StockMovementType;
  userId?: string;
  startDate?: Date;
  endDate?: Date;
  page: number;
  limit: number;
}

export interface LowStockProductRow {
  id: string;
  name: string;
  stock: Prisma.Decimal;
  minStock: Prisma.Decimal;
  category: {
    id: string;
    name: string;
    active: boolean;
  } | null;
}

interface RawLowStockRow {
  id: string;
  name: string;
  stock: Prisma.Decimal;
  minStock: Prisma.Decimal;
  categoryId: string | null;
  categoryName: string | null;
  categoryActive: boolean | null;
}

interface LockedProductRow {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  stock: Prisma.Decimal;
  minStock: Prisma.Decimal;
  active: boolean;
}

export interface StockMutationParams {
  companyId: string;
  productId: string;
  userId: string;
  quantity: number;
  reason?: string | null;
  notes?: string | null;
}

export type StockEntryTxResult =
  | { status: "NOT_FOUND" }
  | { status: "INACTIVE" }
  | {
      status: "SUCCESS";
      movement: StockMovementRecord;
      product: StockMovementProductSummary;
    };

export type StockExitTxResult =
  | { status: "NOT_FOUND" }
  | { status: "INACTIVE" }
  | { status: "INSUFFICIENT_STOCK" }
  | {
      status: "SUCCESS";
      movement: StockMovementRecord;
      product: StockMovementProductSummary;
    };

export type StockAdjustmentTxResult =
  | { status: "NOT_FOUND" }
  | { status: "INACTIVE" }
  | {
      status: "NO_CHANGE";
      previousStock: Prisma.Decimal;
      currentStock: Prisma.Decimal;
      difference: Prisma.Decimal;
      product: StockMovementProductSummary;
    }
  | {
      status: "SUCCESS";
      previousStock: Prisma.Decimal;
      currentStock: Prisma.Decimal;
      difference: Prisma.Decimal;
      movement: StockMovementRecord;
      product: StockMovementProductSummary;
    };

export async function registerEntryTransaction(
  params: StockMutationParams
): Promise<StockEntryTxResult> {
  const quantityDecimal = new Prisma.Decimal(params.quantity);

  return prisma.$transaction(async (tx) => {
    const product = await tx.product.findFirst({
      where: {
        id: params.productId,
        companyId: params.companyId,
      },
      select: stockProductSummarySelect,
    });

    if (!product) {
      return { status: "NOT_FOUND" };
    }

    if (!product.active) {
      return { status: "INACTIVE" };
    }

    const updated = await tx.product.updateMany({
      where: {
        id: params.productId,
        companyId: params.companyId,
        active: true,
      },
      data: {
        stock: {
          increment: quantityDecimal,
        },
      },
    });

    if (updated.count === 0) {
      return { status: "INACTIVE" };
    }

    const movement = await tx.stockMovement.create({
      data: {
        companyId: params.companyId,
        productId: params.productId,
        userId: params.userId,
        type: StockMovementType.ENTRY,
        quantity: quantityDecimal,
        reason: params.reason ?? null,
        notes: params.notes ?? null,
      },
      select: stockMovementSelect,
    });

    return {
      status: "SUCCESS",
      movement,
      product: movement.product,
    };
  });
}

export async function registerExitTransaction(
  params: StockMutationParams
): Promise<StockExitTxResult> {
  const quantityDecimal = new Prisma.Decimal(params.quantity);

  return prisma.$transaction(async (tx) => {
    const product = await tx.product.findFirst({
      where: {
        id: params.productId,
        companyId: params.companyId,
      },
      select: stockProductSummarySelect,
    });

    if (!product) {
      return { status: "NOT_FOUND" };
    }

    if (!product.active) {
      return { status: "INACTIVE" };
    }

    // Atomic conditional decrement prevents race conditions and negative stock.
    const updated = await tx.product.updateMany({
      where: {
        id: params.productId,
        companyId: params.companyId,
        active: true,
        stock: {
          gte: quantityDecimal,
        },
      },
      data: {
        stock: {
          decrement: quantityDecimal,
        },
      },
    });

    if (updated.count === 0) {
      return { status: "INSUFFICIENT_STOCK" };
    }

    const movement = await tx.stockMovement.create({
      data: {
        companyId: params.companyId,
        productId: params.productId,
        userId: params.userId,
        type: StockMovementType.EXIT,
        quantity: quantityDecimal,
        reason: params.reason ?? null,
        notes: params.notes ?? null,
      },
      select: stockMovementSelect,
    });

    return {
      status: "SUCCESS",
      movement,
      product: movement.product,
    };
  });
}

export async function registerAdjustmentTransaction(
  params: StockMutationParams
): Promise<StockAdjustmentTxResult> {
  const countedStock = new Prisma.Decimal(params.quantity);

  return prisma.$transaction(async (tx) => {
    // Row-level lock guarantees accurate diff calculation under concurrent requests.
    const rows = await tx.$queryRaw<LockedProductRow[]>`
      SELECT id, name, sku, barcode, stock, "minStock", active
      FROM "Product"
      WHERE id = ${params.productId}
        AND "companyId" = ${params.companyId}
      FOR UPDATE
    `;

    const lockedProduct = rows[0];
    if (!lockedProduct) {
      return { status: "NOT_FOUND" };
    }

    if (!lockedProduct.active) {
      return { status: "INACTIVE" };
    }

    const previousStock = new Prisma.Decimal(lockedProduct.stock);
    const difference = countedStock.minus(previousStock);

    if (difference.isZero()) {
      return {
        status: "NO_CHANGE",
        previousStock,
        currentStock: previousStock,
        difference,
        product: {
          id: lockedProduct.id,
          name: lockedProduct.name,
          sku: lockedProduct.sku,
          barcode: lockedProduct.barcode,
          stock: previousStock,
          minStock: new Prisma.Decimal(lockedProduct.minStock),
          active: lockedProduct.active,
        },
      };
    }

    await tx.product.update({
      where: {
        id: params.productId,
        companyId: params.companyId,
      },
      data: {
        stock: countedStock,
      },
    });

    const movement = await tx.stockMovement.create({
      data: {
        companyId: params.companyId,
        productId: params.productId,
        userId: params.userId,
        type: StockMovementType.ADJUSTMENT,
        quantity: difference,
        reason: params.reason ?? null,
        notes: params.notes ?? null,
      },
      select: stockMovementSelect,
    });

    return {
      status: "SUCCESS",
      previousStock,
      currentStock: countedStock,
      difference,
      movement,
      product: movement.product,
    };
  });
}

export async function findStockMovementsByCompany(
  companyId: string,
  filter: StockMovementFilter
): Promise<{ movements: StockMovementRecord[]; total: number }> {
  const where: Prisma.StockMovementWhereInput = {
    companyId,
    ...(filter.productId ? { productId: filter.productId } : {}),
    ...(filter.type ? { type: filter.type } : {}),
    ...(filter.userId ? { userId: filter.userId } : {}),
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

  const [movements, total] = await prisma.$transaction([
    prisma.stockMovement.findMany({
      where,
      select: stockMovementSelect,
      orderBy: {
        createdAt: "desc",
      },
      skip,
      take: filter.limit,
    }),
    prisma.stockMovement.count({ where }),
  ]);

  return { movements, total };
}

export async function findStockMovementByIdInCompany(
  companyId: string,
  id: string
): Promise<StockMovementRecord | null> {
  return prisma.stockMovement.findFirst({
    where: {
      id,
      companyId,
    },
    select: stockMovementSelect,
  });
}

export async function findLowStockProductsByCompany(
  companyId: string
): Promise<LowStockProductRow[]> {
  const rows = await prisma.$queryRaw<RawLowStockRow[]>`
    SELECT
      p.id,
      p.name,
      p.stock,
      p."minStock",
      c.id AS "categoryId",
      c.name AS "categoryName",
      c.active AS "categoryActive"
    FROM "Product" p
    LEFT JOIN "Category" c
      ON c.id = p."categoryId"
     AND c."companyId" = p."companyId"
    WHERE p."companyId" = ${companyId}
      AND p.active = true
      AND p.stock <= p."minStock"
    ORDER BY (p.stock - p."minStock") ASC, p.name ASC
  `;

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    stock: row.stock,
    minStock: row.minStock,
    category: row.categoryId
      ? {
          id: row.categoryId,
          name: row.categoryName ?? "",
          active: Boolean(row.categoryActive),
        }
      : null,
  }));
}
