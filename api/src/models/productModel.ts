import prisma from "../config/database";
import { Prisma } from "../generated/prisma/client";

export const productSelect = {
  id: true,
  companyId: true,
  categoryId: true,
  name: true,
  description: true,
  sku: true,
  barcode: true,
  costPrice: true,
  salePrice: true,
  stock: true,
  minStock: true,
  active: true,
  createdAt: true,
  updatedAt: true,
  category: {
    select: {
      id: true,
      name: true,
      active: true,
    },
  },
} as const;

export interface ProductCategorySummary {
  id: string;
  name: string;
  active: boolean;
}

export interface ProductRecord {
  id: string;
  companyId: string;
  categoryId: string | null;
  name: string;
  description: string | null;
  sku: string | null;
  barcode: string | null;
  costPrice: Prisma.Decimal;
  salePrice: Prisma.Decimal;
  stock: Prisma.Decimal;
  minStock: Prisma.Decimal;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
  category: ProductCategorySummary | null;
}

export interface CreateProductData {
  companyId: string;
  categoryId?: string | null;
  name: string;
  description?: string | null;
  sku?: string | null;
  barcode?: string | null;
  costPrice?: number;
  salePrice: number;
  stock?: number;
  minStock?: number;
}

export interface UpdateProductData {
  categoryId?: string | null;
  name?: string;
  description?: string | null;
  sku?: string | null;
  barcode?: string | null;
  costPrice?: number;
  salePrice?: number;
  stock?: number;
  minStock?: number;
}

export interface ProductFilter {
  name?: string;
  categoryId?: string;
  active?: boolean;
  sku?: string;
  barcode?: string;
  page: number;
  limit: number;
}

export async function findProductByIdInCompany(
  companyId: string,
  id: string
): Promise<ProductRecord | null> {
  return prisma.product.findFirst({
    where: {
      id,
      companyId,
    },
    select: productSelect,
  });
}

export async function findProductBySkuInCompany(
  companyId: string,
  sku: string,
  excludeId?: string
): Promise<ProductRecord | null> {
  return prisma.product.findFirst({
    where: {
      companyId,
      sku: {
        equals: sku,
        mode: "insensitive",
      },
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: productSelect,
  });
}

export async function findProductByBarcodeInCompany(
  companyId: string,
  barcode: string,
  excludeId?: string
): Promise<ProductRecord | null> {
  return prisma.product.findFirst({
    where: {
      companyId,
      barcode: {
        equals: barcode,
      },
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: productSelect,
  });
}

export async function findProductsByCompany(
  companyId: string,
  filter: ProductFilter
): Promise<{ products: ProductRecord[]; total: number }> {
  const where: Prisma.ProductWhereInput = {
    companyId,
    ...(filter.categoryId ? { categoryId: filter.categoryId } : {}),
    ...(filter.active !== undefined ? { active: filter.active } : {}),
    ...(filter.name
      ? {
          name: {
            contains: filter.name,
            mode: "insensitive",
          },
        }
      : {}),
    ...(filter.sku
      ? {
          sku: {
            contains: filter.sku,
            mode: "insensitive",
          },
        }
      : {}),
    ...(filter.barcode
      ? {
          barcode: {
            contains: filter.barcode,
            mode: "insensitive",
          },
        }
      : {}),
  };

  const skip = (filter.page - 1) * filter.limit;

  const [products, total] = await prisma.$transaction([
    prisma.product.findMany({
      where,
      select: productSelect,
      orderBy: {
        name: "asc",
      },
      skip,
      take: filter.limit,
    }),
    prisma.product.count({ where }),
  ]);

  return { products, total };
}

export async function createProductInCompany(
  data: CreateProductData
): Promise<ProductRecord> {
  return prisma.product.create({
    data: {
      companyId: data.companyId,
      categoryId: data.categoryId ?? null,
      name: data.name,
      description: data.description ?? null,
      sku: data.sku ?? null,
      barcode: data.barcode ?? null,
      costPrice: new Prisma.Decimal(data.costPrice ?? 0),
      salePrice: new Prisma.Decimal(data.salePrice),
      stock: new Prisma.Decimal(data.stock ?? 0),
      minStock: new Prisma.Decimal(data.minStock ?? 0),
      active: true,
    },
    select: productSelect,
  });
}

export async function updateProductInCompany(
  companyId: string,
  id: string,
  data: UpdateProductData
): Promise<ProductRecord> {
  return prisma.product.update({
    where: {
      id,
      companyId,
    },
    data: {
      ...(data.categoryId !== undefined ? { categoryId: data.categoryId } : {}),
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.description !== undefined ? { description: data.description } : {}),
      ...(data.sku !== undefined ? { sku: data.sku } : {}),
      ...(data.barcode !== undefined ? { barcode: data.barcode } : {}),
      ...(data.costPrice !== undefined
        ? { costPrice: new Prisma.Decimal(data.costPrice) }
        : {}),
      ...(data.salePrice !== undefined
        ? { salePrice: new Prisma.Decimal(data.salePrice) }
        : {}),
      ...(data.stock !== undefined
        ? { stock: new Prisma.Decimal(data.stock) }
        : {}),
      ...(data.minStock !== undefined
        ? { minStock: new Prisma.Decimal(data.minStock) }
        : {}),
    },
    select: productSelect,
  });
}

export async function setProductActiveStatusInCompany(
  companyId: string,
  id: string,
  active: boolean
): Promise<ProductRecord> {
  return prisma.product.update({
    where: {
      id,
      companyId,
    },
    data: { active },
    select: productSelect,
  });
}
