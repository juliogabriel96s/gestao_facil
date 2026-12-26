import type { RequestHandler } from "express";
import { CompanyError } from "../services/companyService";
import * as service from "../services/financialService";
import type { FinancialEntryType } from "../generated/prisma/client";
import * as entries from "../services/payableService";
import { validateEntryFilters, validateEntryWrite, validateHistory, validateSettlement, validateReversal, type EntryWrite } from "../utils/payableValidators";
import { validId, validateFilters, validateWrite, type Resource, type Action } from "../utils/financialValidators";

export function handleEntry(type: FinancialEntryType, action: EntryWrite["action"] | "list" | "details" | "history" | "settle" | "reverse"): RequestHandler {
  const field = type === "PAYABLE" ? "payable" : "receivable";
  return async (req, res) => {
    const context = req.companyContext;
    if (!context) {
      res.status(401).json({ error: "Contexto de empresa não autorizado." });
      return;
    }
    try {
      entries.authorizeEntry(context, action !== "list" && action !== "details" && action !== "history");
      if (action === "list") {
        const filters = validateEntryFilters(type, req.query);
        if (!filters.valid) {
          res.status(400).json({ error: "Filtros inválidos.", details: filters.errors });
          return;
        }
        res.json(await entries.list(context, type, filters.data));
        return;
      }
      const id = req.params.id;
      if (action === "history") {
        const query = validateHistory(req.query);
        if (!validId(id) || !query.valid) {
          res.status(400).json({ error: "Parâmetros inválidos." });
          return;
        }
        res.json(await entries.history(context, type, id, query.data));
        return;
      }
      if (action === "settle" || action === "reverse") {
        const key = req.get("Idempotency-Key");
        const input = action === "reverse"
          ? validateReversal(req.params.transactionId, key, req.body)
          : validateSettlement(key, req.body);
        if (!validId(id) || Object.keys(req.query).length || !input.valid) {
          res.status(400).json({ error: "Dados inválidos.", details: input.valid ? ["Parâmetros inválidos."] : input.errors });
          return;
        }
        const { transaction, entry } = await entries.postTransaction(context, type, id, input.data);
        res.status(201).json({ message: "Operação realizada com sucesso.", transaction, [field]: entry });
        return;
      }
      if (Object.keys(req.query).length || (action !== "create" && !validId(id))) {
        res.status(400).json({ error: "Parâmetros inválidos." });
        return;
      }
      if (action === "details") {
        res.json({ [field]: await entries.details(context, type, id as string) });
        return;
      }
      const write = validateEntryWrite(type, action, typeof id === "string" ? id : undefined,
        req.get("Idempotency-Key"), req.body);
      if (!write.valid) {
        res.status(400).json({ error: "Dados inválidos.", details: write.errors });
        return;
      }
      const entry = await entries.save(context, type, write.data);
      res.status(action === "create" ? 201 : 200).json({ message: "Operação realizada com sucesso.", [field]: entry });
    } catch (error) {
      if (error instanceof service.FinancialError || error instanceof CompanyError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      res.status(500).json({ error: "Erro interno do servidor." });
    }
  };
}

export function handle(resource: Resource, action: Action | "list" | "details"): RequestHandler {
  return async (req, res) => {
    const context = req.companyContext;
    if (!context) {
      res.status(401).json({ error: "Contexto de empresa não autorizado." });
      return;
    }
    try {
      service.authorizeResource(context, resource, action !== "list" && action !== "details");
      if (action === "list") {
        const query = validateFilters(resource, req.query);
        if (!query.valid) {
          res.status(400).json({ error: "Filtros inválidos.", details: query.errors });
          return;
        }
        const { rows, pagination } = await service.list(context, resource, query.data);
        res.json({ [resource === "category" ? "categories" : "accounts"]: rows, pagination });
        return;
      }
      const id = req.params.id;
      if ((action !== "create" && !validId(id)) || Object.keys(req.query).length) {
        res.status(400).json({ error: "Parâmetros inválidos." });
        return;
      }
      if (action === "details") {
        res.json({ [resource]: await service.details(context, resource, id as string) });
        return;
      }
      const write = validateWrite(resource, action, id as string | undefined, req.get("Idempotency-Key"), req.body);
      if (!write.valid) {
        res.status(400).json({ error: "Dados inválidos.", details: write.errors });
        return;
      }
      const record = await service.save(context, resource, write.data);
      res.status(action === "create" ? 201 : 200).json({
        message: "Operação realizada com sucesso.", [resource]: record,
      });
    } catch (error) {
      if (error instanceof service.FinancialError || error instanceof CompanyError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      res.status(500).json({ error: "Erro interno do servidor." });
    }
  };
}
