// Serviços falsos SÓ para os testes de ponta a ponta (E11b, E19). Nada disso roda em produção.
//  - Supabase Auth falso (porta 54321): publica o JWKS e emite sessões ES256 com uma chave gerada
//    na hora. O web e a API validam os tokens pelo mesmo caminho de produção (getClaims / jose),
//    só apontando SUPABASE_URL e SUPABASE_JWKS_URL para cá — sem atalho de login no produto.
//    E19: guarda usuários em memória (senha, confirmação de e-mail, recuperação e fatores TOTP com
//    verificação RFC 6238 de verdade). Os "e-mails" ficam numa caixa lida por GET /test/mail.
//  - Overpass falso (porta 54322): devolve empresas de exemplo para a busca OSM.
import { createHmac, createSign, generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";

const AUTH_PORT = Number(process.env.FAKE_AUTH_PORT ?? 54321);
const OVERPASS_PORT = Number(process.env.FAKE_OVERPASS_PORT ?? 54322);
const ISSUER = `http://localhost:${AUTH_PORT}/auth/v1`;
const KID = `e2e-${randomUUID()}`;
/** Senha tratada como "vazada" (simula a proteção HaveIBeenPwned do Supabase). */
const PWNED_PASSWORD = "senha-vazada-conhecida";

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: KID, alg: "ES256", use: "sig" };

const b64url = (input) => Buffer.from(input).toString("base64url");

function signJwt(payload) {
  const header = b64url(JSON.stringify({ alg: "ES256", typ: "JWT", kid: KID }));
  const body = b64url(JSON.stringify(payload));
  const signer = createSign("SHA256");
  signer.update(`${header}.${body}`);
  const signature = signer.sign({ key: privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
  return `${header}.${body}.${signature}`;
}

// ---------- Estado em memória ----------

/** email -> { id, email, password, confirmedAt, factors: [{ id, status, friendly_name, secret, created_at }] } */
const users = new Map();
/** token_hash -> { email, type } (uso único) */
const mailTokens = new Map();
/** Caixa de saída: email -> [{ type, token_hash }] */
const outbox = new Map();
/** challengeId -> factorId */
const challenges = new Map();

const findUserById = (id) => [...users.values()].find((u) => u.id === id);

function ensureUser(email, sub) {
  let user = users.get(email);
  if (!user) {
    user = { id: sub ?? randomUUID(), email, password: null, confirmedAt: null, factors: [], createdAt: new Date().toISOString() };
    users.set(email, user);
  }
  return user;
}

function sendMail(email, type) {
  const tokenHash = `pkce_${randomBytes(24).toString("hex")}`;
  mailTokens.set(tokenHash, { email, type });
  const box = outbox.get(email) ?? [];
  box.push({ type, token_hash: tokenHash });
  outbox.set(email, box);
}

function publicFactor(f) {
  return { id: f.id, factor_type: "totp", status: f.status, friendly_name: f.friendly_name, created_at: f.created_at, updated_at: f.created_at };
}

function publicUser(user) {
  return {
    id: user.id,
    aud: "authenticated",
    role: "authenticated",
    email: user.email,
    email_confirmed_at: user.confirmedAt,
    confirmed_at: user.confirmedAt,
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: {},
    factors: user.factors.map(publicFactor),
    created_at: user.createdAt,
    updated_at: user.createdAt,
  };
}

function session(user, aal = "aal1", method = "password") {
  const now = Math.floor(Date.now() / 1000);
  const expiresIn = 3600;
  const accessToken = signJwt({
    iss: ISSUER,
    aud: "authenticated",
    sub: user.id,
    email: user.email,
    role: "authenticated",
    aal,
    amr: [{ method, timestamp: now }],
    iat: now,
    exp: now + expiresIn,
    session_id: randomUUID(),
  });
  return {
    access_token: accessToken,
    token_type: "bearer",
    expires_in: expiresIn,
    expires_at: now + expiresIn,
    // O refresh token carrega usuário e nível (só existe neste servidor falso).
    refresh_token: b64url(JSON.stringify({ sub: user.id, email: user.email, aal })),
    user: publicUser(user),
  };
}

// ---------- TOTP (RFC 6238, SHA-1, 6 dígitos, 30 s) ----------

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Encode(buf) {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(text) {
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of text.replace(/=+$/, "").toUpperCase()) {
    value = (value << 5) | BASE32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function totp(secret, step = Math.floor(Date.now() / 30_000)) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 15;
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, "0");
}

const totpMatches = (secret, code) => {
  const step = Math.floor(Date.now() / 30_000);
  return [step - 1, step, step + 1].some((s) => totp(secret, s) === code);
};

// ---------- HTTP ----------

const readBody = (req) =>
  new Promise((resolve) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => resolve(data));
  });

const json = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};

const authError = (res, status, code, msg) => json(res, status, { code: status, error_code: code, msg });

/** Valida o bearer (assinatura não é refeita aqui: este servidor é o emissor). */
function bearer(req) {
  const token = (req.headers.authorization ?? "").replace(/^Bearer /, "");
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString());
    return payload.iss === ISSUER && payload.exp > Date.now() / 1000 ? payload : null;
  } catch {
    return null;
  }
}

