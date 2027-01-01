// Checks the ChatGPT plugin in services/relay/listing against the limits of OpenAI and packs it as
// dist/tupa-chatgpt-plugin.zip, for platform.openai.com/plugins:
//
//   node scripts/ops/chatgpt-plugin.mjs
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const source = resolve('services/relay/listing');
const output = resolve('dist/tupa-chatgpt-plugin.zip');
const read = (name) => JSON.parse(readFileSync(`${source}/${name}`, 'utf8'));
const { name, version, keywords, extensions } = read('plugin.json');
const { interface: ui, review, publication } = extensions['com.openai'];
const { positive, negative } = review.test_cases;

const errors = [];
const check = (isRight, message) => isRight || errors.push(message);
const within = (value, most, field) =>
  check(value?.length > 0 && value.length <= most, `${field} needs 1 to ${most} characters.`);

check(/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name), 'name takes lowercase letters, digits and hyphens.');
check(/^\d+\.\d+\.\d+$/.test(version), 'version is written like 2.0.0.');
check(keywords.length <= 25, 'No more than 25 keywords.');
within(ui.displayName, 30, 'displayName');
within(ui.shortDescription, 30, 'shortDescription');
within(ui.longDescription, 4000, 'longDescription');
check(ui.defaultPrompt.length <= 3, 'No more than 3 prompts.');
for (const prompt of ui.defaultPrompt) {
  within(prompt, 128, 'A prompt');
  check(!prompt.includes('@'), 'A prompt can’t call an app with @.');
}
for (const text of ui.capabilities) within(text, 120, 'A capability');
const logo = readFileSync(`${source}/${ui.logo}`);
check(logo.readUInt32BE(16) === logo.readUInt32BE(20), 'The logo is not square.');
check(positive.length === 5 && negative.length === 3, 'It takes 5 positive and 3 negative tests.');
for (const test of [...positive, ...negative])
  check(test.description && test.prompt && test.expected_behavior, 'A test is not complete.');
within(publication.release_notes, 4000, 'release_notes');
// A tool that the relay does not pass on can't be part of a test.
const tools = readFileSync('services/relay/src/tools.ts', 'utf8');
for (const tool of positive.flatMap((test) => test.tools_triggered.split(', ')))
  check(tools.includes(`'${tool}'`), `There is no tool ${tool}.`);
for (const server of Object.values(read('mcp.json').mcpServers))
  check(server.url === 'https://mcp.tupa.one/my/mcp', 'The address is not the one of the relay.');
if (errors.length) throw Error(errors.join('\n'));

mkdirSync('dist', { recursive: true });
rmSync(output, { force: true });
execFileSync('zip', ['-rqX', output, 'plugin.json', 'mcp.json', 'assets'], { cwd: source });
console.log(`Wrote ${output}`);
