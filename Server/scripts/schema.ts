/**
 * Writes the public schema of the services the host calls through this
 * client to Codegen/schema.graphql, and the client's documents are generated
 * from it. Every other service brings its own documents in its own remote, so
 * its fields stay out of this client. A field the client needs has to be
 * published by its service first.
 *
 * Run:
 *   npx tsx Server/scripts/schema.ts <registry>
 *
 * registry: a bucket name, or a directory for local work.
 */
import { writeFileSync } from 'node:fs';
import appRoot from 'app-root-path';

import * as registry from '@/Server/registry.js';

const [source] = process.argv.slice(2);

if (!source) {
  throw new Error('Usage: schema.ts <registry>');
}

const SERVICES = ['core', 'identity'];

const records = (await registry.read(source)).filter(({ name }) => {
  return SERVICES.includes(name);
});
const { publicSdl } = registry.compose(records);

writeFileSync(appRoot.resolve('Codegen/schema.graphql'), `${publicSdl}\n`);
console.log(
  `Wrote the public schema of ${records
    .map((record) => {
      return record.name;
    })
    .join(', ')} from ${source}.`
);
