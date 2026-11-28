import {
  NICHES,
  NICHE_CODES,
  normalizeBrazilianPhone,
  normalizeCnpj,
  normalizeCompanyName,
  normalizeEmail,
  normalizeSearchText,
  normalizeWebsite,
  type NicheCode,
} from "@prospect-ai/domain";
import { parse } from "csv-parse/sync";

export const CSV_LIMITS = { maxBytes: 5 * 1024 * 1024, maxRows: 10_000 } as const;

/** Colunas aceitas no modelo de importação (docs/DATA-SOURCES.md). Outras são ignoradas. */
export const CSV_COLUMNS = [
  "nome",
  "cnpj",
  "site",
  "telefone",
  "email",
  "endereco",
  "numero",
  "bairro",
  "cep",
  "cidade",
  "uf",
  "nicho",
] as const;
export type CsvColumn = (typeof CSV_COLUMNS)[number];

const HEADER_ALIASES: Readonly<Record<string, CsvColumn>> = {
  "e-mail": "email",
  logradouro: "endereco",
  "n": "numero",
  "no": "numero",
  estado: "uf",
  municipio: "cidade",
};

const UFS = new Set([
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA",
  "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
]);

export class CsvFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CsvFileError";
  }
}

/** Linha válida e normalizada; a cidade ainda precisa ser resolvida contra a lista do IBGE. */
export interface CsvImportRow {
  readonly line: number;
  readonly name: string;
  readonly nameNormalized: string;
  readonly cnpj: string | null;
  readonly website: string | null;
  readonly domain: string | null;
  readonly phone: string | null;
  readonly email: string | null;
  readonly street: string | null;
  readonly houseNumber: string | null;
  readonly district: string | null;
  readonly postcode: string | null;
  readonly city: string | null;
  readonly uf: string | null;
  readonly niche: NicheCode | null;
}

export interface CsvRejectedRow {
  readonly line: number;
  readonly reasons: string[];
  /** Valores originais das colunas reconhecidas (para o relatório de rejeitadas). */
  readonly values: Partial<Record<CsvColumn, string>>;
}

export interface CsvParseResult {
  readonly encoding: "utf-8" | "windows-1252";
  readonly delimiter: ";" | ",";
  readonly columns: CsvColumn[];
  readonly ignoredColumns: string[];
  readonly totalRows: number;
  readonly rows: CsvImportRow[];
  readonly rejected: CsvRejectedRow[];
}

/** UTF-8 (com ou sem BOM); se não for UTF-8 válido, Windows-1252 (padrão do Excel no Brasil). */
export function decodeCsv(bytes: Uint8Array): { text: string; encoding: "utf-8" | "windows-1252" } {
  const body = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? bytes.subarray(3) : bytes;
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(body), encoding: "utf-8" };
  } catch {
    return { text: new TextDecoder("windows-1252").decode(body), encoding: "windows-1252" };
  }
}

/** Separador mais frequente fora de aspas na primeira linha (`;` no Excel em português). */
export function detectDelimiter(text: string): ";" | "," {
  let semicolons = 0;
  let commas = 0;
  let quoted = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && char === ";") semicolons++;
    else if (!quoted && char === ",") commas++;
    else if (!quoted && (char === "\n" || char === "\r")) break;
  }
  return commas > semicolons ? "," : ";";
}

function headerKey(raw: string): string {
  return normalizeSearchText(raw).replace(/[_\s.º°]+/g, "").replace(/^\uFEFF/, "");
}

/**
 * Células iniciadas por `=`, `@`, tabulação ou retorno podem virar fórmula em planilhas
 * (CSV injection). `+`/`-` só são aceitos em valores numéricos ou de telefone.
 */
export function isFormulaLike(value: string): boolean {
  if (/^[=@\t\r]/.test(value)) return true;
  if (/^[+-]/.test(value)) return !/^[+-]?[\d\s().-]+$/.test(value);
  return false;
}

const NICHE_BY_TEXT = new Map<string, NicheCode>();
for (const code of NICHE_CODES) {
  NICHE_BY_TEXT.set(code.toLowerCase(), code);
  NICHE_BY_TEXT.set(normalizeSearchText(NICHES[code].label), code);
}

