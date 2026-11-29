import { readdir, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Storage } from '@google-cloud/storage';
import { composeServices } from '@theguild/federation-composition';
import { Kind, parse } from 'graphql';

export interface ServiceRecord {
  name: string;
  url: string;
  sdl: string;
  jwks?: string;
}

const FOLDER = 'services/';

const ROOTS = ['Query', 'Mutation', 'Subscription'];

// Locally the registry is a folder outside every repo, the twin of the bucket, such as ~/.kicl/registry.
const isDirectory = (registry: string) => {
  return /^[./~]/.test(registry);
};

async function fromBucket(bucket: string): Promise<ServiceRecord[]> {
  const [files] = await new Storage()
    .bucket(bucket)
    .getFiles({ prefix: FOLDER });

  return Promise.all(
    files
      .filter((file) => {
        return file.name.endsWith('.json');
      })
      .map(async (file) => {
        return JSON.parse(
          (await file.download())[0].toString('utf8')
        ) as ServiceRecord;
      })
  );
}

async function fromDirectory(directory: string): Promise<ServiceRecord[]> {
  const folder = path.join(directory.replace(/^~(?=\/)/, os.homedir()), FOLDER);
  const names = (await readdir(folder)).filter((name) => {
    return name.endsWith('.json');
  });

  return Promise.all(
    names.map(async (name) => {
      return JSON.parse(
        await readFile(path.join(folder, name), 'utf8')
      ) as ServiceRecord;
    })
  );
}

export function read(registry: string): Promise<ServiceRecord[]> {
  return isDirectory(registry) ? fromDirectory(registry) : fromBucket(registry);
}

export function compose(records: ServiceRecord[]) {
  const result = composeServices(
    records.map((record) => {
      return {
        name: record.name,
        url: record.url,
        typeDefs: parse(record.sdl),
      };
    })
  );

  if (result.errors) {
    throw new Error(
      `Composition failed:\n${result.errors
        .map((error) => {
          return `- ${error.message}`;
        })
        .join('\n')}`
    );
  }

  return result;
}

/** The root fields their services mark `@sessionless`, which run before a visitor has a session. */
export function sessionless(supergraphSdl: string): Set<string> {
  return new Set(
    parse(supergraphSdl).definitions.flatMap((definition) => {
      if (
        definition.kind !== Kind.OBJECT_TYPE_DEFINITION ||
        !ROOTS.includes(definition.name.value)
      ) {
        return [];
      }

      return (definition.fields ?? [])
        .filter((field) => {
          return field.directives?.some((directive) => {
            return directive.name.value === 'sessionless';
          });
        })
        .map((field) => {
          return field.name.value;
        });
    })
  );
}
