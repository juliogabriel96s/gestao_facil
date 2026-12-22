import type { Request, Response } from "express";
import { AuthError, loginUser, registerUser } from "../services/authService";
import { validateLoginInput, validateRegisterInput } from "../utils/validators";

export async function register(req: Request, res: Response): Promise<void> {
  const validation = validateRegisterInput(req.body);

  if (!validation.valid) {
    res.status(400).json({
      error: "Dados inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const user = await registerUser(validation.data);

    res.status(201).json({
      message: "Usuário cadastrado com sucesso.",
      user,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }

    console.error("Erro ao cadastrar usuário:", error);
    res.status(500).json({ error: "Erro interno do servidor." });
  }
}

export async function login(req: Request, res: Response): Promise<void> {
  const validation = validateLoginInput(req.body);

  if (!validation.valid) {
    res.status(400).json({
      error: "Dados inválidos.",
      details: validation.errors,
    });
    return;
  }

  try {
    const result = await loginUser(validation.data);

    res.status(200).json({
      token: result.token,
      user: result.user,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }

    console.error("Erro ao realizar login:", error);
    res.status(500).json({ error: "Erro interno do servidor." });
  }
}
