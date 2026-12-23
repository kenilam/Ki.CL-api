import { composeServices } from '@theguild/federation-composition';
import { Kind, parse } from 'graphql';

import * as environment from './environment.js';
import * as invoker from './invoker.js';

const ROOT_TYPES = ['Query', 'Mutation', 'Subscription'];

/** Every service the api composes, at its own root. */
const SERVICES = [
  { name: 'core', root: environment.KICL_CORE_URL },
  { name: 'identity', root: environment.KICL_IDENTITY_URL },
  { name: 'i18n', root: environment.KICL_I18N_URL },
  { name: 'color-swatches', root: environment.KICL_COLOR_SWATCHES_URL },
  { name: 'notifications', root: environment.KICL_NOTIFICATION_URL },
  { name: 'arm', root: environment.KICL_ARM_URL },
  { name: 'kinetic-light', root: environment.KICL_KINETIC_LIGHT_URL },
] as const;

type Name = (typeof SERVICES)[number]['name'];

/** Each service's schema, from Apollo Federation's `_service` field on its graph. */
export function read(
  names: Name[] = SERVICES.map(({ name }) => {
    return name;
  })
) {
  const wanted = SERVICES.filter(({ name }) => {
    return names.includes(name);
  });

  return Promise.all(
    wanted.map(async ({ name, root }) => {
      const url = new URL('/api', root);
      const response = await invoker.request({
        url,
        body: { query: '{ _service { sdl } }' },
      });
      const { data, errors } = (await response.json()) as {
        data?: { _service: { sdl: string } };
        errors?: { message: string }[];
      };

      if (!data) {
        throw new Error(
          `${name} answered ${response.status} without its schema: ${errors?.[0]?.message}`
        );
      }

      return { name, url: url.href, typeDefs: parse(data._service.sdl) };
    })
  );
}

export function compose(services: Awaited<ReturnType<typeof read>>) {
  const result = composeServices(services);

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
        !ROOT_TYPES.includes(definition.name.value)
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
