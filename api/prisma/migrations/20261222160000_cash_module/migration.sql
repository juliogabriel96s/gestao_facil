BEGIN;
-- CreateEnum
CREATE TYPE "CashMovementType" AS ENUM ('SUPPLY', 'WITHDRAWAL', 'SALE_PAYMENT', 'SALE_REFUND');

-- AlterTable
ALTER TABLE "CashSession" ADD COLUMN     "closedById" TEXT,
ADD COLUMN     "closingNotes" TEXT,
ADD COLUMN     "difference" DECIMAL(20,2),
ADD COLUMN     "expectedClosingAmount" DECIMAL(20,2),
ADD COLUMN     "openingNotes" TEXT;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "requestId" TEXT;

-- CreateTable
CREATE TABLE "CashMovement" (
    "requestId" TEXT,
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "cashSessionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "saleId" TEXT,
    "paymentId" TEXT,
    "type" "CashMovementType" NOT NULL,
    "paymentMethod" "PaymentMethod",
    "amount" DECIMAL(12,2) NOT NULL,
    "description" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CashMovement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CashMovement_companyId_createdAt_idx" ON "CashMovement"("companyId", "createdAt");

-- CreateIndex
CREATE INDEX "CashMovement_cashSessionId_createdAt_idx" ON "CashMovement"("cashSessionId", "createdAt");

-- CreateIndex
CREATE INDEX "CashMovement_saleId_idx" ON "CashMovement"("saleId");

-- CreateIndex
CREATE INDEX "CashMovement_userId_idx" ON "CashMovement"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "CashMovement_companyId_requestId_key" ON "CashMovement"("companyId", "requestId");

-- CreateIndex
CREATE UNIQUE INDEX "CashMovement_paymentId_type_key" ON "CashMovement"("paymentId", "type");

-- CreateIndex
CREATE UNIQUE INDEX "CashRegister_companyId_name_key" ON "CashRegister"("companyId", "name");

-- CreateIndex
CREATE INDEX "CashSession_userId_idx" ON "CashSession"("userId");

-- CreateIndex
CREATE INDEX "CashSession_closedAt_idx" ON "CashSession"("closedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_saleId_requestId_key" ON "Payment"("saleId", "requestId");

-- AddForeignKey
ALTER TABLE "CashRegister" ADD CONSTRAINT "CashRegister_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashSession" ADD CONSTRAINT "CashSession_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashMovement" ADD CONSTRAINT "CashMovement_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashMovement" ADD CONSTRAINT "CashMovement_cashSessionId_fkey" FOREIGN KEY ("cashSessionId") REFERENCES "CashSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashMovement" ADD CONSTRAINT "CashMovement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashMovement" ADD CONSTRAINT "CashMovement_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashMovement" ADD CONSTRAINT "CashMovement_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE UNIQUE INDEX "CashSession_one_open" ON "CashSession" ("cashRegisterId") WHERE "closedAt" IS NULL;
ALTER TABLE "CashMovement" ADD CONSTRAINT "CashMovement_positive" CHECK ("amount" > 0);
COMMIT;
