/**
 * Limite de tentativas nas ações de conta (login, cadastro, recuperação, link mágico, código 2FA).
 * Janela fixa em memória por processo, como apps/api/src/rate-limit.ts: com várias réplicas do web,
 * mover para um armazenamento compartilhado. O Supabase Auth aplica os próprios limites por cima.
 */
export interface AttemptLimit {
  readonly max: number;
  readonly windowMs: number;
}

const MINUTE = 60_000;

export const AUTH_LIMITS = {
  /** Por e-mail: senha errada repetida numa conta. */
  loginByEmail: { max: 8, windowMs: 15 * MINUTE },
  /** Por IP: varredura de várias contas. */
  loginByIp: { max: 30, windowMs: 15 * MINUTE },
  signupByIp: { max: 10, windowMs: 60 * MINUTE },
  emailByAddress: { max: 3, windowMs: 15 * MINUTE },
  emailByIp: { max: 10, windowMs: 15 * MINUTE },
  mfaByUser: { max: 6, windowMs: 5 * MINUTE },
  passwordChangeByUser: { max: 5, windowMs: 15 * MINUTE },
} as const satisfies Record<string, AttemptLimit>;

interface Bucket {
  count: number;
  resetAt: number;
}

export interface AttemptLimiter {
  /** Conta uma tentativa; devolve false (e quantos segundos esperar) se passou do limite. */
  hit(key: string, limit: AttemptLimit): { allowed: boolean; retryAfterSeconds: number };
}

export function createAttemptLimiter(now: () => number = Date.now, maxKeys = 50_000): AttemptLimiter {
  const buckets = new Map<string, Bucket>();
  return {
    hit(key, limit) {
      const t = now();
      let bucket = buckets.get(key);
      if (!bucket || bucket.resetAt <= t) {
        if (buckets.size >= maxKeys) {
          for (const [k, b] of buckets) if (b.resetAt <= t) buckets.delete(k);
          // Ainda cheio: descarta a chave mais antiga (Map preserva a ordem de inserção).
          if (buckets.size >= maxKeys) buckets.delete(buckets.keys().next().value ?? "");
        }
        bucket = { count: 0, resetAt: t + limit.windowMs };
        buckets.set(key, bucket);
      }
      bucket.count += 1;
      const allowed = bucket.count <= limit.max;
      return { allowed, retryAfterSeconds: allowed ? 0 : Math.ceil((bucket.resetAt - t) / 1000) };
    },
  };
}

/** Instância do processo, compartilhada por todas as Server Actions de conta. */
export const authAttempts: AttemptLimiter = createAttemptLimiter();

/**
 * IP do cliente pelo primeiro item de X-Forwarded-For (preenchido pelo proxy de produção).
 * Sem proxy confiável o cabeçalho pode ser forjado; o limite por e-mail/usuário cobre esse caso.
 */
export function clientIp(headers: Pick<Headers, "get">): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip")?.trim() || "local";
}

export const TOO_MANY_ATTEMPTS = "Muitas tentativas. Aguarde alguns minutos e tente de novo.";

/** Confere várias chaves de uma vez; bloqueia se qualquer uma passou do limite. */
export function allowAttempt(checks: ReadonlyArray<readonly [string, AttemptLimit]>, limiter = authAttempts): boolean {
  let allowed = true;
  for (const [key, limit] of checks) if (!limiter.hit(key, limit).allowed) allowed = false;
  return allowed;
}
