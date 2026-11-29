/** Esqueleto mostrado enquanto a tela carrega (Doherty: resposta visual imediata). */
export default function Loading() {
  return (
    <div className="flex flex-col gap-6" role="status" aria-label="Carregando">
      <div className="flex flex-col gap-2">
        <div className="skeleton h-4 w-40" />
        <div className="skeleton h-9 w-64" />
        <div className="skeleton h-4 w-80 max-w-full" />
      </div>
      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="rounded-2xl border border-border bg-surface p-5">
            <div className="skeleton h-4 w-24" />
            <div className="skeleton mt-4 h-8 w-20" />
            <div className="skeleton mt-4 h-3 w-32" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <div className="rounded-2xl border border-border bg-surface p-5">
          <div className="skeleton h-5 w-48" />
          <div className="skeleton mt-6 h-52 w-full" />
        </div>
        <div className="rounded-2xl border border-border bg-surface p-5">
          <div className="skeleton h-5 w-40" />
          {[0, 1, 2].map((i) => (
            <div key={i} className="skeleton mt-4 h-10 w-full" />
          ))}
        </div>
      </div>
      <span className="sr-only">Carregando…</span>
    </div>
  );
}
