import prisma from "../config/database";
import {
  PaymentMethod,
  PaymentStatus,
  Prisma,
  SaleStatus,
} from "../generated/prisma/client";

export const customerSelect = {
  id: true,
  companyId: true,
  name: true,
  document: true,
  email: true,
  phone: true,
  address: true,
  city: true,
  state: true,
  zipCode: true,
  notes: true,
  active: true,
  createdAt: true,
  updatedAt: true,
} as const;

export interface CustomerRecord {
  id: string;
  companyId: string;
  name: string;
  document: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zipCode: string | null;
  notes: string | null;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateCustomerData {
  companyId: string;
  name: string;
  document?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zipCode?: string | null;
  notes?: string | null;
}

export interface UpdateCustomerData {
  name?: string;
  document?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zipCode?: string | null;
  notes?: string | null;
}

export interface CustomerFilter {
  name?: string;
  document?: string;
  phone?: string;
  active?: boolean;
  sortBy: "name" | "createdAt";
  sortOrder: "asc" | "desc";
  page: number;
  limit: number;
}

export interface CustomerPurchasePayment {
  id: string;
  method: PaymentMethod;
  status: PaymentStatus;
  amount: Prisma.Decimal;
}

export interface CustomerPurchaseRecord {
  id: string;
  createdAt: Date;
  total: Prisma.Decimal;
  status: SaleStatus;
  payments: CustomerPurchasePayment[];
}

export async function findCustomerByIdInCompany(
  companyId: string,
  id: string
): Promise<CustomerRecord | null> {
  return prisma.customer.findFirst({
    where: {
      id,
      companyId,
    },
    select: customerSelect,
  });
}

export async function findCustomerByDocumentInCompany(
  companyId: string,
  document: string,
  excludeId?: string
): Promise<CustomerRecord | null> {
  return prisma.customer.findFirst({
    where: {
      companyId,
      document,
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: customerSelect,
  });
}

export async function findCustomersByCompany(
  companyId: string,
  filter: CustomerFilter
): Promise<{ customers: CustomerRecord[]; total: number }> {
  const where: Prisma.CustomerWhereInput = {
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
    ...(filter.document
      ? {
          document: {
            contains: filter.document,
          },
        }
      : {}),
    ...(filter.phone
      ? {
          phone: {
            contains: filter.phone,
            mode: "insensitive",
          },
        }
      : {}),
  };

  const skip = (filter.page - 1) * filter.limit;

  const [customers, total] = await prisma.$transaction([
    prisma.customer.findMany({
      where,
      select: customerSelect,
      orderBy: {
        [filter.sortBy]: filter.sortOrder,
      },
      skip,
      take: filter.limit,
    }),
    prisma.customer.count({ where }),
  ]);

  return { customers, total };
}

export async function createCustomerInCompany(
  data: CreateCustomerData
): Promise<CustomerRecord> {
  return prisma.customer.create({
    data: {
      companyId: data.companyId,
      name: data.name,
      document: data.document ?? null,
      email: data.email ?? null,
      phone: data.phone ?? null,
      address: data.address ?? null,
      city: data.city ?? null,
      state: data.state ?? null,
      zipCode: data.zipCode ?? null,
      notes: data.notes ?? null,
      active: true,
    },
    select: customerSelect,
  });
}

export async function updateCustomerInCompany(
  companyId: string,
  id: string,
  data: UpdateCustomerData
): Promise<CustomerRecord> {
  return prisma.customer.update({
    where: {
      id,
      companyId,
    },
    data,
    select: customerSelect,
  });
}

export async function setCustomerActiveStatusInCompany(
  companyId: string,
  id: string,
  active: boolean
): Promise<CustomerRecord> {
  return prisma.customer.update({
    where: {
      id,
      companyId,
    },
    data: { active },
    select: customerSelect,
  });
}

export async function findCustomerPurchasesInCompany(
  companyId: string,
  customerId: string,
  page: number,
  limit: number
): Promise<{ purchases: CustomerPurchaseRecord[]; total: number }> {
  const where: Prisma.SaleWhereInput = {
    companyId,
    customerId,
  };

  const skip = (page - 1) * limit;

  const [purchases, total] = await prisma.$transaction([
    prisma.sale.findMany({
      where,
      select: {
        id: true,
        createdAt: true,
        total: true,
        status: true,
        payments: {
          select: {
            id: true,
            method: true,
            status: true,
            amount: true,
          },
          orderBy: {
            createdAt: "asc",
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
      skip,
      take: limit,
    }),
    prisma.sale.count({ where }),
  ]);

  return { purchases, total };
}
