import { describe, expect, it } from "vitest";
import { SafeFetchError, type SafeFetchResult } from "../net/safe-fetch.js";
import { extractHeadSignals, robotsBlocksAll } from "./html.js";
import { auditSite, type EvidenceDraft } from "./site-audit.js";

const page = (finalUrl: string, body: string | null, status = 200, headers: Record<string, string> = {}): SafeFetchResult => ({
  finalUrl,
  status,
  headers,
  body,
  truncated: false,
  hops: [],
});

const byCode = (drafts: EvidenceDraft[]) => Object.fromEntries(drafts.map((d) => [d.signalCode, d]));

describe("extractHeadSignals", () => {
  it("lê title, metas e canonical, mesmo com HTML malformado e entidades", () => {
    const head = extractHeadSignals(`<HTML><HEAD>
      <title>  Clínica &amp; Saúde
      </title>
      <META NAME="Description" content="Atendimento">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <meta name="robots" content="index,follow">
      <link rel="alternate canonical" href="https://x.com.br/">
      <body><meta name="description" content="ignorada no body">`);
    expect(head).toEqual({
      title: "Clínica & Saúde",
      description: "Atendimento",
      viewport: "width=device-width, initial-scale=1",
      robots: "index,follow",
      canonical: "https://x.com.br/",
    });
  });

  it("ausentes ficam null", () => {
    expect(extractHeadSignals("<p>sem head</p>")).toEqual({
      title: null,
      description: null,
      viewport: null,
      robots: null,
      canonical: null,
    });
  });
});

describe("robotsBlocksAll", () => {
  it.each([
    ["User-agent: *\nDisallow: /", true],
    ["User-agent: *\nDisallow: /admin", false],
    ["User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nDisallow:", false],
    ["User-agent: *\nDisallow: /\nAllow: /", false],
    ["# comentário\nUser-agent: *  \nDisallow: /   # tudo", true],
    ["", false],
  ])("%j -> %s", (txt, expected) => {
    expect(robotsBlocksAll(txt)).toBe(expected);
  });
});

describe("auditSite", () => {
  const goodHtml =
    '<html><head><title>Clínica</title><meta name="description" content="x"><meta name="viewport" content="width=device-width"><link rel="canonical" href="https://clinica.com.br/"></head><body></body></html>';

  it("site bom: HTTPS válido, redireciona, sinais de página presentes", async () => {
    const drafts = await auditSite("clinica.com.br", async (url) => {
      if (url.endsWith("/robots.txt")) return page(url, "User-agent: *\nDisallow: /admin");
      if (url.startsWith("http:")) return page("https://clinica.com.br/", goodHtml);
      return page("https://clinica.com.br/", goodHtml);
    });
    const s = byCode(drafts);
    expect(s["HTTPS_VALID"]).toMatchObject({ status: "DETECTED", observedValue: { valid: true } });
    expect(s["HTTP_TO_HTTPS_REDIRECT"]?.observedValue).toMatchObject({ redirects: true });
    expect(s["SITE_REACHABLE"]?.observedValue).toEqual({ reachable: true, status: 200 });
    expect(s["MOBILE_VIEWPORT"]?.observedValue).toMatchObject({ present: true });
    expect(s["SEO_TITLE"]?.observedValue).toMatchObject({ present: true, value: "Clínica" });
    expect(s["SEO_NOINDEX"]?.observedValue).toMatchObject({ noindex: false });
    expect(s["SEO_ROBOTS_BLOCKS_ALL"]?.observedValue).toEqual({ blocked: false, robotsFound: true });
    expect(drafts.every((d) => d.status === "DETECTED")).toBe(true);
  });

  it("certificado inválido com HTTP funcionando: sem HTTPS detectado, sem redirect, sem viewport, noindex no header", async () => {
    const drafts = await auditSite("http://antigo.com.br", async (url) => {
      if (url.startsWith("https:")) throw new SafeFetchError("tls", "Certificado TLS inválido", "CERT_HAS_EXPIRED");
      if (url.endsWith("/robots.txt")) return page(url, null, 404);
      return page("http://antigo.com.br/", "<title>Antigo</title>", 200, { "x-robots-tag": "noindex" });
    });
    const s = byCode(drafts);
    expect(s["HTTPS_VALID"]).toMatchObject({ status: "DETECTED", observedValue: { valid: false, error: "tls", code: "CERT_HAS_EXPIRED" } });
    expect(s["HTTP_TO_HTTPS_REDIRECT"]?.observedValue).toMatchObject({ redirects: false });
    expect(s["MOBILE_VIEWPORT"]?.observedValue).toMatchObject({ present: false });
    expect(s["SEO_NOINDEX"]?.observedValue).toEqual({ noindex: true, source: "header" });
    expect(s["SEO_ROBOTS_BLOCKS_ALL"]?.observedValue).toEqual({ blocked: false, robotsFound: false });
  });

  it("falha de rede nunca vira ausência: tudo INCONCLUSIVE e sem sinais de página", async () => {
    const drafts = await auditSite("fora.com.br", async () => {
      throw new SafeFetchError("timeout", "Tempo esgotado");
    });
    expect(drafts.map((d) => [d.signalCode, d.status])).toEqual([
      ["HTTPS_VALID", "INCONCLUSIVE"],
      ["HTTP_TO_HTTPS_REDIRECT", "INCONCLUSIVE"],
      ["SITE_REACHABLE", "INCONCLUSIVE"],
    ]);
  });

  it("destino bloqueado (rede interna) e URL inválida ficam INCONCLUSIVE", async () => {
    const blocked = await auditSite("interno.com.br", async () => {
      throw new SafeFetchError("blocked", "Destino em rede não pública bloqueado");
    });
    expect(blocked.find((d) => d.signalCode === "SITE_REACHABLE")).toMatchObject({
      status: "INCONCLUSIVE",
      observedValue: { error: "blocked" },
    });
    expect(await auditSite("javascript:alert(1)", async () => page("x", ""))).toEqual([
      { signalCode: "SITE_REACHABLE", sourceUrl: null, observedValue: { reachable: null, error: "invalid_url" }, status: "INCONCLUSIVE" },
    ]);
  });

  it("página de erro (5xx) ou não-HTML não gera sinais de página definitivos", async () => {
    const drafts = await auditSite("erro.com.br", async (url) =>
      url.endsWith("/robots.txt") ? page(url, null, 500) : page("https://erro.com.br/", "<title>x</title>", 503),
    );
    const s = byCode(drafts);
    expect(s["SITE_REACHABLE"]?.status).toBe("INCONCLUSIVE");
    expect(s["SEO_TITLE"]?.status).toBe("INCONCLUSIVE");
    expect(s["SEO_ROBOTS_BLOCKS_ALL"]?.status).toBe("INCONCLUSIVE");
  });
});
