import { cancelReceivables, financing } from "./saleFinancialService";
import type { ReceiptFinancial } from "../utils/purchaseReceiptValidators";
import {
  PaymentMethod,
  PaymentStatus,
  Prisma,
  SaleStatus,
  UserRole,
} from "../generated/prisma/client";
import { findCustomerByIdInCompany } from "../models/customerModel";
import { findProductByIdInCompany } from "../models/productModel";
import {
  addPaymentToDraftSale,
  cancelSaleTransaction,
  createSaleInCompany,
  finalizeSaleTransaction,
  findPaymentsBySaleInCompany,
  findSaleByIdInCompany,
  findSalesByCompany,
  updateDraftSaleInCompany,
  type CreateSaleItemData,
  type PaymentRecord,
  type SaleSummaryRecord,
  type SaleWithDetailsRecord,
} from "../models/saleModel";
import {
  assertCompanyRole,
  type AuthorizedCompanyContext,
} from "./companyService";
import type {
  CancelSaleInput,
  CreateSaleInput,
  CreateSalePaymentInput,
  ListSalesQuery,
  SaleItemInput,
  UpdateSaleInput,
} from "../utils/validators";

const OPERATE_SALE_ROLES: readonly UserRole[] = [
  UserRole.OWNER,
  UserRole.ADMIN,
  UserRole.MANAGER,
  UserRole.CASHIER,
];

const CANCEL_COMPLETED_SALE_ROLES: readonly UserRole[] = [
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

export interface ListSalesResult {
  sales: SaleSummaryRecord[];
  pagination: PaginationMeta;
}

export interface CustomerSalesResult {
  customer: {
    id: string;
    name: string;
    document: string | null;
    active: boolean;
  };
  sales: SaleSummaryRecord[];
  pagination: PaginationMeta;
}

export interface FinalizeSaleResult {
  sale: SaleWithDetailsRecord;
  stockMovementsCount: number;
  cashMovementsCount: number;
}

export interface CancelSaleResult {
  sale: SaleWithDetailsRecord;
  stockRestored: boolean;
  stockMovementsCount: number;
  paymentRefundRequired: boolean;
  approvedPaymentsTotal: Prisma.Decimal;
  refundNotice: string | null;
  cashRefundsRegistered: number;
  cashSessionWasClosed: boolean;
  electronicRefundRequired: boolean;
}

export interface AddPaymentResult {
  payment: PaymentRecord;
  sale: SaleWithDetailsRecord;
}

export class SaleError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "SaleError";
    this.statusCode = statusCode;
  }
}

function sumApprovedPayments(payments: PaymentRecord[]): Prisma.Decimal {
  return payments
    .filter((payment) => payment.status === PaymentStatus.APPROVED)
    .reduce((sum, payment) => sum.plus(payment.amount), new Prisma.Decimal(0));
}

async function ensureCustomerBelongsToCompany(
  companyId: string,
  customerId: string,
  requireActive: boolean
) {
  const customer = await findCustomerByIdInCompany(companyId, customerId);
  if (!customer) {
    throw new SaleError("Cliente não encontrado nesta empresa.", 404);
  }

  if (requireActive && !customer.active) {
    throw new SaleError("O cliente selecionado está inativo.", 400);
  }

  return customer;
}

async function validateAndCalculateItems(
  companyId: string,
  items: SaleItemInput[]
): Promise<{
  calculatedItems: CreateSaleItemData[];
  subtotal: Prisma.Decimal;
}> {
  const uniqueProductIds = Array.from(new Set(items.map((item) => item.productId)));
  const productsById = new Map<
    string,
    { name: string; salePrice: Prisma.Decimal; active: boolean }
  >();

  for (const productId of uniqueProductIds) {
    const product = await findProductByIdInCompany(companyId, productId);
    if (!product) {
      throw new SaleError(
        `Produto (${productId}) não encontrado nesta empresa.`,
        404
      );
    }

    if (!product.active) {
      throw new SaleError(
        `O produto "${product.name}" está inativo e não pode ser incluído na venda.`,
        400
      );
    }

    productsById.set(productId, {
      name: product.name,
      salePrice: product.salePrice,
      active: product.active,
    });
  }

  let subtotal = new Prisma.Decimal(0);
  const calculatedItems: CreateSaleItemData[] = [];

  for (const item of items) {
    const product = productsById.get(item.productId);
    if (!product) {
      throw new SaleError(
        `Produto (${item.productId}) não encontrado nesta empresa.`,
        404
      );
    }

    const quantity = new Prisma.Decimal(item.quantity);
    const unitPrice = product.salePrice.toDecimalPlaces(
      2,
      Prisma.Decimal.ROUND_HALF_UP
    );
    const discount = new Prisma.Decimal(item.discount);

    const grossTotal = quantity
      .times(unitPrice)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

    if (discount.greaterThan(grossTotal)) {
      throw new SaleError(
        `O desconto do produto "${product.name}" não pode ultrapassar o valor total do item.`,
        400
      );
    }

    const total = grossTotal.minus(discount);
    subtotal = subtotal.plus(total);

    calculatedItems.push({
      productId: item.productId,
      quantity,
      unitPrice,
      discount,
      total,
    });
  }

  return { calculatedItems, subtotal };
}

