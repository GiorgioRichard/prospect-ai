import type { Request, RequestHandler, Response } from "express";
import { HttpError } from "./http-error.js";

/** Limite por janela fixa: `max` requisições a cada `windowMs` por chave. */
export interface RateLimitRule {
  readonly max: number;
  readonly windowMs: number;
}

export interface RateLimits {
  /**
   * Rotas públicas (/public), por link: o PDF é buscado pelo servidor Next (todos os visitantes
   * chegam com o mesmo IP), e o token tem 256 bits (adivinhar é inviável); o risco real é abuso de
   * banda num link válido, então o limite é por caminho.
   */
  readonly public: RateLimitRule;
  /** Leituras autenticadas, por usuário. */
  readonly read: RateLimitRule;
  /** Escritas (POST/PUT/PATCH/DELETE) autenticadas, por usuário. */
  readonly write: RateLimitRule;
}

export const DEFAULT_RATE_LIMITS: RateLimits = {
  public: { max: 20, windowMs: 60_000 },
  read: { max: 600, windowMs: 60_000 },
  write: { max: 120, windowMs: 60_000 },
};

const MAX_KEYS = 50_000;

/**
 * Contador em memória por processo (piloto com uma instância; com várias réplicas o limite vale
 * por réplica e deve migrar para o banco ou um proxy, ver docs/SECURITY.md). Memória limitada:
 * janelas vencidas são varridas e, no pior caso, o mapa é esvaziado.
 */
export function createRateLimiter(rule: RateLimitRule, keyOf: (req: Request, res: Response) => string | null): RequestHandler {
  const windows = new Map<string, { count: number; resetAt: number }>();
  let lastSweep = Date.now();

  return (req, res, next) => {
    const key = keyOf(req, res);
    if (key === null) {
      next();
      return;
    }
    const now = Date.now();
    if (now - lastSweep > rule.windowMs || windows.size > MAX_KEYS) {
      for (const [k, w] of windows) if (w.resetAt <= now) windows.delete(k);
      if (windows.size > MAX_KEYS) windows.clear();
      lastSweep = now;
    }
    let entry = windows.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + rule.windowMs };
      windows.set(key, entry);
    }
    entry.count += 1;
    const remaining = Math.max(0, rule.max - entry.count);
    const resetSeconds = Math.ceil((entry.resetAt - now) / 1000);
    res.setHeader("RateLimit-Limit", String(rule.max));
    res.setHeader("RateLimit-Remaining", String(remaining));
    res.setHeader("RateLimit-Reset", String(resetSeconds));
    if (entry.count > rule.max) {
      res.setHeader("Retry-After", String(resetSeconds));
      next(new HttpError("QUOTA_EXCEEDED", "Muitas requisições. Tente de novo em instantes."));
      return;
    }
    next();
  };
}

const isWrite = (req: Request) => !["GET", "HEAD", "OPTIONS"].includes(req.method);

/** Por caminho (um link público = um contador). */
export const byPath = (req: Request) => `path:${req.path}`;

/** Por usuário autenticado e tipo de operação; chamado depois de requireAuth. */
export function byUser(kind: "read" | "write") {
  return (req: Request, res: Response): string | null => {
    if (isWrite(req) !== (kind === "write")) return null;
    const userId: unknown = res.locals["userId"];
    return typeof userId === "string" ? `${kind}:${userId}` : null;
  };
}
