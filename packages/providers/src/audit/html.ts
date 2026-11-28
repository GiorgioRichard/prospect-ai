import { Parser } from "htmlparser2";

export interface HeadSignals {
  readonly title: string | null;
  readonly description: string | null;
  readonly viewport: string | null;
  readonly robots: string | null;
  readonly canonical: string | null;
}

const MAX_TEXT = 300;

/**
 * Lê só o necessário do HTML (title e metas do head) com um parser tolerante a HTML malformado.
 * Atributos ficam limitados em tamanho; nada do conteúdo é executado.
 */
export function extractHeadSignals(html: string): HeadSignals {
  let title: string | null = null;
  let inTitle = false;
  let titleText = "";
  let description: string | null = null;
  let viewport: string | null = null;
  let robots: string | null = null;
  let canonical: string | null = null;
  let done = false;

  const parser = new Parser(
    {
      onopentag(name, attrs) {
        if (done) return;
        if (name === "body") {
          done = true;
          return;
        }
        if (name === "title" && title === null) {
          inTitle = true;
          titleText = "";
        } else if (name === "meta") {
          const key = (attrs["name"] ?? "").toLowerCase();
          const content = (attrs["content"] ?? "").trim().slice(0, MAX_TEXT);
          if (key === "description" && description === null) description = content;
          else if (key === "viewport" && viewport === null) viewport = content;
          else if (key === "robots" && robots === null) robots = content;
        } else if (name === "link" && canonical === null) {
          const rel = (attrs["rel"] ?? "").toLowerCase().split(/\s+/);
          if (rel.includes("canonical")) canonical = (attrs["href"] ?? "").trim().slice(0, MAX_TEXT) || null;
        }
      },
      ontext(text) {
        if (inTitle) titleText += text;
      },
      onclosetag(name) {
        if (name === "title" && inTitle) {
          inTitle = false;
          title = titleText.replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
        }
      },
    },
    { decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true },
  );
  parser.write(html);
  parser.end();
  return { title, description, viewport, robots, canonical };
}

/**
 * robots.txt bloqueia o site todo para qualquer robô? (grupo `User-agent: *` com `Disallow: /`
 * e sem `Allow: /`). Leitura simplificada e conservadora.
 */
export function robotsBlocksAll(robotsTxt: string): boolean {
  let inWildcardGroup = false;
  let groupHasRules = false;
  let disallowAll = false;
  let allowRoot = false;
  for (const rawLine of robotsTxt.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, "").trim();
    if (!line) continue;
    const [rawKey, ...rest] = line.split(":");
    const key = (rawKey ?? "").trim().toLowerCase();
    const value = rest.join(":").trim();
    if (key === "user-agent") {
      if (groupHasRules) {
        inWildcardGroup = false;
        groupHasRules = false;
      }
      if (value === "*") inWildcardGroup = true;
      continue;
    }
    if (key === "disallow" || key === "allow") {
      groupHasRules = true;
      if (!inWildcardGroup) continue;
      if (key === "disallow" && value === "/") disallowAll = true;
      if (key === "allow" && (value === "/" || value === "/*")) allowRoot = true;
    }
  }
  return disallowAll && !allowRoot;
}
