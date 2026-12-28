import { createHash, randomUUID } from "node:crypto";
import { findReservation } from "../models/financialModel";
import { reserveEntry } from "../models/payableModel";
import { insert as insertInstallments } from "../models/installmentModel";
import { schedule } from "../utils/installmentValidators";
import type { ReceiptFinancial } from "../utils/purchaseReceiptValidators";
import { authorizeEntry, validateLinks } from "./payableService";
import { Prisma, PurchaseStatus, UserRole } from "../generated/prisma/client";
import { findProductByIdInCompany } from "../models/productModel";
import {
  cancelPurchaseInCompany,
  confirmPurchaseInCompany,
  createPurchaseInCompany,
  findPurchaseByIdInCompany,
  findPurchasesByCompany,
  receivePurchaseTransaction,
  receiveLocked,
  type ReceiptRow,
  type ReceivePurchaseTxResult,
  updateDraftPurchaseInCompany,
  type CreatePurchaseItemData,
  type PurchaseItemRecord,
  type PurchaseSummaryRecord,
  type PurchaseWithItemsRecord,
} from "../models/purchaseModel";
import { findSupplierByIdInCompany } from "../models/supplierModel";
import {
  assertCompanyRole,
  authorizeCompanyAccess,
  type AuthorizedCompanyContext,
} from "./companyService";
import type {
  CancelPurchaseInput,
  CreatePurchaseInput,
  ListPurchasesQuery,
  PurchaseItemInput,
  UpdatePurchaseInput,
} from "../utils/validators";

const MANAGE_PURCHASE_ROLES: readonly UserRole[] = [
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

export interface ListPurchasesResult {
  purchases: PurchaseSummaryRecord[];
  pagination: PaginationMeta;
}

export interface SupplierPurchasesResult {
  supplier: {
    id: string;
    name: string;
    tradeName: string | null;
    document: string | null;
    active: boolean;
  };
  purchases: PurchaseSummaryRecord[];
  pagination: PaginationMeta;
}

export interface ReceivePurchaseResult {
  purchase: PurchaseWithItemsRecord;
  stockMovementsCount: number;
}

export class PurchaseError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "PurchaseError";
    this.statusCode = statusCode;
  }
}

async function ensureSupplierBelongsToCompany(
  companyId: string,
  supplierId: string,
  requireActive: boolean
) {
  const supplier = await findSupplierByIdInCompany(companyId, supplierId);
  if (!supplier) {
    throw new PurchaseError("Fornecedor não encontrado nesta empresa.", 404);
  }

  if (requireActive && !supplier.active) {
    throw new PurchaseError("O fornecedor selecionado está inativo.", 400);
  }

  return supplier;
}

async function validateAndCalculateItems(
  companyId: string,
  items: PurchaseItemInput[]
): Promise<{
  calculatedItems: CreatePurchaseItemData[];
  subtotal: Prisma.Decimal;
}> {
  const uniqueProductIds = Array.from(new Set(items.map((item) => item.productId)));

  for (const productId of uniqueProductIds) {
    const product = await findProductByIdInCompany(companyId, productId);
    if (!product) {
      throw new PurchaseError(
        `Produto (${productId}) não encontrado nesta empresa.`,
        404
      );
    }

    if (!product.active) {
      throw new PurchaseError(
        `O produto "${product.name}" está inativo e não pode ser incluído na compra.`,
        400
      );
    }
  }

  let subtotal = new Prisma.Decimal(0);
  const calculatedItems: CreatePurchaseItemData[] = [];

  for (const item of items) {
    const quantity = new Prisma.Decimal(item.quantity);
    const unitCost = new Prisma.Decimal(item.unitCost);
    const discount = new Prisma.Decimal(item.discount);

    const grossTotal = quantity
      .times(unitCost)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

    if (discount.greaterThan(grossTotal)) {
      throw new PurchaseError(
        "O desconto de um item não pode ultrapassar o valor total do item.",
        400
      );
    }

    const total = grossTotal.minus(discount);
    subtotal = subtotal.plus(total);

    calculatedItems.push({
      productId: item.productId,
      quantity,
      unitCost,
      discount,
      total,
    });
  }

  return { calculatedItems, subtotal };
}

