/** Erro de provedor externo. `retryable` indica falha transitória (limite de taxa, timeout, 5xx). */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}
