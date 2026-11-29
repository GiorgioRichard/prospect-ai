"use client";

import { useEffect, useRef } from "react";

const fmt = new Intl.NumberFormat("pt-BR");

/**
 * Número que sobe de 0 até o valor ao aparecer. O HTML do servidor já traz o valor final
 * (sem JS, leitores de tela e prefers-reduced-motion veem o número certo); a animação só
 * reescreve o texto no cliente. `aria-hidden` no texto animado e o valor real em sr-only.
 */
export function CountUp({ value, duration = 900 }: { readonly value: number; readonly duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || value === 0) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = fmt.format(Math.round(value * eased));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);

  return (
    <>
      <span ref={ref} aria-hidden className="tabular-nums">
        {fmt.format(value)}
      </span>
      <span className="sr-only">{fmt.format(value)}</span>
    </>
  );
}
