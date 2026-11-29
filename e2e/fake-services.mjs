// Serviços falsos SÓ para os testes de ponta a ponta (E11b). Nada disso roda em produção.
//  - Supabase Auth falso (porta 54321): publica o JWKS e emite sessões ES256 com uma chave gerada
//    na hora. O web e a API validam os tokens pelo mesmo caminho de produção (getClaims / jose),
//    só apontando SUPABASE_URL e SUPABASE_JWKS_URL para cá — sem atalho de login no produto.
//  - Overpass falso (porta 54322): devolve empresas de exemplo para a busca OSM.
import { createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import { createServer } from "node:http";

const AUTH_PORT = Number(process.env.FAKE_AUTH_PORT ?? 54321);
const OVERPASS_PORT = Number(process.env.FAKE_OVERPASS_PORT ?? 54322);
const ISSUER = `http://localhost:${AUTH_PORT}/auth/v1`;
const KID = `e2e-${randomUUID()}`;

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

function session(sub, email) {
  const now = Math.floor(Date.now() / 1000);
  const expiresIn = 3600;
  const user = {
    id: sub,
    aud: "authenticated",
    role: "authenticated",
    email,
    email_confirmed_at: new Date().toISOString(),
    app_metadata: { provider: "email" },
    user_metadata: {},
    created_at: new Date().toISOString(),
  };
  const accessToken = signJwt({
    iss: ISSUER,
    aud: "authenticated",
    sub,
    email,
    role: "authenticated",
    iat: now,
    exp: now + expiresIn,
    session_id: randomUUID(),
  });
  return {
    access_token: accessToken,
    token_type: "bearer",
    expires_in: expiresIn,
    expires_at: now + expiresIn,
    // O refresh token carrega o usuário (só existe neste servidor falso).
    refresh_token: b64url(JSON.stringify({ sub, email })),
    user,
  };
}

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

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", ISSUER);
  if (url.pathname === "/health") return json(res, 200, { ok: true });
  if (url.pathname === "/auth/v1/.well-known/jwks.json") return json(res, 200, { keys: [jwk] });

  // Usado pelos testes: cria uma sessão e devolve o cookie no formato do @supabase/ssr.
  if (req.method === "POST" && url.pathname === "/test/session") {
    const input = JSON.parse((await readBody(req)) || "{}");
    const sub = input.sub ?? randomUUID();
    const email = input.email ?? `e2e-${sub.slice(0, 8)}@example.test`;
    const s = session(sub, email);
    return json(res, 200, {
      session: s,
      cookieName: "sb-localhost-auth-token",
      cookieValue: `base64-${b64url(JSON.stringify(s))}`,
    });
  }

  if (req.method === "POST" && url.pathname === "/auth/v1/token") {
    const body = JSON.parse((await readBody(req)) || "{}");
    try {
      const { sub, email } = JSON.parse(Buffer.from(String(body.refresh_token), "base64url").toString());
      return json(res, 200, session(sub, email));
    } catch {
      return json(res, 400, { error: "invalid_grant", error_description: "Invalid Refresh Token" });
    }
  }
  if (url.pathname === "/auth/v1/user") {
    const token = (req.headers.authorization ?? "").replace(/^Bearer /, "");
    try {
      const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString());
      return json(res, 200, { id: payload.sub, aud: "authenticated", role: "authenticated", email: payload.email });
    } catch {
      return json(res, 401, { message: "invalid token" });
    }
  }
  if (url.pathname === "/auth/v1/logout") {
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
