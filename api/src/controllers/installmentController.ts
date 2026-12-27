import type { RequestHandler } from "express";
import type { FinancialEntryType } from "../generated/prisma/client";
import { CompanyError } from "../services/companyService";
import { FinancialError } from "../services/financialService";
import { authorizeEntry } from "../services/payableService";
import * as groups from "../services/installmentService";
import { validId } from "../utils/financialValidators";
import { validateGroupFilters, validateGroupWrite } from "../utils/installmentValidators";

export function handleGroup(type: FinancialEntryType, action: "list" | "details" | "create" | "cancel"): RequestHandler {
  return async (req, res) => {
    try {
      const context = req.companyContext;
      if (!context) throw new FinancialError("Contexto de empresa não autorizado.", 401);
      authorizeEntry(context, action === "create" || action === "cancel");
      if (action === "list") {
        const filters = validateGroupFilters(type, req.query);
        if (!filters.valid) {
          res.status(400).json({ error: "Filtros inválidos.", details: filters.errors });
          return;
        }
        res.json(await groups.list(context, type, filters.data));
        return;
      }
      if (Object.keys(req.query).length) throw new FinancialError("Parâmetros inválidos.", 400);
      const id = req.params.id;
      if (action === "details") {
        if (!validId(id)) throw new FinancialError("Identificador inválido.", 400);
        res.json({ installmentGroup: await groups.details(context, type, id) });
        return;
      }
      const input = validateGroupWrite(type, action, typeof id === "string" ? id : undefined,
        req.get("Idempotency-Key"), req.body);
      if (!input.valid) {
        res.status(400).json({ error: "Dados inválidos.", details: input.errors });
        return;
      }
      const installmentGroup = await groups.save(context, type, input.data);
      res.status(action === "create" ? 201 : 200).json({ message: "Operação realizada com sucesso.", installmentGroup });
    } catch (error) {
      if (error instanceof FinancialError || error instanceof CompanyError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      res.status(500).json({ error: "Erro interno do servidor." });
    }
  };
}