function calculateSaleTotal(
  subtotal: Prisma.Decimal,
  discount: Prisma.Decimal
): Prisma.Decimal {
  if (discount.greaterThan(subtotal)) {
    throw new SaleError(
      "O desconto geral não pode ultrapassar o subtotal da venda.",
      400
    );
  }

  return subtotal.minus(discount).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

export async function createSale(
  context: AuthorizedCompanyContext,
  userId: string,
  input: CreateSaleInput
): Promise<SaleWithDetailsRecord> {
  assertCompanyRole(context.membership, OPERATE_SALE_ROLES);

  const companyId = context.company.id;

  if (input.customerId) {
    await ensureCustomerBelongsToCompany(companyId, input.customerId, true);
  }

  const { calculatedItems, subtotal } = await validateAndCalculateItems(
    companyId,
    input.items
  );

  const discount = new Prisma.Decimal(input.discount);
  const total = calculateSaleTotal(subtotal, discount);

  return createSaleInCompany({
    companyId,
    customerId: input.customerId ?? null,
    userId,
    subtotal,
    discount,
    total,
    notes: input.notes,
    items: calculatedItems,
  });
}

export async function listSales(
  context: AuthorizedCompanyContext,
  query: ListSalesQuery
): Promise<ListSalesResult> {
  const companyId = context.company.id;

  if (query.customerId) {
    await ensureCustomerBelongsToCompany(companyId, query.customerId, false);
  }

  const { sales, total } = await findSalesByCompany(companyId, {
    customerId: query.customerId,
    status: query.status ? (query.status as SaleStatus) : undefined,
    startDate: query.startDate,
    endDate: query.endDate,
    page: query.page,
    limit: query.limit,
  });

  return {
    sales,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
    },
  };
}

export async function getSaleDetails(
  context: AuthorizedCompanyContext,
  saleId: string
): Promise<SaleWithDetailsRecord> {
  const sale = await findSaleByIdInCompany(context.company.id, saleId);
  if (!sale) {
    throw new SaleError("Venda não encontrada ou sem acesso.", 404);
  }

  return sale;
}

export async function listCustomerSales(
  context: AuthorizedCompanyContext,
  customerId: string,
  query: ListSalesQuery
): Promise<CustomerSalesResult> {
  const companyId = context.company.id;
  const customer = await ensureCustomerBelongsToCompany(
    companyId,
    customerId,
    false
  );

  const { sales, total } = await findSalesByCompany(companyId, {
    customerId,
    status: query.status ? (query.status as SaleStatus) : undefined,
    startDate: query.startDate,
    endDate: query.endDate,
    page: query.page,
    limit: query.limit,
  });

  return {
    customer: {
      id: customer.id,
      name: customer.name,
      document: customer.document,
      active: customer.active,
    },
    sales,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
    },
  };
}

