#!/usr/bin/env node
// Generates the OpenAPI spec and the contract sections of docs/API.md from code:
// - request and response shapes from AppFunctionsSchema (packages/functions/src/types.ts, produced by Rayfin typegen);
// - limits from the constants the functions enforce (packages/functions/dist/validation.js);
// - no deployment values: the server URL and publishable key are placeholders, so the committed spec names
//   no tenant, workspace or app item (callers take them from their own deployment's `rayfin env` output);
// - prose from packages/functions/api-docs.json, whose keys must match the functions and error codes;
// - the API version from packages/functions/src/api-version.ts, checked against the accepted contract in
//   packages/functions/api-contract.json so a changed contract cannot ship without a version bump.
// Usage: node scripts/generate-openapi.mjs [--check]   (--check fails instead of writing when output is stale)
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createGenerator } from 'ts-json-schema-generator';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const at = (...p) => path.join(root, ...p);
const SPEC_PATH = at('packages', 'frontend', 'public', 'openapi.json');
const DOC_PATH = at('docs', 'API.md');
const CONTRACT_PATH = at('packages', 'functions', 'api-contract.json');
const ENTRA_SCOPE = 'https://analysis.windows.net/powerbi/api/Item.Execute.All';

const fail = (message) => { throw new Error(`generate-openapi: ${message}`); };

