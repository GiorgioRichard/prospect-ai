import type { OverviewNumbers } from "@/lib/overview";
import { formatCount } from "@/lib/overview";

const HEIGHT = 160;
const MIN_BAR = 4;

function barClass(index: number, stage: string): string {
  if (index === 0) return "";
  return stage === "WON" ? "fill-primary" : "fill-primary/70";
}

/**
 * Funil por etapa. Barras em SVG com atributos (não `style`: passa pela CSP com nonce).
 * A primeira etapa (ainda não contatados) vem hachurada. As barras são decorativas; os números
 * estão em texto logo abaixo (colunas a partir de sm, lista horizontal no celular).
 */
export function FunnelChart({ funnel }: { readonly funnel: OverviewNumbers["funnel"] }) {
  const n = funnel.length;
  return (
    <div>
      <div className="hidden sm:block">
        <svg
          aria-hidden
          viewBox={`0 0 ${n * 100 - 8} ${HEIGHT}`}
          preserveAspectRatio="none"
          className="h-44 w-full"
        >
          <defs>
            <pattern
              id="funil-hachura"
              width="10"
              height="10"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <rect width="10" height="10" className="fill-primary-soft" />
              <line x1="0" y1="0" x2="0" y2="10" strokeWidth="4" className="stroke-primary/40" />
            </pattern>
          </defs>
          {funnel.map((f, i) => {
            const h = f.count === 0 ? MIN_BAR : Math.max(MIN_BAR, f.share * HEIGHT);
            return (
              <g key={f.stage}>
                <rect x={i * 100} y={0} width={92} height={HEIGHT} rx={8} className="fill-surface-2" />
                <rect
                  x={i * 100}
                  y={HEIGHT - h}
                  width={92}
                  height={h}
                  rx={8}
                  className={`grow-y ${barClass(i, f.stage)}`}
                  fill={i === 0 ? "url(#funil-hachura)" : undefined}
                />
              </g>
            );
          })}
        </svg>
        <ol className="mt-3 grid grid-cols-7 gap-2">
          {funnel.map((f) => (
            <li key={f.stage} className="min-w-0">
              <p className="text-lg font-semibold tabular-nums">{formatCount(f.count)}</p>
              <p className="truncate text-xs text-muted" title={f.label}>
                {f.label}
              </p>
            </li>
          ))}
        </ol>
      </div>

      <ol className="flex flex-col gap-3 sm:hidden">
        {funnel.map((f, i) => (
          <li key={f.stage} className="grid grid-cols-[6.5rem_minmax(0,1fr)_2.5rem] items-center gap-3">
            <span className="truncate text-sm text-muted">{f.label}</span>
            <svg aria-hidden viewBox="0 0 100 10" preserveAspectRatio="none" className="h-2.5 w-full">
              <rect width="100" height="10" rx="5" className="fill-surface-2" />
              <rect
                width={f.count === 0 ? 0 : Math.max(3, f.share * 100)}
                height="10"
                rx="5"
                className={`grow-x ${i === 0 ? "fill-primary/40" : barClass(i, f.stage)}`}
              />
            </svg>
            <span className="text-right text-sm font-semibold tabular-nums">{formatCount(f.count)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
