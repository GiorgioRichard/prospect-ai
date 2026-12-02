import { inputStyles } from "@/components/ui";

/**
 * Senha nova + confirmação, com a política dita antes de digitar (não depois do erro).
 * `minLength` vem do servidor (PASSWORD_MIN_LENGTH do domínio), para não levar o pacote ao navegador.
 */
export function NewPasswordFields({ idPrefix, minLength }: { readonly idPrefix: string; readonly minLength: number }) {
  const helpId = `${idPrefix}-password-help`;
  return (
    <>
      <div className="flex flex-col gap-2">
        <label htmlFor={`${idPrefix}-password`} className="text-sm font-medium">
          Senha nova
        </label>
        <input
          id={`${idPrefix}-password`}
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={minLength}
          required
          className={inputStyles}
          aria-describedby={helpId}
        />
        <p id={helpId} className="text-sm text-muted">
          Pelo menos {minLength} caracteres. Uma frase com palavras soltas é fácil de lembrar e difícil de
          adivinhar. Senhas comuns ou que já vazaram são recusadas.
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor={`${idPrefix}-password-confirmation`} className="text-sm font-medium">
          Repita a senha nova
        </label>
        <input
          id={`${idPrefix}-password-confirmation`}
          name="passwordConfirmation"
          type="password"
          autoComplete="new-password"
          required
          className={inputStyles}
        />
      </div>
    </>
  );
}
