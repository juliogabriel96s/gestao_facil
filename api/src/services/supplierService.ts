import { Prisma, UserRole } from "../generated/prisma/client";
import {
  createSupplierInCompany,
  findSupplierByDocumentInCompany,
  findSupplierByIdInCompany,
  findSuppliersByCompany,
  setSupplierActiveStatusInCompany,
  updateSupplierInCompany,
  type SupplierRecord,
} from "../models/supplierModel";
import {
  assertCompanyRole,
  type AuthorizedCompanyContext,
} from "./companyService";
import type {
  CreateSupplierInput,
  ListSuppliersQuery,
  UpdateSupplierInput,
} from "../utils/validators";

const MANAGE_SUPPLIER_ROLES: readonly UserRole[] = [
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

export interface ListSuppliersResult {
  suppliers: SupplierRecord[];
  pagination: PaginationMeta;
}

export class SupplierError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "SupplierError";
    this.statusCode = statusCode;
  }
}

function mapUniqueConstraintError(error: unknown): SupplierError | null {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== "P2002"
  ) {
    return null;
  }

  return new SupplierError(
    "Já existe um fornecedor cadastrado com este documento (CPF/CNPJ) nesta empresa.",
    409
  );
}

export async function createSupplier(
  context: AuthorizedCompanyContext,
  input: CreateSupplierInput
): Promise<SupplierRecord> {
  assertCompanyRole(context.membership, MANAGE_SUPPLIER_ROLES);

  const companyId = context.company.id;

  if (input.document) {
    const existingSupplier = await findSupplierByDocumentInCompany(
      companyId,
      input.document
    );
    if (existingSupplier) {
      throw new SupplierError(
        "Já existe um fornecedor cadastrado com este documento (CPF/CNPJ) nesta empresa.",
        409
      );
    }
  }

  try {
    return await createSupplierInCompany({
      companyId,
      name: input.name,
      tradeName: input.tradeName,
      document: input.document,
      email: input.email,
      phone: input.phone,
      secondaryPhone: input.secondaryPhone,
      contactPerson: input.contactPerson,
      address: input.address,
      city: input.city,
      state: input.state,
      zipCode: input.zipCode,
      notes: input.notes,
    });
  } catch (error) {
    const uniqueError = mapUniqueConstraintError(error);
    if (uniqueError) {
      throw uniqueError;
    }

    throw error;
  }
}

export async function listSuppliers(
  context: AuthorizedCompanyContext,
  query: ListSuppliersQuery
): Promise<ListSuppliersResult> {
  const { suppliers, total } = await findSuppliersByCompany(context.company.id, {
    search: query.search,
    name: query.name,
    tradeName: query.tradeName,
    document: query.document,
    phone: query.phone,
    active: query.active,
    sortBy: query.sortBy,
    sortOrder: query.sortOrder,
    page: query.page,
    limit: query.limit,
  });

  return {
    suppliers,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
    },
  };
}

export async function getSupplierDetails(
  context: AuthorizedCompanyContext,
  supplierId: string
): Promise<SupplierRecord> {
  const supplier = await findSupplierByIdInCompany(context.company.id, supplierId);
  if (!supplier) {
    throw new SupplierError("Fornecedor não encontrado ou sem acesso.", 404);
  }

  return supplier;
}

export async function updateSupplier(
  context: AuthorizedCompanyContext,
  supplierId: string,
  input: UpdateSupplierInput
): Promise<SupplierRecord> {
  assertCompanyRole(context.membership, MANAGE_SUPPLIER_ROLES);

  const companyId = context.company.id;

  const currentSupplier = await findSupplierByIdInCompany(companyId, supplierId);
  if (!currentSupplier) {
    throw new SupplierError("Fornecedor não encontrado ou sem acesso.", 404);
  }

  if (input.document) {
    const duplicate = await findSupplierByDocumentInCompany(
      companyId,
      input.document,
      supplierId
    );
    if (duplicate) {
      throw new SupplierError(
        "Já existe um fornecedor cadastrado com este documento (CPF/CNPJ) nesta empresa.",
        409
      );
    }
  }

  try {
    return await updateSupplierInCompany(companyId, supplierId, {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.tradeName !== undefined ? { tradeName: input.tradeName } : {}),
      ...(input.document !== undefined ? { document: input.document } : {}),
      ...(input.email !== undefined ? { email: input.email } : {}),
      ...(input.phone !== undefined ? { phone: input.phone } : {}),
      ...(input.secondaryPhone !== undefined
        ? { secondaryPhone: input.secondaryPhone }
        : {}),
      ...(input.contactPerson !== undefined
        ? { contactPerson: input.contactPerson }
        : {}),
      ...(input.address !== undefined ? { address: input.address } : {}),
      ...(input.city !== undefined ? { city: input.city } : {}),
      ...(input.state !== undefined ? { state: input.state } : {}),
      ...(input.zipCode !== undefined ? { zipCode: input.zipCode } : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
    });
  } catch (error) {
    const uniqueError = mapUniqueConstraintError(error);
    if (uniqueError) {
      throw uniqueError;
    }

    throw error;
  }
}

export async function deactivateSupplier(
  context: AuthorizedCompanyContext,
  supplierId: string
): Promise<SupplierRecord> {
  assertCompanyRole(context.membership, MANAGE_SUPPLIER_ROLES);

  const companyId = context.company.id;

  const currentSupplier = await findSupplierByIdInCompany(companyId, supplierId);
  if (!currentSupplier) {
    throw new SupplierError("Fornecedor não encontrado ou sem acesso.", 404);
  }

  return setSupplierActiveStatusInCompany(companyId, supplierId, false);
}

export async function activateSupplier(
  context: AuthorizedCompanyContext,
  supplierId: string
): Promise<SupplierRecord> {
  assertCompanyRole(context.membership, MANAGE_SUPPLIER_ROLES);

  const companyId = context.company.id;

  const currentSupplier = await findSupplierByIdInCompany(companyId, supplierId);
  if (!currentSupplier) {
    throw new SupplierError("Fornecedor não encontrado ou sem acesso.", 404);
  }

  return setSupplierActiveStatusInCompany(companyId, supplierId, true);
}
