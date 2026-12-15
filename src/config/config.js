import convict from 'convict'
import convictFormatWithValidator from 'convict-format-with-validator'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const dirname = path.dirname(fileURLToPath(import.meta.url))

const twoMinutesMs = 120000
const thirtyMinutesMs = 1800000
const eightHoursMs = 28800000
const oneWeekMs = 604800000

const AUTH_METHOD_CLIENT_SECRET = 'client-secret'
const AUTH_METHOD_FEDERATED = 'federated'

const isProduction = process.env.NODE_ENV === 'production'
const isTest = process.env.NODE_ENV === 'test'
const isDevelopment = process.env.NODE_ENV === 'development'

convict.addFormats(convictFormatWithValidator)

const config = convict({
  serviceVersion: {
    doc:
      'The service version, this variable is injected into your docker ' +
      'container in CDP environments',
    format: String,
    nullable: true,
    default: null,
    env: 'SERVICE_VERSION'
  },
  host: {
    doc: 'The IP address to bind',
    format: 'ipaddress',
    default: '0.0.0.0',
    env: 'HOST'
  },
  port: {
    doc: 'The port to bind.',
    format: 'port',
    default: 3000,
    env: 'PORT'
  },
  staticCacheTimeout: {
    doc: 'Static cache timeout in milliseconds',
    format: Number,
    default: oneWeekMs,
    env: 'STATIC_CACHE_TIMEOUT'
  },
  serviceName: {
    doc: 'Applications Service Name',
    format: String,
    default: 'AI Platform Portal'
  },
  root: {
    doc: 'Project root',
    format: String,
    default: path.resolve(dirname, '../..')
  },
  assetPath: {
    doc: 'Asset path',
    format: String,
    default: '/public',
    env: 'ASSET_PATH'
  },
  isProduction: {
    doc: 'If this application running in the production environment',
    format: Boolean,
    default: isProduction
  },
  isDevelopment: {
    doc: 'If this application running in the development environment',
    format: Boolean,
    default: isDevelopment
  },
  isTest: {
    doc: 'If this application running in the test environment',
    format: Boolean,
    default: isTest
  },
  log: {
    enabled: {
      doc: 'Is logging enabled',
      format: Boolean,
      default: process.env.NODE_ENV !== 'test',
      env: 'LOG_ENABLED'
    },
    level: {
      doc: 'Logging level',
      format: ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'],
      default: 'info',
      env: 'LOG_LEVEL'
    },
    format: {
      doc: 'Format to output logs in.',
      format: ['ecs', 'pino-pretty'],
      default: isProduction ? 'ecs' : 'pino-pretty',
      env: 'LOG_FORMAT'
    },
    redact: {
      doc: 'Log paths to redact',
      format: Array,
      default: isProduction
        ? ['req.headers.authorization', 'req.headers.cookie', 'res.headers']
        : [],
      env: 'LOG_REDACT'
    },
    slowCallMs: {
      doc:
        'A call to another system that takes this long or longer is logged ' +
        'at info, a faster one at debug; 0 logs every call at info',
      format: 'nat',
      default: 1000,
      env: 'LOG_SLOW_CALL_MS'
    }
  },
  httpProxy: {
    doc: 'HTTP Proxy',
    format: String,
    nullable: true,
    default: null,
    env: 'HTTP_PROXY'
  },
  isSecureContextEnabled: {
    doc: 'Enable Secure Context',
    format: Boolean,
    default: isProduction,
    env: 'ENABLE_SECURE_CONTEXT'
  },
  session: {
    idleTimeoutMs: {
      doc:
        'A signed-in session ends after this long without a request ' +
        '(design E #portal: 30 minutes)',
      format: 'nat',
      default: thirtyMinutesMs,
      env: 'SESSION_IDLE_TIMEOUT_MS'
    },
    maxAgeMs: {
      doc:
        'A signed-in session ends this long after sign-in, however ' +
        'active (design E #portal: 8 hours)',
      format: 'nat',
      default: eightHoursMs,
      env: 'SESSION_MAX_AGE_MS'
    },
    warningLeadMs: {
      doc: 'How long before a session ends the timeout warning appears',
      format: 'nat',
      default: twoMinutesMs,
      env: 'SESSION_WARNING_LEAD_MS'
    },
    cache: {
      engine: {
        doc: 'backend cache is written to',
        format: ['redis', 'memory'],
        default: isProduction ? 'redis' : 'memory',
        env: 'SESSION_CACHE_ENGINE'
      },
      name: {
        doc: 'server side session cache name',
        format: String,
        default: 'session',
        env: 'SESSION_CACHE_NAME'
      },
      ttl: {
        doc: 'server side session cache ttl',
        format: Number,
        default: eightHoursMs,
        env: 'SESSION_CACHE_TTL'
      }
    },
    cookie: {
      ttl: {
        doc: 'Session cookie ttl',
        format: Number,
        default: eightHoursMs,
        env: 'SESSION_COOKIE_TTL'
      },
      password: {
        doc: 'session cookie password',
        format: String,
        default: 'the-password-must-be-at-least-32-characters-long',
        env: 'SESSION_COOKIE_PASSWORD',
        sensitive: true
      },
      secure: {
        doc: 'set secure flag on cookie',
        format: Boolean,
        default: isProduction,
        env: 'SESSION_COOKIE_SECURE'
      }
    }
  },
  redis: {
    host: {
      doc: 'Redis cache host',
      format: String,
      default: '127.0.0.1',
      env: 'REDIS_HOST'
    },
    username: {
      doc: 'Redis cache username',
      format: String,
      default: '',
      env: 'REDIS_USERNAME'
    },
    password: {
      doc: 'Redis cache password',
      format: '*',
      default: '',
      sensitive: true,
      env: 'REDIS_PASSWORD'
    },
    keyPrefix: {
      doc:
        'Redis cache key prefix name used to isolate the cached ' +
        'results across multiple clients',
      format: String,
      default: 'ai-platform-frontend:',
      env: 'REDIS_KEY_PREFIX'
    },
    useSingleInstanceCache: {
      doc: 'Connect to a single instance of redis instead of a cluster.',
      format: Boolean,
      default: !isProduction,
      env: 'USE_SINGLE_INSTANCE_CACHE'
    },
    useTLS: {
      doc: 'Connect to redis using TLS',
      format: Boolean,
      default: isProduction,
      env: 'REDIS_TLS'
    }
  },
  nunjucks: {
    watch: {
      doc: 'Reload templates when they are changed.',
      format: Boolean,
      default: isDevelopment
    },
    noCache: {
      doc: 'Use a cache and recompile templates each time',
      format: Boolean,
      default: isDevelopment
    }
  },
  tracing: {
    header: {
      doc: 'Which header to track',
      format: String,
      default: 'x-cdp-request-id',
      env: 'TRACING_HEADER'
    }
  },
  apiBaseUrl: {
    doc: 'Base URL of the ai-platform-backend-api service',
    format: String,
    default: 'http://localhost:3001',
    env: 'API_BASE_URL'
  },
  teamEnvironments: {
    doc:
      'Comma-separated environments a team may deploy a model to from ' +
      'this instance (design C #control-plane, D1); must match the ' +
      'backend\u2019s TEAM_ENVIRONMENTS. Listed in any order; a new ' +
      'request goes to the first available of dev, qa, preprod, prod ' +
      '(infradev fills the dev slot)',
    format: Array,
    default: ['infradev'],
    env: 'TEAM_ENVIRONMENTS'
  },
  researchEnvironment: {
    doc:
      'The environment research keys are issued in from this instance ' +
      '- must match the backend\u2019s RESEARCH_ENVIRONMENT. Used only ' +
      'for wording and code samples, never to issue anything',
    format: String,
    default: 'infradev',
    env: 'RESEARCH_ENVIRONMENT'
  },
  limits: {
    cacheMs: {
      doc:
        'How long the business limits read from the backend (GET ' +
        '/v1/limits) are kept before they are read again',
      format: 'nat',
      default: 60000,
      env: 'LIMITS_CACHE_MS'
    }
  },
  gateway: {
    baseUrls: {
      doc:
        'Public base URL of each environment\u2019s APIM gateway as ' +
        'JSON keyed by environment - not called by this frontend, only ' +
        'used to show the real request in code samples. Keep an ' +
        'environment here for as long as keys issued in it are still ' +
        'valid',
      format: Object,
      default: {
        infradev: 'https://apim-aip-infradev.azure-api.net',
        sandbox: 'https://deploytestdefra.azure-api.net'
      },
      env: 'GATEWAY_BASE_URLS'
    },
    researchApiId: {
      doc:
        'APIM API id the research tier is scoped under (matches the ' +
        'backend\u2019s apim.researchApiId)',
      format: String,
      default: 'research',
      env: 'GATEWAY_RESEARCH_API_ID'
    }
  },
  allowedEmailDomains: {
    doc:
      'Comma-separated list of email domains allowed to sign in, each ' +
      'an exact match with no regard to case (no subdomains); the ' +
      'sign-in name (preferred_username, else upn) and any email or ' +
      'upn claim must all be on one, and a guest (idp for another ' +
      'tenant, acct other than 0, or an #EXT# name) is never allowed. ' +
      'Keep it the same as the backend’s',
    format: String,
    default: 'defra.gov.uk,defra.onmicrosoft.com',
    env: 'ALLOWED_EMAIL_DOMAINS'
  },
  appBaseUrl: {
    doc:
      'Public base URL of this frontend, used to build the Entra ID ' +
      'redirect and post-logout URIs',
    format: String,
    default: 'http://localhost:3000',
    env: 'APP_BASE_URL'
  },
  azureAd: {
    tenantId: {
      doc: 'Entra ID (Azure AD) tenant id for SSO sign-in',
      format: String,
      nullable: true,
      default: null,
      env: 'AZURE_TENANT_ID'
    },
    clientId: {
      doc:
        'Entra ID app registration client id ' +
        '(app-aip-portal-{instance}, this frontend)',
      format: String,
      nullable: true,
      default: null,
      env: 'AZURE_CLIENT_ID'
    },
    apiClientId: {
      doc:
        'Client id of the API registration (api-aip-portal-{instance}) ' +
        'whose Portal.Access scope the backend requires; every token ' +
        'this frontend asks for is for it',
      format: String,
      nullable: true,
      default: null,
      env: 'AZURE_API_CLIENT_ID'
    },
    authMethod: {
      doc:
        'How this frontend proves itself to Entra: federated (a client ' +
        'assertion from CDP Web Identity, no secret) in every deployed ' +
        'instance, or client-secret on localhost only (design E ' +
        '#portal)',
      format: [AUTH_METHOD_CLIENT_SECRET, AUTH_METHOD_FEDERATED],
      default: isProduction ? AUTH_METHOD_FEDERATED : AUTH_METHOD_CLIENT_SECRET,
      env: 'AZURE_AUTH_METHOD'
    },
    federatedAudience: {
      doc:
        'Audience of the CDP Web Identity token used as the client ' +
        'assertion, as set on the federated credential in Entra',
      format: String,
      default: 'api://AzureADTokenExchange',
      env: 'AZURE_FEDERATED_AUDIENCE'
    },
    clientSecret: {
      doc:
        'Entra ID app registration client secret, for localhost only ' +
        '(authMethod client-secret)',
      format: String,
      nullable: true,
      default: null,
      sensitive: true,
      env: 'AZURE_CLIENT_SECRET'
    },
    mockIssuerUrl: {
      doc:
        'Dev-only local OIDC provider URL, used instead of Entra ID ' +
        'when set and not in production',
      format: String,
      nullable: true,
      default: null,
      env: 'OIDC_MOCK_ISSUER_URL'
    }
  }
})

config.validate({ allowed: 'strict' })

// A client secret is the one way a deployed instance must never start (design
// E #portal): only a developer's own machine may hold one.
if (
  config.get('azureAd.authMethod') === AUTH_METHOD_CLIENT_SECRET &&
  (isProduction || new URL(config.get('appBaseUrl')).hostname !== 'localhost')
) {
  throw new Error(
    'AZURE_AUTH_METHOD "client-secret" is only allowed outside ' +
      'production with APP_BASE_URL on localhost; use "federated"'
  )
}

// Samples for a key issued today must show a real host, so fail at startup
// rather than render a made-up one.
const gatewayBaseUrls = config.get('gateway.baseUrls')
const researchEnvironment = config.get('researchEnvironment')

if (
  !Object.hasOwn(gatewayBaseUrls, researchEnvironment) ||
  !gatewayBaseUrls[researchEnvironment]
) {
  throw new Error(
    'GATEWAY_BASE_URLS has no gateway for RESEARCH_ENVIRONMENT ' +
      `"${researchEnvironment}"`
  )
}

export {
  config
}
