import type * as cookies from './cookies.js';
import * as gateway from './gateway.js';
import * as invoker from './invoker.js';

type Kind = 'anon' | 'user';

async function post<Result>({
  path,
  body,
}: {
  path: string;
  body: object;
}): Promise<Result> {
  const identity = gateway.service('identity');

  if (!identity) {
    throw new Error('The registry has no identity record.');
  }

  const response = await invoker.request({
    url: new URL(path, identity.url),
    body,
  });

  if (!response.ok) {
    throw new Error(`Identity answered ${response.status} to ${path}.`);
  }

  return (await response.json()) as Result;
}

/** A new anonymous token set. Identity deletes the session of `replace`, a refresh token, first. */
export function issue({
  replace,
}: {
  replace?: cookies.TokenSet['refresh_token'];
}): Promise<cookies.TokenSet> {
  return post({ path: '/internal/sessions', body: { replace } });
}

/** The kind of the live session a refresh token belongs to, or null when it has expired or was never issued. */
export async function kind({
  refresh_token,
}: Pick<cookies.TokenSet, 'refresh_token'>): Promise<Kind | null> {
  const result = await post<{ kind: Kind | null }>({
    path: '/internal/sessions/kind',
    body: { refresh_token },
  });

  return result.kind;
}
