import { getOperationAST, Kind, parse } from 'graphql';

import * as cookies from './cookies.js';
import * as sessions from './sessions.js';
import * as tokens from './tokens.js';
import * as turnstile from './turnstile.js';

export type Session =
  | { ok: true; setCookies: string[]; ended: boolean }
  | {
      ok: false;
      code: 'CAPTCHA_REQUIRED';
      message: string;
      status: 403;
    };

const CAPTCHA_REQUIRED: Session = {
  ok: false,
  code: 'CAPTCHA_REQUIRED',
  message: 'Confirm you are human to continue.',
  status: 403,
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

/** The scheme the browser reached the api on, which Cloud Run's front end puts in `X-Forwarded-Proto`, as identity reads it. */
export function forwarded(proto: string | null | undefined): string {
  return `proto=${proto?.split(',')[0]?.trim() || 'http'}`;
}

/**
 * `/api/session` leaves the browser holding a whole session. Identity decides
 * what it needs, and when only a new session will do, the api checks Turnstile
 * before asking identity for one.
 */
export async function session({
  cookie,
  forwarded,
  turnstileToken,
}: {
  cookie: string | undefined;
  forwarded: string;
  turnstileToken: Parameters<typeof turnstile.passes>[0];
}): Promise<Session> {
  const check = await tokens.check(cookies.parse(cookie));
  const repaired = await sessions.repair({
    cookie,
    forwarded,
    sub: typeof check === 'object' ? check.sub : undefined,
  });

  if (!repaired.needed) {
    return { ok: true, setCookies: repaired.setCookies, ended: false };
  }

  if (!(await turnstile.passes(turnstileToken))) {
    return CAPTCHA_REQUIRED;
  }

  return {
    ok: true,
    setCookies: await sessions.issue({ cookie, forwarded }),
    ended: repaired.ended,
  };
}

/** A GraphQL request reaches the services only with a live access token; the page repairs anything else through `/api/session`. */
export async function live(cookie: string | null): Promise<boolean> {
  return typeof (await tokens.check(cookies.parse(cookie))) === 'object';
}
