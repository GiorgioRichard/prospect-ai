import { LINE_MD_ICONS, type IconName } from "./line-md-data";

export type { IconName };

/**
 * Ícone do Material Design Line (line-md, MIT) em SVG inline, sem rede.
 * Decorativo por padrão (`aria-hidden`); passe `label` quando o ícone for o único conteúdo.
 * O corpo vem só do arquivo gerado (constante do build), nunca de dado do usuário.
 */
export function Icon({
  name,
  size = 20,
  label,
  className = "",
}: {
  readonly name: IconName;
  readonly size?: number;
  readonly label?: string;
  readonly className?: string;
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={`shrink-0 ${className}`}
      {...(label
        ? { role: "img", "aria-label": label }
        : { "aria-hidden": true, focusable: false })}
      dangerouslySetInnerHTML={{ __html: LINE_MD_ICONS[name] }}
    />
  );
}
