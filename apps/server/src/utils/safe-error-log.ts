const SECRET_ENV_NAME = /(?:API_KEY|ACCESS_TOKEN|AUTH_TOKEN|PASSWORD|SECRET)$/i;
export function redactSensitiveText(value: string): string {
  let result = value;
  for (const [name, secret] of Object.entries(process.env)) {
    if (SECRET_ENV_NAME.test(name) && secret && secret.length >= 4) {
      result = result.replaceAll(secret, "[REDACTED]");
    }
  }
  result = result
    .replace(/\bBearer\s+[^\s,;]+/gi, "Bearer [REDACTED]")
    .replace(/\b(?:sk|key)-[A-Za-z0-9_-]{8,}/g, "[REDACTED]")
    .replace(
      /(["']?(?:api[_-]?key|access[_-]?token|auth[_-]?token|password|secret)["']?\s*[:=]\s*["']?)[^\s,"';}]+/gi,
      "$1[REDACTED]",
    );
  return result.slice(0, 500);
}

export function safeErrorForLog(error: unknown): {
  name: string;
  message: string;
  code?: string;
} {
  if (!(error instanceof Error)) {
    return {
      name: "UnknownError",
      message: redactSensitiveText(String(error)),
    };
  }

  const code =
    "code" in error && typeof error.code === "string"
      ? error.code
      : undefined;
  return {
    name: error.name,
    message: redactSensitiveText(error.message),
    ...(code === undefined ? {} : { code }),
  };
}