export function parseCsvImport(bytes: Uint8Array): CsvParseResult {
  if (bytes.byteLength === 0) throw new CsvFileError("O arquivo está vazio.");
  if (bytes.byteLength > CSV_LIMITS.maxBytes) throw new CsvFileError("O arquivo passa de 5 MB.");

  const { text, encoding } = decodeCsv(bytes);
  const delimiter = detectDelimiter(text);
  let records: string[][];
  try {
    records = parse(text, {
      delimiter,
      relax_column_count: true,
      // Aspas dentro de campo sem aspas são comuns em planilhas; a linha segue para validação.
      relax_quotes: true,
      skip_empty_lines: true,
      trim: true,
      max_record_size: 64 * 1024,
    }) as string[][];
  } catch {
    throw new CsvFileError("Não foi possível ler o CSV (aspas ou separadores inconsistentes).");
  }

  const [header, ...data] = records;
  if (!header) throw new CsvFileError("O arquivo não tem cabeçalho.");
  if (data.length > CSV_LIMITS.maxRows) throw new CsvFileError("O arquivo passa de 10.000 linhas.");

  const columnIndex = new Map<CsvColumn, number>();
  const ignoredColumns: string[] = [];
  header.forEach((raw, index) => {
    const key = headerKey(raw);
    const column = (CSV_COLUMNS as readonly string[]).includes(key) ? (key as CsvColumn) : HEADER_ALIASES[key];
    if (column && !columnIndex.has(column)) columnIndex.set(column, index);
    else if (raw.trim()) ignoredColumns.push(raw.trim().slice(0, 60));
  });
  if (!columnIndex.has("nome")) throw new CsvFileError('O cabeçalho precisa ter a coluna "nome".');

  const rows: CsvImportRow[] = [];
  const rejected: CsvRejectedRow[] = [];

  data.forEach((record, index) => {
    const line = index + 2; // linha 1 é o cabeçalho
    const values: Partial<Record<CsvColumn, string>> = {};
    for (const [column, position] of columnIndex) {
      const value = (record[position] ?? "").trim();
      if (value) values[column] = value.slice(0, 500);
    }
    if (Object.keys(values).length === 0) return; // linha sem dados reconhecidos

    const reasons: string[] = [];
    for (const [column, value] of Object.entries(values)) {
      if (isFormulaLike(value) && !(column === "telefone" && normalizeBrazilianPhone(value))) {
        reasons.push(`${column}: conteúdo parecido com fórmula de planilha`);
      }
    }

    const name = values.nome ?? "";
    const nameNormalized = normalizeCompanyName(name);
    if (!name || !nameNormalized) reasons.push("nome: obrigatório");
    else if (name.length > 200) reasons.push("nome: mais de 200 caracteres");

    const cnpj = values.cnpj ? normalizeCnpj(values.cnpj) : null;
    if (values.cnpj && !cnpj) reasons.push("cnpj: inválido");
    const site = values.site ? normalizeWebsite(values.site) : null;
    if (values.site && !site) reasons.push("site: inválido");
    const phone = values.telefone ? normalizeBrazilianPhone(values.telefone) : null;
    if (values.telefone && !phone) reasons.push("telefone: inválido");
    const email = values.email ? normalizeEmail(values.email) : null;
    if (values.email && !email) reasons.push("email: inválido");
    const postcodeDigits = values.cep?.replace(/\D/g, "") ?? "";
    if (values.cep && postcodeDigits.length !== 8) reasons.push("cep: deve ter 8 dígitos");
    const uf = values.uf?.toUpperCase() ?? null;
    if (uf && !UFS.has(uf)) reasons.push("uf: inválida");
    if (values.cidade && !uf) reasons.push("uf: obrigatória quando há cidade");
    const niche = values.nicho ? (NICHE_BY_TEXT.get(normalizeSearchText(values.nicho)) ?? null) : null;
    if (values.nicho && !niche) reasons.push("nicho: fora do catálogo");

    if (reasons.length > 0) {
      rejected.push({ line, reasons, values });
      return;
    }
    rows.push({
      line,
      name,
      nameNormalized,
      cnpj,
      website: site?.website ?? null,
      domain: site?.domain ?? null,
      phone,
      email,
      street: values.endereco ?? null,
      houseNumber: values.numero ?? null,
      district: values.bairro ?? null,
      postcode: postcodeDigits || null,
      city: values.cidade ?? null,
      uf,
      niche,
    });
  });

  return {
    encoding,
    delimiter,
    columns: [...columnIndex.keys()],
    ignoredColumns,
    totalRows: rows.length + rejected.length,
    rows,
    rejected,
  };
}

/** Neutraliza valores que virariam fórmula ao abrir o relatório numa planilha. */
export function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[";\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** Relatório de linhas rejeitadas em CSV (separador `;`, UTF-8 com BOM para o Excel). */
export function buildRejectedReport(rejected: readonly CsvRejectedRow[]): string {
  const header = ["linha", "motivos", ...CSV_COLUMNS];
  const lines = rejected.map((row) =>
    [String(row.line), row.reasons.join(" | "), ...CSV_COLUMNS.map((c) => row.values[c] ?? "")].map(escapeCsvCell).join(";"),
  );
  return `\uFEFF${[header.join(";"), ...lines].join("\r\n")}\r\n`;
}

/** Modelo para download, com uma linha de exemplo fictícia. */
export function buildCsvTemplate(): string {
  const example = [
    "Empresa Exemplo",
    "11.222.333/0001-81",
    "www.exemplo.com.br",
    "(19) 3234-5678",
    "contato@exemplo.com.br",
    "Rua Exemplo",
    "100",
    "Centro",
    "13010-000",
    "Campinas",
    "SP",
    "Odontologia",
  ];
  return `\uFEFF${CSV_COLUMNS.join(";")}\r\n${example.map(escapeCsvCell).join(";")}\r\n`;
}
