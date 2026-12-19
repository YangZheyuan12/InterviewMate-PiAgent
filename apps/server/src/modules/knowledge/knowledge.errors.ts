export class KnowledgeDomainError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly statusCode: number,
    options: ErrorOptions = {},
  ) {
    super(message, options);
    this.name = "KnowledgeDomainError";
  }
}
