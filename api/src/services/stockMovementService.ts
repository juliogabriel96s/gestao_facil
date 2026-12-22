import { Prisma, StockMovementType, UserRole } from "../generated/prisma/client";
import { findProductByIdInCompany } from "../models/productModel";
import {
  findLowStockProductsByCompany,
  findStockMovementByIdInCompany,
  findStockMovementsByCompany,
  registerAdjustmentTransaction,
  registerEntryTransaction,
  registerExitTransaction,
  type LowStockProductRow,
  type StockMovementProductSummary,
  type StockMovementRecord,
} from "../models/stockMovementModel";
import {
  assertCompanyRole,
  type AuthorizedCompanyContext,
} from "./companyService";
import type {
  ListStockMovementsQuery,
  PaginationQuery,
  StockMovementInput,
} from "../utils/validators";

const MANAGE_STOCK_ROLES: readonly UserRole[] = [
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

export interface StockMutationResult {
  movement: StockMovementRecord;
  product: StockMovementProductSummary;
}

export interface StockAdjustmentResult {
  adjusted: boolean;
  previousStock: Prisma.Decimal;
  currentStock: Prisma.Decimal;
  difference: Prisma.Decimal;
  movement: StockMovementRecord | null;
  product: StockMovementProductSummary;
}

export interface ListStockMovementsResult {
  movements: StockMovementRecord[];
  pagination: PaginationMeta;
}

export interface ProductMovementHistoryResult {
  product: {
    id: string;
    name: string;
    sku: string | null;
    barcode: string | null;
    stock: Prisma.Decimal;
    minStock: Prisma.Decimal;
    active: boolean;
  };
  movements: StockMovementRecord[];
  pagination: PaginationMeta;
}

export class StockMovementError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "StockMovementError";
    this.statusCode = statusCode;
  }
}

export async function registerStockEntry(
  context: AuthorizedCompanyContext,
  userId: string,
  input: StockMovementInput
): Promise<StockMutationResult> {
  assertCompanyRole(context.membership, MANAGE_STOCK_ROLES);

  const result = await registerEntryTransaction({
    companyId: context.company.id,
    productId: input.productId,
    userId,
    quantity: input.quantity,
    reason: input.reason,
    notes: input.notes,
  });

  if (result.status === "NOT_FOUND") {
    throw new StockMovementError("Produto não encontrado ou sem acesso.", 404);
  }

  if (result.status === "INACTIVE") {
    throw new StockMovementError(
      "Não é possível movimentar o estoque de um produto inativo.",
      400
    );
  }

  return {
    movement: result.movement,
    product: result.product,
  };
}

export async function registerStockExit(
  context: AuthorizedCompanyContext,
  userId: string,
  input: StockMovementInput
): Promise<StockMutationResult> {
  assertCompanyRole(context.membership, MANAGE_STOCK_ROLES);

  const result = await registerExitTransaction({
    companyId: context.company.id,
    productId: input.productId,
    userId,
    quantity: input.quantity,
    reason: input.reason,
    notes: input.notes,
  });

  if (result.status === "NOT_FOUND") {
    throw new StockMovementError("Produto não encontrado ou sem acesso.", 404);
  }

  if (result.status === "INACTIVE") {
    throw new StockMovementError(
      "Não é possível movimentar o estoque de um produto inativo.",
      400
    );
  }

  if (result.status === "INSUFFICIENT_STOCK") {
    throw new StockMovementError(
      "Estoque insuficiente para realizar a saída solicitada.",
      400
    );
  }

  return {
    movement: result.movement,
    product: result.product,
  };
}

export async function registerStockAdjustment(
  context: AuthorizedCompanyContext,
  userId: string,
  input: StockMovementInput
): Promise<StockAdjustmentResult> {
  assertCompanyRole(context.membership, MANAGE_STOCK_ROLES);

  const result = await registerAdjustmentTransaction({
    companyId: context.company.id,
    productId: input.productId,
    userId,
    quantity: input.quantity,
    reason: input.reason,
    notes: input.notes,
  });

  if (result.status === "NOT_FOUND") {
    throw new StockMovementError("Produto não encontrado ou sem acesso.", 404);
  }

  if (result.status === "INACTIVE") {
    throw new StockMovementError(
      "Não é possível movimentar o estoque de um produto inativo.",
      400
    );
  }

  if (result.status === "NO_CHANGE") {
    return {
      adjusted: false,
      previousStock: result.previousStock,
      currentStock: result.currentStock,
      difference: result.difference,
      movement: null,
      product: result.product,
    };
  }

  return {
    adjusted: true,
    previousStock: result.previousStock,
    currentStock: result.currentStock,
    difference: result.difference,
    movement: result.movement,
    product: result.product,
  };
}

export async function listStockMovements(
  context: AuthorizedCompanyContext,
  query: ListStockMovementsQuery
): Promise<ListStockMovementsResult> {
  const { movements, total } = await findStockMovementsByCompany(context.company.id, {
    productId: query.productId,
    type: query.type ? (query.type as StockMovementType) : undefined,
    userId: query.userId,
    startDate: query.startDate,
    endDate: query.endDate,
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

export async function getStockMovementDetails(
  context: AuthorizedCompanyContext,
  movementId: string
): Promise<StockMovementRecord> {
  const movement = await findStockMovementByIdInCompany(
    context.company.id,
    movementId
  );

  if (!movement) {
    throw new StockMovementError("Movimentação não encontrada ou sem acesso.", 404);
  }

  return movement;
}

export async function getProductMovementHistory(
  context: AuthorizedCompanyContext,
  productId: string,
  query: PaginationQuery
): Promise<ProductMovementHistoryResult> {
  const product = await findProductByIdInCompany(context.company.id, productId);
  if (!product) {
    throw new StockMovementError("Produto não encontrado ou sem acesso.", 404);
  }

  const { movements, total } = await findStockMovementsByCompany(context.company.id, {
    productId,
    page: query.page,
    limit: query.limit,
  });

  return {
    product: {
      id: product.id,
      name: product.name,
      sku: product.sku,
      barcode: product.barcode,
      stock: product.stock,
      minStock: product.minStock,
      active: product.active,
    },
    movements,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
    },
  };
}

export async function listLowStockProducts(
  context: AuthorizedCompanyContext
): Promise<LowStockProductRow[]> {
  return findLowStockProductsByCompany(context.company.id);
}
