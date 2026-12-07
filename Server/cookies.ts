export const NAMES = ['access_token', 'refresh_token', 'aud'] as const;

export type Name = (typeof NAMES)[number];

export type TokenSet = Record<Name, string>;

export function parse(
  header: string | null | undefined
): Partial<TokenSet> & Record<string, string> {
  const cookies: Record<string, string> = {};

  for (const part of header?.split(';') ?? []) {
    const eq = part.indexOf('=');
    const key = part.slice(0, eq).trim();

    if (eq !== -1 && key) {
      cookies[key] = decodeURIComponent(part.slice(eq + 1).trim());
    }
  }

  return cookies;
}
