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
export const KICL_CORE_URL = required('KICL_CORE_URL');
export const KICL_IDENTITY_URL = required('KICL_IDENTITY_URL');
export const KICL_I18N_URL = required('KICL_I18N_URL');
export const KICL_COLOR_SWATCHES_URL = required('KICL_COLOR_SWATCHES_URL');
export const KICL_NOTIFICATION_URL = required('KICL_NOTIFICATION_URL');
export const KICL_ARM_URL = required('KICL_ARM_URL');
export const KICL_KINETIC_LIGHT_URL = required('KICL_KINETIC_LIGHT_URL');
export const KICL_CLIENT_KEY = required('KICL_CLIENT_KEY');
export const GRAPHQL_INTROSPECTION =
  optional('GRAPHQL_INTROSPECTION') === 'true';
export const TURNSTILE_SECRET_KEY = optional('TURNSTILE_SECRET_KEY');
export const TURNSTILE_HOSTNAMES = optional('TURNSTILE_HOSTNAMES');
