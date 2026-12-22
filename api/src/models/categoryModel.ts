import prisma from "../config/database";

export const categorySelect = {
  id: true,
  companyId: true,
  name: true,
  description: true,
  active: true,
  createdAt: true,
  updatedAt: true,
} as const;

export interface CategoryRecord {
  id: string;
  companyId: string;
  name: string;
  description: string | null;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateCategoryData {
  companyId: string;
  name: string;
  description?: string | null;
}

export interface UpdateCategoryData {
  name?: string;
  description?: string | null;
}

export interface CategoryFilter {
  name?: string;
  active?: boolean;
}

export async function findCategoryByNameInCompany(
  companyId: string,
  name: string,
  excludeId?: string
): Promise<CategoryRecord | null> {
  return prisma.category.findFirst({
    where: {
      companyId,
      name: {
        equals: name,
        mode: "insensitive",
      },
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: categorySelect,
  });
}

export async function findCategoryByIdInCompany(
  companyId: string,
  id: string
): Promise<CategoryRecord | null> {
  return prisma.category.findFirst({
    where: {
      id,
      companyId,
    },
    select: categorySelect,
  });
}

export async function findCategoriesByCompany(
  companyId: string,
  filter: CategoryFilter
): Promise<CategoryRecord[]> {
  return prisma.category.findMany({
    where: {
      companyId,
      ...(filter.active !== undefined ? { active: filter.active } : {}),
      ...(filter.name
        ? {
            name: {
              contains: filter.name,
              mode: "insensitive",
            },
          }
        : {}),
    },
    select: categorySelect,
    orderBy: {
      name: "asc",
    },
  });
}

export async function createCategoryInCompany(
  data: CreateCategoryData
): Promise<CategoryRecord> {
  return prisma.category.create({
    data: {
      companyId: data.companyId,
      name: data.name,
      description: data.description ?? null,
      active: true,
    },
    select: categorySelect,
  });
}

export async function updateCategoryInCompany(
  companyId: string,
  id: string,
  data: UpdateCategoryData
): Promise<CategoryRecord> {
  return prisma.category.update({
    where: {
      id,
      companyId,
    },
    data,
    select: categorySelect,
  });
}

export async function setCategoryActiveStatusInCompany(
  companyId: string,
  id: string,
  active: boolean
): Promise<CategoryRecord> {
  return prisma.category.update({
    where: {
      id,
      companyId,
    },
    data: { active },
    select: categorySelect,
  });
}

export async function countProductsByCategoryInCompany(
  companyId: string,
  categoryId: string
): Promise<number> {
  return prisma.product.count({
    where: {
      companyId,
      categoryId,
    },
  });
}
