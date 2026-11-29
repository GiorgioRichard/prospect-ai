"use client";

import type { ActivityWeek } from "@prospect-ai/contracts";
import { useEffect, useId, useRef, useState } from "react";
import { smoothPath } from "@/components/charts";

type Metric = "newLeads" | "contacted" | "replied" | "won";

const METRICS: ReadonlyArray<{ key: Metric; label: string }> = [
  { key: "newLeads", label: "Leads novos" },
  { key: "contacted", label: "Contatados" },
  { key: "replied", label: "Responderam" },
  { key: "won", label: "Clientes" },
];

const dayMonth = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", timeZone: "UTC" });
const weekLabel = (start: string) => dayMonth.format(new Date(`${start}T00:00:00Z`)).replace(".", "");

const HEIGHT = 220;
const PAD = { top: 16, right: 12, bottom: 28, left: 32 };

/**
 * Gráfico de área da atividade semanal. Mede a largura real (ResizeObserver) para desenhar sem
 * distorcer texto; tudo por atributos SVG (CSP). Ponteiro ou setas mostram o valor de cada semana;
 * os mesmos números estão numa tabela para leitores de tela.
 */
export function ActivityChart({ weeks }: { readonly weeks: readonly ActivityWeek[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [metric, setMetric] = useState<Metric>("newLeads");
  const [hover, setHover] = useState<number | null>(null);
  const id = useId().replace(/:/g, "");

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => entry && setWidth(Math.max(280, entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const values = weeks.map((w) => w[metric]);
  const max = Math.max(4, ...values);
  const niceMax = Math.ceil(max / 4) * 4;
  const innerW = width - PAD.left - PAD.right;
  const innerH = HEIGHT - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (weeks.length > 1 ? (i / (weeks.length - 1)) * innerW : innerW / 2);
  const y = (v: number) => PAD.top + innerH - (v / niceMax) * innerH;
  const points = values.map((v, i) => [x(i), y(v)] as const);
  const line = smoothPath(points);
  const area = `${line} L${x(weeks.length - 1)},${PAD.top + innerH} L${x(0)},${PAD.top + innerH} Z`;
  const ticks = [0, niceMax / 4, niceMax / 2, (3 * niceMax) / 4, niceMax];
  const total = values.reduce((a, b) => a + b, 0);
  const current = hover ?? weeks.length - 1;
  const label = METRICS.find((m) => m.key === metric)?.label ?? "";

  const pick = (clientX: number) => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect || weeks.length === 0) return;
    const rel = clientX - rect.left - PAD.left;
    const i = Math.round((rel / innerW) * (weeks.length - 1));
    setHover(Math.max(0, Math.min(weeks.length - 1, i)));
  };

  const tipX = Math.min(Math.max(x(current), PAD.left + 60), width - PAD.right - 60);
  const week = weeks[current];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[1.75rem] leading-none font-semibold tabular-nums">{total.toLocaleString("pt-BR")}</p>
          <p className="mt-1 text-xs text-muted">
            {label} nas últimas {weeks.length} semanas
          </p>
        </div>
        <div role="radiogroup" aria-label="Indicador do gráfico" className="inline-flex rounded-lg border border-border bg-surface-2 p-0.5">
          {METRICS.map((m) => (
            <button
              key={m.key}
              type="button"
              role="radio"
              aria-checked={metric === m.key}
              onClick={() => setMetric(m.key)}
              className={`min-h-9 rounded-md px-2.5 text-xs font-medium transition-colors ${
                metric === m.key ? "bg-surface text-text shadow-[var(--shadow-card)] ring-1 ring-border" : "text-muted hover:text-text"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      <div
        ref={box}
        tabIndex={0}
        role="group"
        aria-roledescription="gráfico"
        aria-label={`${label} por semana. Use as setas para ver cada semana.`}
        onPointerMove={(e) => pick(e.clientX)}
        onPointerLeave={() => setHover(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") setHover(Math.max(0, current - 1));
          if (e.key === "ArrowRight") setHover(Math.min(weeks.length - 1, current + 1));
        }}
        onBlur={() => setHover(null)}
        className="relative w-full touch-pan-y rounded-lg"
      >
        <svg width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} className="block max-w-full" aria-hidden>
          <defs>
            <linearGradient id={`area-${id}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" className="[stop-color:var(--color-primary)]" stopOpacity="0.28" />
              <stop offset="100%" className="[stop-color:var(--color-primary)]" stopOpacity="0" />
            </linearGradient>
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={PAD.left}
                x2={width - PAD.right}
                y1={y(t)}
                y2={y(t)}
                strokeDasharray="3 4"
                className="stroke-border"
              />
              <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" className="fill-muted text-[10px] tabular-nums">
                {t}
              </text>
            </g>
          ))}
          {weeks.map((w, i) =>
            i % (weeks.length > 10 ? 2 : 1) === 0 || i === weeks.length - 1 ? (
              <text
                key={w.start}
                x={x(i)}
                y={HEIGHT - 8}
                textAnchor={i === weeks.length - 1 ? "end" : i === 0 ? "start" : "middle"}
                className="fill-muted text-[10px]"
              >
                {i === weeks.length - 1 ? "Esta semana" : weekLabel(w.start)}
              </text>
            ) : null,
          )}
          <path key={`a-${metric}`} d={area} fill={`url(#area-${id})`} className="fade-in" />
          <path
            key={`l-${metric}`}
            d={line}
            pathLength={1}
            fill="none"
            strokeWidth="2.5"
            strokeLinecap="round"
            className="draw stroke-primary"
          />
          {weeks.length > 0 ? (
            <g>
              <line
                x1={x(current)}
                x2={x(current)}
                y1={PAD.top}
                y2={PAD.top + innerH}
                className={`stroke-primary/40 transition-opacity ${hover === null ? "opacity-0" : "opacity-100"}`}
              />
              <circle cx={x(current)} cy={y(values[current] ?? 0)} r="9" className="fill-primary/15" />
              <circle
                cx={x(current)}
                cy={y(values[current] ?? 0)}
                r="4.5"
                strokeWidth="2.5"
                className="fill-surface stroke-primary"
              />
            </g>
          ) : null}
          {hover !== null && week ? (
            <g transform={`translate(${tipX - 58}, ${Math.max(2, y(values[current] ?? 0) - 54)})`} className="pop">
              <rect width="116" height="40" rx="8" className="fill-text" />
              <text x="10" y="16" className="fill-surface text-[10px] opacity-80">
                Semana de {weekLabel(week.start)}
              </text>
              <text x="10" y="31" className="fill-surface text-xs font-semibold">
                {values[current]} {label.toLowerCase()}
              </text>
            </g>
          ) : null}
        </svg>
      </div>

      <table className="sr-only">
        <caption>{label} por semana</caption>
        <thead>
          <tr>
            <th scope="col">Semana</th>
            <th scope="col">{label}</th>
          </tr>
        </thead>
        <tbody>
          {weeks.map((w) => (
            <tr key={w.start}>
              <td>{weekLabel(w.start)}</td>
              <td>{w[metric]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
