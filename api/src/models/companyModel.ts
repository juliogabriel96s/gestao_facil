import prisma from "../config/database";
import { UserRole } from "../generated/prisma/client";

export const companySelect = {
  id: true,
  name: true,
  document: true,
  email: true,
  phone: true,
  active: true,
  createdAt: true,
  updatedAt: true,
} as const;

export const membershipSelect = {
  id: true,
  userId: true,
  companyId: true,
  role: true,
  active: true,
  createdAt: true,
} as const;

export interface CompanyRecord {
  id: string;
  name: string;
  document: string | null;
  email: string | null;
  phone: string | null;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface MembershipRecord {
  id: string;
  userId: string;
  companyId: string;
  role: UserRole;
  active: boolean;
  createdAt: Date;
}

export interface MembershipWithCompany extends MembershipRecord {
  company: CompanyRecord;
}

export interface CreateCompanyData {
  name: string;
  document?: string | null;
  email?: string | null;
  phone?: string | null;
}

export interface UpdateCompanyData {
  name?: string;
  document?: string | null;
  email?: string | null;
  phone?: string | null;
}

export async function findCompanyByDocument(
  document: string
): Promise<CompanyRecord | null> {
  return prisma.company.findUnique({
    where: { document },
    select: companySelect,
  });
}

export async function createCompanyWithOwner(
  data: CreateCompanyData,
  ownerUserId: string
): Promise<{ company: CompanyRecord; membership: MembershipRecord }> {
  return prisma.$transaction(async (tx) => {
    const company = await tx.company.create({
      data: {
        name: data.name,
        document: data.document ?? null,
        email: data.email ?? null,
        phone: data.phone ?? null,
      },
      select: companySelect,
    });

    const membership = await tx.membership.create({
      data: {
        userId: ownerUserId,
        companyId: company.id,
        role: UserRole.OWNER,
        active: true,
      },
      select: membershipSelect,
    });

    return { company, membership };
  });
}

export async function findActiveCompaniesByUserId(
  userId: string
): Promise<Array<{ company: CompanyRecord; role: UserRole }>> {
  return prisma.membership.findMany({
    where: {
      userId,
      active: true,
      company: {
        active: true,
      },
    },
    select: {
      role: true,
      company: {
        select: companySelect,
      },
    },
    orderBy: {
      company: {
        createdAt: "desc",
      },
    },
  });
}

export async function findMembershipByUserAndCompany(
  userId: string,
  companyId: string
): Promise<MembershipWithCompany | null> {
  return prisma.membership.findUnique({
    where: {
      userId_companyId: {
        userId,
        companyId,
      },
    },
    select: {
      ...membershipSelect,
      company: {
        select: companySelect,
      },
    },
  });
}

export async function updateCompanyById(
  id: string,
  data: UpdateCompanyData
): Promise<CompanyRecord> {
  return prisma.company.update({
    where: { id },
    data,
    select: companySelect,
  });
}

export async function deactivateCompanyById(id: string): Promise<CompanyRecord> {
  return prisma.company.update({
    where: { id },
    data: { active: false },
    select: companySelect,
  });
}

export async function activateCompanyById(id: string): Promise<CompanyRecord> {
  return prisma.company.update({
    where: { id },
    data: { active: true },
    select: companySelect,
  });
}
