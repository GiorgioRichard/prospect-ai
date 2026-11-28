import type { OsmTag } from "@prospect-ai/domain";

const TAG_PATTERN = /^[a-z_:]+$/;

export interface OverpassQueryInput {
  /** Código IBGE de 7 dígitos (tag IBGE:GEOCODIGO das relações de municípios no OSM). */
  readonly ibgeCode: number;
  readonly tags: readonly OsmTag[];
  readonly limit: number;
  readonly timeoutSeconds?: number;
}

/**
 * Consulta Overpass QL para estabelecimentos nomeados de um município.
 * Entradas vêm de catálogos internos, mas são validadas para não permitir injeção na consulta.
 */
export function buildOverpassQuery(input: OverpassQueryInput): string {
  if (!Number.isInteger(input.ibgeCode) || input.ibgeCode < 1000000 || input.ibgeCode > 9999999) {
    throw new RangeError("Código IBGE inválido");
  }
  if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 5000) {
    throw new RangeError("Limite inválido");
  }
  if (input.tags.length === 0) throw new RangeError("Informe ao menos uma tag");
  for (const tag of input.tags) {
    if (!TAG_PATTERN.test(tag.key) || !TAG_PATTERN.test(tag.value)) throw new RangeError("Tag OSM inválida");
  }
  const timeout = input.timeoutSeconds ?? 90;
  const selectors = input.tags.map((t) => `  nwr(area.city)["${t.key}"="${t.value}"]["name"];`).join("\n");
  return [
    `[out:json][timeout:${timeout}];`,
    `area["IBGE:GEOCODIGO"="${input.ibgeCode}"]["boundary"="administrative"]->.city;`,
    "(",
    selectors,
    ");",
    `out center qt ${input.limit};`,
  ].join("\n");
}
