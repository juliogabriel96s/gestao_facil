import type { RequestHandler } from "express";
import { CompanyError } from "../services/companyService";
import { FinancialError } from "../services/financialService";
import { authorizeEntry, businessDay } from "../services/payableService";
import { readReport } from "../services/financialReportService";
import { validateReport, type Report } from "../utils/financialReportValidators";

export function report(kind: Report): RequestHandler {
  return async (req, res) => {
    const context = req.companyContext;
    if (!context) {
      res.status(401).json({ error: "Contexto de empresa não autorizado." });
      return;
    }
    try {
      authorizeEntry(context, false);
      const now = new Date();
      const query = validateReport(kind, req.query, businessDay(now));
      if (!query.valid || req.body != null) {
        res.status(400).json({ error: "Filtros inválidos.", details: query.valid ? ["GET não aceita corpo."] : query.errors });
        return;
      }
      res.json(await readReport(context, kind, query.data, now));
    } catch (error) {
      if (error instanceof CompanyError || error instanceof FinancialError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      res.status(500).json({ error: "Erro interno do servidor." });
    }
  };
}
