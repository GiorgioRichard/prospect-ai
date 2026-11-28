import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isPublicAddress } from "./ip-guard.js";
import { parseTarget, safeFetch } from "./safe-fetch.js";

describe("isPublicAddress (SSRF)", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "255.255.255.255",
    "198.18.0.1",
    "::1",
    "::",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "64:ff9b::a9fe:a9fe",
    "2002:7f00:1::",
    "2001:0::1",
    "fc00::1",
    "fd12:3456::1",
    "fe80::1",
    "fe80::1%eth0",
    "ff02::1",
    "[::1]",
    "localhost",
    "",
  ])("bloqueia %j", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each(["8.8.8.8", "93.184.215.14", "172.32.0.1", "2606:2800:21f:cb07:6820:80da:af6b:8b2c", "2001:4860:4860::8888"])(
    "permite %j",
    (address) => {
      expect(isPublicAddress(address)).toBe(true);
    },
  );
});

describe("parseTarget", () => {
  it.each([
    ["ftp://example.com", "blocked"],
    ["file:///etc/passwd", "blocked"],
    ["javascript:alert(1)", "blocked"],
    ["https://user:pw@example.com", "blocked"],
    ["https://example.com:8443/", "blocked"],
    ["http://example.com:22/", "blocked"],
    ["nao é url", "invalid_url"],
  ])("recusa %s", (url, kind) => {
    expect(() => parseTarget(url)).toThrow(expect.objectContaining({ kind }));
  });

  it("aceita portas padrão explícitas (normalizadas)", () => {
    expect(parseTarget("https://example.com:443/a").toString()).toBe("https://example.com/a");
  });
});

const UA = "teste/1.0";
const publicDns = async () => [{ address: "93.184.215.14", family: 4 }];

describe("safeFetch: bloqueio por padrão", () => {
  it.each([
    "http://127.0.0.1/",
    "http://2130706433/",
    "http://0x7f.1/",
    "http://[::1]/",
    "http://[::ffff:127.0.0.1]/",
    "http://169.254.169.254/latest/meta-data/",
    "http://10.0.0.1/",
  ])("recusa IP literal interno %s", async (url) => {
    await expect(safeFetch(url, { userAgent: UA })).rejects.toMatchObject({ kind: "blocked" });
  });

  it("recusa nome que resolve para IP interno, mesmo com um IP público junto", async () => {
    const resolve = async () => [
      { address: "93.184.215.14", family: 4 },
      { address: "10.0.0.5", family: 4 },
    ];
    await expect(safeFetch("http://misto.example/", { userAgent: UA, resolve })).rejects.toMatchObject({
      kind: "blocked",
    });
  });

  it("erro de DNS vira kind dns", async () => {
    const resolve = async () => {
      throw Object.assign(new Error("not found"), { code: "ENOTFOUND" });
    };
    await expect(safeFetch("http://nao-existe.example/", { userAgent: UA, resolve })).rejects.toMatchObject({
      kind: "dns",
      code: "ENOTFOUND",
    });
  });
});

describe("safeFetch contra servidor local (loopback liberado só neste teste)", () => {
  let server: Server;
  let base: string;
  const allowLoopback = (address: string) => address === "127.0.0.1";
  // O nome "site.test" resolve para o servidor local; qualquer outro nome cai no DNS público falso.
  const resolve = async (host: string) =>
    host === "site.test" ? [{ address: "127.0.0.1", family: 4 }] : publicDns();

  beforeAll(async () => {
    server = createServer((req, res) => {
      const path = req.url ?? "/";
      if (path === "/redir-interno") {
        res.writeHead(302, { Location: "http://169.254.169.254/latest/meta-data/" });
        return res.end();
      }
      if (path === "/redir-outro-host") {
        res.writeHead(301, { Location: "http://outro.example/" });
        return res.end();
      }
      if (path === "/loop") {
        res.writeHead(302, { Location: "/loop" });
        return res.end();
      }
      if (path === "/relativo") {
        res.writeHead(302, { Location: "/pagina" });
        return res.end();
      }
      if (path === "/grande") {
        res.writeHead(200, { "Content-Type": "text/html" });
        res.write("<html><head><title>Grande</title></head>");
        return res.end("x".repeat(3 * 1024 * 1024));
      }
      if (path === "/gzip") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Encoding": "gzip" });
        return res.end(gzipSync("<title>Comprimido</title>"));
      }
      if (path === "/pdf") {
        res.writeHead(200, { "Content-Type": "application/pdf" });
        return res.end("%PDF-1.4");
      }
      if (path === "/lento") {
        setTimeout(() => res.end("tarde"), 2000);
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<html><head><title>Página ${path}</title></head></html>`);
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://site.test:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  // Só nestes testes: libera loopback e a porta alta do servidor local.
  const anyPort = () => true;
  const fetchLocal = (path: string, extra: object = {}) =>
    safeFetch(`${base}${path}`, { userAgent: UA, resolve, isAllowedAddress: allowLoopback, isAllowedPort: anyPort, ...extra });

  it("o padrão (sem liberar loopback) bloqueia o servidor local", async () => {
    await expect(safeFetch(`${base}/`, { userAgent: UA, resolve, isAllowedPort: () => true })).rejects.toMatchObject({
      kind: "blocked",
    });
    // E a regra de porta padrão também recusa a porta alta.
    await expect(safeFetch(`${base}/`, { userAgent: UA, resolve, isAllowedAddress: allowLoopback })).rejects.toMatchObject({
      kind: "blocked",
    });
  });

  it("lê HTML, segue redirecionamento relativo e registra os saltos", async () => {
    const result = await fetchLocal("/relativo");
    expect(result.status).toBe(200);
    expect(result.body).toContain("Página /pagina");
    expect(result.hops.map((h) => h.status)).toEqual([302, 200]);
  });

  it("bloqueia redirecionamento para metadados e para host que resolve diferente", async () => {
    await expect(fetchLocal("/redir-interno")).rejects.toMatchObject({ kind: "blocked" });
    // outro.example resolve para IP "público" falso, mas o salto é revalidado (aqui, porta padrão 80
    // sem servidor: o importante é não seguir sem validar). Com loopback negado para ele, bloqueia:
    await expect(
      fetchLocal("/redir-outro-host", { resolve: async (h: string) => (h === "site.test" ? resolve(h) : [{ address: "10.9.9.9", family: 4 }]) }),
    ).rejects.toMatchObject({ kind: "blocked" });
  });

  it("limita redirecionamentos, tamanho, tempo e tipo de conteúdo", async () => {
    await expect(fetchLocal("/loop")).rejects.toMatchObject({ kind: "too_many_redirects" });
    const big = await fetchLocal("/grande");
    expect(big.truncated).toBe(true);
    expect(big.body?.length).toBeLessThanOrEqual(2 * 1024 * 1024);
    expect(big.body).toContain("<title>Grande</title>");
    await expect(fetchLocal("/lento", { timeoutMs: 300 })).rejects.toMatchObject({ kind: "timeout" });
    const pdf = await fetchLocal("/pdf");
    expect(pdf.body).toBeNull();
  });

  it("descomprime gzip", async () => {
    expect((await fetchLocal("/gzip")).body).toBe("<title>Comprimido</title>");
  });
});
