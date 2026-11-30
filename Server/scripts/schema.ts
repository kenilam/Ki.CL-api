/**
 * Writes the public schema of the services the host calls through this
 * client to Codegen/schema.graphql, and the client's documents are generated
 * from it. Every other service brings its own documents in its own remote, so
 * its fields stay out of this client. A field the client needs has to be
 * deployed by its service first.
 *
 * Run:
 *   npx tsx Server/scripts/schema.ts
 *
 * It reads each service's schema from the service, at its URL in .env.
 */
import { writeFileSync } from 'node:fs';
import appRoot from 'app-root-path';

import * as services from '@/Server/services.js';

const { publicSdl } = services.compose(
  await services.read(['core', 'identity'])
);

writeFileSync(appRoot.resolve('Codegen/schema.graphql'), `${publicSdl}\n`);
console.log('Wrote the public schema of core and identity.');
