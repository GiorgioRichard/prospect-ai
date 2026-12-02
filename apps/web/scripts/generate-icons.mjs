/**
 * Gera components/icons/line-md-data.ts com os ícones usados do Material Design Line (line-md,
 * MIT, Vjacheslav Trushkin). Roda à mão (`npm run icons -w @prospect-ai/web`) e o resultado é
 * versionado: o build não depende de rede nem de CDN (CSP connect-src 'self').
 *
 * As animações SMIL do line-md são "congeladas" no estado final: cada <animate fill="freeze">
 * vira o atributo final no elemento pai e animações em loop são removidas. Assim os ícones
 * respeitam prefers-reduced-motion e não distraem (docs/DESIGN-SYSTEM.md).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(import.meta.url);
const set = JSON.parse(readFileSync(require.resolve("@iconify-json/line-md/icons.json"), "utf8"));

/** Nome no app → nome no line-md. */
const ICONS = {
  home: "home",
  pilot: "gauge",
  radar: "lightbulb",
  search: "search",
  leads: "account",
  pipeline: "filter",
  messages: "chat",
  diagnostics: "document-list",
  review: "clipboard-check",
  settings: "cog",
  profiles: "briefcase",
  members: "person",
  suppression: "cancel",
  appearance: "paint-drop",
  sun: "sunny",
  moon: "moon",
  menu: "menu",
  close: "close",
  logout: "log-out",
  plus: "plus",
  chevronDown: "chevron-down",
  chevronRight: "chevron-right",
  arrowLeft: "arrow-left",
  alert: "alert",
  check: "confirm-circle",
  email: "email",
  phone: "phone",
  externalLink: "external-link",
  upload: "upload",
  download: "download",
  edit: "edit",
  workspace: "grid-3",
  calendar: "calendar",
  bell: "bell",
  send: "email-arrow-right",
  reply: "chat-round-dots",
  star: "star",
  mapMarker: "map-marker",
  list: "list-3",
  link: "link",
  help: "question-circle",
  arrowRight: "arrow-right",
  report: "document-report",
  trash: "trash",
  gauge: "speedometer",
  sidebar: "menu-fold-left",
  // Tipos de trabalho do lead (E18), um por grupo; ver docs/DESIGN-SYSTEM.md.
  workSite: "monitor",
  workSocial: "hash",
  workOnlineAds: "volume-high",
  workBranding: "pencil",
  workPrint: "file-document",
  workSoftware: "cellphone",
  workOther: "clipboard",
};

function resolveBody(name) {
  if (set.icons[name]) return set.icons[name].body;
  const alias = set.aliases?.[name];
  if (alias && !alias.hFlip && !alias.vFlip && !alias.rotate) return resolveBody(alias.parent);
  throw new Error(`ícone line-md não encontrado: ${name}`);
}

// Parser mínimo do SVG do line-md (elementos simples, atributos entre aspas duplas).
function parse(svg) {
  const root = { tag: "#root", attrs: {}, children: [] };
  const stack = [root];
  const re = /<(\/?)([a-zA-Z]+)([^>]*?)(\/?)>/g;
  let m;
  while ((m = re.exec(svg))) {
    const [, closing, tag, rawAttrs, selfClosing] = m;
    if (closing) {
      stack.pop();
      continue;
    }
    const attrs = {};
    for (const a of rawAttrs.matchAll(/([a-zA-Z:-]+)="([^"]*)"/g)) attrs[a[1]] = a[2];
    const node = { tag, attrs, children: [] };
    stack.at(-1).children.push(node);
    if (!selfClosing) stack.push(node);
  }
  return root;
}

const ANIMATIONS = new Set(["animate", "animateTransform", "animateMotion", "set"]);

function freeze(node) {
  for (const child of node.children) {
    if (!ANIMATIONS.has(child.tag)) continue;
    const { attributeName, fill, values, to } = child.attrs;
    if (child.tag === "set" || child.tag === "animate") {
      const final = to ?? values?.split(";").at(-1)?.trim();
      if (fill === "freeze" && attributeName && final !== undefined) node.attrs[attributeName] = final;
    }
  }
  node.children = node.children.filter((c) => !ANIMATIONS.has(c.tag));
  // Traço tracejado só servia para a animação de "desenhar".
  if (node.attrs["stroke-dashoffset"] === "0") {
    delete node.attrs["stroke-dashoffset"];
    delete node.attrs["stroke-dasharray"];
  }
  node.children.forEach(freeze);
}

function serialize(node) {
  if (node.tag === "#root") return node.children.map(serialize).join("");
  const attrs = Object.entries(node.attrs)
    .map(([k, v]) => ` ${k}="${v}"`)
    .join("");
  return node.children.length ? `<${node.tag}${attrs}>${node.children.map(serialize).join("")}</${node.tag}>` : `<${node.tag}${attrs}/>`;
}

const entries = Object.entries(ICONS).map(([key, name]) => {
  const tree = parse(resolveBody(name));
  freeze(tree);
  const body = serialize(tree);
  if (/<(animate|set)\b/.test(body)) throw new Error(`animação restante em ${name}`);
  return `  ${key}: ${JSON.stringify(body)},`;
});

const out = `/* Gerado por scripts/generate-icons.mjs — não editar à mão. */
/* Ícones: Material Design Line (line-md) por Vjacheslav Trushkin, licença MIT. */
/* https://github.com/cyberalien/line-md — animações congeladas no estado final. */

export const LINE_MD_ICONS = {
${entries.join("\n")}
} as const;

export type IconName = keyof typeof LINE_MD_ICONS;
`;
writeFileSync(resolve(import.meta.dirname, "../components/icons/line-md-data.ts"), out);