function weakPassword(res, password) {
  if (typeof password !== "string" || password.length < 6) {
    authError(res, 422, "weak_password", "Password should be at least 6 characters.");
    return true;
  }
  if (password === PWNED_PASSWORD) {
    json(res, 422, { code: 422, error_code: "weak_password", msg: "Password is known to be weak", weak_password: { reasons: ["pwned"] } });
    return true;
  }
  return false;
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", ISSUER);
  const path = url.pathname;
  if (path === "/health") return json(res, 200, { ok: true });
  if (path === "/auth/v1/.well-known/jwks.json") return json(res, 200, { keys: [jwk] });

  // ---- Rotas só de teste ----
  // Cria uma sessão e devolve o cookie no formato do @supabase/ssr. Padrão aal2 (as suítes antigas
  // agem como OWNER); os testes do E19 pedem aal1.
  if (req.method === "POST" && path === "/test/session") {
    const input = JSON.parse((await readBody(req)) || "{}");
    const sub = input.sub ?? randomUUID();
    const email = (input.email ?? `e2e-${sub.slice(0, 8)}@example.test`).toLowerCase();
    const user = ensureUser(email, sub);
    if (input.confirmed !== false) user.confirmedAt ??= new Date().toISOString();
    const s = session(user, input.aal ?? "aal2", "otp");
    return json(res, 200, {
      session: s,
      cookieName: "sb-localhost-auth-token",
      cookieValue: `base64-${b64url(JSON.stringify(s))}`,
    });
  }
  // Último e-mail enviado para o endereço (confirmação ou recuperação).
  if (req.method === "GET" && path === "/test/mail") {
    const box = outbox.get((url.searchParams.get("email") ?? "").toLowerCase()) ?? [];
    const last = box.at(-1);
    return last ? json(res, 200, last) : json(res, 404, { message: "sem e-mail" });
  }
  // Código TOTP atual para um segredo (o "app autenticador" do teste).
  if (req.method === "GET" && path === "/test/totp") {
    return json(res, 200, { code: totp(url.searchParams.get("secret") ?? "") });
  }

  // ---- Supabase Auth ----
  if (req.method === "POST" && path === "/auth/v1/signup") {
    const body = JSON.parse((await readBody(req)) || "{}");
    const email = String(body.email ?? "").toLowerCase();
    if (!email.includes("@")) return authError(res, 400, "validation_failed", "Invalid email");
    if (weakPassword(res, body.password)) return;
    const existing = users.get(email);
    if (existing?.confirmedAt) {
      // Igual ao Supabase com confirmação ligada: usuário "falso", nada é enviado (sem enumeração).
      return json(res, 200, { ...publicUser({ ...existing, id: randomUUID(), factors: [] }), identities: [] });
    }
    const user = ensureUser(email);
    user.password = body.password;
    sendMail(email, "signup");
    return json(res, 200, publicUser(user));
  }

  if (req.method === "POST" && path === "/auth/v1/verify") {
    const body = JSON.parse((await readBody(req)) || "{}");
    const entry = mailTokens.get(String(body.token_hash ?? ""));
    if (!entry) return authError(res, 403, "otp_expired", "Email link is invalid or has expired");
    mailTokens.delete(String(body.token_hash));
    const user = ensureUser(entry.email);
    user.confirmedAt ??= new Date().toISOString();
    return json(res, 200, session(user, "aal1", entry.type === "recovery" ? "recovery" : "otp"));
  }

  if (req.method === "POST" && path === "/auth/v1/recover") {
    const body = JSON.parse((await readBody(req)) || "{}");
    const email = String(body.email ?? "").toLowerCase();
    if (users.has(email)) sendMail(email, "recovery");
    return json(res, 200, {});
  }

  if (req.method === "POST" && path === "/auth/v1/otp") return json(res, 200, {});

  if (req.method === "POST" && path === "/auth/v1/token") {
    const body = JSON.parse((await readBody(req)) || "{}");
    if (url.searchParams.get("grant_type") === "password") {
      const user = users.get(String(body.email ?? "").toLowerCase());
      if (!user || !user.password || user.password !== body.password) {
        return authError(res, 400, "invalid_credentials", "Invalid login credentials");
      }
      if (!user.confirmedAt) return authError(res, 400, "email_not_confirmed", "Email not confirmed");
      return json(res, 200, session(user, "aal1", "password"));
    }
    try {
      const { sub, email, aal } = JSON.parse(Buffer.from(String(body.refresh_token), "base64url").toString());
      const user = findUserById(sub) ?? ensureUser(email, sub);
      return json(res, 200, session(user, aal ?? "aal1", "password"));
    } catch {
      return authError(res, 400, "refresh_token_not_found", "Invalid Refresh Token");
    }
  }

  const claims = bearer(req);

  if (path === "/auth/v1/user") {
    if (!claims) return authError(res, 401, "bad_jwt", "invalid token");
    const user = findUserById(claims.sub) ?? ensureUser(claims.email, claims.sub);
    if (req.method === "PUT") {
      const body = JSON.parse((await readBody(req)) || "{}");
      if (body.password !== undefined) {
        if (user.factors.some((f) => f.status === "verified") && claims.aal !== "aal2") {
          return authError(res, 401, "insufficient_aal", "AAL2 required to update password");
        }
        if (weakPassword(res, body.password)) return;
        if (body.password === user.password) return authError(res, 422, "same_password", "Same password");
        user.password = body.password;
      }
    }
    return json(res, 200, publicUser(user));
  }

  const factorMatch = /^\/auth\/v1\/factors(?:\/([^/]+)(?:\/(challenge|verify))?)?$/.exec(path);
  if (factorMatch) {
    if (!claims) return authError(res, 401, "bad_jwt", "invalid token");
    const user = findUserById(claims.sub) ?? ensureUser(claims.email, claims.sub);
    const [, factorId, action] = factorMatch;
    const body = req.method === "POST" ? JSON.parse((await readBody(req)) || "{}") : {};

    if (req.method === "POST" && !factorId) {
      if (user.factors.some((f) => f.friendly_name === body.friendly_name)) {
        return authError(res, 422, "mfa_factor_name_conflict", "A factor with the friendly name already exists");
      }
      const secret = base32Encode(randomBytes(20));
      const factor = { id: randomUUID(), status: "unverified", friendly_name: body.friendly_name ?? null, secret, created_at: new Date().toISOString() };
      user.factors.push(factor);
      const uri = `otpauth://totp/${encodeURIComponent(body.issuer ?? "app")}:${encodeURIComponent(user.email)}?secret=${secret}&issuer=${encodeURIComponent(body.issuer ?? "app")}`;
      // QR de mentira (o teste usa o segredo em texto); mesmo formato: SVG cru.
      const qr = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21 21"><rect width="21" height="21" fill="#fff"/><rect x="1" y="1" width="7" height="7" fill="#000"/></svg>`;
      return json(res, 200, { id: factor.id, type: "totp", friendly_name: factor.friendly_name, totp: { qr_code: qr, secret, uri } });
    }

    const factor = user.factors.find((f) => f.id === factorId);
    if (!factor) return authError(res, 404, "mfa_factor_not_found", "Factor not found");

    if (req.method === "DELETE" && !action) {
      if (factor.status === "verified" && claims.aal !== "aal2") {
        return authError(res, 401, "insufficient_aal", "AAL2 required to unenroll verified factor");
      }
      user.factors = user.factors.filter((f) => f.id !== factorId);
      return json(res, 200, { id: factorId });
    }
    if (req.method === "POST" && action === "challenge") {
      const challengeId = randomUUID();
      challenges.set(challengeId, factorId);
      return json(res, 200, { id: challengeId, type: "totp", expires_at: Math.floor(Date.now() / 1000) + 300 });
    }
    if (req.method === "POST" && action === "verify") {
      if (challenges.get(body.challenge_id) !== factorId) {
        return authError(res, 422, "mfa_challenge_expired", "Challenge not found");
      }
      challenges.delete(body.challenge_id);
      if (!totpMatches(factor.secret, String(body.code ?? ""))) {
        return authError(res, 422, "mfa_verification_failed", "Invalid TOTP code entered");
      }
      factor.status = "verified";
      return json(res, 200, session(user, "aal2", "totp"));
    }
  }

  if (path === "/auth/v1/logout") {
    res.writeHead(204);
    return res.end();
  }
  return json(res, 404, { message: "not found" });
}).listen(AUTH_PORT, () => console.info(`[fake-auth] http://localhost:${AUTH_PORT}`));

