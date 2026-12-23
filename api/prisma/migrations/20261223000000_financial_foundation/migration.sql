BEGIN;

-- CreateEnum
CREATE TYPE "FinancialEntryType" AS ENUM ('PAYABLE', 'RECEIVABLE');

-- CreateEnum
CREATE TYPE "FinancialEntryOrigin" AS ENUM ('MANUAL', 'PURCHASE', 'SALE');

-- CreateEnum
CREATE TYPE "FinancialEntryStatus" AS ENUM ('OPEN', 'PARTIALLY_SETTLED', 'SETTLED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "FinancialAccountType" AS ENUM ('BANK', 'DIGITAL_WALLET', 'EXTERNAL_CASH', 'OTHER');

-- CreateEnum
CREATE TYPE "FinancialTransactionType" AS ENUM ('SETTLEMENT', 'REVERSAL');

-- CreateTable
CREATE TABLE "FinancialCategory" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "type" "FinancialEntryType" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FinancialCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinancialAccount" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "type" "FinancialAccountType" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FinancialAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinancialInstallmentGroup" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "type" "FinancialEntryType" NOT NULL,
    "origin" "FinancialEntryOrigin" NOT NULL DEFAULT 'MANUAL',
    "description" TEXT NOT NULL,
    "totalAmount" DECIMAL(12,2) NOT NULL,
    "installmentCount" INTEGER NOT NULL,
    "issueDate" DATE NOT NULL,
    "firstDueDate" DATE NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FinancialInstallmentGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinancialEntry" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "type" "FinancialEntryType" NOT NULL,
    "origin" "FinancialEntryOrigin" NOT NULL DEFAULT 'MANUAL',
    "status" "FinancialEntryStatus" NOT NULL DEFAULT 'OPEN',
    "description" TEXT NOT NULL,
    "notes" TEXT,
    "originalAmount" DECIMAL(12,2) NOT NULL,
    "settledAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "issueDate" DATE NOT NULL,
    "dueDate" DATE NOT NULL,
    "categoryId" TEXT NOT NULL,
    "customerId" TEXT,
    "supplierId" TEXT,
    "purchaseId" TEXT,
    "saleId" TEXT,
    "installmentGroupId" TEXT,
    "installmentNumber" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT NOT NULL,
    "cancelledById" TEXT,
    "cancelledAt" TIMESTAMPTZ(3),
    "cancelReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FinancialEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinancialTransaction" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "financialEntryId" TEXT NOT NULL,
    "type" "FinancialTransactionType" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "paymentMethod" "PaymentMethod" NOT NULL,
    "financialAccountId" TEXT NOT NULL,
    "transactionDate" TIMESTAMPTZ(3) NOT NULL,
    "notes" TEXT,
    "userId" TEXT NOT NULL,
    "reversalOfId" TEXT,
    "reversalOfType" "FinancialTransactionType",
    "reason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinancialTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinancialRequest" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "operation" VARCHAR(80) NOT NULL,
    "requestId" VARCHAR(128) NOT NULL,
    "requestFingerprint" VARCHAR(128) NOT NULL,
    "resourceId" TEXT NOT NULL,
    "userId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinancialRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FinancialCategory_companyId_id_type_key" ON "FinancialCategory"("companyId", "id", "type");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialAccount_companyId_id_key" ON "FinancialAccount"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialInstallmentGroup_companyId_id_type_origin_key" ON "FinancialInstallmentGroup"("companyId", "id", "type", "origin");

-- CreateIndex
CREATE INDEX "FinancialEntry_companyId_type_status_dueDate_idx" ON "FinancialEntry"("companyId", "type", "status", "dueDate");

-- CreateIndex
CREATE INDEX "FinancialEntry_companyId_status_dueDate_idx" ON "FinancialEntry"("companyId", "status", "dueDate");

-- CreateIndex
CREATE INDEX "FinancialEntry_companyId_dueDate_idx" ON "FinancialEntry"("companyId", "dueDate");

-- CreateIndex
CREATE INDEX "FinancialEntry_companyId_categoryId_idx" ON "FinancialEntry"("companyId", "categoryId");

-- CreateIndex
CREATE INDEX "FinancialEntry_companyId_customerId_idx" ON "FinancialEntry"("companyId", "customerId");

-- CreateIndex
CREATE INDEX "FinancialEntry_companyId_supplierId_idx" ON "FinancialEntry"("companyId", "supplierId");

-- CreateIndex
CREATE INDEX "FinancialEntry_companyId_origin_idx" ON "FinancialEntry"("companyId", "origin");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialEntry_companyId_id_key" ON "FinancialEntry"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialEntry_group_number_key" ON "FinancialEntry"("companyId", "installmentGroupId", "installmentNumber");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialEntry_companyId_purchaseId_installmentNumber_key" ON "FinancialEntry"("companyId", "purchaseId", "installmentNumber");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialEntry_companyId_saleId_installmentNumber_key" ON "FinancialEntry"("companyId", "saleId", "installmentNumber");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialTransaction_reversalOfId_key" ON "FinancialTransaction"("reversalOfId");

-- CreateIndex
CREATE INDEX "FinancialTransaction_companyId_financialEntryId_transaction_idx" ON "FinancialTransaction"("companyId", "financialEntryId", "transactionDate");

-- CreateIndex
CREATE INDEX "FinancialTransaction_companyId_transactionDate_idx" ON "FinancialTransaction"("companyId", "transactionDate");

-- CreateIndex
CREATE INDEX "FinancialTransaction_companyId_financialAccountId_transacti_idx" ON "FinancialTransaction"("companyId", "financialAccountId", "transactionDate");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialTransaction_original_key" ON "FinancialTransaction"("companyId", "financialEntryId", "id", "type", "amount", "paymentMethod", "financialAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialRequest_companyId_operation_requestId_key" ON "FinancialRequest"("companyId", "operation", "requestId");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_companyId_id_key" ON "Customer"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Supplier_companyId_id_key" ON "Supplier"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Purchase_companyId_id_supplierId_key" ON "Purchase"("companyId", "id", "supplierId");

-- CreateIndex
CREATE UNIQUE INDEX "Sale_companyId_id_customerId_key" ON "Sale"("companyId", "id", "customerId");

-- AddForeignKey
ALTER TABLE "FinancialCategory" ADD CONSTRAINT "FinancialCategory_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FinancialAccount" ADD CONSTRAINT "FinancialAccount_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FinancialInstallmentGroup" ADD CONSTRAINT "FinancialInstallmentGroup_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FinancialInstallmentGroup" ADD CONSTRAINT "FinancialInstallmentGroup_createdById_companyId_fkey" FOREIGN KEY ("createdById", "companyId") REFERENCES "Membership"("userId", "companyId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FinancialEntry" ADD CONSTRAINT "FinancialEntry_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FinancialEntry" ADD CONSTRAINT "FinancialEntry_companyId_categoryId_type_fkey" FOREIGN KEY ("companyId", "categoryId", "type") REFERENCES "FinancialCategory"("companyId", "id", "type") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FinancialEntry" ADD CONSTRAINT "FinancialEntry_companyId_customerId_fkey" FOREIGN KEY ("companyId", "customerId") REFERENCES "Customer"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FinancialEntry" ADD CONSTRAINT "FinancialEntry_companyId_supplierId_fkey" FOREIGN KEY ("companyId", "supplierId") REFERENCES "Supplier"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FinancialEntry" ADD CONSTRAINT "FinancialEntry_companyId_purchaseId_supplierId_fkey" FOREIGN KEY ("companyId", "purchaseId", "supplierId") REFERENCES "Purchase"("companyId", "id", "supplierId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FinancialEntry" ADD CONSTRAINT "FinancialEntry_companyId_saleId_customerId_fkey" FOREIGN KEY ("companyId", "saleId", "customerId") REFERENCES "Sale"("companyId", "id", "customerId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FinancialEntry" ADD CONSTRAINT "FinancialEntry_companyId_installmentGroupId_type_origin_fkey" FOREIGN KEY ("companyId", "installmentGroupId", "type", "origin") REFERENCES "FinancialInstallmentGroup"("companyId", "id", "type", "origin") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FinancialEntry" ADD CONSTRAINT "FinancialEntry_createdById_companyId_fkey" FOREIGN KEY ("createdById", "companyId") REFERENCES "Membership"("userId", "companyId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FinancialEntry" ADD CONSTRAINT "FinancialEntry_cancelledById_companyId_fkey" FOREIGN KEY ("cancelledById", "companyId") REFERENCES "Membership"("userId", "companyId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FinancialTransaction" ADD CONSTRAINT "FinancialTransaction_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FinancialTransaction" ADD CONSTRAINT "FinancialTransaction_companyId_financialEntryId_fkey" FOREIGN KEY ("companyId", "financialEntryId") REFERENCES "FinancialEntry"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FinancialTransaction" ADD CONSTRAINT "FinancialTransaction_companyId_financialAccountId_fkey" FOREIGN KEY ("companyId", "financialAccountId") REFERENCES "FinancialAccount"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FinancialTransaction" ADD CONSTRAINT "FinancialTransaction_userId_companyId_fkey" FOREIGN KEY ("userId", "companyId") REFERENCES "Membership"("userId", "companyId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FinancialTransaction" ADD CONSTRAINT "FinancialTransaction_original_fkey" FOREIGN KEY ("companyId", "financialEntryId", "reversalOfId", "reversalOfType", "amount", "paymentMethod", "financialAccountId") REFERENCES "FinancialTransaction"("companyId", "financialEntryId", "id", "type", "amount", "paymentMethod", "financialAccountId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FinancialRequest" ADD CONSTRAINT "FinancialRequest_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FinancialRequest" ADD CONSTRAINT "FinancialRequest_userId_companyId_fkey" FOREIGN KEY ("userId", "companyId") REFERENCES "Membership"("userId", "companyId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- A normalização não altera o nome exibido. A tradução cobre acentos do
-- português mesmo em clusters cuja localidade C só converte ASCII.
ALTER TABLE "FinancialCategory" ADD CONSTRAINT "FinancialCategory_name_check"
    CHECK (name ~ '[^[:space:]]');

CREATE UNIQUE INDEX "FinancialCategory_normalized_name_key"
    ON "FinancialCategory" ("companyId", type,
        lower(translate(btrim(regexp_replace(name, '[[:space:]]+', ' ', 'g')),
            'ÁÀÂÃÉÊÍÓÔÕÚÜÇ', 'áàâãéêíóôõúüç')));

ALTER TABLE "FinancialAccount" ADD CONSTRAINT "FinancialAccount_name_check"
    CHECK (name ~ '[^[:space:]]');

-- Em PostgreSQL NaN é maior que números finitos, portanto > 0 não basta.
ALTER TABLE "FinancialInstallmentGroup"
    ADD CONSTRAINT "FinancialGroup_amount_check" CHECK ("totalAmount" > 0 AND "totalAmount" <> 'NaN'),
    ADD CONSTRAINT "FinancialGroup_count_check" CHECK ("installmentCount" > 0),
    ADD CONSTRAINT "FinancialGroup_origin_check" CHECK (
        origin = 'MANUAL' OR (origin = 'PURCHASE' AND type = 'PAYABLE')
        OR (origin = 'SALE' AND type = 'RECEIVABLE')
    );

ALTER TABLE "FinancialEntry"
    ADD CONSTRAINT "FinancialEntry_amount_check" CHECK (
        "originalAmount" > 0 AND "originalAmount" <> 'NaN'
        AND "settledAmount" BETWEEN 0 AND "originalAmount"
    ),
    ADD CONSTRAINT "FinancialEntry_status_check" CHECK (
        (status IN ('OPEN', 'CANCELLED') AND "settledAmount" = 0)
        OR (status = 'PARTIALLY_SETTLED' AND "settledAmount" > 0 AND "settledAmount" < "originalAmount")
        OR (status = 'SETTLED' AND "settledAmount" = "originalAmount")
    ),
    ADD CONSTRAINT "FinancialEntry_cancel_check" CHECK (
        (status = 'CANCELLED' AND "cancelledAt" IS NOT NULL AND "cancelledById" IS NOT NULL
            AND "cancelReason" IS NOT NULL AND "cancelReason" ~ '[^[:space:]]')
        OR (status <> 'CANCELLED' AND "cancelledAt" IS NULL AND "cancelledById" IS NULL AND "cancelReason" IS NULL)
    ),
    ADD CONSTRAINT "FinancialEntry_installment_check" CHECK (
        "installmentNumber" > 0 AND ("installmentGroupId" IS NOT NULL OR "installmentNumber" = 1)
    ),
    -- As contrapartes obrigatórias evitam que NULL desative a FK comercial.
    ADD CONSTRAINT "FinancialEntry_origin_check" CHECK (
        (type = 'PAYABLE' AND "customerId" IS NULL OR type = 'RECEIVABLE' AND "supplierId" IS NULL)
        AND (
            (origin = 'MANUAL' AND "purchaseId" IS NULL AND "saleId" IS NULL)
            OR (origin = 'PURCHASE' AND type = 'PAYABLE' AND "purchaseId" IS NOT NULL
                AND "supplierId" IS NOT NULL AND "saleId" IS NULL)
            OR (origin = 'SALE' AND type = 'RECEIVABLE' AND "saleId" IS NOT NULL
                AND "customerId" IS NOT NULL AND "purchaseId" IS NULL)
        )
    );

ALTER TABLE "FinancialTransaction"
    ADD CONSTRAINT "FinancialTransaction_amount_check" CHECK (amount > 0 AND amount <> 'NaN'),
    ADD CONSTRAINT "FinancialTransaction_reversal_check" CHECK (
        (type = 'SETTLEMENT' AND "reversalOfId" IS NULL AND "reversalOfType" IS NULL AND reason IS NULL)
        OR (type = 'REVERSAL' AND "reversalOfId" IS NOT NULL AND "reversalOfId" <> id
            AND "reversalOfType" IS NOT NULL AND "reversalOfType" = 'SETTLEMENT'
            AND reason IS NOT NULL AND reason ~ '[^[:space:]]')
    );

-- Somente inclusão. Não há cálculo de saldo nem escrita em outras tabelas.
CREATE FUNCTION "financial_transaction_immutable"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'O histórico financeiro é imutável.' USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER "FinancialTransaction_immutable"
    BEFORE UPDATE OR DELETE ON "FinancialTransaction"
    FOR EACH ROW EXECUTE FUNCTION "financial_transaction_immutable"();

ALTER TABLE "FinancialRequest" ADD CONSTRAINT "FinancialRequest_fields_check" CHECK (
    "requestId" ~ '[^[:space:]]' AND operation ~ '[^[:space:]]'
    AND "requestFingerprint" ~ '[^[:space:]]' AND "resourceId" ~ '[^[:space:]]'
);

COMMIT;
