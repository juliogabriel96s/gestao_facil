-- Valores novos só são comparados como texto nesta migration.
ALTER TYPE "FinancialAccountType" ADD VALUE 'PHYSICAL_CASH';
ALTER TYPE "CashMovementType" ADD VALUE 'FINANCIAL_RECEIPT';
ALTER TYPE "CashMovementType" ADD VALUE 'FINANCIAL_PAYMENT';
ALTER TYPE "CashMovementType" ADD VALUE 'FINANCIAL_RECEIPT_REVERSAL';
ALTER TYPE "CashMovementType" ADD VALUE 'FINANCIAL_PAYMENT_REVERSAL';

ALTER TABLE "CashMovement" ADD COLUMN "financialTransactionId" TEXT;
CREATE UNIQUE INDEX "FinancialTransaction_companyId_id_key" ON "FinancialTransaction" ("companyId", id);
CREATE UNIQUE INDEX "CashMovement_companyId_financialTransactionId_key"
  ON "CashMovement" ("companyId", "financialTransactionId");
ALTER TABLE "CashMovement" ADD CONSTRAINT "CashMovement_companyId_financialTransactionId_fkey"
  FOREIGN KEY ("companyId", "financialTransactionId") REFERENCES "FinancialTransaction" ("companyId", id)
  ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "CashMovement" ADD CONSTRAINT "CashMovement_financial_check" CHECK (
  (type::text IN ('FINANCIAL_RECEIPT','FINANCIAL_PAYMENT','FINANCIAL_RECEIPT_REVERSAL','FINANCIAL_PAYMENT_REVERSAL'))
    = ("financialTransactionId" IS NOT NULL)
  AND ("financialTransactionId" IS NULL OR
    ("paymentMethod" IS NOT DISTINCT FROM 'CASH' AND "saleId" IS NULL AND "paymentId" IS NULL AND "requestId" IS NULL))
);

-- Um lançamento financeiro é imutável. Não permita associação retroativa por UPDATE.
CREATE FUNCTION "guard_financial_movement"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    IF OLD."financialTransactionId" IS NOT NULL OR
       (TG_OP = 'UPDATE' AND NEW."financialTransactionId" IS NOT NULL) THEN
      RAISE EXCEPTION 'Movimento financeiro imutável' USING ERRCODE = '23514';
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF NEW."financialTransactionId" IS NULL THEN RETURN NEW; END IF;

  PERFORM s.id FROM "CashSession" s JOIN "CashRegister" r ON r.id = s."cashRegisterId"
    WHERE s.id = NEW."cashSessionId" AND r."companyId" = NEW."companyId"
      AND s."userId" = NEW."userId" AND s."closedAt" IS NULL AND r.active
    FOR UPDATE OF s;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sessão inválida' USING ERRCODE = '23514';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM "FinancialTransaction" t
    JOIN "FinancialEntry" e ON e.id = t."financialEntryId" AND e."companyId" = t."companyId"
    JOIN "FinancialAccount" a ON a.id = t."financialAccountId" AND a."companyId" = t."companyId"
    WHERE t.id = NEW."financialTransactionId" AND t."companyId" = NEW."companyId"
      AND t."userId" = NEW."userId" AND t.amount = NEW.amount AND t."paymentMethod" = 'CASH'
      AND a.type::text = 'PHYSICAL_CASH'
      AND NEW.type::text = (CASE WHEN e.type = 'RECEIVABLE' THEN 'FINANCIAL_RECEIPT' ELSE 'FINANCIAL_PAYMENT' END
        || CASE WHEN t.type = 'REVERSAL' THEN '_REVERSAL' ELSE '' END)
      AND (t.type = 'SETTLEMENT' OR EXISTS (
        SELECT 1 FROM "CashMovement" m WHERE m."companyId" = t."companyId"
          AND m."financialTransactionId" = t."reversalOfId" AND m."cashSessionId" = NEW."cashSessionId"))
  ) THEN
    RAISE EXCEPTION 'Vínculo financeiro inválido' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "CashMovement_financial_guard" BEFORE INSERT OR UPDATE OR DELETE ON "CashMovement"
  FOR EACH ROW EXECUTE FUNCTION "guard_financial_movement"();

-- Verificação no commit permite inserir o evento antes de seu movimento.
CREATE FUNCTION "require_financial_movement"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "FinancialAccount" WHERE id = NEW."financialAccountId"
    AND "companyId" = NEW."companyId" AND type::text = 'PHYSICAL_CASH')
    AND NOT EXISTS (SELECT 1 FROM "CashMovement" WHERE "companyId" = NEW."companyId"
      AND "financialTransactionId" = NEW.id) THEN
    RAISE EXCEPTION 'Falta movimento financeiro' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER "FinancialTransaction_require_movement" AFTER INSERT ON "FinancialTransaction"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "require_financial_movement"();
