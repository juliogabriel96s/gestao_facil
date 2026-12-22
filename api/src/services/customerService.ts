import { Prisma, UserRole } from "../generated/prisma/client";
import {
  createCustomerInCompany,
  findCustomerByDocumentInCompany,
  findCustomerByIdInCompany,
  findCustomerPurchasesInCompany,
  findCustomersByCompany,
  setCustomerActiveStatusInCompany,
  updateCustomerInCompany,
  type CustomerPurchaseRecord,
  type CustomerRecord,
} from "../models/customerModel";
import {
  assertCompanyRole,
  type AuthorizedCompanyContext,
} from "./companyService";
import type {
  CreateCustomerInput,
  ListCustomersQuery,
  PaginationQuery,
  UpdateCustomerInput,
} from "../utils/validators";

const MANAGE_CUSTOMER_ROLES: readonly UserRole[] = [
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

export interface ListCustomersResult {
  customers: CustomerRecord[];
  pagination: PaginationMeta;
}

export interface CustomerPurchasesResult {
  customer: {
    id: string;
    name: string;
    document: string | null;
    active: boolean;
  };
  purchases: CustomerPurchaseRecord[];
  pagination: PaginationMeta;
}

export class CustomerError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "CustomerError";
    this.statusCode = statusCode;
  }
}

function mapUniqueConstraintError(error: unknown): CustomerError | null {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== "P2002"
  ) {
    return null;
  }

  return new CustomerError(
    "Já existe um cliente cadastrado com este CPF nesta empresa.",
    409
  );
}

export async function createCustomer(
  context: AuthorizedCompanyContext,
  input: CreateCustomerInput
): Promise<CustomerRecord> {
  assertCompanyRole(context.membership, MANAGE_CUSTOMER_ROLES);

  const companyId = context.company.id;

  if (input.document) {
    const existingCustomer = await findCustomerByDocumentInCompany(
      companyId,
      input.document
    );
    if (existingCustomer) {
      throw new CustomerError(
        "Já existe um cliente cadastrado com este CPF nesta empresa.",
        409
      );
    }
  }

  try {
    return await createCustomerInCompany({
      companyId,
      name: input.name,
      document: input.document,
      email: input.email,
      phone: input.phone,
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

export async function listCustomers(
  context: AuthorizedCompanyContext,
  query: ListCustomersQuery
): Promise<ListCustomersResult> {
  const { customers, total } = await findCustomersByCompany(context.company.id, {
    name: query.name,
    document: query.document,
    phone: query.phone,
    active: query.active,
    sortBy: query.sortBy,
    sortOrder: query.sortOrder,
    page: query.page,
    limit: query.limit,
  });

  return {
    customers,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
    },
  };
}

export async function getCustomerDetails(
  context: AuthorizedCompanyContext,
  customerId: string
): Promise<CustomerRecord> {
  const customer = await findCustomerByIdInCompany(context.company.id, customerId);
  if (!customer) {
    throw new CustomerError("Cliente não encontrado ou sem acesso.", 404);
  }

  return customer;
}

export async function updateCustomer(
  context: AuthorizedCompanyContext,
  customerId: string,
  input: UpdateCustomerInput
): Promise<CustomerRecord> {
  assertCompanyRole(context.membership, MANAGE_CUSTOMER_ROLES);

  const companyId = context.company.id;

  const currentCustomer = await findCustomerByIdInCompany(companyId, customerId);
  if (!currentCustomer) {
    throw new CustomerError("Cliente não encontrado ou sem acesso.", 404);
  }

  if (input.document) {
    const duplicate = await findCustomerByDocumentInCompany(
      companyId,
      input.document,
      customerId
    );
    if (duplicate) {
      throw new CustomerError(
        "Já existe um cliente cadastrado com este CPF nesta empresa.",
        409
      );
    }
  }

  try {
    return await updateCustomerInCompany(companyId, customerId, {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.document !== undefined ? { document: input.document } : {}),
      ...(input.email !== undefined ? { email: input.email } : {}),
      ...(input.phone !== undefined ? { phone: input.phone } : {}),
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

export async function deactivateCustomer(
  context: AuthorizedCompanyContext,
  customerId: string
): Promise<CustomerRecord> {
  assertCompanyRole(context.membership, MANAGE_CUSTOMER_ROLES);

  const companyId = context.company.id;

  const currentCustomer = await findCustomerByIdInCompany(companyId, customerId);
  if (!currentCustomer) {
    throw new CustomerError("Cliente não encontrado ou sem acesso.", 404);
  }

  return setCustomerActiveStatusInCompany(companyId, customerId, false);
}

export async function activateCustomer(
  context: AuthorizedCompanyContext,
  customerId: string
): Promise<CustomerRecord> {
  assertCompanyRole(context.membership, MANAGE_CUSTOMER_ROLES);

  const companyId = context.company.id;

  const currentCustomer = await findCustomerByIdInCompany(companyId, customerId);
  if (!currentCustomer) {
    throw new CustomerError("Cliente não encontrado ou sem acesso.", 404);
  }

  return setCustomerActiveStatusInCompany(companyId, customerId, true);
}

export async function getCustomerPurchases(
  context: AuthorizedCompanyContext,
  customerId: string,
  query: PaginationQuery
): Promise<CustomerPurchasesResult> {
  const companyId = context.company.id;

  const customer = await findCustomerByIdInCompany(companyId, customerId);
  if (!customer) {
    throw new CustomerError("Cliente não encontrado ou sem acesso.", 404);
  }

  const { purchases, total } = await findCustomerPurchasesInCompany(
    companyId,
    customerId,
    query.page,
    query.limit
  );

  return {
    customer: {
      id: customer.id,
      name: customer.name,
      document: customer.document,
      active: customer.active,
    },
    purchases,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
    },
  };
}
