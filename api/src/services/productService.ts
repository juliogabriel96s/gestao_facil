import { Prisma, UserRole } from "../generated/prisma/client";
import { findCategoryByIdInCompany } from "../models/categoryModel";
import {
  createProductInCompany,
  findProductByBarcodeInCompany,
  findProductByIdInCompany,
  findProductBySkuInCompany,
  findProductsByCompany,
  setProductActiveStatusInCompany,
  updateProductInCompany,
  type ProductRecord,
} from "../models/productModel";
import {
  assertCompanyRole,
  type AuthorizedCompanyContext,
} from "./companyService";
import type {
  CreateProductInput,
  ListProductsQuery,
  UpdateProductInput,
} from "../utils/validators";

const MANAGE_PRODUCT_ROLES: readonly UserRole[] = [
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

export interface ListProductsResult {
  products: ProductRecord[];
  pagination: PaginationMeta;
}

export class ProductError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "ProductError";
    this.statusCode = statusCode;
  }
}

function mapUniqueConstraintError(
  error: unknown
): ProductError | null {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== "P2002"
  ) {
    return null;
  }

  const target = error.meta?.target;
  const targetFields = Array.isArray(target)
    ? target.map(String)
    : typeof target === "string"
      ? [target]
      : [];

  if (targetFields.some((field) => field.includes("sku"))) {
    return new ProductError(
      "Já existe um produto cadastrado com este SKU nesta empresa.",
      409
    );
  }

  if (targetFields.some((field) => field.includes("barcode"))) {
    return new ProductError(
      "Já existe um produto cadastrado com este código de barras nesta empresa.",
      409
    );
  }

  return new ProductError(
    "Já existe um produto com os mesmos identificadores únicos nesta empresa.",
    409
  );
}

async function ensureCategoryBelongsToCompany(
  companyId: string,
  categoryId: string,
  requireActive: boolean
): Promise<void> {
  const category = await findCategoryByIdInCompany(companyId, categoryId);

  if (!category) {
    throw new ProductError("Categoria não encontrada nesta empresa.", 404);
  }

  if (requireActive && !category.active) {
    throw new ProductError("A categoria selecionada está inativa.", 400);
  }
}

async function ensureUniqueIdentifiers(
  companyId: string,
  sku: string | null | undefined,
  barcode: string | null | undefined,
  excludeId?: string
): Promise<void> {
  if (sku) {
    const existingBySku = await findProductBySkuInCompany(companyId, sku, excludeId);
    if (existingBySku) {
      throw new ProductError(
        "Já existe um produto cadastrado com este SKU nesta empresa.",
        409
      );
    }
  }

  if (barcode) {
    const existingByBarcode = await findProductByBarcodeInCompany(
      companyId,
      barcode,
      excludeId
    );
    if (existingByBarcode) {
      throw new ProductError(
        "Já existe um produto cadastrado com este código de barras nesta empresa.",
        409
      );
    }
  }
}

export async function createProduct(
  context: AuthorizedCompanyContext,
  input: CreateProductInput
): Promise<ProductRecord> {
  assertCompanyRole(context.membership, MANAGE_PRODUCT_ROLES);

  const companyId = context.company.id;

  if (input.categoryId) {
    await ensureCategoryBelongsToCompany(companyId, input.categoryId, true);
  }

  await ensureUniqueIdentifiers(companyId, input.sku, input.barcode);

  try {
    return await createProductInCompany({
      companyId,
      categoryId: input.categoryId,
      name: input.name,
      description: input.description,
      sku: input.sku,
      barcode: input.barcode,
      costPrice: input.costPrice,
      salePrice: input.salePrice,
      stock: input.stock,
      minStock: input.minStock,
    });
  } catch (error) {
    const uniqueError = mapUniqueConstraintError(error);
    if (uniqueError) {
      throw uniqueError;
    }

    throw error;
  }
}

export async function listProducts(
  context: AuthorizedCompanyContext,
  query: ListProductsQuery
): Promise<ListProductsResult> {
  const { products, total } = await findProductsByCompany(context.company.id, {
    name: query.name,
    categoryId: query.categoryId,
    active: query.active,
    sku: query.sku,
    barcode: query.barcode,
    page: query.page,
    limit: query.limit,
  });

  const totalPages = total === 0 ? 0 : Math.ceil(total / query.limit);

  return {
    products,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages,
    },
  };
}

export async function getProductDetails(
  context: AuthorizedCompanyContext,
  productId: string
): Promise<ProductRecord> {
  const product = await findProductByIdInCompany(context.company.id, productId);
  if (!product) {
    throw new ProductError("Produto não encontrado ou sem acesso.", 404);
  }

  return product;
}

export async function updateProduct(
  context: AuthorizedCompanyContext,
  productId: string,
  input: UpdateProductInput
): Promise<ProductRecord> {
  assertCompanyRole(context.membership, MANAGE_PRODUCT_ROLES);

  const companyId = context.company.id;

  const currentProduct = await findProductByIdInCompany(companyId, productId);
  if (!currentProduct) {
    throw new ProductError("Produto não encontrado ou sem acesso.", 404);
  }

  if (
    input.categoryId !== undefined &&
    input.categoryId !== null &&
    input.categoryId !== currentProduct.categoryId
  ) {
    await ensureCategoryBelongsToCompany(companyId, input.categoryId, true);
  }

  await ensureUniqueIdentifiers(
    companyId,
    input.sku,
    input.barcode,
    productId
  );

  try {
    return await updateProductInCompany(companyId, productId, {
      ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.sku !== undefined ? { sku: input.sku } : {}),
      ...(input.barcode !== undefined ? { barcode: input.barcode } : {}),
      ...(input.costPrice !== undefined ? { costPrice: input.costPrice } : {}),
      ...(input.salePrice !== undefined ? { salePrice: input.salePrice } : {}),
      ...(input.stock !== undefined ? { stock: input.stock } : {}),
      ...(input.minStock !== undefined ? { minStock: input.minStock } : {}),
    });
  } catch (error) {
    const uniqueError = mapUniqueConstraintError(error);
    if (uniqueError) {
      throw uniqueError;
    }

    throw error;
  }
}

export async function deactivateProduct(
  context: AuthorizedCompanyContext,
  productId: string
): Promise<ProductRecord> {
  assertCompanyRole(context.membership, MANAGE_PRODUCT_ROLES);

  const companyId = context.company.id;

  const currentProduct = await findProductByIdInCompany(companyId, productId);
  if (!currentProduct) {
    throw new ProductError("Produto não encontrado ou sem acesso.", 404);
  }

  return setProductActiveStatusInCompany(companyId, productId, false);
}

export async function activateProduct(
  context: AuthorizedCompanyContext,
  productId: string
): Promise<ProductRecord> {
  assertCompanyRole(context.membership, MANAGE_PRODUCT_ROLES);

  const companyId = context.company.id;

  const currentProduct = await findProductByIdInCompany(companyId, productId);
  if (!currentProduct) {
    throw new ProductError("Produto não encontrado ou sem acesso.", 404);
  }

  return setProductActiveStatusInCompany(companyId, productId, true);
}
