/** Converte o FormData do formulário de perfil no corpo da API (a validação fica no schema de contrato). */
export function readProfileForm(formData: FormData) {
  const strings = (key: string) => formData.getAll(key).filter((v): v is string => typeof v === "string");
  return {
    name: String(formData.get("name") ?? ""),
    services: strings("services"),
    niches: strings("niches"),
    municipalityIds: strings("municipalityIds").map((v) => Number(v)),
  };
}

/** Mensagem legível a partir dos erros de validação de contrato. */
export function describeProfileIssues(issues: readonly { path: readonly PropertyKey[] }[]): string {
  const fields = new Set(issues.map((i) => String(i.path[0] ?? "")));
  const labels: string[] = [];
  if (fields.has("name")) labels.push("nome (1 a 100 caracteres)");
  if (fields.has("services")) labels.push("ao menos um serviço");
  if (fields.has("niches")) labels.push("ao menos um nicho");
  if (fields.has("municipalityIds")) labels.push("ao menos uma cidade");
  return labels.length > 0 ? `Revise: ${labels.join(", ")}.` : "Revise os campos do formulário.";
}
