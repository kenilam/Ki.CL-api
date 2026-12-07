import * as environment from './environment.js';
import * as invoker from './invoker.js';

/** What identity is told about the browser: the cookies it sent, and the scheme it reached the api on. */
type Browser = { cookie: string | undefined; forwarded: string };

async function post({
  path,
  body,
  browser,
}: {
  path: string;
  body: object;
  browser: Browser;
}): Promise<Response> {
  const response = await invoker.request({
    url: new URL(path, environment.KICL_IDENTITY_URL),
    body,
    headers: browser,
  });

  if (!response.ok) {
    throw new Error(`Identity answered ${response.status} to ${path}.`);
  }

  return response;
}

/**
 * Identity leaves the browser holding a whole session, or says only a new one
 * will do. `sub` is the visitor whose access token the api found live.
 */
export async function repair({
  sub,
  ...browser
}: Browser & { sub?: string }): Promise<{
  needed: boolean;
  ended: boolean;
  setCookies: string[];
}> {
  const response = await post({
    path: '/internal/sessions',
    body: { sub },
    browser,
  });
  const { needed, ended } = (await response.json()) as {
    needed: boolean;
    ended: boolean;
  };

  return { needed, ended, setCookies: response.headers.getSetCookie() };
}

/** A new anonymous session, in place of the one the browser's refresh token belongs to. */
export async function issue(browser: Browser): Promise<string[]> {
  const response = await post({
    path: '/internal/sessions/new',
    body: {},
    browser,
  });

  return response.headers.getSetCookie();
}
