import { describe, expect, it } from "vitest";
import { LeadDedupIndex, backupChecksum, canonicalJson, leadFieldPatch, planLeadRestore, unionValues, type DedupLead } from "./backup.js";
import { canManageBackups } from "./rbac.js";

const base: DedupLead = { cnpj: null, domain: null, phone: null, municipalityId: 3509502, nameNormalized: "padaria", sources: [] };

describe("checksum do backup", () => {
  it("não depende da ordem das chaves e muda com qualquer valor", () => {
    expect(canonicalJson({ b: 1, a: [{ d: null, c: "x" }] })).toBe('{"a":[{"c":"x","d":null}],"b":1}');
    expect(backupChecksum({ a: 1, b: 2 })).toBe(backupChecksum({ b: 2, a: 1 }));
    expect(backupChecksum({ a: 1 })).not.toBe(backupChecksum({ a: 2 }));
    expect(backupChecksum({ a: 1 })).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("deduplicação na restauração", () => {
  it("segue a ordem fonte, CNPJ, domínio na cidade, telefone e nome + cidade", () => {
    const index = new LeadDedupIndex();
    index.add({ ...base, sources: [{ provider: "OSM", externalId: "node/1" }] }, "src");
    index.add({ ...base, nameNormalized: "x", cnpj: "11222333000181" }, "cnpj");
    index.add({ ...base, nameNormalized: "y", domain: "a.com.br" }, "dom");
    index.add({ ...base, nameNormalized: "z", phone: "+551932345678" }, "tel");

    expect(index.match({ ...base, nameNormalized: "q", sources: [{ provider: "OSM", externalId: "node/1" }] })).toEqual({
      kind: "DUPLICATE",
      leadId: "src",
      reason: "SOURCE",
    });
    expect(index.match({ ...base, nameNormalized: "q", cnpj: "11222333000181" })).toMatchObject({ leadId: "cnpj", reason: "CNPJ" });
    expect(index.match({ ...base, nameNormalized: "q", domain: "a.com.br" })).toMatchObject({ leadId: "dom", reason: "DOMAIN" });
    // Mesmo domínio em outra cidade não é o mesmo lead.
    expect(index.match({ ...base, nameNormalized: "q", domain: "a.com.br", municipalityId: 3550308 })).toEqual({ kind: "NEW" });
    expect(index.match({ ...base, nameNormalized: "q", phone: "+551932345678" })).toMatchObject({ leadId: "tel", reason: "PHONE" });
    expect(index.match({ ...base })).toEqual({ kind: "POSSIBLE_DUPLICATE", leadId: "src" });
    expect(index.match({ ...base, municipalityId: null })).toEqual({ kind: "NEW" });
  });

  it("deduplica repetições dentro do próprio arquivo", () => {
    const plan = planLeadRestore(new LeadDedupIndex(), [
      { ...base, id: "a", cnpj: "11222333000181" },
      { ...base, id: "b", cnpj: "11222333000181" },
    ]);
    expect(plan.map((p) => p.match.kind)).toEqual(["NEW", "DUPLICATE"]);
  });
});

describe("campos e listas", () => {
  const current = { phone: "+5519", email: null, cnpj: null };
  const incoming = { phone: "+5511", email: "a@b.com", cnpj: null };
  const fields = ["phone", "email", "cnpj"] as const;

  it("KEEP não muda nada; FILL só vazios; REPLACE troca, mas vazio do arquivo nunca apaga", () => {
    expect(leadFieldPatch("KEEP", current, incoming, fields)).toEqual({});
    expect(leadFieldPatch("FILL", current, incoming, fields)).toEqual({ email: "a@b.com" });
    expect(leadFieldPatch("REPLACE", current, incoming, fields)).toEqual({ phone: "+5511", email: "a@b.com" });
  });

  it("união sem repetição mantém os atuais primeiro", () => {
    expect(unionValues(["a", "b"], ["b", "c"])).toEqual(["a", "b", "c"]);
  });

  it("só OWNER e ADMIN fazem backup", () => {
    expect((["OWNER", "ADMIN", "MEMBER", "VIEWER"] as const).map(canManageBackups)).toEqual([true, true, false, false]);
  });
});
