import { describe, expect, it } from "vitest";
import {
  attentionPoints,
  composeLink,
  leadContactHashes,
  normalizeContact,
  renderTemplate,
  stageCancelsFollowUps,
  suppressionHash,
  unknownFields,
} from "./messaging.js";

const KEY = "chave-de-teste-com-mais-de-32-caracteres";

describe("supressão por HMAC (ADR-009)", () => {
  it("mesmo contato em formatos diferentes gera o mesmo hash", () => {
    const a = suppressionHash(KEY, "EMAIL", normalizeContact("EMAIL", "  Contato@Clinica.com.BR ") ?? "");
    const b = suppressionHash(KEY, "EMAIL", normalizeContact("EMAIL", "contato@clinica.com.br") ?? "");
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    const p1 = suppressionHash(KEY, "PHONE", normalizeContact("PHONE", "(11) 98765-4321") ?? "");
    const p2 = suppressionHash(KEY, "PHONE", normalizeContact("PHONE", "+55 11 98765 4321") ?? "");
    expect(p1).toBe(p2);
  });
  it("depende da chave e do canal; não contém o contato", () => {
    const h = suppressionHash(KEY, "EMAIL", "a@b.com");
    expect(suppressionHash(`${KEY}x`, "EMAIL", "a@b.com")).not.toBe(h);
    expect(suppressionHash(KEY, "PHONE", "a@b.com")).not.toBe(h);
    expect(h).not.toContain("a@b");
  });
  it("recusa chave curta e ignora contatos inválidos do lead", () => {
    expect(() => suppressionHash("curta", "EMAIL", "a@b.com")).toThrow();
    expect(leadContactHashes(KEY, { email: "invalido", phone: null })).toEqual([]);
    expect(leadContactHashes(KEY, { email: "a@b.com", phone: "11987654321" }).map((h) => h.channel)).toEqual(["EMAIL", "PHONE"]);
  });
});

describe("templates (RF09: omitir campos ausentes)", () => {
  const template = "Olá, equipe da {{empresa}}![[ Vi o site {{site}}.]]\n\n[[Encontrei:\n{{pontos_de_atencao}}\n]]\nAbraço";

  it("trecho [[ ]] some inteiro se algum campo faltar", () => {
    const r = renderTemplate(template, { empresa: "Clínica Sorriso" });
    expect(r).toEqual({ ok: true, text: "Olá, equipe da Clínica Sorriso!\n\nAbraço" });
  });
  it("trecho aparece quando todos os campos existem", () => {
    const r = renderTemplate(template, { empresa: "Clínica", site: "sorriso.com.br", pontos_de_atencao: "- sem HTTPS" });
    expect(r.ok && r.text).toBe("Olá, equipe da Clínica! Vi o site sorriso.com.br.\n\nEncontrei:\n- sem HTTPS\n\nAbraço");
  });
  it("campo obrigatório ausente impede a renderização (nunca sai 'Olá ,')", () => {
    expect(renderTemplate("Olá {{empresa}} de {{cidade}}", { empresa: "X", cidade: "  " })).toEqual({ ok: false, missing: ["cidade"] });
  });
  it("detecta campos desconhecidos", () => {
    expect(unknownFields("{{empresa}} {{telefone}} {{ nome }}")).toEqual(["telefone", "nome"]);
  });
});

describe("pontos de atenção e links", () => {
  it("lista só problemas, na ordem do catálogo", () => {
    expect(
      attentionPoints([
        { signalCode: "SEO_TITLE", observedValue: { present: true } },
        { signalCode: "HTTPS_VALID", observedValue: { valid: false } },
        { signalCode: "MOBILE_VIEWPORT", observedValue: { present: false } },
      ]),
    ).toBe("- o site não tem HTTPS válido\n- o site não está configurado para celular");
    expect(attentionPoints([])).toBe("");
  });
  it("links só abrem o app da pessoa", () => {
    expect(composeLink("EMAIL", "a@b.com", "Oi", "Linha 1\nLinha 2")).toBe("mailto:a%40b.com?subject=Oi&body=Linha%201%0ALinha%202");
    expect(composeLink("WHATSAPP", "+5511987654321", null, "Olá!")).toBe("https://wa.me/5511987654321?text=Ol%C3%A1!");
  });
  it("follow-ups perdem sentido quando o lead responde ou fecha", () => {
    expect(stageCancelsFollowUps("CONTACTED")).toBe(false);
    expect(stageCancelsFollowUps("REPLIED")).toBe(true);
    expect(stageCancelsFollowUps("LOST")).toBe(true);
  });
});
