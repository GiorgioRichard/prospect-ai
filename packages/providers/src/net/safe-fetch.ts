import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpRequest, type IncomingHttpHeaders, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import type { Transform } from "node:stream";
import { isPublicAddress } from "./ip-guard.js";

export type SafeFetchErrorKind =
  | "invalid_url"
  | "blocked"
  | "dns"
  | "tls"
  | "timeout"
  | "network"
  | "too_many_redirects"
  | "too_large";

/** Falha controlada do cliente; `code` traz o código técnico (ex.: CERT_HAS_EXPIRED). */
export class SafeFetchError extends Error {
  constructor(
    readonly kind: SafeFetchErrorKind,
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = "SafeFetchError";
  }
}

export interface SafeFetchOptions {
  readonly userAgent: string;
  readonly timeoutMs?: number;
  readonly maxBytes?: number;
  readonly maxRedirects?: number;
  /** Tipos aceitos; outros não têm o corpo lido (sem downloads). */
  readonly acceptTypes?: readonly string[];
  /** Resolução de nomes (injetável nos testes). Deve devolver todos os endereços do nome. */
  readonly resolve?: (hostname: string) => Promise<{ address: string; family: number }[]>;
  /** Política de endereço (injetável nos testes). Padrão: só IP público. */
  readonly isAllowedAddress?: (address: string) => boolean;
  /** Política de porta (injetável nos testes). Padrão: só a porta padrão do esquema (80/443). */
  readonly isAllowedPort?: (port: string) => boolean;
}

export interface SafeFetchHop {
  readonly url: string;
  readonly status: number;
  readonly address: string;
}

export interface SafeFetchResult {
  readonly finalUrl: string;
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  /** Corpo como texto, ou null quando o tipo não é aceito. */
  readonly body: string | null;
  readonly truncated: boolean;
  readonly hops: readonly SafeFetchHop[];
}

const TLS_CODES = /^(CERT_|ERR_TLS_|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_|ERR_SSL_|EPROTO)/;

async function defaultResolve(hostname: string) {
  return dnsLookup(hostname, { all: true, verbatim: true });
}

/** Valida a URL de um salto: esquema, credenciais e porta padrão. */
const standardPortOnly = (port: string) => port === "";

export function parseTarget(raw: string, isAllowedPort: (port: string) => boolean = standardPortOnly): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new SafeFetchError("invalid_url", "URL inválida");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new SafeFetchError("blocked", "Esquema não permitido");
  if (url.username || url.password) throw new SafeFetchError("blocked", "URL com credenciais não é permitida");
  // WHATWG zera a porta quando é a padrão do esquema; qualquer outra é recusada.
  if (!isAllowedPort(url.port)) throw new SafeFetchError("blocked", "Apenas as portas 80 e 443 são permitidas");
  if (!url.hostname) throw new SafeFetchError("invalid_url", "URL sem host");
  return url;
}

/**
 * Requisição GET resistente a SSRF (ADR-008): valida todos os IPs do nome, fixa a conexão no IP
 * validado (sem DNS rebinding), segue redirecionamentos manualmente revalidando cada salto e
 * limita tempo, tamanho e tipo de conteúdo.
 */
