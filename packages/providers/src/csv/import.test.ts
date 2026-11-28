import { parse } from "csv-parse/sync";
import { describe, expect, it } from "vitest";
import {
  CsvFileError,
  buildCsvTemplate,
  buildRejectedReport,
  decodeCsv,
  detectDelimiter,
  escapeCsvCell,
  isFormulaLike,
  parseCsvImport,
} from "./import.js";

const utf8 = (text: string) => new TextEncoder().encode(text);

describe("decodificação e separador", () => {
  it("aceita UTF-8 com BOM e cai para Windows-1252 quando não é UTF-8", () => {
    expect(decodeCsv(utf8("\uFEFFnome\nClínica"))).toEqual({ text: "nome\nClínica", encoding: "utf-8" });
    const latin1 = Uint8Array.from([0x6e, 0x6f, 0x6d, 0x65, 0x0a, 0x43, 0x6c, 0xed, 0x6e, 0x69, 0x63, 0x61]);
    expect(decodeCsv(latin1)).toEqual({ text: "nome\nClínica", encoding: "windows-1252" });
  });

  it("detecta ; e , ignorando separadores entre aspas", () => {
    expect(detectDelimiter("nome;cidade\nA;B")).toBe(";");
    expect(detectDelimiter('nome,"cidade; uf"\nA,B')).toBe(",");
  });
});

describe("fórmulas (CSV injection)", () => {
  it.each(["=1+1", "@SUM(A1)", "\t=x", "+cmd|' /C calc'!A0", "-2+3+cmd"])("bloqueia %j", (value) => {
    expect(isFormulaLike(value)).toBe(true);
  });

  it.each(["+55 19 3234-5678", "-10", "Clínica", "100"])("permite %j", (value) => {
    expect(isFormulaLike(value)).toBe(false);
  });

  it("escapa valores perigosos ao gerar o relatório", () => {
    expect(escapeCsvCell("=HYPERLINK(x)")).toBe("'=HYPERLINK(x)");
    expect(escapeCsvCell('a;"b"')).toBe('"a;""b"""');
  });
});

describe("parseCsvImport", () => {
  const header = "Nome;CNPJ;Site;Telefone;E-mail;Endereço;Número;Bairro;CEP;Cidade;UF;Nicho;Observação\n";

  it("normaliza linhas válidas, aceita rótulos de nicho e avisa colunas ignoradas", () => {
    const result = parseCsvImport(
      utf8(
        header +
          "Clínica Sorriso LTDA;11.222.333/0001-81;www.sorriso.com.br;(19) 3234-5678;Contato@Sorriso.com.br;Rua A;10;Centro;13010-000;Campinas;sp;Odontologia;cliente antigo\n" +
          "Padaria Pão Bom;;;;;;;;;;;CAFES_BAKERIES;\n",
      ),
    );
    expect(result).toMatchObject({ encoding: "utf-8", delimiter: ";", totalRows: 2, ignoredColumns: ["Observação"] });
    expect(result.rejected).toEqual([]);
    expect(result.rows[0]).toMatchObject({
      line: 2,
      nameNormalized: "clinica sorriso",
      cnpj: "11222333000181",
      domain: "sorriso.com.br",
      phone: "+551932345678",
      email: "contato@sorriso.com.br",
      postcode: "13010000",
      city: "Campinas",
      uf: "SP",
      niche: "DENTISTRY",
    });
    expect(result.rows[1]).toMatchObject({ niche: "CAFES_BAKERIES", city: null, uf: null });
  });

  it("rejeita linhas com motivos e guarda os valores originais", () => {
    const result = parseCsvImport(
      utf8(
        "nome,cnpj,telefone,cidade,uf,nicho\n" +
          "=HYPERLINK(\"http://x\"),,,,,\n" +
          "Empresa B,11.222.333/0001-82,123,Campinas,,Tatuagem\n" +
          ",,,,,LAW\n",
      ),
    );
    expect(result.rows).toEqual([]);
    expect(result.rejected.map((r) => r.line)).toEqual([2, 3, 4]);
    expect(result.rejected[0]?.reasons).toContain("nome: conteúdo parecido com fórmula de planilha");
    expect(result.rejected[1]?.reasons).toEqual([
      "cnpj: inválido",
      "telefone: inválido",
      "uf: obrigatória quando há cidade",
      "nicho: fora do catálogo",
    ]);
    expect(result.rejected[2]?.reasons).toEqual(["nome: obrigatório"]);
    expect(result.rejected[1]?.values).toMatchObject({ nome: "Empresa B", cnpj: "11.222.333/0001-82" });
  });

  it("erros de arquivo: vazio, sem coluna nome, grande demais, linhas demais", () => {
    expect(() => parseCsvImport(new Uint8Array())).toThrow(CsvFileError);
    expect(() => parseCsvImport(utf8("empresa;cidade\nA;B"))).toThrow(/coluna "nome"/);
    expect(() => parseCsvImport(new Uint8Array(5 * 1024 * 1024 + 1))).toThrow(/5 MB/);
    const many = "nome\n" + Array.from({ length: 10_001 }, (_, i) => `Empresa ${i}`).join("\n");
    expect(() => parseCsvImport(utf8(many))).toThrow(/10.000 linhas/);
  });

  it("relatório de rejeitadas é um CSV válido e sem fórmulas ativas", () => {
    const { rejected } = parseCsvImport(utf8('nome;telefone\n=cmd;abc\n"Empresa; com ponto e vírgula";1\n'));
    const report = buildRejectedReport(rejected);
    const records = parse(report.replace(/^\uFEFF/, ""), { delimiter: ";" }) as string[][];
    expect(records[0]?.slice(0, 3)).toEqual(["linha", "motivos", "nome"]);
    expect(records[1]?.[2]).toBe("'=cmd");
    expect(records[2]?.[2]).toBe("Empresa; com ponto e vírgula");
  });

  it("o modelo para download é aceito pelo próprio importador", () => {
    const result = parseCsvImport(utf8(buildCsvTemplate()));
    expect(result.rejected).toEqual([]);
    expect(result.rows).toHaveLength(1);
  });
});