function calculatePurchaseTotal(
  subtotal: Prisma.Decimal,
  discount: Prisma.Decimal,
  additionalExpenses: Prisma.Decimal
): Prisma.Decimal {
  if (discount.greaterThan(subtotal)) {
    throw new PurchaseError(
      "O desconto geral não pode ultrapassar o subtotal da compra.",
      400
    );
  }

  return subtotal.minus(discount).plus(additionalExpenses);
}

export async function createPurchase(
  context: AuthorizedCompanyContext,
  userId: string,
  input: CreatePurchaseInput
): Promise<PurchaseWithItemsRecord> {
  assertCompanyRole(context.membership, MANAGE_PURCHASE_ROLES);

  const companyId = context.company.id;

  await ensureSupplierBelongsToCompany(companyId, input.supplierId, true);

  const { calculatedItems, subtotal } = await validateAndCalculateItems(
    companyId,
    input.items
  );

  const discount = new Prisma.Decimal(input.discount);
  const additionalExpenses = new Prisma.Decimal(input.additionalExpenses);
  const total = calculatePurchaseTotal(subtotal, discount, additionalExpenses);

  return createPurchaseInCompany({
    companyId,
    supplierId: input.supplierId,
    userId,
    invoiceNumber: input.invoiceNumber,
    invoiceSeries: input.invoiceSeries,
    purchaseDate: input.purchaseDate,
    expectedDeliveryDate: input.expectedDeliveryDate,
    subtotal,
    discount,
    additionalExpenses,
    total,
    status: input.status as PurchaseStatus,
    notes: input.notes,
    items: calculatedItems,
  });
}

export async function listPurchases(
  context: AuthorizedCompanyContext,
  query: ListPurchasesQuery
): Promise<ListPurchasesResult> {
  const { purchases, total } = await findPurchasesByCompany(context.company.id, {
    supplierId: query.supplierId,
    status: query.status ? (query.status as PurchaseStatus) : undefined,
    startDate: query.startDate,
    endDate: query.endDate,
    page: query.page,
    limit: query.limit,
  });

  return {
    purchases,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
    },
  };
}

export async function getPurchaseDetails(
  context: AuthorizedCompanyContext,
  purchaseId: string
): Promise<PurchaseWithItemsRecord> {
  const purchase = await findPurchaseByIdInCompany(context.company.id, purchaseId);
  if (!purchase) {
    throw new PurchaseError("Compra não encontrada ou sem acesso.", 404);
  }

  return purchase;
}

export async function getPurchaseItems(
  context: AuthorizedCompanyContext,
  purchaseId: string
): Promise<PurchaseItemRecord[]> {
  const purchase = await findPurchaseByIdInCompany(context.company.id, purchaseId);
  if (!purchase) {
    throw new PurchaseError("Compra não encontrada ou sem acesso.", 404);
  }

  return purchase.items;
}

