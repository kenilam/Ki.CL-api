import * as clientKey from './client-key.js';
import * as environment from './environment.js';

const TIMEOUT_MS = 5000;

export function request({
  url,
  body,
}: {
  url: URL;
  body?: object;
}): Promise<Response> {
  const headers = new Headers({
    [clientKey.HEADER]: environment.KICL_CLIENT_KEY,
  });

  if (body) {
    headers.set('content-type', 'application/json');
  }

  return fetch(url, {
    method: body ? 'POST' : 'GET',
    headers,
    body: body ? JSON.stringify(body) : null,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}
