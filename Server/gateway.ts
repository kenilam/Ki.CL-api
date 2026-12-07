import {
  createGatewayRuntime,
  type GatewayPlugin,
} from '@graphql-hive/gateway-runtime';
import {
  getOperationAST,
  GraphQLError,
  Kind,
  type ExecutionArgs,
  type ExecutionResult,
} from 'graphql';

import * as admission from './admission.js';
import * as clientKey from './client-key.js';
import * as cookies from './cookies.js';
import * as environment from './environment.js';
import * as services from './services.js';
import * as tokens from './tokens.js';

// The api writes its own request to each service, so the client's framing and hop-by-hop headers stay behind.
const NOT_FORWARDED = new Set([
  'accept',
  'accept-encoding',
  'connection',
  'content-length',
  'content-type',
  'host',
  'keep-alive',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);
const OPERATION_PREFIX = 'kicl_';

let sessionless = new Set<string>();

function introspects(operation: ReturnType<typeof getOperationAST>): boolean {
  return (
    environment.GRAPHQL_INTROSPECTION &&
    !!operation?.selectionSet.selections.every((selection) => {
      return (
        selection.kind === Kind.FIELD && selection.name.value.startsWith('__')
      );
    })
  );
}

function unnamed(args: ExecutionArgs): ExecutionResult | null {
  const operation = getOperationAST(args.document, args.operationName);

  return operation?.name?.value.startsWith(OPERATION_PREFIX) ||
    introspects(operation)
    ? null
    : {
        errors: [
          new GraphQLError('Operation name is missing its prefix', {
            extensions: { code: 'BAD_REQUEST' },
          }),
        ],
      };
}

export function create() {
  return createGatewayRuntime({
    graphqlEndpoint: '/api',
    landingPage: false,
    graphiql: environment.GRAPHQL_INTROSPECTION,
    disableIntrospection: {
      disableIf: () => {
        return !environment.GRAPHQL_INTROSPECTION;
      },
    },
    pollingInterval: 30_000,
    supergraph: async () => {
      const { supergraphSdl } = services.compose(await services.read());

      sessionless = services.sessionless(supergraphSdl);

      return supergraphSdl;
    },
    transportEntries: {
      '*.http': {
        options: {
          subscriptions: {
            kind: 'ws',
            headers: [[clientKey.HEADER, '{context.upgrade.key}']],
            options: {
              connectionParams: { cookie: '{context.upgrade.cookie}' },
            },
          },
        },
      },
    },
    genericAuth: {
      mode: 'protect-all',
      authDirectiveName: 'public',
      resolveUserFn: async (context) => {
        const header =
          (context as { upgrade?: { cookie?: string } }).upgrade?.cookie ??
          context.request?.headers.get('cookie');

        return { check: await tokens.check(cookies.parse(header)) };
      },
      validateUser: ({ user, parentType, fieldDirectives, executionArgs }) => {
        const { schema } = executionArgs;
        const roots = [
          schema.getQueryType(),
          schema.getMutationType(),
          schema.getSubscriptionType(),
        ];
        const check = user?.check;

        if (
          !roots.includes(parentType as never) ||
          fieldDirectives?.public ||
          typeof check === 'object'
        ) {
          return;
        }

        return check === 'invalid'
          ? new GraphQLError('Unauthorized', {
              extensions: { code: 'UNAUTHORIZED' },
            })
          : new GraphQLError('Expired', { extensions: { code: 'EXPIRED' } });
      },
    },
    propagateHeaders: {
      fromClientToSubgraphs: ({ request }) => {
        return {
          ...Object.fromEntries(
            [...request.headers].filter(([name]) => {
              return !NOT_FORWARDED.has(name);
            })
          ),
          forwarded: admission.forwarded(
            request.headers.get('x-forwarded-proto')
          ),
        };
      },
      // Only identity sets the session cookies, so another service can't sign a visitor in or out.
      fromSubgraphsToClient: ({ response, subgraphName }) => {
        return {
          'set-cookie':
            subgraphName === 'identity'
              ? response.headers.getSetCookie()
              : undefined,
          'content-language':
            response.headers.get('content-language') ?? undefined,
        };
      },
    },
    plugins: (): GatewayPlugin[] => {
      return [
        {
          onParams: async ({ params, request, setResult }) => {
            // An operation on a WebSocket has no request: the socket is checked per field, from its upgrade cookie.
            if (
              !request ||
              admission.sessionless({
                fields: sessionless,
                operationName: params.operationName,
                query: params.query,
              })
            ) {
              return;
            }

            if (await admission.live(request.headers.get('cookie'))) {
              return;
            }

            setResult({
              errors: [
                new GraphQLError('Expired', {
                  extensions: { code: 'EXPIRED' },
                }),
              ],
            });
          },
          onExecute: ({ args, setResultAndStopExecution }) => {
            const refused = unnamed(args);

            if (refused) {
              setResultAndStopExecution(refused);
            }
          },
          onSubscribe: ({ args, setResultAndStopExecution }) => {
            const refused = unnamed(args);

            if (refused) {
              setResultAndStopExecution(refused);
            }
          },
          onResponse: ({ response }) => {
            // Every service that answered in a language says so, so one language can arrive more than once.
            const languages = response.headers.get('content-language');

            if (!languages) {
              return;
            }

            response.headers.set(
              'content-language',
              [
                ...new Set(
                  languages.split(',').map((tag) => {
                    return tag.trim();
                  })
                ),
              ].join(', ')
            );
          },
          onFetch: () => {
            return ({ response, setResponse }) => {
              if (response.status === 401) {
                setResponse(
                  Response.json({
                    errors: [
                      {
                        message: 'Unauthorized',
                        extensions: { code: 'UNAUTHENTICATED' },
                      },
                    ],
                  })
                );
              }
            };
          },
        },
      ];
    },
  });
}
