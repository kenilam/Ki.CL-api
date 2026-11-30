import 'dotenv/config';

function required(name: string): string {
  const value = process.env[name]?.trim();

  if (!value) {
    throw new Error(`${name} is not set in .env`);
  }

  return value;
}

function optional(name: string): string | undefined {
  return process.env[name]?.trim() || undefined;
}

export const PORT = Number(required('PORT'));
export const REGISTRY = required('REGISTRY');
export const KICL_CLIENT_KEY = required('KICL_CLIENT_KEY');
export const GRAPHQL_INTROSPECTION =
  optional('GRAPHQL_INTROSPECTION') === 'true';
export const TURNSTILE_SECRET_KEY = optional('TURNSTILE_SECRET_KEY');
export const TURNSTILE_HOSTNAMES = optional('TURNSTILE_HOSTNAMES');
export const K_SERVICE = optional('K_SERVICE');
