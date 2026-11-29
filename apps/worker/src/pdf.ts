import type { DiagnosticContent } from "@prospect-ai/domain";
import PDFDocument from "pdfkit";

const dateFmt = new Intl.DateTimeFormat("pt-BR", { dateStyle: "long", timeZone: "America/Sao_Paulo" });
const shortDate = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" });
const READING_TEXT = { issue: "Ponto de atenção", ok: "Sem problema", unknown: "Não verificado" } as const;
const COLORS = { text: "#1f2933", muted: "#52606d", issue: "#b42318", ok: "#1a7f37", line: "#d9e2ec" } as const;

/**
 * Monta o PDF do diagnóstico a partir do snapshot (ADR-010). Só texto puro: sem HTML,
 * sem imagens externas e sem links ativos, para não carregar conteúdo de terceiros.
 */
export function renderDiagnosticPdf(content: DiagnosticContent): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margins: { top: 56, bottom: 56, left: 56, right: 56 },
      info: {
        Title: `Diagnóstico digital — ${content.leadName}`,
        Author: content.workspaceName,
        Producer: "Prospect AI",
        CreationDate: new Date(content.generatedAt),
      },
    });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const rule = () => {
      const y = doc.y + 6;
      doc.moveTo(doc.page.margins.left, y).lineTo(doc.page.margins.left + width, y).strokeColor(COLORS.line).lineWidth(1).stroke();
      doc.moveDown(1);
    };

    // Capa
    doc.fillColor(COLORS.muted).font("Helvetica").fontSize(10).text(content.workspaceName.toUpperCase(), { characterSpacing: 1 });
    doc.moveDown(0.5);
    doc.fillColor(COLORS.text).font("Helvetica-Bold").fontSize(22).text("Diagnóstico digital");
    doc.font("Helvetica").fontSize(16).text(content.leadName);
    doc.moveDown(0.5);
    doc.fillColor(COLORS.muted).fontSize(10);
    const meta = [
      content.website ? `Site: ${content.website}` : null,
      content.city ? `Cidade: ${content.city}` : null,
      `Gerado em ${dateFmt.format(new Date(content.generatedAt))} · versão ${content.version}`,
    ].filter((v): v is string => v !== null);
    for (const line of meta) doc.text(line);
    rule();

    // Resumo
    doc.fillColor(COLORS.text).font("Helvetica-Bold").fontSize(13).text("Resumo");
    doc.moveDown(0.3);
    doc.font("Helvetica").fontSize(11);
    doc.text(
      content.issues > 0
        ? `Verificamos ${content.findings.length} sinais técnicos do site e encontramos ${content.issues} ${content.issues === 1 ? "ponto de atenção" : "pontos de atenção"}. Cada item abaixo traz o que foi observado, a fonte e a data.`
        : `Verificamos ${content.findings.length} sinais técnicos do site e não encontramos pontos de atenção entre eles.`,
      { width },
    );
    rule();

    // Achados
    doc.font("Helvetica-Bold").fontSize(13).fillColor(COLORS.text).text("O que verificamos");
    doc.moveDown(0.5);
    for (const f of content.findings) {
      if (doc.y > doc.page.height - doc.page.margins.bottom - 110) doc.addPage();
      doc.font("Helvetica-Bold").fontSize(11).fillColor(COLORS.text).text(f.label, { continued: true });
      doc
        .font("Helvetica")
        .fillColor(f.reading === "issue" ? COLORS.issue : f.reading === "ok" ? COLORS.ok : COLORS.muted)
        .text(`  ·  ${READING_TEXT[f.reading]}`);
      doc.fillColor(COLORS.text).fontSize(10.5).text(f.observed, { width });
      if (f.recommendation) {
        doc.moveDown(0.2);
        doc.font("Helvetica-Oblique").text(`Sugestão: ${f.recommendation}`, { width });
        doc.font("Helvetica");
      }
      doc.moveDown(0.2);
      doc.fillColor(COLORS.muted).fontSize(8.5);
      const source = [
        f.sourceUrl ? `Fonte: ${f.sourceUrl}` : null,
        `observado em ${shortDate.format(new Date(f.observedAt))}`,
        f.verifiedAt ? `conferido por uma pessoa em ${shortDate.format(new Date(f.verifiedAt))}` : null,
        `método ${f.methodologyVersion}`,
      ]
        .filter(Boolean)
        .join(" · ");
      doc.text(source, { width });
      doc.moveDown(0.8);
    }
    rule();

    // Aviso
    doc.fillColor(COLORS.muted).font("Helvetica").fontSize(8.5);
    doc.text(
      "Este diagnóstico descreve sinais técnicos públicos observados na página inicial e no robots.txt do site, conferidos por uma pessoa, " +
        "nas datas indicadas. Não avalia conteúdo, design ou resultados comerciais e não é garantia de desempenho em buscadores. " +
        `Modelo ${content.templateVersion}.`,
      { width },
    );
    doc.end();
  });
}
