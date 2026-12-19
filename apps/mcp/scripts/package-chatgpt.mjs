// Checks the ChatGPT plugin package in listing/openai against OpenAI's limits
// and zips it, with plugin.json at the root, into
// listing/dist/tupa-chatgpt-plugin.zip for upload at platform.openai.com/plugins.
// Usage:
//   pnpm --filter @tupa/mcp listing:chatgpt           # refuses placeholders
//   pnpm --filter @tupa/mcp listing:chatgpt --draft   # allows them, for a test upload
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const listing = join(dirname(fileURLToPath(import.meta.url)), '..', 'listing');
const source = join(listing, 'openai');
const output = join(listing, 'dist', 'tupa-chatgpt-plugin.zip');
const draft = process.argv.includes('--draft');

const plugin = JSON.parse(readFileSync(join(source, 'plugin.json'), 'utf8'));
const mcp = JSON.parse(readFileSync(join(source, 'mcp.json'), 'utf8'));
const openai = plugin.extensions?.['com.openai'] ?? {};
const ui = openai.interface ?? {};
const cases = openai.review?.test_cases ?? {};

const errors = [];
const check = (ok, message) => {
  if (!ok) errors.push(message);
};
const maxLength = (value, max, field) =>
  check(
    typeof value === 'string' && value.length > 0 && value.length <= max,
    `${field} needs 1 to ${max} characters; it has ${value?.length ?? 0}.`,
  );

check(
  /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(plugin.name) && plugin.name.length <= 64,
  'name must be lowercase letters, numbers and single hyphens, 64 characters at most.',
);
check(/^\d+\.\d+\.\d+$/.test(plugin.version), 'version must be semver, such as 1.0.0.');
check((plugin.keywords ?? []).length <= 25, 'Give at most 25 keywords.');

maxLength(ui.displayName, 30, 'displayName');
maxLength(ui.shortDescription, 30, 'shortDescription');
maxLength(ui.longDescription, 4000, 'longDescription');
maxLength(ui.developerName, 80, 'developerName');
maxLength(ui.category, 100, 'category');
for (const field of ['websiteURL', 'supportURL', 'privacyPolicyURL', 'termsOfServiceURL']) {
  check(/^https:\/\/\S+$/.test(ui[field] ?? ''), `${field} must be an HTTPS URL.`);
}
const prompts = ui.defaultPrompt ?? [];
check(prompts.length >= 1 && prompts.length <= 3, 'Give 1 to 3 defaultPrompt entries.');
check(new Set(prompts).size === prompts.length, 'defaultPrompt entries must be unique.');
prompts.forEach((prompt, i) => {
  maxLength(prompt, 128, `defaultPrompt[${i}]`);
  check(!prompt.includes('@'), `defaultPrompt[${i}] must not @-mention an app.`);
});
const capabilities = ui.capabilities ?? [];
check(capabilities.length <= 20, 'Give at most 20 capabilities.');
capabilities.forEach((capability, i) => maxLength(capability, 120, `capabilities[${i}]`));
for (const field of ['brandColor', 'brandColorDark']) {
  if (ui[field] !== undefined) {
    check(/^#[0-9A-Fa-f]{6}$/.test(ui[field]), `${field} must be #RRGGBB.`);
  }
}
for (const field of ['logo', 'composerIcon']) {
  const path = ui[field];
  check(typeof path === 'string' && path.startsWith('./'), `${field} must be a ./ path.`);
  if (typeof path !== 'string') continue;
  const file = join(source, path);
  if (!existsSync(file)) {
    errors.push(
      `${field} points to ${path}, which is missing. Run apps/trip/assets/icon-src/make.mjs.`,
    );
    continue;
  }
  const png = readFileSync(file);
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  check(
    width === height && width >= 48 && width <= 4096 && png.length <= 5 * 1024 * 1024,
    `${path} must be a square PNG of 48 to 4096 px and at most 5 MiB.`,
  );
}

const positive = cases.positive ?? [];
const negative = cases.negative ?? [];
check(positive.length === 5, `Give exactly 5 positive test cases; there are ${positive.length}.`);
check(negative.length === 3, `Give exactly 3 negative test cases; there are ${negative.length}.`);
positive.forEach((testCase, i) => {
  for (const field of ['description', 'prompt', 'tools_triggered', 'expected_behavior']) {
    check(Boolean(testCase[field]), `positive[${i}] needs ${field}.`);
  }
  maxLength(testCase.description, 4000, `positive[${i}].description`);
});
negative.forEach((testCase, i) => {
  for (const field of ['description', 'prompt']) {
    check(Boolean(testCase[field]), `negative[${i}] needs ${field}.`);
  }
});
check(
  typeof openai.publication?.release_notes === 'string' && openai.publication.release_notes !== '',
  'Give publication.release_notes.',
);

const servers = Object.values(mcp.mcpServers ?? {});
check(servers.length === 1, 'mcp.json must declare exactly one server.');
for (const server of servers) {
  check(/^https:\/\/\S+$/.test(server.url ?? ''), 'The server URL must be HTTPS.');
  check(
    server.extensions?.['com.openai']?.auth?.type === 'none',
    'The server needs extensions["com.openai"].auth.type "none".',
  );
}

const placeholders = JSON.stringify(plugin).match(/TODO-[A-Z-]+/g) ?? [];
if (placeholders.length > 0) {
  const message = `plugin.json still has placeholders: ${[...new Set(placeholders)].join(', ')}.`;
  if (draft) console.warn(`Warning: ${message}`);
  else errors.push(`${message} Fill them in, or pass --draft for a test upload.`);
}

if (errors.length > 0) {
  console.error(errors.map((error) => `- ${error}`).join('\n'));
  process.exit(1);
}

mkdirSync(dirname(output), { recursive: true });
rmSync(output, { force: true });
execFileSync('zip', ['-r', '-X', '-q', output, '.', '-x', '.DS_Store', '*/.DS_Store'], {
  cwd: source,
  stdio: 'inherit',
});
console.log(`Wrote ${output}`);
