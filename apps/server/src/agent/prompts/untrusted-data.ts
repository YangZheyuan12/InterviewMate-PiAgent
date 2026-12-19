const LABEL_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/;

export function createUntrustedDataBlock(
  label: string,
  value: unknown,
): string {
  if (!LABEL_PATTERN.test(label)) {
    throw new Error("Untrusted data labels must be lowercase identifiers");
  }

  const closingMarker = `</interviewmate-untrusted-${label}>`;
  const serialized = JSON.stringify(value).replaceAll(
    closingMarker,
    `[escaped closing marker for ${label}]`,
  );

  return `<interviewmate-untrusted-${label}>\n${serialized}\n${closingMarker}`;
}