export async function generate() {
  const validationJs = at('packages', 'functions', 'dist', 'validation.js');
  if (!existsSync(validationJs)) fail('packages/functions/dist/validation.js is missing; build the functions package first.');
  const { BC_BOUNDS, LIMITS, LIST_SCOPES } = await import(pathToFileURL(validationJs).href);
  const { GEOCODER } = await import(pathToFileURL(at('packages', 'functions', 'dist', 'geocoder.js')).href);
  const analytics = await import(pathToFileURL(at('packages', 'functions', 'dist', 'analytics.js')).href);
  const { RATE_LIMITS } = await import(pathToFileURL(at('packages', 'functions', 'dist', 'rate-limits.js')).href);
  const { API_VERSION } = await import(pathToFileURL(at('packages', 'functions', 'dist', 'api-version.js')).href);
  const precisions = GEOCODER.precisions.map((p) => `\`${p}\``).join(' or ');
  const docs = JSON.parse(await readFile(at('packages', 'functions', 'api-docs.json'), 'utf8'));

  const schema = createGenerator({
    path: at('packages', 'functions', 'src', 'types.ts'),
    type: 'AppFunctionsSchema',
    skipTypeCheck: true,
    topRef: false,
    expose: 'none',
    additionalProperties: false,
  }).createSchema('AppFunctionsSchema');
  const functions = Object.keys(schema.properties);

  const sameKeys = (a, b) => a.length === b.length && a.every((k) => b.includes(k));
  const documented = Object.keys(docs.operations);
  if (!sameKeys(functions, documented)) {
    fail(`api-docs.json operations [${documented}] don't match the functions in types.ts [${functions}].`);
  }

  // Business error codes come from the shared result type, so read them from any function's output.
  const failureBranch = schema.properties[functions[0]].properties.output.anyOf.find((b) => b.properties.ok.const === false);
  const errorCodes = failureBranch.properties.code.enum;
  if (!sameKeys(errorCodes, Object.keys(docs.errorCodes))) {
    fail(`api-docs.json errorCodes [${Object.keys(docs.errorCodes)}] don't match RegistryErrorCode [${errorCodes}].`);
  }
  if (!sameKeys(errorCodes, Object.keys(docs.retry ?? {}))) {
    fail(`api-docs.json retry [${Object.keys(docs.retry ?? {})}] doesn't give retry guidance for every error code [${errorCodes}].`);
  }
  const contract = await checkContract(schema, functions, API_VERSION);

  // Rules the functions enforce at run time, keyed by input property name.
  const text = (max, min = 1) => ({ minLength: min, maxLength: max });
  const rules = {
    scope: { enum: [...LIST_SCOPES] },
    offset: { type: 'integer', minimum: 0, maximum: LIMITS.maxOffset },
    id: { format: 'uuid' },
    expectedVersion: { type: 'integer', minimum: 1, maximum: LIMITS.maxVersion },
    managerId: text(LIMITS.managerId),
    subject: text(LIMITS.subject),
    note: { ...text(LIMITS.adminNote, 0), description: 'Optional label for people reading the administrator list, such as a name or email. Not used for access checks.' },
    input: {},
    projectId: text(LIMITS.projectId),
    name: text(LIMITS.name),
    description: text(LIMITS.description, 0),
    locations: { minItems: LIMITS.minLocations, maxItems: LIMITS.maxLocations },
    label: text(LIMITS.locationLabel),
    address: { ...text(LIMITS.locationAddress, 0), description: `Optional civic address. New or changed addresses are verified server-side with the BC Address Geocoder (score ${GEOCODER.minScore}+ at ${GEOCODER.precisions.join(' or ')} precision) and stored in its canonical form; omit for sites without an address.` },
    latitude: { minimum: BC_BOUNDS.minLatitude, maximum: BC_BOUNDS.maxLatitude, description: 'WGS 84 decimal degrees, inside British Columbia.' },
    longitude: { minimum: BC_BOUNDS.minLongitude, maximum: BC_BOUNDS.maxLongitude, description: 'WGS 84 decimal degrees, inside British Columbia (west is negative).' },
    events: { minItems: 1, maxItems: analytics.ANALYTICS_MAX_BATCH },
    eventType: { enum: [...analytics.ANALYTICS_EVENT_TYPES] },
    occurredAt: { format: 'date-time' },
    ...Object.fromEntries(Object.entries(analytics.ANALYTICS_TEXT_LIMITS).map(([key, max]) => [key, text(max, 0)])),
    ...Object.fromEntries(Object.entries(analytics.ANALYTICS_INT_MIN).map(([key, { min }]) => [key, { type: 'integer', minimum: min, maximum: analytics.ANALYTICS_MAX_INT }])),
  };
  const constrain = (node, where) => {
    if (node.type === 'array' && node.items) constrain(node.items, `${where}[]`);
    for (const [key, child] of Object.entries(node.properties ?? {})) {
      const rule = rules[key] ?? fail(`input property ${where}.${key} has no published rule; add one to scripts/generate-openapi.mjs.`);
      Object.assign(child, rule);
      constrain(child, `${where}.${key}`);
    }
    return node;
  };

  const paths = {
    '/api/auth/v1/brokered/token': {
      post: {
        tags: ['Authentication'],
        operationId: 'exchangeEntraToken',
        summary: 'Exchange a delegated Entra token for a Rayfin session',
        description: `Send the Entra access token as \`Authorization: Bearer <entra token>\`. The token must be a delegated user token from the Fabric workspace's Microsoft Entra tenant with the scope \`${ENTRA_SCOPE}\`, and the user needs access to the Fabric app item. No request body.`,
        security: [{ publishableKey: [], entraToken: [] }],
        responses: {
          200: {
            description: 'Rayfin session issued.',
            content: { 'application/json': { schema: {
              type: 'object',
              required: ['accessToken', 'tokenType', 'expiresIn'],
              properties: {
                accessToken: { type: 'string' }, tokenType: { type: 'string' }, expiresIn: { type: 'integer' },
                refreshToken: { type: 'string' }, scope: { type: 'string' },
              },
            } } },
          },
          401: { description: 'The Entra token is missing, expired, app-only, from another tenant or lacks the required scope.' },
        },
      },
    },
  };
  for (const name of functions) {
    const op = docs.operations[name];
    const { input, output } = schema.properties[name].properties;
    const body = input.properties ? constrain(structuredClone(input), name) : { type: 'object', additionalProperties: false };
    paths[`/functions/${name}/invoke`] = {
      post: {
        tags: [op.tag],
        operationId: name,
        summary: op.summary,
        description: [op.description, `**Access:** ${op.access}.`].filter(Boolean).join('\n\n'),
        requestBody: { required: true, content: { 'application/json': { schema: body } } },
        responses: {
          200: {
            description: 'The function ran. Check `output.ok`; business failures are `{ ok: false, code, message }`.',
            content: { 'application/json': { schema: {
              type: 'object',
              required: ['functionName', 'invocationId', 'status', 'output'],
              properties: {
                functionName: { type: 'string', const: name },
                invocationId: { type: 'string' },
                status: { type: 'string' },
                output: output,
                errors: { type: 'array', items: {} },
              },
            } } },
          },
          default: { $ref: '#/components/responses/PlatformFailure' },
        },
      },
    };
  }

  const tags = ['Authentication', ...new Set(functions.map((n) => docs.operations[n].tag))];
  const spec = {
    openapi: '3.1.0',
    info: {
      title: 'Natural Resource Permitting Project Registry API',
      version: API_VERSION,
      summary: 'Rayfin function API for the B.C. project registry.',
      description: [
        'Generated by `scripts/generate-openapi.mjs` from the Rayfin function types and the limits the functions enforce. Do not edit by hand.',
        `Every operation is a Rayfin user-defined function invoked with \`POST /functions/{name}/invoke\`. Exchange a delegated Entra token at \`POST /api/auth/v1/brokered/token\`, then send the returned \`accessToken\` as a bearer token with the \`X-Publishable-Key\` header. See docs/API.md.`,
        `Locations must be inside the British Columbia bounding box: latitude ${BC_BOUNDS.minLatitude} to ${BC_BOUNDS.maxLatitude} and longitude ${BC_BOUNDS.minLongitude} to ${BC_BOUNDS.maxLongitude} (WGS 84). This is a bounding-box check, not a provincial border test.`,
        `Limits per signed-in user, over a ${RATE_LIMITS.windowSeconds}-second window: ${RATE_LIMITS.registryWrites} project writes, ${RATE_LIMITS.geocoderLookups} server address checks, ${RATE_LIMITS.analyticsEvents} analytics events and ${RATE_LIMITS.administratorChanges} administrator changes. Over a limit, a function returns \`{ ok: false, code: "rate_limited" }\` and saves nothing. Lists return ${LIMITS.pageSize} rows per page.`,
        `The version follows semantic versioning; see "Versioning and deprecation" in docs/API.md.`,
      ].join('\n\n'),
    },
    servers: [{
      url: 'https://{region}.pbidedicated.windows.net/v1/tenants/{tenantId}/workspaces/{workspaceId}/appbackends/{appItemId}/BaaSService',
      description: 'The app backend of a deployment. Use VITE_RAYFIN_API_URL from the frontend .env.local that `rayfin env --framework vite` writes after a deployment.',
      variables: {
        region: { default: 'region', description: 'Azure region of the Fabric capacity.' },
        tenantId: { default: 'tenant-id', description: 'Microsoft Entra tenant ID of the Fabric workspace.' },
        workspaceId: { default: 'workspace-id', description: 'Fabric workspace ID.' },
        appItemId: { default: 'app-item-id', description: 'Fabric app item ID of the deployment.' },
      },
    }],
    security: [{ publishableKey: [], rayfinSession: [] }],
    tags: tags.map((name) => ({ name })),
    paths,
    components: {
      securitySchemes: {
        publishableKey: { type: 'apiKey', in: 'header', name: 'X-Publishable-Key', description: 'Public app key of the deployment: VITE_RAYFIN_PUBLISHABLE_KEY in the frontend .env.local that `rayfin env --framework vite` writes. Safe to embed, but it unlocks nothing on its own.' },
        rayfinSession: { type: 'http', scheme: 'bearer', description: 'Rayfin access token from the brokered token exchange.' },
        entraToken: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: `Delegated Microsoft Entra user token with the scope \`${ENTRA_SCOPE}\`.` },
      },
      responses: {
        PlatformFailure: { description: 'A platform failure, not a business result: 401 session missing or expired (exchange the token again, then retry once), 403 access refused, 404 unknown function, 429 throttled by the platform (wait, honouring Retry-After when present), 5xx server error (retry with exponential backoff).' },
      },
    },
  };

  const operationsTable = [
    '| Function | Body | Who can call it | Summary |',
    '| --- | --- | --- | --- |',
    ...functions.map((name) => {
      const keys = Object.keys(schema.properties[name].properties.input.properties ?? {});
      const body = keys.length ? `\`{ ${keys.join(', ')} }\`` : '`{}`';
      const op = docs.operations[name];
      return `| \`${name}\` | ${body} | ${op.access.replaceAll('|', '\\|')} | ${op.summary} |`;
    }),
  ].join('\n');
  const n = (v) => v.toLocaleString('en-CA');
  const limits = [
    '| Rule | Value |',
    '| --- | --- |',
    `| \`latitude\` | ${BC_BOUNDS.minLatitude} to ${BC_BOUNDS.maxLatitude} |`,
    `| \`longitude\` | ${BC_BOUNDS.minLongitude} to ${BC_BOUNDS.maxLongitude} (west is negative) |`,
    `| Locations per project | ${LIMITS.minLocations} to ${LIMITS.maxLocations}, ${n(LIMITS.locationsJson)} characters combined |`,
    `| Location \`label\` | 1 to ${n(LIMITS.locationLabel)} characters |`,
    `| Location \`address\` | optional, up to ${n(LIMITS.locationAddress)} characters; must match the [BC Address Geocoder](${GEOCODER.url}) with score ${GEOCODER.minScore}+ at ${precisions} precision, and is replaced with the geocoder's \`fullAddress\` |`,
    `| \`projectId\` | 1 to ${n(LIMITS.projectId)} characters, unique |`,
    `| \`name\` | 1 to ${n(LIMITS.name)} characters |`,
    `| \`description\` | 0 to ${n(LIMITS.description)} characters |`,
    `| \`scope\` | ${LIST_SCOPES.map((s) => `\`${s}\``).join(' or ')} |`,
    `| Page size | ${LIMITS.pageSize} rows; \`offset\` 0 to ${n(LIMITS.maxOffset)} |`,
    `| Managers per project | up to ${LIMITS.maxManagers}; \`managerId\` 1 to ${LIMITS.managerId} characters |`,
  ].join('\n');
  const errors = [
    '| `code` | Meaning | What to do |',
    '| --- | --- | --- |',
    ...errorCodes.map((code) => `| \`${code}\` | ${docs.errorCodes[code]} | ${docs.retry[code]} |`),
  ].join('\n');
  const s = (v) => `${v} second${v === 1 ? '' : 's'}`;
  const serviceLimits = [
    `API version: **${API_VERSION}**.`,
    '',
    '| Limit | Value |',
    '| --- | --- |',
    `| Project writes (\`registryCreate\`, \`registryUpdate\`, \`registryGrant\`, \`registryRevoke\`, and each project \`registrySeedSamples\` adds) | ${RATE_LIMITS.registryWrites} per user per ${s(RATE_LIMITS.windowSeconds)} |`,
    `| Server address checks with the BC Address Geocoder (each new or changed address in \`registryCreate\` or \`registryUpdate\`, counted even when the save then fails) | ${RATE_LIMITS.geocoderLookups} per user per ${s(RATE_LIMITS.windowSeconds)} |`,
    `| Analytics events (\`analyticsRecord\`) | ${RATE_LIMITS.analyticsEvents} per user per ${s(RATE_LIMITS.windowSeconds)}, in batches of 1 to ${analytics.ANALYTICS_MAX_BATCH} |`,
    `| Administrator changes (\`registryAdminGrant\`, \`registryAdminRevoke\`) | ${RATE_LIMITS.administratorChanges} per administrator per ${s(RATE_LIMITS.windowSeconds)}; at most ${LIMITS.maxAdministrators} app-granted administrators |`,
    `| Address verification | Only inside project writes, for new or changed addresses (up to ${LIMITS.maxLocations} per write), so the project-write limit also bounds it |`,
    `| List and history pages | ${LIMITS.pageSize} rows per page; \`offset\` 0 to ${n(LIMITS.maxOffset)} |`,
    `| Web-analytics retention | ${analytics.ANALYTICS_RETENTION_DAYS} days after \`receivedAt\`; \`analyticsPurgeExpired\` and \`analyticsDeleteUser\` delete up to ${n(analytics.ANALYTICS_DELETE_BATCH)} rows per call |`,
  ].join('\n');

  const success = (name) => schema.properties[name].properties.output.anyOf.find((b) => b.properties.ok.const === true).properties.value;
  const fields = (node) => Object.keys(node.properties).map((k) => `\`${k}\``).join(', ');
  const projectInput = schema.properties.registryCreate.properties.input.properties.input;
  const project = success('registryCreate');
  const revision = success('registryHistory').properties.items.items;
  const actions = revision.properties.action.enum ?? fail('Revision.action is no longer an enum.');
  const shapes = [
    `A \`ProjectInput\` has ${fields(projectInput)}; each location has ${fields(projectInput.properties.locations.items)}.`,
    '',
    `A \`Project\` has ${fields(project)}.`,
    '',
    `A \`Revision\` has ${fields(revision)}:`,
    `- \`action\` is ${actions.map((a) => `\`${a}\``).join(', ')}.`,
    '- `snapshot` is the project as it was after that change.',
  ].join('\n');

  let doc = await readFile(DOC_PATH, 'utf8');
  for (const [section, content] of Object.entries({ operations: operationsTable, shapes, limits, errors, 'service-limits': serviceLimits })) {
    const pattern = new RegExp(`(<!-- BEGIN GENERATED: ${section} -->\\r?\\n)[\\s\\S]*?(<!-- END GENERATED: ${section} -->)`);
    if (!pattern.test(doc)) fail(`docs/API.md is missing the "${section}" generated markers.`);
    doc = doc.replace(pattern, (_, start, end) => `${start}${content}\n${end}`);
  }
  return { spec: `${JSON.stringify(spec, null, 2)}\n`, doc, contract };
}

const semver = (value) => {
  const match = /^(\d+)\.(\d+)\.(\d+)$/u.exec(value ?? '') ?? fail(`"${value}" is not a MAJOR.MINOR.PATCH version.`);
  return match.slice(1).map(Number);
};
const compareVersions = (a, b) => {
  const [x, y] = [semver(a), semver(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
};

/**
 * Compares the function contract with the last accepted one. Any change needs a newer API_VERSION;
 * removing a function needs a new MAJOR version. Returns the contract file content to write.
 */
export async function checkContract(schema, functions, version, previous) {
  // Schema generator versions spell "no extra properties" as either `false` or `{ not: {} }`; hash one form.
  const canonical = (value) => JSON.stringify(value, (key, v) =>
    key === 'additionalProperties' && v && typeof v === 'object' && Object.keys(v).length === 1
      && v.not && typeof v.not === 'object' && Object.keys(v.not).length === 0 ? false : v);
  const hash = (value) => createHash('sha256').update(canonical(value)).digest('hex').slice(0, 16);
  const current = Object.fromEntries(functions.map((name) => [name, hash(schema.properties[name])]));
  const accepted = previous !== undefined ? previous
    : existsSync(CONTRACT_PATH) ? JSON.parse(await readFile(CONTRACT_PATH, 'utf8')) : null;
  if (accepted) {
    const removed = Object.keys(accepted.functions).filter((name) => !(name in current));
    const changed = Object.keys(current).filter((name) => accepted.functions[name] !== current[name]);
    const order = compareVersions(version, accepted.version);
    if (order < 0) fail(`API_VERSION ${version} is older than the accepted contract version ${accepted.version}.`);
    if ((removed.length || changed.length) && order === 0) {
      fail(`the function contract changed (${[...removed.map((n) => `removed ${n}`), ...changed.map((n) => `changed ${n}`)].join(', ')}) but API_VERSION is still ${version}. Bump it in packages/functions/src/api-version.ts (see docs/API.md#versioning-and-deprecation).`);
    }
    if (removed.length && semver(version)[0] === semver(accepted.version)[0]) {
      fail(`removing ${removed.join(', ')} is a breaking change; bump the MAJOR version of API_VERSION.`);
    }
  }
  return `${JSON.stringify({ $comment: 'Accepted function contract, written by scripts/generate-openapi.mjs. Do not edit by hand.', version, functions: current }, null, 2)}\n`;
}

async function main() {
  const check = process.argv.includes('--check');
  const { spec, doc, contract } = await generate();
  const outputs = [[SPEC_PATH, spec], [DOC_PATH, doc], [CONTRACT_PATH, contract]];
  const stale = [];
  for (const [file, content] of outputs) {
    // Read without an existence check first: a missing file is the one expected error.
    const current = await readFile(file, 'utf8').then(
      (text) => text.replace(/\r\n/g, '\n'),
      (error) => { if (error.code === 'ENOENT') return null; throw error; },
    );
    if (current === content.replace(/\r\n/g, '\n')) continue;
    if (check) stale.push(path.relative(root, file));
    else await writeFile(file, content);
  }
  if (stale.length) {
    console.error(`Generated API docs are stale: ${stale.join(', ')}. Run "npm run openapi".`);
    process.exit(1);
  }
  console.log(check ? 'OpenAPI spec and API docs are up to date.' : `Wrote ${outputs.map(([f]) => path.relative(root, f)).join(', ')}.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exit(1); });
}