// Empresas de exemplo (fictícias) por tag OSM; a busca só devolve as do nicho pedido.
const OVERPASS_FIXTURE = [
  { tag: "dentist", id: 9_000_001, name: "Clínica Sorriso Teste", website: "https://sorriso.example", phone: "+55 11 98888-0001" },
  { tag: "dentist", id: 9_000_002, name: "Odonto Centro Teste", website: null, phone: "+55 11 98888-0002" },
  { tag: "lawyer", id: 9_000_003, name: "Advocacia Teste", website: "https://advocacia.example", phone: null },
];

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${OVERPASS_PORT}`);
  if (url.pathname === "/health") return json(res, 200, { ok: true });
  if (url.pathname !== "/api/interpreter") return json(res, 404, {});
  const query = new URLSearchParams(await readBody(req)).get("data") ?? "";
  const elements = OVERPASS_FIXTURE.filter((f) => query.includes(`"${f.tag}"`)).map((f) => ({
    type: "node",
    id: f.id,
    lat: -23.55,
    lon: -46.63,
    tags: {
      name: f.name,
      ...(f.tag === "dentist" ? { amenity: "dentist" } : { office: "lawyer" }),
      ...(f.website ? { website: f.website } : {}),
      ...(f.phone ? { phone: f.phone } : {}),
      "addr:street": "Rua de Teste",
    },
  }));
  return json(res, 200, { version: 0.6, elements });
}).listen(OVERPASS_PORT, () => console.info(`[fake-overpass] http://localhost:${OVERPASS_PORT}`));