export async function updateDraftSale(
  context: AuthorizedCompanyContext,
  saleId: string,
  input: UpdateSaleInput
): Promise<SaleWithDetailsRecord> {
  assertCompanyRole(context.membership, OPERATE_SALE_ROLES);

  const companyId = context.company.id;
  const currentSale = await findSaleByIdInCompany(companyId, saleId);

  if (!currentSale) {
    throw new SaleError("Venda não encontrada ou sem acesso.", 404);
  }

  if (currentSale.status === SaleStatus.COMPLETED) {
    throw new SaleError("Não é permitido alterar uma venda já finalizada.", 400);
  }

  if (currentSale.status === SaleStatus.CANCELLED) {
    throw new SaleError("Não é permitido alterar uma venda cancelada.", 400);
  }

  if (currentSale.status !== SaleStatus.DRAFT) {
    throw new SaleError(
      "Somente vendas com status DRAFT podem ser editadas.",
      400
    );
  }

  if (input.customerId) {
    await ensureCustomerBelongsToCompany(companyId, input.customerId, true);
  }

  let subtotal = currentSale.subtotal;
  let calculatedItems: CreateSaleItemData[] | undefined;

  if (input.items) {
    const result = await validateAndCalculateItems(companyId, input.items);
    calculatedItems = result.calculatedItems;
    subtotal = result.subtotal;
  }

  const discount =
    input.discount !== undefined
      ? new Prisma.Decimal(input.discount)
      : currentSale.discount;

  const total = calculateSaleTotal(subtotal, discount);
  const paid = sumApprovedPayments(currentSale.payments);

  if (paid.greaterThan(total)) {
    throw new SaleError(
      "O novo total da venda ficou menor que o valor já pago. Ajuste os pagamentos ou os valores da venda.",
      400
    );
  }

  const updated = await updateDraftSaleInCompany(companyId, saleId, {
    ...(input.customerId !== undefined ? { customerId: input.customerId } : {}),
    ...(input.notes !== undefined ? { notes: input.notes } : {}),
    subtotal,
    discount,
    total,
    ...(calculatedItems ? { items: calculatedItems } : {}),
  });

  if (!updated) {
    throw new SaleError(
      "Não foi possível atualizar a venda. Verifique se ela ainda está em DRAFT.",
      409
    );
  }

  return updated;
}

export async function addSalePayment(
  context: AuthorizedCompanyContext,
  saleId: string,
  input: CreateSalePaymentInput
): Promise<AddPaymentResult> {
  assertCompanyRole(context.membership, OPERATE_SALE_ROLES);

  const result = await addPaymentToDraftSale(
    context.company.id,
    saleId,
    input.method as PaymentMethod,
    new Prisma.Decimal(input.amount),
    input.requestId
  );

  switch (result.status) {
    case "NOT_FOUND":
      throw new SaleError("Venda não encontrada ou sem acesso.", 404);
    case "INVALID_STATUS":
      throw new SaleError(
        result.currentStatus === SaleStatus.COMPLETED
          ? "Não é permitido registrar pagamentos em uma venda já finalizada."
          : "Não é permitido registrar pagamentos em uma venda cancelada.",
        400
      );
    case "AMOUNT_EXCEEDS_REMAINING":
      throw new SaleError(
        `O valor do pagamento ultrapassa o saldo restante (${result.remaining.toFixed(2)}).`,
        400
      );
    case "SUCCESS":
      return {
        payment: result.payment,
        sale: result.sale,
      };
  }
}

export async function listSalePayments(
  context: AuthorizedCompanyContext,
  saleId: string
): Promise<PaymentRecord[]> {
  const payments = await findPaymentsBySaleInCompany(
    context.company.id,
    saleId
  );

  if (!payments) {
    throw new SaleError("Venda não encontrada ou sem acesso.", 404);
  }

  return payments;
}

