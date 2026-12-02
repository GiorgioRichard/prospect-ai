import { SERVICE_LABELS, type ServiceCode } from "@prospect-ai/domain";
import { Icon } from "@/components/icons/icon";
import { workTypeIcon } from "@/lib/work-types";

/**
 * Tipo de trabalho com ícone e rótulo visível (nunca só ícone). Cor do texto = tokens já AA nos dois temas.
 * `suggested`: borda tracejada e o texto "Sugerido" para não confundir com o que a pessoa marcou.
 */
export function WorkTypeChip({ code, suggested = false }: { readonly code: ServiceCode; readonly suggested?: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${
        suggested ? "border-dashed border-border-strong text-muted" : "border-transparent bg-primary-soft text-primary"
      }`}
    >
      <Icon name={workTypeIcon(code)} size={14} />
      {SERVICE_LABELS[code]}
    </span>
  );
}

/** Lista de tipos marcados ou, se não houver, a sugestão do sistema (rotulada). */
export function WorkTypeList({
  workTypes,
  suggested = [],
  emptyText = "—",
}: {
  readonly workTypes: readonly ServiceCode[];
  readonly suggested?: readonly ServiceCode[];
  readonly emptyText?: string;
}) {
  if (workTypes.length > 0) {
    return (
      <ul aria-label="Tipos de trabalho" className="flex flex-wrap gap-1">
        {workTypes.map((code) => (
          <li key={code}>
            <WorkTypeChip code={code} />
          </li>
        ))}
      </ul>
    );
  }
  if (suggested.length > 0) {
    return (
      <div className="flex flex-wrap items-center gap-1">
        <span className="text-xs text-muted">Sugerido:</span>
        <ul aria-label="Tipos de trabalho sugeridos" className="flex flex-wrap gap-1">
          {suggested.map((code) => (
            <li key={code}>
              <WorkTypeChip code={code} suggested />
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return <span className="text-muted">{emptyText}</span>;
}
