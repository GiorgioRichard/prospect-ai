import { Icon } from "@/components/icons/icon";

/** Caminho SVG suave (curva monotônica simples) pelos pontos. */
export function smoothPath(points: ReadonlyArray<readonly [number, number]>): string {
  if (points.length === 0) return "";
  const [first, ...rest] = points;
  if (!first) return "";
  let d = `M${first[0].toFixed(2)},${first[1].toFixed(2)}`;
  let prev = first;
  for (const p of rest) {
    const mx = (prev[0] + p[0]) / 2;
    d += ` C${mx.toFixed(2)},${prev[1].toFixed(2)} ${mx.toFixed(2)},${p[1].toFixed(2)} ${p[0].toFixed(2)},${p[1].toFixed(2)}`;
    prev = p;
  }
  return d;
}

/**
 * Minigráfico de tendência (decorativo; o número e a variação estão em texto ao lado).
 * Atributos SVG apenas (CSP). A linha se desenha ao aparecer.
 */
export function Sparkline({ values, id }: { readonly values: readonly number[]; readonly id: string }) {
  const w = 120;
  const h = 36;
  const max = Math.max(1, ...values);
  const step = values.length > 1 ? w / (values.length - 1) : w;
  const points = values.map((v, i) => [i * step, h - 3 - (v / max) * (h - 8)] as const);
  const line = smoothPath(points);
  const area = `${line} L${w},${h} L0,${h} Z`;
  const gradient = `spark-${id}`;
  return (
    <svg aria-hidden viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-9 w-full overflow-visible">
      <defs>
        <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" className="[stop-color:var(--color-primary)]" stopOpacity="0.22" />
          <stop offset="100%" className="[stop-color:var(--color-primary)]" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gradient})`} className="fade-in" />
      <path
        d={line}
        pathLength={1}
        fill="none"
        strokeWidth="2"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
        className="draw stroke-primary"
      />
    </svg>
  );
}

/** Variação em pontos absolutos com seta e cor; o texto sempre explica (nunca só a cor). */
export function Delta({ value, suffix }: { readonly value: number; readonly suffix: string }) {
  const tone =
    value > 0 ? "bg-success-bg text-success" : value < 0 ? "bg-danger-bg text-danger" : "bg-surface-2 text-muted";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "±";
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted">
      <span className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-medium tabular-nums ${tone}`}>
        {value !== 0 ? (
          <Icon name="arrowRight" size={12} className={value > 0 ? "-rotate-45" : "rotate-45"} />
        ) : null}
        {sign}
        {Math.abs(value)}
      </span>
      {suffix}
    </span>
  );
}
