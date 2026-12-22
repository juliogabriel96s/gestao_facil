import prisma from "../config/database";
import { Prisma } from "../generated/prisma/client";

export const supplierSelect = {
  id: true,
  companyId: true,
  name: true,
  tradeName: true,
  document: true,
  email: true,
  phone: true,
  secondaryPhone: true,
  contactPerson: true,
  address: true,
  city: true,
  state: true,
  zipCode: true,
  notes: true,
  active: true,
  createdAt: true,
  updatedAt: true,
} as const;

export interface SupplierRecord {
  id: string;
  companyId: string;
  name: string;
  tradeName: string | null;
  document: string | null;
  email: string | null;
  phone: string | null;
  secondaryPhone: string | null;
  contactPerson: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zipCode: string | null;
  notes: string | null;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateSupplierData {
  companyId: string;
  name: string;
  tradeName?: string | null;
  document?: string | null;
  email?: string | null;
  phone?: string | null;
  secondaryPhone?: string | null;
  contactPerson?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zipCode?: string | null;
  notes?: string | null;
}

export interface UpdateSupplierData {
  name?: string;
  tradeName?: string | null;
  document?: string | null;
  email?: string | null;
  phone?: string | null;
  secondaryPhone?: string | null;
  contactPerson?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zipCode?: string | null;
  notes?: string | null;
}

export interface SupplierFilter {
  search?: string;
  name?: string;
  tradeName?: string;
  document?: string;
  phone?: string;
  active?: boolean;
  sortBy: "name" | "createdAt";
  sortOrder: "asc" | "desc";
  page: number;
  limit: number;
}

export async function findSupplierByIdInCompany(
  companyId: string,
  id: string
): Promise<SupplierRecord | null> {
  return prisma.supplier.findFirst({
    where: {
      id,
      companyId,
    },
    select: supplierSelect,
  });
}

export async function findSupplierByDocumentInCompany(
  companyId: string,
  document: string,
  excludeId?: string
): Promise<SupplierRecord | null> {
  return prisma.supplier.findFirst({
    where: {
      companyId,
      document,
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: supplierSelect,
  });
}

export async function findSuppliersByCompany(
  companyId: string,
  filter: SupplierFilter
): Promise<{ suppliers: SupplierRecord[]; total: number }> {
  const searchDigits = filter.search ? filter.search.replace(/\D/g, "") : "";

  const where: Prisma.SupplierWhereInput = {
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
    ...(filter.tradeName
      ? {
          tradeName: {
            contains: filter.tradeName,
            mode: "insensitive",
          },
        }
      : {}),
    ...(filter.document
      ? {
          document: {
            contains: filter.document,
          },
        }
      : {}),
    ...(filter.phone
      ? {
          OR: [
            {
              phone: {
                contains: filter.phone,
                mode: "insensitive",
              },
            },
            {
              secondaryPhone: {
                contains: filter.phone,
                mode: "insensitive",
              },
            },
          ],
        }
      : {}),
    ...(filter.search
      ? {
          OR: [
            {
              name: {
                contains: filter.search,
                mode: "insensitive",
              },
            },
            {
              tradeName: {
                contains: filter.search,
                mode: "insensitive",
              },
            },
            {
              contactPerson: {
                contains: filter.search,
                mode: "insensitive",
              },
            },
            ...(searchDigits.length > 0
              ? [
                  {
                    document: {
                      contains: searchDigits,
                    },
                  },
                ]
              : []),
          ],
        }
      : {}),
  };

  const skip = (filter.page - 1) * filter.limit;

  const [suppliers, total] = await prisma.$transaction([
    prisma.supplier.findMany({
      where,
      select: supplierSelect,
      orderBy: {
        [filter.sortBy]: filter.sortOrder,
      },
      skip,
      take: filter.limit,
    }),
    prisma.supplier.count({ where }),
  ]);

  return { suppliers, total };
}

export async function createSupplierInCompany(
  data: CreateSupplierData
): Promise<SupplierRecord> {
  return prisma.supplier.create({
    data: {
      companyId: data.companyId,
      name: data.name,
      tradeName: data.tradeName ?? null,
      document: data.document ?? null,
      email: data.email ?? null,
      phone: data.phone ?? null,
      secondaryPhone: data.secondaryPhone ?? null,
      contactPerson: data.contactPerson ?? null,
      address: data.address ?? null,
      city: data.city ?? null,
      state: data.state ?? null,
      zipCode: data.zipCode ?? null,
      notes: data.notes ?? null,
      active: true,
    },
    select: supplierSelect,
  });
}

export async function updateSupplierInCompany(
  companyId: string,
  id: string,
  data: UpdateSupplierData
): Promise<SupplierRecord> {
  return prisma.supplier.update({
    where: {
      id,
      companyId,
    },
    data,
    select: supplierSelect,
  });
}

export async function setSupplierActiveStatusInCompany(
  companyId: string,
  id: string,
  active: boolean
): Promise<SupplierRecord> {
  return prisma.supplier.update({
    where: {
      id,
      companyId,
    },
    data: { active },
    select: supplierSelect,
  });
}
