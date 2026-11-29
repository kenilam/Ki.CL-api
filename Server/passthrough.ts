import { createProxyMiddleware } from 'http-proxy-middleware';

import * as gateway from './gateway.js';
import * as invoker from './invoker.js';

export const toCore = createProxyMiddleware({
  pathFilter: ['/assets'],
  changeOrigin: true,
  router: () => {
    return new URL(gateway.service('core')?.url ?? 'http://localhost').origin;
  },
  on: {
    proxyReq: (proxyReq) => {
      const authorization = invoker.authorization();

      if (authorization) {
        proxyReq.setHeader('x-serverless-authorization', authorization);
      }
    },
  },
});