export async function safeFetch(rawUrl: string, options: SafeFetchOptions): Promise<SafeFetchResult> {
  const timeoutMs = options.timeoutMs ?? 15_000;
  const maxBytes = options.maxBytes ?? 2 * 1024 * 1024;
  const maxRedirects = options.maxRedirects ?? 5;
  const acceptTypes = options.acceptTypes ?? ["text/html", "text/plain"];
  const resolve = options.resolve ?? defaultResolve;
  const allowed = options.isAllowedAddress ?? isPublicAddress;
  const allowedPort = options.isAllowedPort ?? standardPortOnly;
  const deadline = Date.now() + timeoutMs;
  const hops: SafeFetchHop[] = [];

  let current = parseTarget(rawUrl, allowedPort);
  for (let redirects = 0; ; redirects++) {
    const address = await resolveAndCheck(current.hostname, resolve, allowed);
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new SafeFetchError("timeout", "Tempo esgotado");

    const response = await requestOnce(current, address, options.userAgent, remaining);
    hops.push({ url: current.toString(), status: response.statusCode ?? 0, address: address.address });
    const status = response.statusCode ?? 0;
    const location = response.headers.location;

    if (status >= 300 && status < 400 && location) {
      response.resume();
      if (redirects >= maxRedirects) throw new SafeFetchError("too_many_redirects", "Redirecionamentos demais");
      let next: URL;
      try {
        next = new URL(location, current);
      } catch {
        throw new SafeFetchError("invalid_url", "Redirecionamento para URL inválida");
      }
      current = parseTarget(next.toString(), allowedPort);
      continue;
    }

    const contentType = String(response.headers["content-type"] ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
    if (!acceptTypes.includes(contentType)) {
      response.destroy();
      return { finalUrl: current.toString(), status, headers: response.headers, body: null, truncated: false, hops };
    }
    const { text, truncated } = await readBody(response, maxBytes, deadline);
    return { finalUrl: current.toString(), status, headers: response.headers, body: text, truncated, hops };
  }
}

async function resolveAndCheck(
  hostname: string,
  resolve: NonNullable<SafeFetchOptions["resolve"]>,
  allowed: (address: string) => boolean,
): Promise<{ address: string; family: 4 | 6 }> {
  const host = hostname.replace(/^\[|\]$/g, "");
  const literal = isIP(host);
  let addresses: { address: string; family: number }[];
  if (literal) {
    addresses = [{ address: host, family: literal }];
  } else {
    try {
      addresses = await resolve(host);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      throw new SafeFetchError("dns", "Não foi possível resolver o domínio", code);
    }
  }
  if (addresses.length === 0) throw new SafeFetchError("dns", "Domínio sem endereço");
  // Todos precisam ser permitidos: um único endereço interno bloqueia o nome inteiro.
  if (addresses.some((a) => !allowed(a.address))) {
    throw new SafeFetchError("blocked", "Destino em rede não pública bloqueado");
  }
  const [first] = addresses;
  if (!first) throw new SafeFetchError("dns", "Domínio sem endereço");
  return { address: first.address, family: first.family === 6 ? 6 : 4 };
}

function requestOnce(
  url: URL,
  pinned: { address: string; family: 4 | 6 },
  userAgent: string,
  timeoutMs: number,
): Promise<IncomingMessage> {
  // A conexão usa somente o IP já validado (impede DNS rebinding entre validação e conexão).
  const lookup: LookupFunction = (_hostname, opts, callback) => {
    if (typeof opts === "object" && opts?.all) {
      (callback as unknown as (e: null, a: { address: string; family: number }[]) => void)(null, [
        { address: pinned.address, family: pinned.family },
      ]);
    } else {
      callback(null, pinned.address, pinned.family);
    }
  };
  const send = url.protocol === "https:" ? httpsRequest : httpRequest;
  return new Promise((resolvePromise, reject) => {
    const req = send(
      url,
      {
        method: "GET",
        lookup,
        headers: {
          "User-Agent": userAgent,
          Accept: "text/html,text/plain;q=0.9,*/*;q=0.1",
          "Accept-Encoding": "gzip, deflate, br",
        },
        timeout: timeoutMs,
      },
      resolvePromise,
    );
    req.on("timeout", () => req.destroy(new SafeFetchError("timeout", "Tempo esgotado")));
    req.on("error", (err: NodeJS.ErrnoException) => {
      if (err instanceof SafeFetchError) return reject(err);
      if (err.code && TLS_CODES.test(err.code)) return reject(new SafeFetchError("tls", "Certificado TLS inválido", err.code));
      reject(new SafeFetchError("network", "Falha de conexão", err.code));
    });
    req.end();
  });
}

function readBody(response: IncomingMessage, maxBytes: number, deadline: number): Promise<{ text: string; truncated: boolean }> {
  const encoding = String(response.headers["content-encoding"] ?? "").toLowerCase();
  let stream: IncomingMessage | Transform = response;
  if (encoding === "gzip") stream = response.pipe(createGunzip());
  else if (encoding === "deflate") stream = response.pipe(createInflate());
  else if (encoding === "br") stream = response.pipe(createBrotliDecompress());

  return new Promise((resolvePromise, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let truncated = false;
    const timer = setTimeout(() => {
      response.destroy();
      reject(new SafeFetchError("timeout", "Tempo esgotado ao ler a resposta"));
    }, Math.max(0, deadline - Date.now()));

    const finish = () => {
      clearTimeout(timer);
      resolvePromise({ text: Buffer.concat(chunks).toString("utf8"), truncated });
    };
    stream.on("data", (chunk: Buffer) => {
      if (truncated) return;
      size += chunk.length;
      if (size > maxBytes) {
        // Lê só até o limite (o <head> já veio); descarta o resto e encerra a conexão.
        chunks.push(chunk.subarray(0, chunk.length - (size - maxBytes)));
        truncated = true;
        response.destroy();
        finish();
        return;
      }
      chunks.push(chunk);
    });
    stream.on("end", () => {
      if (!truncated) finish();
    });
    stream.on("error", (err: Error) => {
      if (truncated) return;
      clearTimeout(timer);
      reject(new SafeFetchError("network", "Resposta interrompida", (err as NodeJS.ErrnoException).code));
    });
  });
}