export async function finalizeSale(
  context: AuthorizedCompanyContext,
  userId: string,
  saleId: string,
  financial: ReceiptFinancial | null = null
): Promise<FinalizeSaleResult> {
  assertCompanyRole(context.membership, OPERATE_SALE_ROLES);

  const result = await finalizeSaleTransaction(
    context.company.id,
    saleId,
    userId,
    financial ? financing(context, userId, saleId, financial) : undefined
  );

  switch (result.status) {
    case "NOT_FOUND":
      throw new SaleError("Venda não encontrada ou sem acesso.", 404);
    case "ALREADY_FINALIZED":
      throw new SaleError("Esta venda já foi finalizada anteriormente.", 409);
    case "ALREADY_CANCELLED":
      throw new SaleError("Não é permitido finalizar uma venda cancelada.", 400);
    case "INVALID_STATUS":
      throw new SaleError(
        `Somente vendas com status DRAFT podem ser finalizadas (status atual: ${result.currentStatus}).`,
        400
      );
    case "NO_ITEMS":
      throw new SaleError("A venda não possui itens para finalização.", 400);
    case "INSUFFICIENT_PAYMENT":
      throw new SaleError(
        `O valor pago (${result.paid.toFixed(2)}) difere do total da venda (${result.total.toFixed(2)}).`,
        400
      );
    case "PRODUCT_NOT_FOUND":
      throw new SaleError(
        `Produto (${result.productId}) não encontrado nesta empresa.`,
        404
      );
    case "PRODUCT_INACTIVE":
      throw new SaleError(
        `O produto "${result.productName}" está inativo e não pode ser vendido.`,
        400
      );
    case "INSUFFICIENT_STOCK":
      throw new SaleError(
        `Estoque insuficiente para o produto "${result.productName}".`,
        400
      );
    case "ALREADY_DEDUCTED":
      throw new SaleError(
        "O estoque desta venda já foi baixado. A finalização não pode ser repetida.",
        409
      );
    case "NO_OPEN_CASH_SESSION":
      throw new SaleError(
        "É necessário ter um caixa aberto para finalizar a venda.",
        400
      );
    case "MULTIPLE_OPEN_CASH_SESSIONS":
      throw new SaleError(
        "Há mais de um caixa aberto para este usuário. Feche as sessões extras antes de finalizar a venda.",
        409
      );
    case "CASH_SESSION_CLOSED":
      throw new SaleError(
        "A sessão de caixa foi encerrada durante a operação. Abra o caixa novamente.",
        409
      );
    case "DUPLICATE_CASH_MOVEMENT":
      throw new SaleError(
        "Os pagamentos desta venda já foram lançados no caixa.",
        409
      );
    case "SUCCESS":
      return {
        sale: result.sale,
        stockMovementsCount: result.stockMovementsCount,
        cashMovementsCount: result.cashMovementsCount,
      };
  }
}

export async function cancelSale(
  context: AuthorizedCompanyContext,
  userId: string,
  saleId: string,
  input: CancelSaleInput,
  requestId?: string
): Promise<CancelSaleResult> {
  const companyId = context.company.id;
  const currentSale = await findSaleByIdInCompany(companyId, saleId);

  if (!currentSale) {
    throw new SaleError("Venda não encontrada ou sem acesso.", 404);
  }

  if (currentSale.status === SaleStatus.COMPLETED) {
    assertCompanyRole(context.membership, CANCEL_COMPLETED_SALE_ROLES);
  } else {
    assertCompanyRole(context.membership, OPERATE_SALE_ROLES);
  }

  const result = await cancelSaleTransaction(
    companyId,
    saleId,
    userId,
    currentSale.status,
    input.cashRefundConfirmed === true,
    input.reason,
    cancelReceivables(context, userId, saleId, input, requestId)
  );

  switch (result.status) {
    case "REFUND_UNAVAILABLE":
      throw new SaleError("Devolução indisponível. Verifique o recebimento em dinheiro, a sessão original e o saldo.", 409);
    case "NOT_FOUND":
      throw new SaleError("Venda não encontrada ou sem acesso.", 404);
    case "ALREADY_CANCELLED":
      throw new SaleError("Esta venda já está cancelada.", 409);
    case "INVALID_STATUS":
      throw new SaleError(
        `Não é possível cancelar a venda no status atual (${result.currentStatus}).`,
        400
      );
    case "SUCCESS": {
      const pending = result.sale.payments.filter(p =>
        p.status === PaymentStatus.APPROVED &&
        (p.method !== PaymentMethod.CASH || !result.cashRefundsRegistered)
      );
      const paymentRefundRequired = pending.length > 0;
      const electronicRefundRequired = pending.some(p => p.method !== PaymentMethod.CASH);
      const refundNotice = paymentRefundRequired
        ? "Reembolse separadamente os pagamentos pendentes. Não há estorno bancário automático."
        : result.cashRefundsRegistered ? "Devolução em dinheiro registrada." : null;

      return {
        sale: result.sale,
        stockRestored: result.stockRestored,
        stockMovementsCount: result.stockMovementsCount,
        paymentRefundRequired,
        approvedPaymentsTotal: result.approvedPaymentsTotal,
        refundNotice,
        cashRefundsRegistered: result.cashRefundsRegistered,
        cashSessionWasClosed: result.cashSessionWasClosed,
        electronicRefundRequired,
      };
    }
  }
}
