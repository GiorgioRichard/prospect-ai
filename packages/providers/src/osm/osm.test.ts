import { describe, expect, it, vi } from "vitest";
import { ProviderError } from "../errors.js";
import { createOverpassClient } from "./client.js";
import { toBusinessCandidate } from "./mapping.js";
import { buildOverpassQuery } from "./query.js";

const CAMPINAS = 3509502;

const FIXTURE = {
  elements: [
    {
      type: "node",
      id: 101,
      lat: -22.9,
      lon: -47.06,
      tags: {
        name: "Clínica Sorriso LTDA",
        amenity: "dentist",
        website: "www.sorriso.com.br",
        phone: "(19) 3234-5678",
        "addr:street": "Rua A",
        "addr:housenumber": "10",
        operator: "Fulano de Tal",
        "contact:mobile": "+55 19 99999-0000",
        "ref:vatin": "11.222.333/0001-81",
      },
    },
    { type: "way", id: 202, center: { lat: -22.91, lon: -47.07 }, tags: { name: "Odonto Centro", healthcare: "dentist" } },
    { type: "node", id: 303, lat: -22.92, lon: -47.08, tags: { amenity: "dentist" } },
    { type: "node", id: 101, lat: -22.9, lon: -47.06, tags: { name: "Clínica Sorriso LTDA" } },
  ],
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("buildOverpassQuery", () => {
  it("monta consulta por código IBGE e tags com nome", () => {
    const q = buildOverpassQuery({ ibgeCode: CAMPINAS, tags: [{ key: "amenity", value: "dentist" }], limit: 50 });
    expect(q).toContain('area["IBGE:GEOCODIGO"="3509502"]');
    expect(q).toContain('nwr(area.city)["amenity"="dentist"]["name"];');
    expect(q).toContain("out center qt 50;");
  });

  it("rejeita entradas que permitiriam injeção na consulta", () => {
    expect(() => buildOverpassQuery({ ibgeCode: 12, tags: [{ key: "amenity", value: "x" }], limit: 1 })).toThrow();
    expect(() =>
      buildOverpassQuery({ ibgeCode: CAMPINAS, tags: [{ key: "amenity", value: 'x"];out;' }], limit: 1 }),
    ).toThrow();
    expect(() => buildOverpassQuery({ ibgeCode: CAMPINAS, tags: [], limit: 1 })).toThrow();
  });
});

describe("toBusinessCandidate", () => {
  it("normaliza campos e descarta tags que podem identificar pessoas", () => {
    const candidate = toBusinessCandidate(FIXTURE.elements[0] as never, "DENTISTRY", CAMPINAS);
    expect(candidate).toMatchObject({
      externalId: "node/101",
      license: "ODbL-1.0",
      name: "Clínica Sorriso LTDA",
      nameNormalized: "clinica sorriso",
      domain: "sorriso.com.br",
      phone: "+551932345678",
      street: "Rua A",
      houseNumber: "10",
      latitude: -22.9,
      cnpj: "11222333000181",
    });
    expect(candidate?.attributes).not.toHaveProperty("operator");
    expect(candidate?.attributes).not.toHaveProperty("contact:mobile");
  });

  it("usa o centro de vias e ignora elementos sem nome", () => {
    expect(toBusinessCandidate(FIXTURE.elements[1] as never, "DENTISTRY", CAMPINAS)?.latitude).toBe(-22.91);
    expect(toBusinessCandidate(FIXTURE.elements[2] as never, "DENTISTRY", CAMPINAS)).toBeNull();
  });
});

describe("createOverpassClient", () => {
  const options = { endpoint: "https://overpass.test/api/interpreter", userAgent: "teste/1.0" };

  it("envia User-Agent, remove duplicados e usa cache", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json(200, FIXTURE));
    const client = createOverpassClient({ ...options, fetchImpl });
    const first = await client.search({ municipalityId: CAMPINAS, niche: "DENTISTRY", limit: 50 });
    const second = await client.search({ municipalityId: CAMPINAS, niche: "DENTISTRY", limit: 50 });

    expect(first.map((c) => c.externalId)).toEqual(["node/101", "way/202"]);
    expect(second).toBe(first);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const init = fetchImpl.mock.calls[0]?.[1];
    expect(init?.headers).toMatchObject({ "User-Agent": "teste/1.0" });
    expect(String(init?.body)).toContain("data=");
  });

  it("cache expira após o TTL", async () => {
    let clock = 0;
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => json(200, FIXTURE));
    const client = createOverpassClient({ ...options, fetchImpl, cacheTtlMs: 1000, now: () => clock });
    await client.search({ municipalityId: CAMPINAS, niche: "DENTISTRY", limit: 50 });
    clock = 2000;
    await client.search({ municipalityId: CAMPINAS, niche: "DENTISTRY", limit: 50 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it.each([
    [json(429, {}), true],
    [json(504, {}), true],
    [json(400, {}), false],
    [json(200, { elements: [], remark: "runtime error: Query timed out" }), true],
    [new Response("<html>", { status: 200 }), true],
  ])("classifica erro do provedor (%#)", async (response, retryable) => {
    const client = createOverpassClient({ ...options, fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(response) });
    const error = await client.search({ municipalityId: CAMPINAS, niche: "LAW", limit: 10 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderError);
    expect((error as ProviderError).retryable).toBe(retryable);
  });

  it("falha de rede é transitória e não envenena consultas seguintes", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(json(200, FIXTURE));
    const client = createOverpassClient({ ...options, fetchImpl });
    await expect(client.search({ municipalityId: CAMPINAS, niche: "LAW", limit: 10 })).rejects.toMatchObject({
      retryable: true,
    });
    await expect(client.search({ municipalityId: CAMPINAS, niche: "LAW", limit: 10 })).resolves.toHaveLength(2);
  });
});
