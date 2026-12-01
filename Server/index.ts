import * as environment from './environment.js';
import { createServer } from 'node:http';
import { setTimeout } from 'node:timers/promises';
import appRoot from 'app-root-path';
import express from 'express';
import { useServer, type Extra } from 'graphql-ws/use/ws';
import { WebSocketServer, type VerifyClientCallbackSync } from 'ws';
import { getGraphQLWSOptions } from '@graphql-hive/gateway-runtime';

import * as admission from './admission.js';
import * as clientKey from './client-key.js';
import * as cookies from './cookies.js';
import * as gateway from './gateway.js';
import { precompressed } from './middleware/precompressed.js';
import * as turnstile from './turnstile.js';

const CLIENT = appRoot.resolve('Client/dist');
const RETRY_MS = 1000;

const runtime = gateway.create();
const app = express();
const server = createServer(app);

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.use(clientKey.check);

app.use(
  '/client',
  precompressed(CLIENT),
  express.static(CLIENT, {
    setHeaders(res, path) {
      res.setHeader(
        'Cache-Control',
        path.includes('/assets/')
          ? 'public, max-age=31536000, immutable'
          : 'no-cache'
      );
    },
  })
);

app.post('/api/session', async (req, res) => {
  const result = await admission.admit({
    cookie: req.headers.cookie,
    turnstileToken: req.get(turnstile.HEADER) ?? null,
  });

  if (!result.ok) {
    res
      .append('Set-Cookie', result.clear ? cookies.clear() : [])
      .status(result.status)
      .json({ error: result.message, code: result.code });
    return;
  }

  res.append('Set-Cookie', result.setCookies).json({ changed: result.issued });
});

app.use(runtime.graphqlEndpoint, runtime);

useServer(
  getGraphQLWSOptions<Record<string, unknown>, Extra>(runtime, (context) => {
    return {
      req: context.extra.request,
      socket: context.extra.socket,
      upgrade: {
        cookie:
          context.extra.request.headers.cookie ??
          context.connectionParams?.cookie,
        key: context.extra.request.headers[clientKey.HEADER],
      },
    };
  }),
  new WebSocketServer({
    server,
    path: runtime.graphqlEndpoint,
    verifyClient: ({ req }: Parameters<VerifyClientCallbackSync>[0]) => {
      return clientKey.matches(req);
    },
  })
);

async function composed(): Promise<boolean> {
  try {
    await runtime.getSchema();
    return true;
  } catch {
    return false;
  }
}

// Cloud Run sends traffic once the port is open, and Hive answers every query with an empty error until its first composition succeeds.
while (!(await composed())) {
  await setTimeout(RETRY_MS);
}

server.listen(environment.PORT, () => {
  console.log(`Listening on ${environment.PORT}`);
});
