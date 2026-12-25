import { createHash, randomUUID } from "node:crypto";
import { Prisma, UserRole } from "../generated/prisma/client";
import { findReservation, findResource, listResources, persistResource } from "../models/financialModel";
import type { Resource, Filters, Write } from "../utils/financialValidators";
import { assertCompanyRole, authorizeCompanyAccess, type AuthorizedCompanyContext } from "./companyService";

export class FinancialError extends Error {
  constructor(message: string, readonly statusCode: number) { super(message); }
}

export function authorizeResource(context: AuthorizedCompanyContext, resource: Resource, writing: boolean) {
  const roles: UserRole[] = [UserRole.OWNER, UserRole.ADMIN];
  if (!writing || resource === "category") roles.push(UserRole.MANAGER);
  assertCompanyRole(context.membership, roles);
}

export async function list(context: AuthorizedCompanyContext, resource: Resource, query: Filters) {
  authorizeResource(context, resource, false);
  const [rows, total] = await listResources(resource, context.company.id, query);
  const { page, limit } = query;
  return { rows, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

function missing(): never {
  throw new FinancialError("Cadastro não encontrado ou sem acesso.", 404);
}

export async function details(context: AuthorizedCompanyContext, resource: Resource, id: string) {
  authorizeResource(context, resource, false);
  return (await findResource(resource, context.company.id, id)) ?? missing();
}

export async function save(context: AuthorizedCompanyContext, resource: Resource, write: Write) {
  authorizeResource(context, resource, true);
  const { userId } = context.membership;
  const companyId = context.company.id;
  const operation = resource + "." + write.action;
  const { name, description, type } = write.changes;
  const requestFingerprint = createHash("sha256")
    .update(JSON.stringify({ operation, id: write.id, name, description, type })).digest("hex");
  const reservation = {
    companyId, userId, operation, requestId: write.requestId, requestFingerprint,
    resourceId: write.id ?? randomUUID(),
  };
  try {
    const result = await persistResource(resource, write, reservation, linked => {
      if (linked === null) missing();
      if (linked) throw new FinancialError("O histórico vinculado impede a alteração de tipo.", 409);
    });
    if (result) return result;
  } catch (error) {
    if (resource === "category" && error instanceof Prisma.PrismaClientKnownRequestError
      && error.code === "P2002") {
      throw new FinancialError("Já existe uma categoria com este nome e tipo.", 409);
    }
    throw error;
  }

  const fresh = await authorizeCompanyAccess(userId, companyId);
  authorizeResource(fresh, resource, true);
  const previous = await findReservation(reservation);
  if (!previous) throw new Error("Reserva financeira ausente.");
  if (previous.requestFingerprint !== requestFingerprint) {
    throw new FinancialError("Chave já utilizada com dados diferentes.", 409);
  }
  return details(fresh, resource, previous.resourceId);
}
