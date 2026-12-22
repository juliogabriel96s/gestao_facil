import bcrypt from "bcryptjs";
import jwt, { type SignOptions } from "jsonwebtoken";
import { Prisma } from "../generated/prisma/client";
import {
  createUser,
  findPublicUserById,
  findUserByEmail,
  type PublicUser,
} from "../models/userModel";
import { normalizeEmail, type LoginInput, type RegisterInput } from "../utils/validators";

const SALT_ROUNDS = 12;
const INVALID_CREDENTIALS_MESSAGE = "E-mail ou senha inválidos.";

export interface AuthTokenPayload {
  userId: string;
  email: string;
}

export interface LoginResult {
  token: string;
  user: PublicUser;
}

export class AuthError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "AuthError";
    this.statusCode = statusCode;
  }
}

function getJwtConfig(): { secret: string; expiresIn: SignOptions["expiresIn"] } {
  const secret = process.env.JWT_SECRET;

  if (!secret || secret.trim().length === 0) {
    throw new Error("JWT_SECRET não está configurado nas variáveis de ambiente.");
  }

  const expiresIn = (process.env.JWT_EXPIRES_IN || "1d") as SignOptions["expiresIn"];

  return { secret, expiresIn };
}

export function generateToken(payload: AuthTokenPayload): string {
  const { secret, expiresIn } = getJwtConfig();

  return jwt.sign(
    {
      sub: payload.userId,
      email: payload.email,
    },
    secret,
    { expiresIn }
  );
}

export function verifyToken(token: string): AuthTokenPayload {
  const { secret } = getJwtConfig();
  const decoded = jwt.verify(token, secret);

  if (
    typeof decoded !== "object" ||
    decoded === null ||
    typeof decoded.sub !== "string" ||
    typeof decoded.email !== "string"
  ) {
    throw new AuthError("Token inválido.", 401);
  }

  return {
    userId: decoded.sub,
    email: decoded.email,
  };
}

export async function registerUser(input: RegisterInput): Promise<PublicUser> {
  const normalizedEmail = normalizeEmail(input.email);

  const existingUser = await findUserByEmail(normalizedEmail);
  if (existingUser) {
    throw new AuthError("Já existe um usuário cadastrado com este e-mail.", 409);
  }

  const passwordHash = await bcrypt.hash(input.password, SALT_ROUNDS);

  try {
    return await createUser({
      name: input.name.trim(),
      email: normalizedEmail,
      passwordHash,
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new AuthError("Já existe um usuário cadastrado com este e-mail.", 409);
    }

    throw error;
  }
}

export async function loginUser(input: LoginInput): Promise<LoginResult> {
  const normalizedEmail = normalizeEmail(input.email);

  const user = await findUserByEmail(normalizedEmail);
  if (!user) {
    throw new AuthError(INVALID_CREDENTIALS_MESSAGE, 401);
  }

  const passwordMatches = await bcrypt.compare(input.password, user.passwordHash);
  if (!passwordMatches || !user.active) {
    throw new AuthError(INVALID_CREDENTIALS_MESSAGE, 401);
  }

  const publicUser: PublicUser = {
    id: user.id,
    name: user.name,
    email: user.email,
    active: user.active,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };

  const token = generateToken({
    userId: publicUser.id,
    email: publicUser.email,
  });

  return {
    token,
    user: publicUser,
  };
}

export async function getAuthenticatedUser(token: string): Promise<PublicUser> {
  let payload: AuthTokenPayload;

  try {
    payload = verifyToken(token);
  } catch (error) {
    if (error instanceof AuthError) {
      throw error;
    }

    if (
      error instanceof jwt.JsonWebTokenError ||
      error instanceof jwt.TokenExpiredError ||
      error instanceof jwt.NotBeforeError
    ) {
      throw new AuthError("Token inválido ou expirado.", 401);
    }

    throw error;
  }

  const user = await findPublicUserById(payload.userId);
  if (!user || !user.active) {
    throw new AuthError("Usuário não autorizado.", 401);
  }

  return user;
}