export async function listSupplierPurchases(
  context: AuthorizedCompanyContext,
  supplierId: string,
  query: ListPurchasesQuery
): Promise<SupplierPurchasesResult> {
  const companyId = context.company.id;
  const supplier = await ensureSupplierBelongsToCompany(
    companyId,
    supplierId,
    false
  );

  const { purchases, total } = await findPurchasesByCompany(companyId, {
    supplierId,
    status: query.status ? (query.status as PurchaseStatus) : undefined,
    startDate: query.startDate,
    endDate: query.endDate,
    page: query.page,
    limit: query.limit,
  });

  return {
    supplier: {
      id: supplier.id,
      name: supplier.name,
      tradeName: supplier.tradeName,
      document: supplier.document,
      active: supplier.active,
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

export async function updateDraftPurchase(
  context: AuthorizedCompanyContext,
  purchaseId: string,
  input: UpdatePurchaseInput
): Promise<PurchaseWithItemsRecord> {
  assertCompanyRole(context.membership, MANAGE_PURCHASE_ROLES);

  const companyId = context.company.id;
  const currentPurchase = await findPurchaseByIdInCompany(companyId, purchaseId);

  if (!currentPurchase) {
    throw new PurchaseError("Compra não encontrada ou sem acesso.", 404);
  }

  if (currentPurchase.status !== PurchaseStatus.DRAFT) {
    throw new PurchaseError(
      "Somente compras com status DRAFT podem ser editadas.",
      400
    );
  }

  if (input.supplierId && input.supplierId !== currentPurchase.supplierId) {
    await ensureSupplierBelongsToCompany(companyId, input.supplierId, true);
  }

  let subtotal = currentPurchase.subtotal;
  let calculatedItems: CreatePurchaseItemData[] | undefined;

  if (input.items) {
    const result = await validateAndCalculateItems(companyId, input.items);
    calculatedItems = result.calculatedItems;
    subtotal = result.subtotal;
  }

  const discount =
    input.discount !== undefined
      ? new Prisma.Decimal(input.discount)
      : currentPurchase.discount;

  const additionalExpenses =
    input.additionalExpenses !== undefined
      ? new Prisma.Decimal(input.additionalExpenses)
      : currentPurchase.additionalExpenses;

  const total = calculatePurchaseTotal(subtotal, discount, additionalExpenses);

  const updated = await updateDraftPurchaseInCompany(companyId, purchaseId, {
    ...(input.supplierId !== undefined ? { supplierId: input.supplierId } : {}),
    ...(input.invoiceNumber !== undefined
      ? { invoiceNumber: input.invoiceNumber }
      : {}),
    ...(input.invoiceSeries !== undefined
      ? { invoiceSeries: input.invoiceSeries }
      : {}),
    ...(input.purchaseDate !== undefined
      ? { purchaseDate: input.purchaseDate }
      : {}),
    ...(input.expectedDeliveryDate !== undefined
      ? { expectedDeliveryDate: input.expectedDeliveryDate }
      : {}),
    ...(input.notes !== undefined ? { notes: input.notes } : {}),
    subtotal,
    discount,
    additionalExpenses,
    total,
    ...(calculatedItems ? { items: calculatedItems } : {}),
  });

  if (!updated) {
    throw new PurchaseError(
      "Não foi possível atualizar a compra. Verifique se ela ainda está em DRAFT.",
      409
    );
  }

  return updated;
}

export async function confirmPurchase(
  context: AuthorizedCompanyContext,
  purchaseId: string
): Promise<PurchaseWithItemsRecord> {
  assertCompanyRole(context.membership, MANAGE_PURCHASE_ROLES);

  const companyId = context.company.id;
  const currentPurchase = await findPurchaseByIdInCompany(companyId, purchaseId);

  if (!currentPurchase) {
    throw new PurchaseError("Compra não encontrada ou sem acesso.", 404);
  }

  if (currentPurchase.status !== PurchaseStatus.DRAFT) {
    throw new PurchaseError(
      "Somente compras com status DRAFT podem ser confirmadas.",
      400
    );
  }

  const confirmed = await confirmPurchaseInCompany(companyId, purchaseId);
  if (!confirmed) {
    throw new PurchaseError(
      "A compra já teve seu status alterado por outra operação.",
      409
    );
  }

  return confirmed;
}

export async function receivePurchase(
  context: AuthorizedCompanyContext,
  userId: string,
  purchaseId: string,
  financial: ReceiptFinancial | null = null
): Promise<ReceivePurchaseResult> {
  assertCompanyRole(context.membership, MANAGE_PURCHASE_ROLES);
  const companyId = context.company.id;
  if (!financial) return receiptResult(await receivePurchaseTransaction(companyId, purchaseId, userId));

  authorizeEntry(context, true);
  const operation = "purchase.receive.financial";
  const { requestId, ...config } = financial;
  const requestFingerprint = createHash("sha256")
    .update(JSON.stringify({ operation, companyId, purchaseId, config })).digest("hex");
  const reservation = { companyId, operation, requestId, requestFingerprint, userId, resourceId: purchaseId };
  const received = await reserveEntry(reservation, async tx => {
    const result = await receiveLocked(tx, companyId, purchaseId, userId,
      purchase => preparePayables(tx, purchase, userId, config));
    // A reserva já foi escrita. Qualquer rejeição precisa abortar a transação.
    return receiptResult(result);
  });
  if (received) return received;

  const fresh = await authorizeCompanyAccess(userId, companyId);
  assertCompanyRole(fresh.membership, MANAGE_PURCHASE_ROLES);
  authorizeEntry(fresh, true);
  const prior = await findReservation(reservation);
  if (!prior || prior.requestFingerprint !== requestFingerprint || prior.resourceId !== purchaseId)
    throw new PurchaseError("Chave já utilizada com dados diferentes.", 409);
  const purchase = await findPurchaseByIdInCompany(companyId, purchaseId);
  if (!purchase || purchase.status !== PurchaseStatus.RECEIVED)
    throw new PurchaseError("Histórico de recebimento inconsistente.", 409);
  return { purchase, stockMovementsCount: purchase.items.length };
}

async function preparePayables(tx: Prisma.TransactionClient, purchase: ReceiptRow,
  createdById: string, config: Omit<ReceiptFinancial, "requestId">) {
  const { id: purchaseId, companyId, supplierId, total } = purchase;
  if (!total.isFinite() || !total.gt(0) || total.gt("9999999999.99"))
    throw new PurchaseError("Total da compra inválido para geração financeira.", 400);
  const { categoryId, notes, issueDate, firstDueDate, installmentCount } = config;
  const data = { description: "Compra " + purchaseId, supplierId, categoryId, notes,
    issueDate, dueDate: firstDueDate, originalAmount: total.toFixed(2) };
  const rows = schedule(data.originalAmount, installmentCount, firstDueDate);
  if (rows[0].originalAmount === "0.00" || rows[installmentCount - 1].dueDate.getUTCFullYear() > 9999)
    throw new PurchaseError("Datas ou valor insuficiente para o parcelamento.", 400);
  await validateLinks(tx, "PAYABLE", companyId, data);
  if (await tx.financialEntry.findFirst({ where: { companyId, purchaseId }, select: { id: true } }))
    throw new PurchaseError("Compra já possui títulos financeiros vinculados.", 409);

  return async () => {
    if (installmentCount === 1) {
      await tx.financialEntry.create({ data: { ...data, companyId, createdById, purchaseId,
        type: "PAYABLE", origin: "PURCHASE" } });
    } else {
      await insertInstallments(tx, { companyId, id: randomUUID(), type: "PAYABLE" }, createdById, data, rows, purchaseId);
    }
  };
}

function receiptResult(result: ReceivePurchaseTxResult): ReceivePurchaseResult {
  switch (result.status) {
    case "NOT_FOUND":
      throw new PurchaseError("Compra não encontrada ou sem acesso.", 404);
    case "ALREADY_RECEIVED":
      throw new PurchaseError("Esta compra já foi recebida anteriormente.", 409);
    case "EXISTING_ENTRIES":
      throw new PurchaseError(
        "A compra pendente já possui entradas de estoque. Confira as movimentações antes de prosseguir.",
        409
      );
    case "INVALID_STATUS":
      throw new PurchaseError(
        `Somente compras com status PENDING podem ser recebidas (status atual: ${result.currentStatus}).`,
        400
      );
    case "NO_ITEMS":
      throw new PurchaseError(
        "A compra não possui itens para recebimento.",
        400
      );
    case "PRODUCT_NOT_FOUND":
      throw new PurchaseError(
        `Produto (${result.productId}) não encontrado nesta empresa.`,
        404
      );
    case "PRODUCT_INACTIVE":
      throw new PurchaseError(
        `O produto "${result.productName}" está inativo e não pode receber estoque.`,
        400
      );
    case "SUCCESS":
      return {
        purchase: result.purchase,
        stockMovementsCount: result.stockMovementsCount,
      };
  }
}

export async function cancelPurchase(
  context: AuthorizedCompanyContext,
  purchaseId: string,
  input: CancelPurchaseInput
): Promise<PurchaseWithItemsRecord> {
  assertCompanyRole(context.membership, MANAGE_PURCHASE_ROLES);

  const companyId = context.company.id;
  const currentPurchase = await findPurchaseByIdInCompany(companyId, purchaseId);

  if (!currentPurchase) {
    throw new PurchaseError("Compra não encontrada ou sem acesso.", 404);
  }

  if (currentPurchase.status === PurchaseStatus.RECEIVED) {
    throw new PurchaseError(
      "Compras já recebidas não podem ser canceladas diretamente sem estorno de estoque.",
      400
    );
  }

  if (currentPurchase.status === PurchaseStatus.CANCELLED) {
    throw new PurchaseError("Esta compra já está cancelada.", 409);
  }

  const cancelled = await cancelPurchaseInCompany(
    companyId,
    purchaseId,
    input.reason
  );

  if (!cancelled) {
    throw new PurchaseError(
      "Não foi possível cancelar a compra devido a alteração concorrente de status.",
      409
    );
  }

  return cancelled;
}
