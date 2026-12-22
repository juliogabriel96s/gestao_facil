import type { NextFunction, Request, Response } from "express";
import {
  authorizeCompanyAccess,
  CompanyError,
  type AuthorizedCompanyContext,
} from "../services/companyService";

declare global {
  namespace Express {
    interface Request {
      companyContext?: AuthorizedCompanyContext;
    }
  }
}

function extractCompanyIdHeader(
  headerValue: string | string[] | undefined
): string | null {
  if (typeof headerValue !== "string") {
    return null;
  }

  const trimmed = headerValue.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export async function companyMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ error: "Usuário não autenticado." });
    return;
  }

  const companyId = extractCompanyIdHeader(req.headers["x-company-id"]);
  if (!companyId) {
    res.status(400).json({
      error: "O cabeçalho x-company-id é obrigatório para identificar a empresa.",
    });
    return;
  }

  try {
    req.companyContext = await authorizeCompanyAccess(userId, companyId);
    next();
  } catch (error) {
    if (error instanceof CompanyError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }

    console.error("Erro no middleware de contexto da empresa:", error);
    res.status(500).json({ error: "Erro interno do servidor." });
  }
}
