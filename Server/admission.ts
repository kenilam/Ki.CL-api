import { getOperationAST, Kind, parse } from 'graphql';

import * as cookies from './cookies.js';
import * as sessions from './sessions.js';
import * as tokens from './tokens.js';
import * as turnstile from './turnstile.js';

type Refusal = {
  ok: false;
  code: 'CAPTCHA_REQUIRED' | 'UNAUTHORIZED';
  message: string;
  status: 401 | 403;
  clear: boolean;
};

export type Admission =
  { ok: true; cookie: string; setCookies: string[]; issued: boolean } | Refusal;

const CAPTCHA_REQUIRED: Refusal = {
  ok: false,
  code: 'CAPTCHA_REQUIRED',
  message: 'Confirm you are human to continue.',
  status: 403,
  clear: false,
};

const UNAUTHORIZED: Refusal = {
  ok: false,
  code: 'UNAUTHORIZED',
  message: 'Your session has ended. Sign in again.',
  status: 401,
  clear: true,
};

/**
 * Whether every root field the request asks for runs without a session. Their
 * services mark them `@sessionless`, such as the words the host loads before
 * its first page.
 */
export function sessionless({
  fields: marked,
  operationName,
  query,
}: {
  fields: Set<string>;
  operationName?: string | null;
  query?: string | null;
}): boolean {
  if (!query || !marked.size) {
    return false;
  }

  try {
    const fields = (
      getOperationAST(parse(query), operationName)?.selectionSet.selections ??
      []
    )
      .filter((selection) => {
        return (
          selection.kind === Kind.FIELD && selection.name.value !== '__typename'
        );
      })
      .map((selection) => {
        return selection.kind === Kind.FIELD ? selection.name.value : '';
      });

    return (
      fields.length > 0 &&
      fields.every((field) => {
        return marked.has(field);
      })
    );
  } catch {
    return false;
  }
}

async function issue({
  incoming,
  turnstileToken,
  replace,
}: Parameters<typeof sessions.issue>[0] & {
  incoming: ReturnType<typeof cookies.parse>;
  turnstileToken: Parameters<typeof turnstile.passes>[0];
}): Promise<Admission> {
  if (!(await turnstile.passes(turnstileToken))) {
    return CAPTCHA_REQUIRED;
  }

  const issued = await sessions.issue({ replace });

  return {
    ok: true,
    cookie: cookies.header({ ...incoming, ...issued }),
    setCookies: cookies.set(issued),
    issued: true,
  };
}

/**
 * The checks a request passes before it reaches a service. An expired access
 * token with a live session is admitted, and `gateway.ts` answers `EXPIRED`
 * per field, since `@public` fields such as `identityRefreshToken` run without
 * a live one.
 */
export async function admit({
  cookie,
  turnstileToken,
}: {
  cookie: Parameters<typeof cookies.parse>[0];
  turnstileToken: Parameters<typeof turnstile.passes>[0];
}): Promise<Admission> {
  const incoming = cookies.parse(cookie);
  const check = await tokens.check(incoming);

  if (check === 'invalid') {
    return UNAUTHORIZED;
  }

  if (typeof check === 'object') {
    return { ok: true, cookie: cookie ?? '', setCookies: [], issued: false };
  }

  // A signed-in visitor whose session ended is told so, rather than quietly given an anonymous one.
  if (!incoming.refresh_token) {
    return incoming.aud === 'user'
      ? UNAUTHORIZED
      : issue({ incoming, turnstileToken });
  }

  const kind = await sessions.kind({ refresh_token: incoming.refresh_token });

  if (kind) {
    return {
      ok: true,
      cookie: cookie ?? '',
      setCookies: incoming.aud === kind ? [] : [cookies.line('aud', kind)],
      issued: false,
    };
  }

  if (incoming.aud === 'user') {
    return UNAUTHORIZED;
  }

  return issue({ incoming, turnstileToken, replace: incoming.refresh_token });
}
