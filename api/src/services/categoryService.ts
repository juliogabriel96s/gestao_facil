import { Prisma, UserRole } from "../generated/prisma/client";
import {
  countProductsByCategoryInCompany,
  createCategoryInCompany,
  findCategoriesByCompany,
  findCategoryByIdInCompany,
  findCategoryByNameInCompany,
  setCategoryActiveStatusInCompany,
  updateCategoryInCompany,
  type CategoryRecord,
} from "../models/categoryModel";
import {
  assertCompanyRole,
  type AuthorizedCompanyContext,
} from "./companyService";
import type {
  CreateCategoryInput,
  ListCategoriesQuery,
  UpdateCategoryInput,
} from "../utils/validators";

const MANAGE_CATEGORY_ROLES: readonly UserRole[] = [
  UserRole.OWNER,
  UserRole.ADMIN,
  UserRole.MANAGER,
];

export interface DeactivateCategoryResult {
  category: CategoryRecord;
  linkedProductsCount: number;
}

export class CategoryError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "CategoryError";
    this.statusCode = statusCode;
  }
}

export async function createCategory(
  context: AuthorizedCompanyContext,
  input: CreateCategoryInput
): Promise<CategoryRecord> {
  assertCompanyRole(context.membership, MANAGE_CATEGORY_ROLES);

  const companyId = context.company.id;

  const existingCategory = await findCategoryByNameInCompany(companyId, input.name);
  if (existingCategory) {
    throw new CategoryError(
      "Já existe uma categoria cadastrada com este nome nesta empresa.",
      409
    );
  }

  try {
    return await createCategoryInCompany({
      companyId,
      name: input.name,
      description: input.description,
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new CategoryError(
        "Já existe uma categoria cadastrada com este nome nesta empresa.",
        409
      );
    }

    throw error;
  }
}

export async function listCategories(
  context: AuthorizedCompanyContext,
  query: ListCategoriesQuery
): Promise<CategoryRecord[]> {
  return findCategoriesByCompany(context.company.id, {
    name: query.name,
    active: query.active,
  });
}

export async function getCategoryDetails(
  context: AuthorizedCompanyContext,
  categoryId: string
): Promise<CategoryRecord> {
  const category = await findCategoryByIdInCompany(context.company.id, categoryId);
  if (!category) {
    throw new CategoryError("Categoria não encontrada ou sem acesso.", 404);
  }

  return category;
}

export async function updateCategory(
  context: AuthorizedCompanyContext,
  categoryId: string,
  input: UpdateCategoryInput
): Promise<CategoryRecord> {
  assertCompanyRole(context.membership, MANAGE_CATEGORY_ROLES);

  const companyId = context.company.id;

  const currentCategory = await findCategoryByIdInCompany(companyId, categoryId);
  if (!currentCategory) {
    throw new CategoryError("Categoria não encontrada ou sem acesso.", 404);
  }

  if (input.name !== undefined) {
    const duplicateCategory = await findCategoryByNameInCompany(
      companyId,
      input.name,
      categoryId
    );
    if (duplicateCategory) {
      throw new CategoryError(
        "Já existe uma categoria cadastrada com este nome nesta empresa.",
        409
      );
    }
  }

  try {
    return await updateCategoryInCompany(companyId, categoryId, {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new CategoryError(
        "Já existe uma categoria cadastrada com este nome nesta empresa.",
        409
      );
    }

    throw error;
  }
}

export async function deactivateCategory(
  context: AuthorizedCompanyContext,
  categoryId: string
): Promise<DeactivateCategoryResult> {
  assertCompanyRole(context.membership, MANAGE_CATEGORY_ROLES);

  const companyId = context.company.id;

  const currentCategory = await findCategoryByIdInCompany(companyId, categoryId);
  if (!currentCategory) {
    throw new CategoryError("Categoria não encontrada ou sem acesso.", 404);
  }

  const linkedProductsCount = await countProductsByCategoryInCompany(
    companyId,
    categoryId
  );

  const category = await setCategoryActiveStatusInCompany(
    companyId,
    categoryId,
    false
  );

  return {
    category,
    linkedProductsCount,
  };
}

export async function activateCategory(
  context: AuthorizedCompanyContext,
  categoryId: string
): Promise<CategoryRecord> {
  assertCompanyRole(context.membership, MANAGE_CATEGORY_ROLES);

  const companyId = context.company.id;

  const currentCategory = await findCategoryByIdInCompany(companyId, categoryId);
  if (!currentCategory) {
    throw new CategoryError("Categoria não encontrada ou sem acesso.", 404);
  }

  return setCategoryActiveStatusInCompany(companyId, categoryId, true);
}
