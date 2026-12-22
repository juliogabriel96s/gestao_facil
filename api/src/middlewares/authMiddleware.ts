import type { NextFunction, Request, Response } from "express";
import type { PublicUser } from "../models/userModel";
import { AuthError, getAuthenticatedUser } from "../services/authService";

declare global {
  namespace Express {
    interface Request {
      user?: PublicUser;
    }
  }
}

function extractBearerToken(authorizationHeader: string | undefined): string | null {
  if (!authorizationHeader) {
    return null;
  }

  const parts = authorizationHeader.trim().split(/\s+/);
  if (parts.length !== 2) {
    return null;
  }

  const [scheme, token] = parts;
  if (!/^Bearer$/i.test(scheme) || !token) {
    return null;
  }

  return token;
}

export async function authMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractBearerToken(req.headers.authorization);

  if (!token) {
    res.status(401).json({
      error: "Token de autenticação ausente ou em formato inválido.",
    });
    return;
  }

  try {
    const user = await getAuthenticatedUser(token);
    req.user = user;
    next();
  } catch (error) {
    if (error instanceof AuthError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }

    console.error("Erro no middleware de autenticação:", error);
    res.status(500).json({ error: "Erro interno do servidor." });
  }
}
