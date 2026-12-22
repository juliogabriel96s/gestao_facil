import { Prisma, UserRole } from "../generated/prisma/client";
import {
  activateCompanyById,
  createCompanyWithOwner,
  deactivateCompanyById,
  findActiveCompaniesByUserId,
  findCompanyByDocument,
  findMembershipByUserAndCompany,
  updateCompanyById,
  type CompanyRecord,
  type MembershipRecord,
} from "../models/companyModel";
import type { CreateCompanyInput, UpdateCompanyInput } from "../utils/validators";

const MANAGE_COMPANY_ROLES: readonly UserRole[] = [UserRole.OWNER, UserRole.ADMIN];
const COMPANY_STATUS_ROLES: readonly UserRole[] = [UserRole.OWNER];

export interface CompanyWithRole extends CompanyRecord {
  role: UserRole;
}

export interface AuthorizedCompanyContext {
  company: CompanyRecord;
  membership: MembershipRecord;
}

export class CompanyError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "CompanyError";
    this.statusCode = statusCode;
  }
}

export function assertCompanyRole(
  membership: MembershipRecord,
  allowedRoles: readonly UserRole[]
): void {
  if (!allowedRoles.includes(membership.role)) {
    throw new CompanyError(
      "Você não tem permissão para realizar esta operação nesta empresa.",
      403
    );
  }
}

export async function authorizeCompanyAccess(
  userId: string,
  companyId: string,
  allowedRoles?: readonly UserRole[]
): Promise<AuthorizedCompanyContext> {
  const membershipWithCompany = await findMembershipByUserAndCompany(userId, companyId);

  if (
    !membershipWithCompany ||
    !membershipWithCompany.active ||
    !membershipWithCompany.company.active
  ) {
    throw new CompanyError("Empresa não encontrada ou sem acesso.", 404);
  }

  if (allowedRoles) {
    assertCompanyRole(membershipWithCompany, allowedRoles);
  }

  const { company, ...membership } = membershipWithCompany;

  return { company, membership };
}

export async function createCompany(
  userId: string,
  input: CreateCompanyInput
): Promise<CompanyWithRole> {
  if (input.document) {
    const existingCompany = await findCompanyByDocument(input.document);
    if (existingCompany) {
      throw new CompanyError("Já existe uma empresa cadastrada com este documento.", 409);
    }
  }

  try {
    const { company, membership } = await createCompanyWithOwner(
      {
        name: input.name,
        document: input.document,
        email: input.email,
        phone: input.phone,
      },
      userId
    );

    return {
      ...company,
      role: membership.role,
    };
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new CompanyError("Já existe uma empresa cadastrada com este documento.", 409);
    }

    throw error;
  }
}

export async function listUserCompanies(userId: string): Promise<CompanyWithRole[]> {
  const memberships = await findActiveCompaniesByUserId(userId);

  return memberships.map(({ company, role }) => ({
    ...company,
    role,
  }));
}

export async function getCompanyDetails(
  userId: string,
  companyId: string
): Promise<CompanyWithRole> {
  const { company, membership } = await authorizeCompanyAccess(userId, companyId);

  return {
    ...company,
    role: membership.role,
  };
}

export async function updateCompany(
  userId: string,
  companyId: string,
  input: UpdateCompanyInput
): Promise<CompanyWithRole> {
  const { company: currentCompany, membership } = await authorizeCompanyAccess(
    userId,
    companyId,
    MANAGE_COMPANY_ROLES
  );

  if (
    input.document !== undefined &&
    input.document !== null &&
    input.document !== currentCompany.document
  ) {
    const existingCompany = await findCompanyByDocument(input.document);
    if (existingCompany && existingCompany.id !== companyId) {
      throw new CompanyError("Já existe uma empresa cadastrada com este documento.", 409);
    }
  }

  try {
    const updatedCompany = await updateCompanyById(companyId, {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.document !== undefined ? { document: input.document } : {}),
      ...(input.email !== undefined ? { email: input.email } : {}),
      ...(input.phone !== undefined ? { phone: input.phone } : {}),
    });

    return {
      ...updatedCompany,
      role: membership.role,
    };
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new CompanyError("Já existe uma empresa cadastrada com este documento.", 409);
    }

    throw error;
  }
}

export async function deactivateCompany(
  userId: string,
  companyId: string
): Promise<CompanyWithRole> {
  const { membership } = await authorizeCompanyAccess(
    userId,
    companyId,
    COMPANY_STATUS_ROLES
  );

  const deactivatedCompany = await deactivateCompanyById(companyId);

  return {
    ...deactivatedCompany,
    role: membership.role,
  };
}

export async function activateCompany(
  userId: string,
  companyId: string
): Promise<CompanyWithRole> {
  const membershipWithCompany = await findMembershipByUserAndCompany(userId, companyId);

  if (!membershipWithCompany || !membershipWithCompany.active) {
    throw new CompanyError("Empresa não encontrada ou sem acesso.", 404);
  }

  assertCompanyRole(membershipWithCompany, COMPANY_STATUS_ROLES);

  const activatedCompany = await activateCompanyById(companyId);

  return {
    ...activatedCompany,
    role: membershipWithCompany.role,
  };
}
