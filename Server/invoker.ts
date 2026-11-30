import { GoogleAuth } from 'google-auth-library';

import * as clientKey from './client-key.js';
import * as environment from './environment.js';

const AUDIENCE = 'ki-cl-subgraphs';
const REFRESH_MS = 45 * 60 * 1000;
const TIMEOUT_MS = 5000;

let token = '';

async function refresh(): Promise<void> {
  try {
    const client = await new GoogleAuth().getIdTokenClient(AUDIENCE);
    token = await client.idTokenProvider.fetchIdToken(AUDIENCE);
  } catch (error) {
    console.error('Could not mint an ID token for the subgraphs:', error);
  }
}

export async function start(): Promise<void> {
  if (!environment.K_SERVICE) {
    return;
  }

  await refresh();
  setInterval(refresh, REFRESH_MS).unref();
}

export function authorization(): string {
  return token ? `Bearer ${token}` : '';
}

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

  if (url.protocol === 'https:') {
    headers.set('x-serverless-authorization', authorization());
  }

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
