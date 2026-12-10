import { createHash } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalJson, type ValidDocument } from '../../core/assets/index.js';
import { MAX_OUTLINE_BYTES } from '../../core/drafting/index.js';
import { makeBundle } from '../../core/review-bundle/index.js';
import { makeReviewedBookingTemplates } from '../../adapters/playwright/reviewed-api.js';
import { readReviewFile } from './review-bundle.js';

export const API_CONFIG = 'reviewed-api.config.mjs';
export const API_SPEC = 'reviewed-api.spec.mjs';
export const API_SOURCE = 'approved-api.mjs';
export const API_PROJECT = 'reviewed-api';
const sha = (v: Uint8Array | string) => createHash('sha256').update(v).digest('hex');

export function apiReviewBinding(options: {
  config: string; target: string; caseId: string; gateId: string; timeoutMs: number;
  playwright: { cli: string; version: string }; assets: readonly ValidDocument[];
}) {
  const dir = dirname(options.config);
  const read = (name: string, max = 64 * 1024) => readReviewFile(join(dir, name), max);
  if (basename(options.config) !== API_CONFIG || lstatSync(dir).isSymbolicLink()) throw new Error('api-review-config');
  const adapterPath = fileURLToPath(new URL('../../adapters/playwright/reviewed-api.js', import.meta.url));
  const templates = makeReviewedBookingTemplates({adapterPath, caseId: options.caseId});
  if (!read(API_CONFIG).equals(Buffer.from(templates.config)) || !read(API_SPEC).equals(Buffer.from(templates.wrapper))) throw new Error('api-review-template');
  const source = read(API_SOURCE);
  const bundle = makeBundle(read('review.json', 4096), read('outline.json', MAX_OUTLINE_BYTES), undefined, source, read('requirements.md', 128 * 1024));
  if (bundle.mode !== 'script-only' || bundle.caseId !== options.caseId || bundle.target !== options.target ||
      new URL(options.target).pathname !== '/' || !bundle.operations.every((v) => ['http-get', 'http-post', 'http-delete'].includes(v))) {
    throw new Error('api-review-scope');
  }
  const files = [API_CONFIG, API_SPEC, API_SOURCE, 'package-lock.json'].map((name) => {
    const bytes = read(name, name === 'package-lock.json' ? 512 * 1024 : 64 * 1024);
    return { name, sha256: sha(bytes), bytes: bytes.length };
  });
  const lockBytes = read('package-lock.json', 512 * 1024);
  const lock = JSON.parse(lockBytes.toString('utf8')) as { packages?: Record<string, {version?: string; integrity?: string}> };
  const require = createRequire(options.config);
  const requireFromPw = createRequire(realpathSync(options.playwright.cli));
  const requireFromLib = createRequire(requireFromPw.resolve('playwright/package.json'));
  const installed = [
    ['@playwright/test', require.resolve('@playwright/test/package.json')],
    ['playwright', requireFromPw.resolve('playwright/package.json')],
    ['playwright-core', requireFromLib.resolve('playwright-core/package.json')],
  ].map(([name, path]) => {
    if (!name || !path) throw new Error('api-review-lock');
    const bytes = readReviewFile(realpathSync(path), 128 * 1024);
    const {version} = JSON.parse(bytes.toString('utf8')) as {version?: string};
    const expected = lock.packages?.['node_modules/' + name];
    if (!version || version !== expected?.version || !expected.integrity || version !== options.playwright.version) throw new Error('api-review-lock');
    return {name: name + '-package', sha256: sha(bytes)};
  });
  const dependencyFiles = [...installed, {
    name: 'playwright-test-cli', sha256: sha(readReviewFile(realpathSync(options.playwright.cli), 64 * 1024)),
  }, ...['reviewed-api.js', 'reviewed-api-child.js', 'reviewed-api-contract.js'].map((name) => {
    const file = fileURLToPath(new URL('../../adapters/playwright/' + name, import.meta.url));
    return {name, sha256: sha(readReviewFile(file, 128 * 1024))};
  })];
  // Hash the reviewed records including review metadata; the ordinary asset digest intentionally excludes it.
  const assets = options.assets.map(({document}) => ({ id: document.id, recordSHA256: sha(canonicalJson(document)) }))
    .sort((a, b) => a.id.localeCompare(b.id) || a.recordSHA256.localeCompare(b.recordSHA256));
  const binding = {
    contract: 'reviewed-synthetic-booking-api-v1', target: options.target, caseId: options.caseId,
    gateId: options.gateId, timeoutMs: options.timeoutMs, project: API_PROJECT, operations: bundle.operations,
    bundleSHA256: bundle.sha256, sourceSHA256: sha(source), runtime: { node: process.version, playwright: options.playwright.version },
    files, dependencyFiles, assets,
  };
  return { ...binding, sha256: sha(canonicalJson(binding)) };
}
