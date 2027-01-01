export interface RegisterInput {
  name: string;
  email: string;
  password: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface CreateCompanyInput {
  name: string;
  document?: string | null;
  email?: string | null;
  phone?: string | null;
}

export interface UpdateCompanyInput {
  name?: string;
  document?: string | null;
  email?: string | null;
  phone?: string | null;
}

export interface CreateCategoryInput {
  name: string;
  description?: string | null;
}

export interface UpdateCategoryInput {
  name?: string;
  description?: string | null;
}

export interface ListCategoriesQuery {
  name?: string;
  active?: boolean;
}

export interface CreateProductInput {
  name: string;
  description?: string | null;
  categoryId?: string | null;
  sku?: string | null;
  barcode?: string | null;
  costPrice?: number;
  salePrice: number;
  stock?: number;
  minStock?: number;
}

export interface UpdateProductInput {
  name?: string;
  description?: string | null;
  categoryId?: string | null;
  sku?: string | null;
  barcode?: string | null;
  costPrice?: number;
  salePrice?: number;
  stock?: number;
  minStock?: number;
}

export interface ListProductsQuery {
  name?: string;
  categoryId?: string;
  active?: boolean;
  sku?: string;
  barcode?: string;
  page: number;
  limit: number;
}

export interface StockMovementInput {
  productId: string;
  quantity: number;
  reason?: string | null;
  notes?: string | null;
}

export interface ListStockMovementsQuery {
  productId?: string;
  type?: "ENTRY" | "EXIT" | "ADJUSTMENT";
  userId?: string;
  startDate?: Date;
  endDate?: Date;
  page: number;
  limit: number;
}

export interface PaginationQuery {
  page: number;
  limit: number;
}

export interface CreateCustomerInput {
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

export interface UpdateCustomerInput {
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

export type CustomerSortField = "name" | "createdAt";
export type SortOrder = "asc" | "desc";

export interface ListCustomersQuery {
  name?: string;
  document?: string;
  phone?: string;
  active?: boolean;
  sortBy: CustomerSortField;
  sortOrder: SortOrder;
  page: number;
  limit: number;
}

export interface CreateSupplierInput {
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

export interface UpdateSupplierInput {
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

export type SupplierSortField = "name" | "createdAt";

export interface ListSuppliersQuery {
  search?: string;
  name?: string;
  tradeName?: string;
  document?: string;
  phone?: string;
  active?: boolean;
  sortBy: SupplierSortField;
  sortOrder: SortOrder;
  page: number;
  limit: number;
}

export interface PurchaseItemInput {
  productId: string;
  quantity: number;
  unitCost: number;
  discount: number;
}

export interface CreatePurchaseInput {
  supplierId: string;
  invoiceNumber?: string | null;
  invoiceSeries?: string | null;
  purchaseDate?: Date;
  expectedDeliveryDate?: Date | null;
  discount: number;
  additionalExpenses: number;
  status: "DRAFT" | "PENDING";
  notes?: string | null;
  items: PurchaseItemInput[];
}

export interface UpdatePurchaseInput {
  supplierId?: string;
  invoiceNumber?: string | null;
  invoiceSeries?: string | null;
  purchaseDate?: Date;
  expectedDeliveryDate?: Date | null;
  discount?: number;
  additionalExpenses?: number;
  notes?: string | null;
  items?: PurchaseItemInput[];
}

export interface CancelPurchaseInput {
  reason?: string | null;
}

export type PurchaseStatusValue = "DRAFT" | "PENDING" | "RECEIVED" | "CANCELLED";

export interface ListPurchasesQuery {
  supplierId?: string;
  status?: PurchaseStatusValue;
  startDate?: Date;
  endDate?: Date;
  page: number;
  limit: number;
}

export type ValidationResult<T> =
  | { valid: true; data: T }
  | { valid: false; errors: string[] };

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const MAX_PRICE = 9_999_999_999.99;
const MAX_STOCK = 999_999_999.999;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return EMAIL_REGEX.test(email);
}

export function validateRegisterInput(body: unknown): ValidationResult<RegisterInput> {
  if (!body || typeof body !== "object") {
    return { valid: false, errors: ["Corpo da requisição inválido."] };
  }

  const { name, email, password } = body as Record<string, unknown>;
  const errors: string[] = [];

  if (typeof name !== "string" || name.trim().length === 0) {
    errors.push("O nome é obrigatório.");
  }

  if (typeof email !== "string" || email.trim().length === 0) {
    errors.push("O e-mail é obrigatório.");
  } else if (!isValidEmail(normalizeEmail(email))) {
    errors.push("O formato do e-mail é inválido.");
  }

  if (typeof password !== "string" || password.length === 0) {
    errors.push("A senha é obrigatória.");
  } else if (password.length < MIN_PASSWORD_LENGTH) {
    errors.push(`A senha deve ter no mínimo ${MIN_PASSWORD_LENGTH} caracteres.`);
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    data: {
      name: (name as string).trim(),
      email: normalizeEmail(email as string),
      password: password as string,
    },
  };
}

export function validateLoginInput(body: unknown): ValidationResult<LoginInput> {
  if (!body || typeof body !== "object") {
    return { valid: false, errors: ["Corpo da requisição inválido."] };
  }

  const { email, password } = body as Record<string, unknown>;
  const errors: string[] = [];

  if (typeof email !== "string" || email.trim().length === 0) {
    errors.push("O e-mail é obrigatório.");
  } else if (!isValidEmail(normalizeEmail(email))) {
    errors.push("O formato do e-mail é inválido.");
  }

  if (typeof password !== "string" || password.length === 0) {
    errors.push("A senha é obrigatória.");
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    data: {
      email: normalizeEmail(email as string),
      password: password as string,
    },
  };
}

export function normalizeDocument(document: string): string {
  return document.trim().replace(/[\s./-]/g, "").toUpperCase();
}

export function validateCreateCompanyInput(
  body: unknown
): ValidationResult<CreateCompanyInput> {
  if (!body || typeof body !== "object") {
    return { valid: false, errors: ["Corpo da requisição inválido."] };
  }

  const { name, document, email, phone } = body as Record<string, unknown>;
  const errors: string[] = [];
  const data: CreateCompanyInput = { name: "" };

  if (typeof name !== "string" || name.trim().length === 0) {
    errors.push("O nome da empresa é obrigatório.");
  } else {
    data.name = name.trim();
  }

  if (document !== undefined && document !== null) {
    if (typeof document !== "string") {
      errors.push("O documento deve ser uma string.");
    } else {
      const normalized = normalizeDocument(document);
      if (normalized.length === 0) {
        data.document = null;
      } else if (normalized.length < 5 || normalized.length > 30) {
        errors.push("O documento informado é inválido.");
      } else {
        data.document = normalized;
      }
    }
  }

  if (email !== undefined && email !== null) {
    if (typeof email !== "string") {
      errors.push("O e-mail da empresa deve ser uma string.");
    } else {
      const normalized = normalizeEmail(email);
      if (normalized.length === 0) {
        data.email = null;
      } else if (!isValidEmail(normalized)) {
        errors.push("O formato do e-mail da empresa é inválido.");
      } else {
        data.email = normalized;
      }
    }
  }

  if (phone !== undefined && phone !== null) {
    if (typeof phone !== "string") {
      errors.push("O telefone deve ser uma string.");
    } else {
      const trimmed = phone.trim();
      data.phone = trimmed.length === 0 ? null : trimmed;
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, data };
}

export function validateUpdateCompanyInput(
  body: unknown
): ValidationResult<UpdateCompanyInput> {
  if (!body || typeof body !== "object") {
    return { valid: false, errors: ["Corpo da requisição inválido."] };
  }

  const { name, document, email, phone } = body as Record<string, unknown>;
  const errors: string[] = [];
  const data: UpdateCompanyInput = {};

  if (name !== undefined) {
    if (typeof name !== "string" || name.trim().length === 0) {
      errors.push("O nome da empresa não pode ser vazio.");
    } else {
      data.name = name.trim();
    }
  }

  if (document !== undefined) {
    if (document === null) {
      data.document = null;
    } else if (typeof document !== "string") {
      errors.push("O documento deve ser uma string ou nulo.");
    } else {
      const normalized = normalizeDocument(document);
      if (normalized.length === 0) {
        data.document = null;
      } else if (normalized.length < 5 || normalized.length > 30) {
        errors.push("O documento informado é inválido.");
      } else {
        data.document = normalized;
      }
    }
  }

  if (email !== undefined) {
    if (email === null) {
      data.email = null;
    } else if (typeof email !== "string") {
      errors.push("O e-mail da empresa deve ser uma string ou nulo.");
    } else {
      const normalized = normalizeEmail(email);
      if (normalized.length === 0) {
        data.email = null;
      } else if (!isValidEmail(normalized)) {
        errors.push("O formato do e-mail da empresa é inválido.");
      } else {
        data.email = normalized;
      }
    }
  }

  if (phone !== undefined) {
    if (phone === null) {
      data.phone = null;
    } else if (typeof phone !== "string") {
      errors.push("O telefone deve ser uma string ou nulo.");
    } else {
      const trimmed = phone.trim();
      data.phone = trimmed.length === 0 ? null : trimmed;
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  if (Object.keys(data).length === 0) {
    return { valid: false, errors: ["Informe ao menos um campo para atualização."] };
  }

  return { valid: true, data };
}

export function validateCreateCategoryInput(
  body: unknown
): ValidationResult<CreateCategoryInput> {
  if (!body || typeof body !== "object") {
    return { valid: false, errors: ["Corpo da requisição inválido."] };
  }

  const { name, description } = body as Record<string, unknown>;
  const errors: string[] = [];
  const data: CreateCategoryInput = { name: "" };

  if (typeof name !== "string" || name.trim().length === 0) {
    errors.push("O nome da categoria é obrigatório.");
  } else {
    data.name = name.trim();
  }

  if (description !== undefined && description !== null) {
    if (typeof description !== "string") {
      errors.push("A descrição deve ser uma string.");
    } else {
      const trimmed = description.trim();
      data.description = trimmed.length === 0 ? null : trimmed;
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, data };
}

export function validateUpdateCategoryInput(
  body: unknown
): ValidationResult<UpdateCategoryInput> {
  if (!body || typeof body !== "object") {
    return { valid: false, errors: ["Corpo da requisição inválido."] };
  }

  const { name, description } = body as Record<string, unknown>;
  const errors: string[] = [];
  const data: UpdateCategoryInput = {};

  if (name !== undefined) {
    if (typeof name !== "string" || name.trim().length === 0) {
      errors.push("O nome da categoria não pode ser vazio.");
    } else {
      data.name = name.trim();
    }
  }

  if (description !== undefined) {
    if (description === null) {
      data.description = null;
    } else if (typeof description !== "string") {
      errors.push("A descrição deve ser uma string ou nula.");
    } else {
      const trimmed = description.trim();
      data.description = trimmed.length === 0 ? null : trimmed;
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  if (Object.keys(data).length === 0) {
    return { valid: false, errors: ["Informe ao menos um campo para atualização."] };
  }

  return { valid: true, data };
}

export function validateListCategoriesQuery(
  query: unknown
): ValidationResult<ListCategoriesQuery> {
  if (!query || typeof query !== "object") {
    return { valid: true, data: {} };
  }

  const { name, active } = query as Record<string, unknown>;
  const errors: string[] = [];
  const data: ListCategoriesQuery = {};

  if (name !== undefined) {
    if (typeof name !== "string") {
      errors.push("O filtro name deve ser uma string.");
    } else {
      const trimmed = name.trim();
      if (trimmed.length > 0) {
        data.name = trimmed;
      }
    }
  }

  if (active !== undefined) {
    if (active === "true" || active === true) {
      data.active = true;
    } else if (active === "false" || active === false) {
      data.active = false;
    } else {
      errors.push("O filtro active deve ser 'true' ou 'false'.");
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, data };
}

function parseNumericValue(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      return null;
    }

    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

function parsePositiveInteger(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isInteger(value) && value >= 1 ? value : null;
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) {
      return null;
    }

    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : null;
  }

  return null;
}

function hasMoreDecimalPlaces(value: number, maxDecimals: number): boolean {
  const str = value.toString();
  if (str.includes("e") || str.includes("E")) {
    return false;
  }

  const parts = str.split(".");
  return parts.length === 2 && parts[1].length > maxDecimals;
}

export function validateCreateProductInput(
  body: unknown
): ValidationResult<CreateProductInput> {
  if (!body || typeof body !== "object") {
    return { valid: false, errors: ["Corpo da requisição inválido."] };
  }

  const {
    name,
    description,
    categoryId,
    sku,
    barcode,
    costPrice,
    salePrice,
    stock,
    minStock,
  } = body as Record<string, unknown>;

  const errors: string[] = [];
  const data: CreateProductInput = { name: "", salePrice: 0 };

  if (typeof name !== "string" || name.trim().length === 0) {
    errors.push("O nome do produto é obrigatório.");
  } else {
    data.name = name.trim();
  }

  if (description !== undefined && description !== null) {
    if (typeof description !== "string") {
      errors.push("A descrição deve ser uma string.");
    } else {
      const trimmed = description.trim();
      data.description = trimmed.length === 0 ? null : trimmed;
    }
  }

  if (categoryId !== undefined && categoryId !== null) {
    if (typeof categoryId !== "string") {
      errors.push("O categoryId deve ser uma string.");
    } else {
      const trimmed = categoryId.trim();
      data.categoryId = trimmed.length === 0 ? null : trimmed;
    }
  }

  if (sku !== undefined && sku !== null) {
    if (typeof sku !== "string") {
      errors.push("O SKU deve ser uma string.");
    } else {
      const trimmed = sku.trim();
      data.sku = trimmed.length === 0 ? null : trimmed;
    }
  }

  if (barcode !== undefined && barcode !== null) {
    if (typeof barcode !== "string") {
      errors.push("O código de barras deve ser uma string.");
    } else {
      const trimmed = barcode.trim();
      data.barcode = trimmed.length === 0 ? null : trimmed;
    }
  }

  if (salePrice === undefined || salePrice === null) {
    errors.push("O preço de venda é obrigatório.");
  } else {
    const parsed = parseNumericValue(salePrice);
    if (parsed === null || parsed <= 0) {
      errors.push("O preço de venda deve ser maior que zero.");
    } else if (parsed > MAX_PRICE || hasMoreDecimalPlaces(parsed, 2)) {
      errors.push("O preço de venda deve ter até 2 casas decimais e valor válido.");
    } else {
      data.salePrice = parsed;
    }
  }

  if (costPrice !== undefined && costPrice !== null) {
    const parsed = parseNumericValue(costPrice);
    if (parsed === null || parsed < 0) {
      errors.push("O preço de custo deve ser maior ou igual a zero.");
    } else if (parsed > MAX_PRICE || hasMoreDecimalPlaces(parsed, 2)) {
      errors.push("O preço de custo deve ter até 2 casas decimais e valor válido.");
    } else {
      data.costPrice = parsed;
    }
  }

  if (stock !== undefined && stock !== null) {
    const parsed = parseNumericValue(stock);
    if (parsed === null || parsed < 0) {
      errors.push("O estoque deve ser maior ou igual a zero.");
    } else if (parsed > MAX_STOCK || hasMoreDecimalPlaces(parsed, 3)) {
      errors.push("O estoque deve ter até 3 casas decimais e valor válido.");
    } else {
      data.stock = parsed;
    }
  }

  if (minStock !== undefined && minStock !== null) {
    const parsed = parseNumericValue(minStock);
    if (parsed === null || parsed < 0) {
      errors.push("O estoque mínimo deve ser maior ou igual a zero.");
    } else if (parsed > MAX_STOCK || hasMoreDecimalPlaces(parsed, 3)) {
      errors.push("O estoque mínimo deve ter até 3 casas decimais e valor válido.");
    } else {
      data.minStock = parsed;
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, data };
}

export function validateUpdateProductInput(
  body: unknown
): ValidationResult<UpdateProductInput> {
  if (!body || typeof body !== "object") {
    return { valid: false, errors: ["Corpo da requisição inválido."] };
  }

  const {
    name,
    description,
    categoryId,
    sku,
    barcode,
    costPrice,
    salePrice,
    stock,
    minStock,
  } = body as Record<string, unknown>;

  const errors: string[] = [];
  const data: UpdateProductInput = {};

  if (name !== undefined) {
    if (typeof name !== "string" || name.trim().length === 0) {
      errors.push("O nome do produto não pode ser vazio.");
    } else {
      data.name = name.trim();
    }
  }

  if (description !== undefined) {
    if (description === null) {
      data.description = null;
    } else if (typeof description !== "string") {
      errors.push("A descrição deve ser uma string ou nula.");
    } else {
      const trimmed = description.trim();
      data.description = trimmed.length === 0 ? null : trimmed;
    }
  }

  if (categoryId !== undefined) {
    if (categoryId === null) {
      data.categoryId = null;
    } else if (typeof categoryId !== "string") {
      errors.push("O categoryId deve ser uma string ou nulo.");
    } else {
      const trimmed = categoryId.trim();
      data.categoryId = trimmed.length === 0 ? null : trimmed;
    }
  }

  if (sku !== undefined) {
    if (sku === null) {
      data.sku = null;
    } else if (typeof sku !== "string") {
      errors.push("O SKU deve ser uma string ou nulo.");
    } else {
      const trimmed = sku.trim();
      data.sku = trimmed.length === 0 ? null : trimmed;
    }
  }

  if (barcode !== undefined) {
    if (barcode === null) {
      data.barcode = null;
    } else if (typeof barcode !== "string") {
      errors.push("O código de barras deve ser uma string ou nulo.");
    } else {
      const trimmed = barcode.trim();
      data.barcode = trimmed.length === 0 ? null : trimmed;
    }
  }

  if (salePrice !== undefined) {
    const parsed = parseNumericValue(salePrice);
    if (parsed === null || parsed <= 0) {
      errors.push("O preço de venda deve ser maior que zero.");
    } else if (parsed > MAX_PRICE || hasMoreDecimalPlaces(parsed, 2)) {
      errors.push("O preço de venda deve ter até 2 casas decimais e valor válido.");
    } else {
      data.salePrice = parsed;
    }
  }

  if (costPrice !== undefined) {
    const parsed = parseNumericValue(costPrice);
    if (parsed === null || parsed < 0) {
      errors.push("O preço de custo deve ser maior ou igual a zero.");
    } else if (parsed > MAX_PRICE || hasMoreDecimalPlaces(parsed, 2)) {
      errors.push("O preço de custo deve ter até 2 casas decimais e valor válido.");
    } else {
      data.costPrice = parsed;
    }
  }

  if (stock !== undefined) {
    const parsed = parseNumericValue(stock);
    if (parsed === null || parsed < 0) {
      errors.push("O estoque deve ser maior ou igual a zero.");
    } else if (parsed > MAX_STOCK || hasMoreDecimalPlaces(parsed, 3)) {
      errors.push("O estoque deve ter até 3 casas decimais e valor válido.");
    } else {
      data.stock = parsed;
    }
  }

  if (minStock !== undefined) {
    const parsed = parseNumericValue(minStock);
    if (parsed === null || parsed < 0) {
      errors.push("O estoque mínimo deve ser maior ou igual a zero.");
    } else if (parsed > MAX_STOCK || hasMoreDecimalPlaces(parsed, 3)) {
      errors.push("O estoque mínimo deve ter até 3 casas decimais e valor válido.");
    } else {
      data.minStock = parsed;
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  if (Object.keys(data).length === 0) {
    return { valid: false, errors: ["Informe ao menos um campo para atualização."] };
  }

  return { valid: true, data };
}

export function validateListProductsQuery(
  query: unknown
): ValidationResult<ListProductsQuery> {
  const data: ListProductsQuery = {
    page: DEFAULT_PAGE,
    limit: DEFAULT_LIMIT,
  };

  if (!query || typeof query !== "object") {
    return { valid: true, data };
  }

  const { name, categoryId, active, sku, barcode, page, limit } = query as Record<
    string,
    unknown
  >;
  const errors: string[] = [];

  if (name !== undefined) {
    if (typeof name !== "string") {
      errors.push("O filtro name deve ser uma string.");
    } else {
      const trimmed = name.trim();
      if (trimmed.length > 0) {
        data.name = trimmed;
      }
    }
  }

  if (categoryId !== undefined) {
    if (typeof categoryId !== "string") {
      errors.push("O filtro categoryId deve ser uma string.");
    } else {
      const trimmed = categoryId.trim();
      if (trimmed.length > 0) {
        data.categoryId = trimmed;
      }
    }
  }

  if (active !== undefined) {
    if (active === "true" || active === true) {
      data.active = true;
    } else if (active === "false" || active === false) {
      data.active = false;
    } else {
      errors.push("O filtro active deve ser 'true' ou 'false'.");
    }
  }

  if (sku !== undefined) {
    if (typeof sku !== "string") {
      errors.push("O filtro sku deve ser uma string.");
    } else {
      const trimmed = sku.trim();
      if (trimmed.length > 0) {
        data.sku = trimmed;
      }
    }
  }

  if (barcode !== undefined) {
    if (typeof barcode !== "string") {
      errors.push("O filtro barcode deve ser uma string.");
    } else {
      const trimmed = barcode.trim();
      if (trimmed.length > 0) {
        data.barcode = trimmed;
      }
    }
  }

  if (page !== undefined) {
    const parsedPage = parsePositiveInteger(page);
    if (parsedPage === null) {
      errors.push("O parâmetro page deve ser um número inteiro maior ou igual a 1.");
    } else {
      data.page = parsedPage;
    }
  }

  if (limit !== undefined) {
    const parsedLimit = parsePositiveInteger(limit);
    if (parsedLimit === null || parsedLimit > MAX_LIMIT) {
      errors.push(
        `O parâmetro limit deve ser um número inteiro entre 1 e ${MAX_LIMIT}.`
      );
    } else {
      data.limit = parsedLimit;
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, data };
}

const VALID_STOCK_MOVEMENT_TYPES = new Set(["ENTRY", "EXIT", "ADJUSTMENT"]);
const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function parseDateFilter(value: unknown, isEndOfDay: boolean): Date | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }

  if (DATE_ONLY_REGEX.test(trimmed)) {
    const iso = isEndOfDay
      ? `${trimmed}T23:59:59.999Z`
      : `${trimmed}T00:00:00.000Z`;
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) {
      return null;
    }
    return date.toISOString().startsWith(trimmed) ? date : null;
  }

  const date = new Date(trimmed);
  return Number.isNaN(date.getTime()) ? null : date;
}

function validateStockMovementBase(
  body: unknown,
  allowZeroQuantity: boolean
): ValidationResult<StockMovementInput> {
  if (!body || typeof body !== "object") {
    return { valid: false, errors: ["Corpo da requisição inválido."] };
  }

  const { productId, quantity, reason, notes } = body as Record<string, unknown>;
  const errors: string[] = [];
  const data: StockMovementInput = { productId: "", quantity: 0 };

  if (typeof productId !== "string" || productId.trim().length === 0) {
    errors.push("O productId é obrigatório.");
  } else {
    data.productId = productId.trim();
  }

  if (quantity === undefined || quantity === null) {
    errors.push("A quantidade é obrigatória.");
  } else {
    const parsed = parseNumericValue(quantity);
    const invalidRange =
      parsed === null || (allowZeroQuantity ? parsed < 0 : parsed <= 0);

    if (invalidRange) {
      errors.push(
        allowZeroQuantity
          ? "A quantidade deve ser maior ou igual a zero."
          : "A quantidade deve ser maior que zero."
      );
    } else if (parsed > MAX_STOCK || hasMoreDecimalPlaces(parsed, 3)) {
      errors.push("A quantidade deve ter até 3 casas decimais e valor válido.");
    } else {
      data.quantity = parsed;
    }
  }

  if (reason !== undefined && reason !== null) {
    if (typeof reason !== "string") {
      errors.push("O motivo (reason) deve ser uma string.");
    } else {
      const trimmed = reason.trim();
      data.reason = trimmed.length === 0 ? null : trimmed;
    }
  }

  if (notes !== undefined && notes !== null) {
    if (typeof notes !== "string") {
      errors.push("As observações (notes) devem ser uma string.");
    } else {
      const trimmed = notes.trim();
      data.notes = trimmed.length === 0 ? null : trimmed;
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, data };
}

export function validateStockEntryInput(
  body: unknown
): ValidationResult<StockMovementInput> {
  return validateStockMovementBase(body, false);
}

export function validateStockExitInput(
  body: unknown
): ValidationResult<StockMovementInput> {
  return validateStockMovementBase(body, false);
}

export function validateStockAdjustmentInput(
  body: unknown
): ValidationResult<StockMovementInput> {
  return validateStockMovementBase(body, true);
}

export function validateListStockMovementsQuery(
  query: unknown
): ValidationResult<ListStockMovementsQuery> {
  const data: ListStockMovementsQuery = {
    page: DEFAULT_PAGE,
    limit: DEFAULT_LIMIT,
  };

  if (!query || typeof query !== "object") {
    return { valid: true, data };
  }

  const { productId, type, userId, startDate, endDate, page, limit } =
    query as Record<string, unknown>;
  const errors: string[] = [];

  if (productId !== undefined) {
    if (typeof productId !== "string") {
      errors.push("O filtro productId deve ser uma string.");
    } else {
      const trimmed = productId.trim();
      if (trimmed.length > 0) {
        data.productId = trimmed;
      }
    }
  }

  if (userId !== undefined) {
    if (typeof userId !== "string") {
      errors.push("O filtro userId deve ser uma string.");
    } else {
      const trimmed = userId.trim();
      if (trimmed.length > 0) {
        data.userId = trimmed;
      }
    }
  }

  if (type !== undefined) {
    if (typeof type !== "string") {
      errors.push("O filtro type deve ser ENTRY, EXIT ou ADJUSTMENT.");
    } else {
      const normalized = type.trim().toUpperCase();
      if (VALID_STOCK_MOVEMENT_TYPES.has(normalized)) {
        data.type = normalized as "ENTRY" | "EXIT" | "ADJUSTMENT";
      } else {
        errors.push("O filtro type deve ser ENTRY, EXIT ou ADJUSTMENT.");
      }
    }
  }

  if (startDate !== undefined) {
    const parsedStart = parseDateFilter(startDate, false);
    if (!parsedStart) {
      errors.push("O filtro startDate deve ser uma data válida (YYYY-MM-DD ou ISO).");
    } else {
      data.startDate = parsedStart;
    }
  }

  if (endDate !== undefined) {
    const parsedEnd = parseDateFilter(endDate, true);
    if (!parsedEnd) {
      errors.push("O filtro endDate deve ser uma data válida (YYYY-MM-DD ou ISO).");
    } else {
      data.endDate = parsedEnd;
    }
  }

  if (data.startDate && data.endDate && data.startDate > data.endDate) {
    errors.push("O parâmetro startDate não pode ser posterior a endDate.");
  }

  if (page !== undefined) {
    const parsedPage = parsePositiveInteger(page);
    if (parsedPage === null) {
      errors.push("O parâmetro page deve ser um número inteiro maior ou igual a 1.");
    } else {
      data.page = parsedPage;
    }
  }

  if (limit !== undefined) {
    const parsedLimit = parsePositiveInteger(limit);
    if (parsedLimit === null || parsedLimit > MAX_LIMIT) {
      errors.push(
        `O parâmetro limit deve ser um número inteiro entre 1 e ${MAX_LIMIT}.`
      );
    } else {
      data.limit = parsedLimit;
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, data };
}

export function validatePaginationQuery(
  query: unknown
): ValidationResult<PaginationQuery> {
  const data: PaginationQuery = {
    page: DEFAULT_PAGE,
    limit: DEFAULT_LIMIT,
  };

  if (!query || typeof query !== "object") {
    return { valid: true, data };
  }

  const { page, limit } = query as Record<string, unknown>;
  const errors: string[] = [];

  if (page !== undefined) {
    const parsedPage = parsePositiveInteger(page);
    if (parsedPage === null) {
      errors.push("O parâmetro page deve ser um número inteiro maior ou igual a 1.");
    } else {
      data.page = parsedPage;
    }
  }

  if (limit !== undefined) {
    const parsedLimit = parsePositiveInteger(limit);
    if (parsedLimit === null || parsedLimit > MAX_LIMIT) {
      errors.push(
        `O parâmetro limit deve ser um número inteiro entre 1 e ${MAX_LIMIT}.`
      );
    } else {
      data.limit = parsedLimit;
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, data };
}

const ZIP_CODE_REGEX = /^\d{5}-?\d{3}$/;
const VALID_CUSTOMER_SORT_FIELDS = new Set<CustomerSortField>(["name", "createdAt"]);
const VALID_SORT_ORDERS = new Set<SortOrder>(["asc", "desc"]);

export function normalizeCpf(cpf: string): string {
  return cpf.replace(/\D/g, "");
}

export function isValidCpf(cpf: string): boolean {
  const digits = normalizeCpf(cpf);
  if (digits.length !== 11) {
    return false;
  }

  if (/^(\d)\1{10}$/.test(digits)) {
    return false;
  }

  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += Number(digits[i]) * (10 - i);
  }
  let remainder = (sum * 10) % 11;
  if (remainder === 10) {
    remainder = 0;
  }
  if (remainder !== Number(digits[9])) {
    return false;
  }

  sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += Number(digits[i]) * (11 - i);
  }
  remainder = (sum * 10) % 11;
  if (remainder === 10) {
    remainder = 0;
  }

  return remainder === Number(digits[10]);
}

export function isValidPhone(phone: string): boolean {
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 15;
}

function normalizeOptionalText(
  value: unknown,
  fieldLabel: string,
  errors: string[]
): string | null | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (value === null) {
    return null;
  }

  if (typeof value !== "string") {
    errors.push(`O campo ${fieldLabel} deve ser uma string ou nulo.`);
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

export function validateCreateCustomerInput(
  body: unknown
): ValidationResult<CreateCustomerInput> {
  if (!body || typeof body !== "object") {
    return { valid: false, errors: ["Corpo da requisição inválido."] };
  }

  const {
    name,
    cpf,
    document,
    email,
    phone,
    address,
    city,
    state,
    zipCode,
    notes,
  } = body as Record<string, unknown>;

  const errors: string[] = [];
  const data: CreateCustomerInput = { name: "" };

  if (typeof name !== "string" || name.trim().length === 0) {
    errors.push("O nome do cliente é obrigatório.");
  } else {
    data.name = name.trim();
  }

  const rawCpf = cpf !== undefined ? cpf : document;
  if (rawCpf !== undefined && rawCpf !== null) {
    if (typeof rawCpf !== "string") {
      errors.push("O CPF deve ser uma string.");
    } else {
      const normalized = normalizeCpf(rawCpf);
      if (rawCpf.trim().length === 0) {
        data.document = null;
      } else if (!isValidCpf(normalized)) {
        errors.push("O CPF informado é inválido.");
      } else {
        data.document = normalized;
      }
    }
  }

  if (email !== undefined && email !== null) {
    if (typeof email !== "string") {
      errors.push("O e-mail deve ser uma string.");
    } else {
      const normalized = normalizeEmail(email);
      if (normalized.length === 0) {
        data.email = null;
      } else if (!isValidEmail(normalized)) {
        errors.push("O formato do e-mail é inválido.");
      } else {
        data.email = normalized;
      }
    }
  }

  if (phone !== undefined && phone !== null) {
    if (typeof phone !== "string") {
      errors.push("O telefone deve ser uma string.");
    } else {
      const trimmed = phone.trim();
      if (trimmed.length === 0) {
        data.phone = null;
      } else if (!isValidPhone(trimmed)) {
        errors.push("O telefone informado é inválido.");
      } else {
        data.phone = trimmed;
      }
    }
  }

  const parsedAddress = normalizeOptionalText(address, "address", errors);
  if (parsedAddress !== undefined) data.address = parsedAddress;

  const parsedCity = normalizeOptionalText(city, "city", errors);
  if (parsedCity !== undefined) data.city = parsedCity;

  const parsedState = normalizeOptionalText(state, "state", errors);
  if (parsedState !== undefined) {
    data.state = parsedState ? parsedState.toUpperCase() : null;
  }

  if (zipCode !== undefined && zipCode !== null) {
    if (typeof zipCode !== "string") {
      errors.push("O CEP deve ser uma string.");
    } else {
      const trimmed = zipCode.trim();
      if (trimmed.length === 0) {
        data.zipCode = null;
      } else if (!ZIP_CODE_REGEX.test(trimmed)) {
        errors.push("O formato do CEP é inválido.");
      } else {
        data.zipCode = trimmed.replace(/\D/g, "");
      }
    }
  }

  const parsedNotes = normalizeOptionalText(notes, "notes", errors);
  if (parsedNotes !== undefined) data.notes = parsedNotes;

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, data };
}

export function validateUpdateCustomerInput(
  body: unknown
): ValidationResult<UpdateCustomerInput> {
  if (!body || typeof body !== "object") {
    return { valid: false, errors: ["Corpo da requisição inválido."] };
  }

  const {
    name,
    cpf,
    document,
    email,
    phone,
    address,
    city,
    state,
    zipCode,
    notes,
  } = body as Record<string, unknown>;

  const errors: string[] = [];
  const data: UpdateCustomerInput = {};

  if (name !== undefined) {
    if (typeof name !== "string" || name.trim().length === 0) {
      errors.push("O nome do cliente não pode ser vazio.");
    } else {
      data.name = name.trim();
    }
  }

  const rawCpf = cpf !== undefined ? cpf : document;
  if (rawCpf !== undefined) {
    if (rawCpf === null) {
      data.document = null;
    } else if (typeof rawCpf !== "string") {
      errors.push("O CPF deve ser uma string ou nulo.");
    } else {
      const normalized = normalizeCpf(rawCpf);
      if (rawCpf.trim().length === 0) {
        data.document = null;
      } else if (!isValidCpf(normalized)) {
        errors.push("O CPF informado é inválido.");
      } else {
        data.document = normalized;
      }
    }
  }

  if (email !== undefined) {
    if (email === null) {
      data.email = null;
    } else if (typeof email !== "string") {
      errors.push("O e-mail deve ser uma string ou nulo.");
    } else {
      const normalized = normalizeEmail(email);
      if (normalized.length === 0) {
        data.email = null;
      } else if (!isValidEmail(normalized)) {
        errors.push("O formato do e-mail é inválido.");
      } else {
        data.email = normalized;
      }
    }
  }

  if (phone !== undefined) {
    if (phone === null) {
      data.phone = null;
    } else if (typeof phone !== "string") {
      errors.push("O telefone deve ser uma string ou nulo.");
    } else {
      const trimmed = phone.trim();
      if (trimmed.length === 0) {
        data.phone = null;
      } else if (!isValidPhone(trimmed)) {
        errors.push("O telefone informado é inválido.");
      } else {
        data.phone = trimmed;
      }
    }
  }

  const parsedAddress = normalizeOptionalText(address, "address", errors);
  if (parsedAddress !== undefined) data.address = parsedAddress;

  const parsedCity = normalizeOptionalText(city, "city", errors);
  if (parsedCity !== undefined) data.city = parsedCity;

  const parsedState = normalizeOptionalText(state, "state", errors);
  if (parsedState !== undefined) {
    data.state = parsedState ? parsedState.toUpperCase() : null;
  }

  if (zipCode !== undefined) {
    if (zipCode === null) {
      data.zipCode = null;
    } else if (typeof zipCode !== "string") {
      errors.push("O CEP deve ser uma string ou nulo.");
    } else {
      const trimmed = zipCode.trim();
      if (trimmed.length === 0) {
        data.zipCode = null;
      } else if (!ZIP_CODE_REGEX.test(trimmed)) {
        errors.push("O formato do CEP é inválido.");
      } else {
        data.zipCode = trimmed.replace(/\D/g, "");
      }
    }
  }

  const parsedNotes = normalizeOptionalText(notes, "notes", errors);
  if (parsedNotes !== undefined) data.notes = parsedNotes;

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  if (Object.keys(data).length === 0) {
    return { valid: false, errors: ["Informe ao menos um campo para atualização."] };
  }

  return { valid: true, data };
}

export function validateListCustomersQuery(
  query: unknown
): ValidationResult<ListCustomersQuery> {
  const data: ListCustomersQuery = {
    sortBy: "name",
    sortOrder: "asc",
    page: DEFAULT_PAGE,
    limit: DEFAULT_LIMIT,
  };

  if (!query || typeof query !== "object") {
    return { valid: true, data };
  }

  const { name, cpf, document, phone, active, sortBy, sortOrder, page, limit } =
    query as Record<string, unknown>;
  const errors: string[] = [];

  if (name !== undefined) {
    if (typeof name !== "string") {
      errors.push("O filtro name deve ser uma string.");
    } else {
      const trimmed = name.trim();
      if (trimmed.length > 0) {
        data.name = trimmed;
      }
    }
  }

  const rawCpf = cpf !== undefined ? cpf : document;
  if (rawCpf !== undefined) {
    if (typeof rawCpf !== "string") {
      errors.push("O filtro cpf deve ser uma string.");
    } else {
      const digits = normalizeCpf(rawCpf);
      if (digits.length > 0) {
        data.document = digits;
      }
    }
  }

  if (phone !== undefined) {
    if (typeof phone !== "string") {
      errors.push("O filtro phone deve ser uma string.");
    } else {
      const trimmed = phone.trim();
      if (trimmed.length > 0) {
        data.phone = trimmed;
      }
    }
  }

  if (active !== undefined) {
    if (active === "true" || active === true) {
      data.active = true;
    } else if (active === "false" || active === false) {
      data.active = false;
    } else {
      errors.push("O filtro active deve ser 'true' ou 'false'.");
    }
  }

  if (sortBy !== undefined) {
    if (
      typeof sortBy !== "string" ||
      !VALID_CUSTOMER_SORT_FIELDS.has(sortBy.trim() as CustomerSortField)
    ) {
      errors.push("O parâmetro sortBy deve ser 'name' ou 'createdAt'.");
    } else {
      data.sortBy = sortBy.trim() as CustomerSortField;
      if (sortOrder === undefined && data.sortBy === "createdAt") {
        data.sortOrder = "desc";
      }
    }
  }

  if (sortOrder !== undefined) {
    if (typeof sortOrder !== "string") {
      errors.push("O parâmetro sortOrder deve ser 'asc' ou 'desc'.");
    } else {
      const normalized = sortOrder.trim().toLowerCase() as SortOrder;
      if (!VALID_SORT_ORDERS.has(normalized)) {
        errors.push("O parâmetro sortOrder deve ser 'asc' ou 'desc'.");
      } else {
        data.sortOrder = normalized;
      }
    }
  }

  if (page !== undefined) {
    const parsedPage = parsePositiveInteger(page);
    if (parsedPage === null) {
      errors.push("O parâmetro page deve ser um número inteiro maior ou igual a 1.");
    } else {
      data.page = parsedPage;
    }
  }

  if (limit !== undefined) {
    const parsedLimit = parsePositiveInteger(limit);
    if (parsedLimit === null || parsedLimit > MAX_LIMIT) {
      errors.push(
        `O parâmetro limit deve ser um número inteiro entre 1 e ${MAX_LIMIT}.`
      );
    } else {
      data.limit = parsedLimit;
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, data };
}

const VALID_SUPPLIER_SORT_FIELDS = new Set<SupplierSortField>(["name", "createdAt"]);

export function normalizeCpfOrCnpj(document: string): string {
  return document.replace(/\D/g, "");
}

export function isValidCnpj(cnpj: string): boolean {
  const digits = normalizeCpfOrCnpj(cnpj);
  if (digits.length !== 14) {
    return false;
  }

  if (/^(\d)\1{13}$/.test(digits)) {
    return false;
  }

  const calcDigit = (base: string, weights: number[]): number => {
    let sum = 0;
    for (let i = 0; i < weights.length; i++) {
      sum += Number(base[i]) * weights[i];
    }
    const remainder = sum % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };

  const firstDigit = calcDigit(digits.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  if (firstDigit !== Number(digits[12])) {
    return false;
  }

  const secondDigit = calcDigit(digits.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return secondDigit === Number(digits[13]);
}

export function isValidCpfOrCnpj(document: string): boolean {
  const digits = normalizeCpfOrCnpj(document);
  if (digits.length === 11) {
    return isValidCpf(digits);
  }
  if (digits.length === 14) {
    return isValidCnpj(digits);
  }
  return false;
}

export function validateCreateSupplierInput(
  body: unknown
): ValidationResult<CreateSupplierInput> {
  if (!body || typeof body !== "object") {
    return { valid: false, errors: ["Corpo da requisição inválido."] };
  }

  const {
    name,
    tradeName,
    document,
    cpf,
    cnpj,
    email,
    phone,
    secondaryPhone,
    contactPerson,
    address,
    city,
    state,
    zipCode,
    notes,
  } = body as Record<string, unknown>;

  const errors: string[] = [];
  const data: CreateSupplierInput = { name: "" };

  if (typeof name !== "string" || name.trim().length === 0) {
    errors.push("O nome do fornecedor é obrigatório.");
  } else {
    data.name = name.trim();
  }

  const parsedTradeName = normalizeOptionalText(tradeName, "tradeName", errors);
  if (parsedTradeName !== undefined) data.tradeName = parsedTradeName;

  const rawDocument = document !== undefined ? document : cnpj !== undefined ? cnpj : cpf;
  if (rawDocument !== undefined && rawDocument !== null) {
    if (typeof rawDocument !== "string") {
      errors.push("O documento (CPF/CNPJ) deve ser uma string.");
    } else {
      const normalized = normalizeCpfOrCnpj(rawDocument);
      if (rawDocument.trim().length === 0) {
        data.document = null;
      } else if (!isValidCpfOrCnpj(normalized)) {
        errors.push("O documento (CPF/CNPJ) informado é inválido.");
      } else {
        data.document = normalized;
      }
    }
  }

  if (email !== undefined && email !== null) {
    if (typeof email !== "string") {
      errors.push("O e-mail deve ser uma string.");
    } else {
      const normalized = normalizeEmail(email);
      if (normalized.length === 0) {
        data.email = null;
      } else if (!isValidEmail(normalized)) {
        errors.push("O formato do e-mail é inválido.");
      } else {
        data.email = normalized;
      }
    }
  }

  if (phone !== undefined && phone !== null) {
    if (typeof phone !== "string") {
      errors.push("O telefone deve ser uma string.");
    } else {
      const trimmed = phone.trim();
      if (trimmed.length === 0) {
        data.phone = null;
      } else if (!isValidPhone(trimmed)) {
        errors.push("O telefone informado é inválido.");
      } else {
        data.phone = trimmed;
      }
    }
  }

  if (secondaryPhone !== undefined && secondaryPhone !== null) {
    if (typeof secondaryPhone !== "string") {
      errors.push("O telefone secundário deve ser uma string.");
    } else {
      const trimmed = secondaryPhone.trim();
      if (trimmed.length === 0) {
        data.secondaryPhone = null;
      } else if (!isValidPhone(trimmed)) {
        errors.push("O telefone secundário informado é inválido.");
      } else {
        data.secondaryPhone = trimmed;
      }
    }
  }

  const parsedContactPerson = normalizeOptionalText(contactPerson, "contactPerson", errors);
  if (parsedContactPerson !== undefined) data.contactPerson = parsedContactPerson;

  const parsedAddress = normalizeOptionalText(address, "address", errors);
  if (parsedAddress !== undefined) data.address = parsedAddress;

  const parsedCity = normalizeOptionalText(city, "city", errors);
  if (parsedCity !== undefined) data.city = parsedCity;

  const parsedState = normalizeOptionalText(state, "state", errors);
  if (parsedState !== undefined) {
    data.state = parsedState ? parsedState.toUpperCase() : null;
  }

  if (zipCode !== undefined && zipCode !== null) {
    if (typeof zipCode !== "string") {
      errors.push("O CEP deve ser uma string.");
    } else {
      const trimmed = zipCode.trim();
      if (trimmed.length === 0) {
        data.zipCode = null;
      } else if (!ZIP_CODE_REGEX.test(trimmed)) {
        errors.push("O formato do CEP é inválido.");
      } else {
        data.zipCode = trimmed.replace(/\D/g, "");
      }
    }
  }

  const parsedNotes = normalizeOptionalText(notes, "notes", errors);
  if (parsedNotes !== undefined) data.notes = parsedNotes;

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, data };
}

export function validateUpdateSupplierInput(
  body: unknown
): ValidationResult<UpdateSupplierInput> {
  if (!body || typeof body !== "object") {
    return { valid: false, errors: ["Corpo da requisição inválido."] };
  }

  const {
    name,
    tradeName,
    document,
    cpf,
    cnpj,
    email,
    phone,
    secondaryPhone,
    contactPerson,
    address,
    city,
    state,
    zipCode,
    notes,
  } = body as Record<string, unknown>;

  const errors: string[] = [];
  const data: UpdateSupplierInput = {};

  if (name !== undefined) {
    if (typeof name !== "string" || name.trim().length === 0) {
      errors.push("O nome do fornecedor não pode ser vazio.");
    } else {
      data.name = name.trim();
    }
  }

  const parsedTradeName = normalizeOptionalText(tradeName, "tradeName", errors);
  if (parsedTradeName !== undefined) data.tradeName = parsedTradeName;

  const rawDocument = document !== undefined ? document : cnpj !== undefined ? cnpj : cpf;
  if (rawDocument !== undefined) {
    if (rawDocument === null) {
      data.document = null;
    } else if (typeof rawDocument !== "string") {
      errors.push("O documento (CPF/CNPJ) deve ser uma string ou nulo.");
    } else {
      const normalized = normalizeCpfOrCnpj(rawDocument);
      if (rawDocument.trim().length === 0) {
        data.document = null;
      } else if (!isValidCpfOrCnpj(normalized)) {
        errors.push("O documento (CPF/CNPJ) informado é inválido.");
      } else {
        data.document = normalized;
      }
    }
  }

  if (email !== undefined) {
    if (email === null) {
      data.email = null;
    } else if (typeof email !== "string") {
      errors.push("O e-mail deve ser uma string ou nulo.");
    } else {
      const normalized = normalizeEmail(email);
      if (normalized.length === 0) {
        data.email = null;
      } else if (!isValidEmail(normalized)) {
        errors.push("O formato do e-mail é inválido.");
      } else {
        data.email = normalized;
      }
    }
  }

  if (phone !== undefined) {
    if (phone === null) {
      data.phone = null;
    } else if (typeof phone !== "string") {
      errors.push("O telefone deve ser uma string ou nulo.");
    } else {
      const trimmed = phone.trim();
      if (trimmed.length === 0) {
        data.phone = null;
      } else if (!isValidPhone(trimmed)) {
        errors.push("O telefone informado é inválido.");
      } else {
        data.phone = trimmed;
      }
    }
  }

  if (secondaryPhone !== undefined) {
    if (secondaryPhone === null) {
      data.secondaryPhone = null;
    } else if (typeof secondaryPhone !== "string") {
      errors.push("O telefone secundário deve ser uma string ou nulo.");
    } else {
      const trimmed = secondaryPhone.trim();
      if (trimmed.length === 0) {
        data.secondaryPhone = null;
      } else if (!isValidPhone(trimmed)) {
        errors.push("O telefone secundário informado é inválido.");
      } else {
        data.secondaryPhone = trimmed;
      }
    }
  }

  const parsedContactPerson = normalizeOptionalText(contactPerson, "contactPerson", errors);
  if (parsedContactPerson !== undefined) data.contactPerson = parsedContactPerson;

  const parsedAddress = normalizeOptionalText(address, "address", errors);
  if (parsedAddress !== undefined) data.address = parsedAddress;

  const parsedCity = normalizeOptionalText(city, "city", errors);
  if (parsedCity !== undefined) data.city = parsedCity;

  const parsedState = normalizeOptionalText(state, "state", errors);
  if (parsedState !== undefined) {
    data.state = parsedState ? parsedState.toUpperCase() : null;
  }

  if (zipCode !== undefined) {
    if (zipCode === null) {
      data.zipCode = null;
    } else if (typeof zipCode !== "string") {
      errors.push("O CEP deve ser uma string ou nulo.");
    } else {
      const trimmed = zipCode.trim();
      if (trimmed.length === 0) {
        data.zipCode = null;
      } else if (!ZIP_CODE_REGEX.test(trimmed)) {
        errors.push("O formato do CEP é inválido.");
      } else {
        data.zipCode = trimmed.replace(/\D/g, "");
      }
    }
  }

  const parsedNotes = normalizeOptionalText(notes, "notes", errors);
  if (parsedNotes !== undefined) data.notes = parsedNotes;

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  if (Object.keys(data).length === 0) {
    return { valid: false, errors: ["Informe ao menos um campo para atualização."] };
  }

  return { valid: true, data };
}

export function validateListSuppliersQuery(
  query: unknown
): ValidationResult<ListSuppliersQuery> {
  const data: ListSuppliersQuery = {
    sortBy: "name",
    sortOrder: "asc",
    page: DEFAULT_PAGE,
    limit: DEFAULT_LIMIT,
  };

  if (!query || typeof query !== "object") {
    return { valid: true, data };
  }

  const {
    search,
    name,
    tradeName,
    document,
    cpf,
    cnpj,
    phone,
    active,
    sortBy,
    sortOrder,
    page,
    limit,
  } = query as Record<string, unknown>;
  const errors: string[] = [];

  if (search !== undefined) {
    if (typeof search !== "string") {
      errors.push("O filtro search deve ser uma string.");
    } else {
      const trimmed = search.trim();
      if (trimmed.length > 0) {
        data.search = trimmed;
      }
    }
  }

  if (name !== undefined) {
    if (typeof name !== "string") {
      errors.push("O filtro name deve ser uma string.");
    } else {
      const trimmed = name.trim();
      if (trimmed.length > 0) {
        data.name = trimmed;
      }
    }
  }

  if (tradeName !== undefined) {
    if (typeof tradeName !== "string") {
      errors.push("O filtro tradeName deve ser uma string.");
    } else {
      const trimmed = tradeName.trim();
      if (trimmed.length > 0) {
        data.tradeName = trimmed;
      }
    }
  }

  const rawDoc = document !== undefined ? document : cnpj !== undefined ? cnpj : cpf;
  if (rawDoc !== undefined) {
    if (typeof rawDoc !== "string") {
      errors.push("O filtro document deve ser uma string.");
    } else {
      const digits = normalizeCpfOrCnpj(rawDoc);
      if (digits.length > 0) {
        data.document = digits;
      }
    }
  }

  if (phone !== undefined) {
    if (typeof phone !== "string") {
      errors.push("O filtro phone deve ser uma string.");
    } else {
      const trimmed = phone.trim();
      if (trimmed.length > 0) {
        data.phone = trimmed;
      }
    }
  }

  if (active !== undefined) {
    if (active === "true" || active === true) {
      data.active = true;
    } else if (active === "false" || active === false) {
      data.active = false;
    } else {
      errors.push("O filtro active deve ser 'true' ou 'false'.");
    }
  }

  if (sortBy !== undefined) {
    if (
      typeof sortBy !== "string" ||
      !VALID_SUPPLIER_SORT_FIELDS.has(sortBy.trim() as SupplierSortField)
    ) {
      errors.push("O parâmetro sortBy deve ser 'name' ou 'createdAt'.");
    } else {
      data.sortBy = sortBy.trim() as SupplierSortField;
      if (sortOrder === undefined && data.sortBy === "createdAt") {
        data.sortOrder = "desc";
      }
    }
  }

  if (sortOrder !== undefined) {
    if (typeof sortOrder !== "string") {
      errors.push("O parâmetro sortOrder deve ser 'asc' ou 'desc'.");
    } else {
      const normalized = sortOrder.trim().toLowerCase() as SortOrder;
      if (!VALID_SORT_ORDERS.has(normalized)) {
        errors.push("O parâmetro sortOrder deve ser 'asc' ou 'desc'.");
      } else {
        data.sortOrder = normalized;
      }
    }
  }

  if (page !== undefined) {
    const parsedPage = parsePositiveInteger(page);
    if (parsedPage === null) {
      errors.push("O parâmetro page deve ser um número inteiro maior ou igual a 1.");
    } else {
      data.page = parsedPage;
    }
  }

  if (limit !== undefined) {
    const parsedLimit = parsePositiveInteger(limit);
    if (parsedLimit === null || parsedLimit > MAX_LIMIT) {
      errors.push(
        `O parâmetro limit deve ser um número inteiro entre 1 e ${MAX_LIMIT}.`
      );
    } else {
      data.limit = parsedLimit;
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, data };
}

const VALID_PURCHASE_STATUSES = new Set<PurchaseStatusValue>([
  "DRAFT",
  "PENDING",
  "RECEIVED",
  "CANCELLED",
]);

function validatePurchaseItemsArray(
  rawItems: unknown,
  errors: string[]
): PurchaseItemInput[] | undefined {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    errors.push("A compra deve possuir ao menos um item.");
    return undefined;
  }

  const parsedItems: PurchaseItemInput[] = [];

  rawItems.forEach((rawItem, index) => {
    const label = `Item ${index + 1}`;
    if (!rawItem || typeof rawItem !== "object") {
      errors.push(`${label}: formato inválido.`);
      return;
    }

    const { productId, quantity, unitCost, discount } = rawItem as Record<
      string,
      unknown
    >;

    if (typeof productId !== "string" || productId.trim().length === 0) {
      errors.push(`${label}: productId é obrigatório.`);
      return;
    }

    const parsedQty = parseNumericValue(quantity);
    if (parsedQty === null || parsedQty <= 0) {
      errors.push(`${label}: a quantidade deve ser maior que zero.`);
      return;
    }
    if (parsedQty > MAX_STOCK || hasMoreDecimalPlaces(parsedQty, 3)) {
      errors.push(
        `${label}: a quantidade deve ter até 3 casas decimais e valor válido.`
      );
      return;
    }

    const parsedUnitCost = parseNumericValue(unitCost);
    if (parsedUnitCost === null || parsedUnitCost < 0) {
      errors.push(`${label}: o custo unitário deve ser maior ou igual a zero.`);
      return;
    }
    if (parsedUnitCost > MAX_PRICE || hasMoreDecimalPlaces(parsedUnitCost, 2)) {
      errors.push(
        `${label}: o custo unitário deve ter até 2 casas decimais e valor válido.`
      );
      return;
    }

    let parsedDiscount = 0;
    if (discount !== undefined && discount !== null) {
      const d = parseNumericValue(discount);
      if (d === null || d < 0) {
        errors.push(`${label}: o desconto deve ser maior ou igual a zero.`);
        return;
      }
      if (d > MAX_PRICE || hasMoreDecimalPlaces(d, 2)) {
        errors.push(
          `${label}: o desconto deve ter até 2 casas decimais e valor válido.`
        );
        return;
      }
      parsedDiscount = d;
    }

    parsedItems.push({
      productId: productId.trim(),
      quantity: parsedQty,
      unitCost: parsedUnitCost,
      discount: parsedDiscount,
    });
  });

  return parsedItems;
}

export function validateCreatePurchaseInput(
  body: unknown
): ValidationResult<CreatePurchaseInput> {
  if (!body || typeof body !== "object") {
    return { valid: false, errors: ["Corpo da requisição inválido."] };
  }

  const {
    supplierId,
    invoiceNumber,
    invoiceSeries,
    purchaseDate,
    expectedDeliveryDate,
    discount,
    additionalExpenses,
    status,
    notes,
    items,
  } = body as Record<string, unknown>;

  const errors: string[] = [];
  const data: CreatePurchaseInput = {
    supplierId: "",
    discount: 0,
    additionalExpenses: 0,
    status: "DRAFT",
    items: [],
  };

  if (typeof supplierId !== "string" || supplierId.trim().length === 0) {
    errors.push("O supplierId é obrigatório.");
  } else {
    data.supplierId = supplierId.trim();
  }

  const parsedInvoiceNumber = normalizeOptionalText(
    invoiceNumber,
    "invoiceNumber",
    errors
  );
  if (parsedInvoiceNumber !== undefined) data.invoiceNumber = parsedInvoiceNumber;

  const parsedInvoiceSeries = normalizeOptionalText(
    invoiceSeries,
    "invoiceSeries",
    errors
  );
  if (parsedInvoiceSeries !== undefined) data.invoiceSeries = parsedInvoiceSeries;

  if (purchaseDate !== undefined && purchaseDate !== null) {
    const parsedDate = parseDateFilter(purchaseDate, false);
    if (!parsedDate) {
      errors.push("A data da compra (purchaseDate) é inválida.");
    } else {
      data.purchaseDate = parsedDate;
    }
  }

  if (expectedDeliveryDate !== undefined) {
    if (expectedDeliveryDate === null) {
      data.expectedDeliveryDate = null;
    } else {
      const parsedExpected = parseDateFilter(expectedDeliveryDate, false);
      if (!parsedExpected) {
        errors.push("A data prevista de entrega (expectedDeliveryDate) é inválida.");
      } else {
        data.expectedDeliveryDate = parsedExpected;
      }
    }
  }

  if (discount !== undefined && discount !== null) {
    const parsed = parseNumericValue(discount);
    if (parsed === null || parsed < 0) {
      errors.push("O desconto geral deve ser maior ou igual a zero.");
    } else if (parsed > MAX_PRICE || hasMoreDecimalPlaces(parsed, 2)) {
      errors.push("O desconto geral deve ter até 2 casas decimais e valor válido.");
    } else {
      data.discount = parsed;
    }
  }

  if (additionalExpenses !== undefined && additionalExpenses !== null) {
    const parsed = parseNumericValue(additionalExpenses);
    if (parsed === null || parsed < 0) {
      errors.push("As despesas adicionais devem ser maiores ou iguais a zero.");
    } else if (parsed > MAX_PRICE || hasMoreDecimalPlaces(parsed, 2)) {
      errors.push(
        "As despesas adicionais devem ter até 2 casas decimais e valor válido."
      );
    } else {
      data.additionalExpenses = parsed;
    }
  }

  if (status !== undefined) {
    if (typeof status !== "string") {
      errors.push("O status inicial deve ser 'DRAFT' ou 'PENDING'.");
    } else {
      const normalized = status.trim().toUpperCase();
      if (normalized === "DRAFT" || normalized === "PENDING") {
        data.status = normalized;
      } else {
        errors.push("Na criação, o status só pode ser 'DRAFT' ou 'PENDING'.");
      }
    }
  }

  const parsedNotes = normalizeOptionalText(notes, "notes", errors);
  if (parsedNotes !== undefined) data.notes = parsedNotes;

  const parsedItems = validatePurchaseItemsArray(items, errors);
  if (parsedItems) {
    data.items = parsedItems;
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, data };
}

export function validateUpdatePurchaseInput(
  body: unknown
): ValidationResult<UpdatePurchaseInput> {
  if (!body || typeof body !== "object") {
    return { valid: false, errors: ["Corpo da requisição inválido."] };
  }

  const {
    supplierId,
    invoiceNumber,
    invoiceSeries,
    purchaseDate,
    expectedDeliveryDate,
    discount,
    additionalExpenses,
    notes,
    items,
  } = body as Record<string, unknown>;

  const errors: string[] = [];
  const data: UpdatePurchaseInput = {};

  if (supplierId !== undefined) {
    if (typeof supplierId !== "string" || supplierId.trim().length === 0) {
      errors.push("O supplierId não pode ser vazio.");
    } else {
      data.supplierId = supplierId.trim();
    }
  }

  const parsedInvoiceNumber = normalizeOptionalText(
    invoiceNumber,
    "invoiceNumber",
    errors
  );
  if (parsedInvoiceNumber !== undefined) data.invoiceNumber = parsedInvoiceNumber;

  const parsedInvoiceSeries = normalizeOptionalText(
    invoiceSeries,
    "invoiceSeries",
    errors
  );
  if (parsedInvoiceSeries !== undefined) data.invoiceSeries = parsedInvoiceSeries;

  if (purchaseDate !== undefined) {
    const parsedDate = parseDateFilter(purchaseDate, false);
    if (!parsedDate) {
      errors.push("A data da compra (purchaseDate) é inválida.");
    } else {
      data.purchaseDate = parsedDate;
    }
  }

  if (expectedDeliveryDate !== undefined) {
    if (expectedDeliveryDate === null) {
      data.expectedDeliveryDate = null;
    } else {
      const parsedExpected = parseDateFilter(expectedDeliveryDate, false);
      if (!parsedExpected) {
        errors.push("A data prevista de entrega (expectedDeliveryDate) é inválida.");
      } else {
        data.expectedDeliveryDate = parsedExpected;
      }
    }
  }

  if (discount !== undefined) {
    const parsed = parseNumericValue(discount);
    if (parsed === null || parsed < 0) {
      errors.push("O desconto geral deve ser maior ou igual a zero.");
    } else if (parsed > MAX_PRICE || hasMoreDecimalPlaces(parsed, 2)) {
      errors.push("O desconto geral deve ter até 2 casas decimais e valor válido.");
    } else {
      data.discount = parsed;
    }
  }

  if (additionalExpenses !== undefined) {
    const parsed = parseNumericValue(additionalExpenses);
    if (parsed === null || parsed < 0) {
      errors.push("As despesas adicionais devem ser maiores ou iguais a zero.");
    } else if (parsed > MAX_PRICE || hasMoreDecimalPlaces(parsed, 2)) {
      errors.push(
        "As despesas adicionais devem ter até 2 casas decimais e valor válido."
      );
    } else {
      data.additionalExpenses = parsed;
    }
  }

  const parsedNotes = normalizeOptionalText(notes, "notes", errors);
  if (parsedNotes !== undefined) data.notes = parsedNotes;

  if (items !== undefined) {
    const parsedItems = validatePurchaseItemsArray(items, errors);
    if (parsedItems) {
      data.items = parsedItems;
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  if (Object.keys(data).length === 0) {
    return { valid: false, errors: ["Informe ao menos um campo para atualização."] };
  }

  return { valid: true, data };
}

export function validateCancelPurchaseInput(
  body: unknown
): ValidationResult<CancelPurchaseInput> {
  if (body === undefined || body === null) {
    return { valid: true, data: {} };
  }

  if (typeof body !== "object") {
    return { valid: false, errors: ["Corpo da requisição inválido."] };
  }

  const { reason } = body as Record<string, unknown>;
  const errors: string[] = [];
  const data: CancelPurchaseInput = {};

  const parsedReason = normalizeOptionalText(reason, "reason", errors);
  if (parsedReason !== undefined) {
    data.reason = parsedReason;
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, data };
}

export function validateListPurchasesQuery(
  query: unknown
): ValidationResult<ListPurchasesQuery> {
  const data: ListPurchasesQuery = {
    page: DEFAULT_PAGE,
    limit: DEFAULT_LIMIT,
  };

  if (!query || typeof query !== "object") {
    return { valid: true, data };
  }

  const { supplierId, status, startDate, endDate, page, limit } = query as Record<
    string,
    unknown
  >;
  const errors: string[] = [];

  if (supplierId !== undefined) {
    if (typeof supplierId !== "string") {
      errors.push("O filtro supplierId deve ser uma string.");
    } else {
      const trimmed = supplierId.trim();
      if (trimmed.length > 0) {
        data.supplierId = trimmed;
      }
    }
  }

  if (status !== undefined) {
    if (typeof status !== "string") {
      errors.push(
        "O filtro status deve ser DRAFT, PENDING, RECEIVED ou CANCELLED."
      );
    } else {
      const normalized = status.trim().toUpperCase() as PurchaseStatusValue;
      if (VALID_PURCHASE_STATUSES.has(normalized)) {
        data.status = normalized;
      } else {
        errors.push(
          "O filtro status deve ser DRAFT, PENDING, RECEIVED ou CANCELLED."
        );
      }
    }
  }

  if (startDate !== undefined) {
    const parsedStart = parseDateFilter(startDate, false);
    if (!parsedStart) {
      errors.push("O filtro startDate deve ser uma data válida (YYYY-MM-DD ou ISO).");
    } else {
      data.startDate = parsedStart;
    }
  }

  if (endDate !== undefined) {
    const parsedEnd = parseDateFilter(endDate, true);
    if (!parsedEnd) {
      errors.push("O filtro endDate deve ser uma data válida (YYYY-MM-DD ou ISO).");
    } else {
      data.endDate = parsedEnd;
    }
  }

  if (data.startDate && data.endDate && data.startDate > data.endDate) {
    errors.push("O parâmetro startDate não pode ser posterior a endDate.");
  }

  if (page !== undefined) {
    const parsedPage = parsePositiveInteger(page);
    if (parsedPage === null) {
      errors.push("O parâmetro page deve ser um número inteiro maior ou igual a 1.");
    } else {
      data.page = parsedPage;
    }
  }

  if (limit !== undefined) {
    const parsedLimit = parsePositiveInteger(limit);
    if (parsedLimit === null || parsedLimit > MAX_LIMIT) {
      errors.push(
        `O parâmetro limit deve ser um número inteiro entre 1 e ${MAX_LIMIT}.`
      );
    } else {
      data.limit = parsedLimit;
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, data };
}

export interface SaleItemInput {
  productId: string;
  quantity: number;
  discount: number;
}

export interface CreateSaleInput {
  customerId?: string | null;
  discount: number;
  notes?: string | null;
  items: SaleItemInput[];
}

export interface UpdateSaleInput {
  customerId?: string | null;
  discount?: number;
  notes?: string | null;
  items?: SaleItemInput[];
}

export interface CancelSaleInput {
  cashRefundConfirmed?: boolean;
  reason?: string | null;
}

export type SaleStatusValue = "DRAFT" | "COMPLETED" | "CANCELLED";

export type PaymentMethodValue =
  | "CASH"
  | "PIX"
  | "CREDIT_CARD"
  | "DEBIT_CARD"
  | "TRANSFER"
  | "OTHER";

export interface CreateSalePaymentInput {
  requestId?: string;
  method: PaymentMethodValue;
  amount: number;
}

export interface ListSalesQuery {
  customerId?: string;
  status?: SaleStatusValue;
  startDate?: Date;
  endDate?: Date;
  page: number;
  limit: number;
}

const VALID_SALE_STATUSES = new Set<SaleStatusValue>([
  "DRAFT",
  "COMPLETED",
  "CANCELLED",
]);

const PAYMENT_METHOD_ALIASES: Record<string, PaymentMethodValue> = {
  CASH: "CASH",
  PIX: "PIX",
  CREDIT_CARD: "CREDIT_CARD",
  DEBIT_CARD: "DEBIT_CARD",
  TRANSFER: "TRANSFER",
  OTHER: "OTHER",
  DINHEIRO: "CASH",
  CARTAO_CREDITO: "CREDIT_CARD",
  CARTAOCREDITO: "CREDIT_CARD",
  CARTAO_DEBITO: "DEBIT_CARD",
  CARTAODEBITO: "DEBIT_CARD",
  TRANSFERENCIA: "TRANSFER",
  OUTRO: "OTHER",
};

function normalizePaymentMethodKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_");
}

function parsePaymentMethod(value: unknown): PaymentMethodValue | null {
  if (typeof value !== "string") {
    return null;
  }

  const normalized = normalizePaymentMethodKey(value);
  return PAYMENT_METHOD_ALIASES[normalized] ?? null;
}

function validateSaleItemsArray(
  rawItems: unknown,
  errors: string[]
): SaleItemInput[] | undefined {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    errors.push("A venda deve possuir ao menos um item.");
    return undefined;
  }

  const parsedItems: SaleItemInput[] = [];

  rawItems.forEach((rawItem, index) => {
    const label = `Item ${index + 1}`;
    if (!rawItem || typeof rawItem !== "object") {
      errors.push(`${label}: formato inválido.`);
      return;
    }

    const { productId, quantity, discount } = rawItem as Record<string, unknown>;

    if (typeof productId !== "string" || productId.trim().length === 0) {
      errors.push(`${label}: productId é obrigatório.`);
      return;
    }

    const parsedQty = parseNumericValue(quantity);
    if (parsedQty === null || parsedQty <= 0) {
      errors.push(`${label}: a quantidade deve ser maior que zero.`);
      return;
    }
    if (parsedQty > MAX_STOCK || hasMoreDecimalPlaces(parsedQty, 3)) {
      errors.push(
        `${label}: a quantidade deve ter até 3 casas decimais e valor válido.`
      );
      return;
    }

    let parsedDiscount = 0;
    if (discount !== undefined && discount !== null) {
      const d = parseNumericValue(discount);
      if (d === null || d < 0) {
        errors.push(`${label}: o desconto deve ser maior ou igual a zero.`);
        return;
      }
      if (d > MAX_PRICE || hasMoreDecimalPlaces(d, 2)) {
        errors.push(
          `${label}: o desconto deve ter até 2 casas decimais e valor válido.`
        );
        return;
      }
      parsedDiscount = d;
    }

    parsedItems.push({
      productId: productId.trim(),
      quantity: parsedQty,
      discount: parsedDiscount,
    });
  });

  return parsedItems;
}

export function validateCreateSaleInput(
  body: unknown
): ValidationResult<CreateSaleInput> {
  if (!body || typeof body !== "object") {
    return { valid: false, errors: ["Corpo da requisição inválido."] };
  }

  const { customerId, discount, notes, items } = body as Record<string, unknown>;
  const errors: string[] = [];
  const data: CreateSaleInput = {
    discount: 0,
    items: [],
  };

  if (customerId !== undefined && customerId !== null) {
    if (typeof customerId !== "string") {
      errors.push("O customerId deve ser uma string.");
    } else {
      const trimmed = customerId.trim();
      data.customerId = trimmed.length === 0 ? null : trimmed;
    }
  }

  if (discount !== undefined && discount !== null) {
    const parsed = parseNumericValue(discount);
    if (parsed === null || parsed < 0) {
      errors.push("O desconto geral deve ser maior ou igual a zero.");
    } else if (parsed > MAX_PRICE || hasMoreDecimalPlaces(parsed, 2)) {
      errors.push("O desconto geral deve ter até 2 casas decimais e valor válido.");
    } else {
      data.discount = parsed;
    }
  }

  const parsedNotes = normalizeOptionalText(notes, "notes", errors);
  if (parsedNotes !== undefined) data.notes = parsedNotes;

  const parsedItems = validateSaleItemsArray(items, errors);
  if (parsedItems) {
    data.items = parsedItems;
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, data };
}

export function validateUpdateSaleInput(
  body: unknown
): ValidationResult<UpdateSaleInput> {
  if (!body || typeof body !== "object") {
    return { valid: false, errors: ["Corpo da requisição inválido."] };
  }

  const { customerId, discount, notes, items } = body as Record<string, unknown>;
  const errors: string[] = [];
  const data: UpdateSaleInput = {};

  if (customerId !== undefined) {
    if (customerId === null) {
      data.customerId = null;
    } else if (typeof customerId !== "string") {
      errors.push("O customerId deve ser uma string ou nulo.");
    } else {
      const trimmed = customerId.trim();
      data.customerId = trimmed.length === 0 ? null : trimmed;
    }
  }

  if (discount !== undefined) {
    const parsed = parseNumericValue(discount);
    if (parsed === null || parsed < 0) {
      errors.push("O desconto geral deve ser maior ou igual a zero.");
    } else if (parsed > MAX_PRICE || hasMoreDecimalPlaces(parsed, 2)) {
      errors.push("O desconto geral deve ter até 2 casas decimais e valor válido.");
    } else {
      data.discount = parsed;
    }
  }

  const parsedNotes = normalizeOptionalText(notes, "notes", errors);
  if (parsedNotes !== undefined) data.notes = parsedNotes;

  if (items !== undefined) {
    const parsedItems = validateSaleItemsArray(items, errors);
    if (parsedItems) {
      data.items = parsedItems;
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  if (Object.keys(data).length === 0) {
    return { valid: false, errors: ["Informe ao menos um campo para atualização."] };
  }

  return { valid: true, data };
}

export function validateCancelSaleInput(
  body: unknown
): ValidationResult<CancelSaleInput> {
  if (body === undefined || body === null) {
    return { valid: true, data: {} };
  }

  if (typeof body !== "object") {
    return { valid: false, errors: ["Corpo da requisição inválido."] };
  }

  const { reason } = body as Record<string, unknown>;
  const errors: string[] = [];
  const data: CancelSaleInput = {};
  if (Array.isArray(body) || Object.keys(body).some(k => k !== "reason" && k !== "cashRefundConfirmed"))
    return { valid: false, errors: ["Informe apenas reason e cashRefundConfirmed."] };
  const confirmed = (body as Record<string, unknown>).cashRefundConfirmed;
  if (typeof confirmed === "boolean") data.cashRefundConfirmed = confirmed;
  else if (confirmed !== undefined) errors.push("cashRefundConfirmed deve ser booleano.");

  const parsedReason = normalizeOptionalText(reason, "reason", errors);
  if (parsedReason !== undefined) {
    data.reason = parsedReason;
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, data };
}

export function validateCreateSalePaymentInput(
  body: unknown
): ValidationResult<CreateSalePaymentInput> {
  if (!body || typeof body !== "object") {
    return { valid: false, errors: ["Corpo da requisição inválido."] };
  }

  const { method, amount } = body as Record<string, unknown>;
  const errors: string[] = [];
  const data: CreateSalePaymentInput = {
    method: "CASH",
    amount: 0,
  };

  const parsedMethod = parsePaymentMethod(method);
  if (!parsedMethod) {
    errors.push(
      "O método de pagamento deve ser CASH, PIX, CREDIT_CARD, DEBIT_CARD, TRANSFER ou OTHER (também aceitos: DINHEIRO, CARTAO_CREDITO, CARTAO_DEBITO, TRANSFERENCIA, OUTRO)."
    );
  } else {
    data.method = parsedMethod;
  }

  const parsedAmount = parseMoney(amount);
  if (parsedAmount === null || parsedAmount <= 0) {
    errors.push("O valor do pagamento deve ser maior que zero.");
  } else if (parsedAmount > MAX_PRICE || hasMoreDecimalPlaces(parsedAmount, 2)) {
    errors.push("O valor do pagamento deve ter até 2 casas decimais e valor válido.");
  } else {
    data.amount = parsedAmount;
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, data };
}

export function validateListSalesQuery(
  query: unknown
): ValidationResult<ListSalesQuery> {
  const data: ListSalesQuery = {
    page: DEFAULT_PAGE,
    limit: DEFAULT_LIMIT,
  };

  if (!query || typeof query !== "object") {
    return { valid: true, data };
  }

  const { customerId, status, startDate, endDate, page, limit } = query as Record<
    string,
    unknown
  >;
  const errors: string[] = [];

  if (customerId !== undefined) {
    if (typeof customerId !== "string") {
      errors.push("O filtro customerId deve ser uma string.");
    } else {
      const trimmed = customerId.trim();
      if (trimmed.length > 0) {
        data.customerId = trimmed;
      }
    }
  }

  if (status !== undefined) {
    if (typeof status !== "string") {
      errors.push("O filtro status deve ser DRAFT, COMPLETED ou CANCELLED.");
    } else {
      const normalized = status.trim().toUpperCase() as SaleStatusValue;
      if (VALID_SALE_STATUSES.has(normalized)) {
        data.status = normalized;
      } else {
        errors.push("O filtro status deve ser DRAFT, COMPLETED ou CANCELLED.");
      }
    }
  }

  if (startDate !== undefined) {
    const parsedStart = parseDateFilter(startDate, false);
    if (!parsedStart) {
      errors.push("O filtro startDate deve ser uma data válida (YYYY-MM-DD ou ISO).");
    } else {
      data.startDate = parsedStart;
    }
  }

  if (endDate !== undefined) {
    const parsedEnd = parseDateFilter(endDate, true);
    if (!parsedEnd) {
      errors.push("O filtro endDate deve ser uma data válida (YYYY-MM-DD ou ISO).");
    } else {
      data.endDate = parsedEnd;
    }
  }

  if (data.startDate && data.endDate && data.startDate > data.endDate) {
    errors.push("O parâmetro startDate não pode ser posterior a endDate.");
  }

  if (page !== undefined) {
    const parsedPage = parsePositiveInteger(page);
    if (parsedPage === null || parsedPage > Math.floor(2147483647 / MAX_LIMIT)) {
      errors.push("O parâmetro page deve ser um número inteiro maior ou igual a 1.");
    } else {
      data.page = parsedPage;
    }
  }

  if (limit !== undefined) {
    const parsedLimit = parsePositiveInteger(limit);
    if (parsedLimit === null || parsedLimit > MAX_LIMIT) {
      errors.push(
        `O parâmetro limit deve ser um número inteiro entre 1 e ${MAX_LIMIT}.`
      );
    } else {
      data.limit = parsedLimit;
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, data };
}

export interface CreateCashRegisterInput {
  name: string;
}

export interface OpenCashSessionInput {
  cashRegisterId: string;
  openingBalance: number;
  notes?: string | null;
}

export interface CreateCashMovementInput {
  requestId?: string;
  amount: number;
  description: string;
  notes?: string | null;
  cashRegisterId?: string;
}

export interface CloseCashSessionInput {
  closingBalance: number;
  notes?: string | null;
  cashRegisterId?: string;
}

export type CashSessionStatusValue = "OPEN" | "CLOSED";

export interface ListCashSessionsQuery {
  userId?: string;
  status?: CashSessionStatusValue;
  startDate?: Date;
  endDate?: Date;
  page: number;
  limit: number;
}

export type CashMovementTypeValue =
  | "SUPPLY"
  | "WITHDRAWAL"
  | "SALE_PAYMENT"
  | "SALE_REFUND"
  | "FINANCIAL_RECEIPT"
  | "FINANCIAL_PAYMENT"
  | "FINANCIAL_RECEIPT_REVERSAL"
  | "FINANCIAL_PAYMENT_REVERSAL";

export interface ListCashMovementsQuery {
  cashSessionId?: string;
  type?: CashMovementTypeValue;
  page: number;
  limit: number;
}

const VALID_CASH_SESSION_STATUSES = new Set<CashSessionStatusValue>([
  "OPEN",
  "CLOSED",
]);

const VALID_CASH_MOVEMENT_TYPES = new Set<CashMovementTypeValue>([
  "SUPPLY",
  "WITHDRAWAL",
  "SALE_PAYMENT",
  "SALE_REFUND",
  "FINANCIAL_RECEIPT",
  "FINANCIAL_PAYMENT",
  "FINANCIAL_RECEIPT_REVERSAL",
  "FINANCIAL_PAYMENT_REVERSAL",
]);

export function validateCreateCashRegisterInput(
  body: unknown
): ValidationResult<CreateCashRegisterInput> {
  if (!body || typeof body !== "object") {
    return { valid: false, errors: ["Corpo da requisição inválido."] };
  }

  const { name } = body as Record<string, unknown>;
  const errors: string[] = [];

  if (typeof name !== "string" || name.trim().length === 0) {
    errors.push("O nome do caixa é obrigatório.");
    return { valid: false, errors };
  }

  return { valid: true, data: { name: name.trim() } };
}

export function validateOpenCashSessionInput(
  body: unknown
): ValidationResult<OpenCashSessionInput> {
  if (!body || typeof body !== "object") {
    return { valid: false, errors: ["Corpo da requisição inválido."] };
  }

  const { cashRegisterId, openingBalance, openingAmount, notes } = body as Record<
    string,
    unknown
  >;
  const errors: string[] = [];
  const data: OpenCashSessionInput = {
    cashRegisterId: "",
    openingBalance: 0,
  };

  if (typeof cashRegisterId !== "string" || cashRegisterId.trim().length === 0) {
    errors.push("O cashRegisterId é obrigatório.");
  } else {
    data.cashRegisterId = cashRegisterId.trim();
  }

  const rawOpening = openingBalance !== undefined ? openingBalance : openingAmount;
  const parsedOpening = parseMoney(rawOpening);
  if (parsedOpening === null || parsedOpening < 0) {
    errors.push("O saldo inicial não pode ser negativo.");
  } else if (parsedOpening > MAX_PRICE || hasMoreDecimalPlaces(parsedOpening, 2)) {
    errors.push("O saldo inicial deve ter até 2 casas decimais e valor válido.");
  } else {
    data.openingBalance = parsedOpening;
  }

  const parsedNotes = normalizeOptionalText(notes, "notes", errors);
  if (parsedNotes !== undefined) data.notes = parsedNotes;

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, data };
}

export function validateCreateCashMovementInput(
  body: unknown,
  kindLabel: string
): ValidationResult<CreateCashMovementInput> {
  if (!body || typeof body !== "object") {
    return { valid: false, errors: ["Corpo da requisição inválido."] };
  }

  const { amount, description, notes, cashRegisterId } = body as Record<
    string,
    unknown
  >;
  const errors: string[] = [];
  const data: CreateCashMovementInput = {
    amount: 0,
    description: "",
  };

  const parsedAmount = parseMoney(amount);
  if (parsedAmount === null || parsedAmount <= 0) {
    errors.push(`O valor da ${kindLabel} deve ser maior que zero.`);
  } else if (parsedAmount > MAX_PRICE || hasMoreDecimalPlaces(parsedAmount, 2)) {
    errors.push(
      `O valor da ${kindLabel} deve ter até 2 casas decimais e valor válido.`
    );
  } else {
    data.amount = parsedAmount;
  }

  if (typeof description !== "string" || description.trim().length === 0) {
    errors.push("A descrição é obrigatória.");
  } else {
    data.description = description.trim();
  }

  const parsedNotes = normalizeOptionalText(notes, "notes", errors);
  if (parsedNotes !== undefined) data.notes = parsedNotes;

  if (cashRegisterId !== undefined && cashRegisterId !== null) {
    if (typeof cashRegisterId !== "string" || !cashRegisterId.trim()) {
      errors.push("O cashRegisterId deve ser uma string.");
    } else {
      const trimmed = cashRegisterId.trim();
      if (trimmed.length > 0) {
        data.cashRegisterId = trimmed;
      }
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, data };
}

export function validateCloseCashSessionInput(
  body: unknown
): ValidationResult<CloseCashSessionInput> {
  if (!body || typeof body !== "object") {
    return { valid: false, errors: ["Corpo da requisição inválido."] };
  }

  const { closingBalance, closingAmount, notes, cashRegisterId } = body as Record<
    string,
    unknown
  >;
  const errors: string[] = [];
  const data: CloseCashSessionInput = {
    closingBalance: 0,
  };

  const rawClosing = closingBalance !== undefined ? closingBalance : closingAmount;
  const parsedClosing = parseMoney(rawClosing);
  if (parsedClosing === null || parsedClosing < 0) {
    errors.push("O saldo de fechamento não pode ser negativo.");
  } else if (parsedClosing > MAX_PRICE || hasMoreDecimalPlaces(parsedClosing, 2)) {
    errors.push(
      "O saldo de fechamento deve ter até 2 casas decimais e valor válido."
    );
  } else {
    data.closingBalance = parsedClosing;
  }

  const parsedNotes = normalizeOptionalText(notes, "notes", errors);
  if (parsedNotes !== undefined) data.notes = parsedNotes;

  if (cashRegisterId !== undefined && cashRegisterId !== null) {
    if (typeof cashRegisterId !== "string" || !cashRegisterId.trim()) {
      errors.push("O cashRegisterId deve ser uma string.");
    } else {
      const trimmed = cashRegisterId.trim();
      if (trimmed.length > 0) {
        data.cashRegisterId = trimmed;
      }
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, data };
}

export function validateListCashSessionsQuery(
  query: unknown
): ValidationResult<ListCashSessionsQuery> {
  const data: ListCashSessionsQuery = {
    page: DEFAULT_PAGE,
    limit: DEFAULT_LIMIT,
  };

  if (!query || typeof query !== "object") {
    return { valid: true, data };
  }

  const { userId, status, startDate, endDate, page, limit } = query as Record<
    string,
    unknown
  >;
  const errors: string[] = [];

  if (userId !== undefined) {
    if (typeof userId !== "string") {
      errors.push("O filtro userId deve ser uma string.");
    } else {
      const trimmed = userId.trim();
      if (trimmed.length > 0) {
        data.userId = trimmed;
      }
    }
  }

  if (status !== undefined) {
    if (typeof status !== "string") {
      errors.push("O filtro status deve ser OPEN ou CLOSED.");
    } else {
      const normalized = status.trim().toUpperCase() as CashSessionStatusValue;
      if (VALID_CASH_SESSION_STATUSES.has(normalized)) {
        data.status = normalized;
      } else {
        errors.push("O filtro status deve ser OPEN ou CLOSED.");
      }
    }
  }

  if (startDate !== undefined) {
    const parsedStart = parseDateFilter(startDate, false);
    if (!parsedStart) {
      errors.push("O filtro startDate deve ser uma data válida (YYYY-MM-DD ou ISO).");
    } else {
      data.startDate = parsedStart;
    }
  }

  if (endDate !== undefined) {
    const parsedEnd = parseDateFilter(endDate, true);
    if (!parsedEnd) {
      errors.push("O filtro endDate deve ser uma data válida (YYYY-MM-DD ou ISO).");
    } else {
      data.endDate = parsedEnd;
    }
  }

  if (data.startDate && data.endDate && data.startDate > data.endDate) {
    errors.push("O parâmetro startDate não pode ser posterior a endDate.");
  }

  if (page !== undefined) {
    const parsedPage = parsePositiveInteger(page);
    if (parsedPage === null || parsedPage > Math.floor(2147483647 / MAX_LIMIT)) {
      errors.push("O parâmetro page deve ser um número inteiro maior ou igual a 1.");
    } else {
      data.page = parsedPage;
    }
  }

  if (limit !== undefined) {
    const parsedLimit = parsePositiveInteger(limit);
    if (parsedLimit === null || parsedLimit > MAX_LIMIT) {
      errors.push(
        `O parâmetro limit deve ser um número inteiro entre 1 e ${MAX_LIMIT}.`
      );
    } else {
      data.limit = parsedLimit;
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, data };
}

export function validateListCashMovementsQuery(
  query: unknown
): ValidationResult<ListCashMovementsQuery> {
  const data: ListCashMovementsQuery = {
    page: DEFAULT_PAGE,
    limit: DEFAULT_LIMIT,
  };

  if (!query || typeof query !== "object") {
    return { valid: true, data };
  }

  const { cashSessionId, type, page, limit } = query as Record<string, unknown>;
  const errors: string[] = [];

  if (cashSessionId !== undefined) {
    if (typeof cashSessionId !== "string") {
      errors.push("O filtro cashSessionId deve ser uma string.");
    } else {
      const trimmed = cashSessionId.trim();
      if (trimmed.length > 0) {
        data.cashSessionId = trimmed;
      }
    }
  }

  if (type !== undefined) {
    if (typeof type !== "string") {
      errors.push(
        "Tipo de movimentação de caixa inválido."
      );
    } else {
      const normalized = type.trim().toUpperCase() as CashMovementTypeValue;
      if (VALID_CASH_MOVEMENT_TYPES.has(normalized)) {
        data.type = normalized;
      } else {
        errors.push(
          "Tipo de movimentação de caixa inválido."
        );
      }
    }
  }

  if (page !== undefined) {
    const parsedPage = parsePositiveInteger(page);
    if (parsedPage === null || parsedPage > Math.floor(2147483647 / MAX_LIMIT)) {
      errors.push("O parâmetro page deve ser um número inteiro maior ou igual a 1.");
    } else {
      data.page = parsedPage;
    }
  }

  if (limit !== undefined) {
    const parsedLimit = parsePositiveInteger(limit);
    if (parsedLimit === null || parsedLimit > MAX_LIMIT) {
      errors.push(
        `O parâmetro limit deve ser um número inteiro entre 1 e ${MAX_LIMIT}.`
      );
    } else {
      data.limit = parsedLimit;
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, data };
}

function parseMoney(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  return /^-?\d+(?:\.\d{1,2})?$/.test(String(value).trim()) ? parseNumericValue(value) : null;
}
