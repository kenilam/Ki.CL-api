import { createLocalJWKSet, errors, jwtVerify, type JSONWebKeySet } from 'jose';

import type * as cookies from './cookies.js';
import * as gateway from './gateway.js';
import * as invoker from './invoker.js';

const ALGORITHM = 'EdDSA';
const TYPE = 'at+jwt';

export type Check = { sub: string } | 'missing' | 'expired' | 'invalid';

type Keys = ReturnType<typeof createLocalJWKSet>;

let keys: Promise<Keys> | undefined;

async function fetchKeys(): Promise<Keys> {
  const identity = gateway.service('identity');

  if (!identity?.jwks) {
    throw new Error('The registry has no identity record with a JWKS path.');
  }

  const response = await invoker.request({
    url: new URL(identity.jwks, identity.url),
  });

  if (!response.ok) {
    throw new Error(`Identity's JWKS answered ${response.status}.`);
  }

  return createLocalJWKSet((await response.json()) as JSONWebKeySet);
}

function load({ stale }: { stale?: Promise<Keys> }): Promise<Keys> {
  if (!keys || keys === stale) {
    keys = fetchKeys().catch((error: unknown) => {
      keys = undefined;
      throw error;
    });
  }

  return keys;
}

async function verify({
  token,
  stale,
}: {
  token: string;
  stale?: Promise<Keys>;
}): Promise<Check> {
  const current = load({ stale });
  const jwks = await current;

  try {
    const { payload } = await jwtVerify(token, jwks, {
      algorithms: [ALGORITHM],
      typ: TYPE,
      requiredClaims: ['sub', 'iat', 'exp'],
    });

    return { sub: payload.sub as string };
  } catch (error) {
    // A key the cached set doesn't have may be one identity added since it was fetched.
    if (error instanceof errors.JWKSNoMatchingKey && !stale) {
      return verify({ token, stale: current });
    }

    return error instanceof errors.JWTExpired ? 'expired' : 'invalid';
  }
}

export async function check({
  access_token,
}: Partial<Pick<cookies.TokenSet, 'access_token'>>): Promise<Check> {
  if (!access_token) {
    return 'missing';
  }

  return verify({ token: access_token });
}
