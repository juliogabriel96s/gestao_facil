-- AlterTable
ALTER TABLE "Supplier" ADD COLUMN     "city" TEXT,
ADD COLUMN     "contactPerson" TEXT,
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "secondaryPhone" TEXT,
ADD COLUMN     "state" TEXT,
ADD COLUMN     "tradeName" TEXT,
ADD COLUMN     "zipCode" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Supplier_companyId_document_key" ON "Supplier"("companyId", "document");
