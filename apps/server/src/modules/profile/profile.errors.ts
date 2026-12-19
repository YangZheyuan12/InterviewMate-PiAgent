export class ProfileDomainError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly statusCode: number,
    options: ErrorOptions = {},
  ) {
    super(message, options);
    this.name = "ProfileDomainError";
  }
}
export function invalidUpload(code: string, message: string): ProfileDomainError {
  return new ProfileDomainError(code, message, code === "UNSUPPORTED_FILE" ? 415 : 422);
}
