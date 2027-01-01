import { execFileSync } from 'node:child_process';
import { globSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parse } from 'yaml';

const workflow = (name) => parse(readFileSync('.github/workflows/' + name + '.yml', 'utf8'));

void test('workflows are readable and the release check refers to the live branch job', () => {
  for (const file of globSync('.github/workflows/*.{yml,yaml}')) {
    const config = parse(readFileSync(file, 'utf8'));
    assert.ok(config.on && config.jobs, file);
  }
  const job = workflow('report').jobs.release;
  assert.equal(job.name, 'Release what passed');
  assert.equal(job.needs, 'check');
  assert.match(job.if, /needs.check.result == 'success'/);
});

void test('phone builds and screenshots use the same key on each platform', () => {
  for (const platform of ['ios', 'android']) {
    const build = workflow('phones').jobs[platform === 'ios' ? 'ios-app' : 'android-build'];
    const screens = workflow('phone-screens').jobs[platform];
    const key = (job) => job.steps.find((step) => step.id === 'key').run;
    assert.equal(key(build), key(screens));
    assert.ok(key(build).includes('scripts/verify/phone-cache.sh ' + platform));
    const output = execFileSync('bash', ['scripts/verify/phone-cache.sh', platform], {
      encoding: 'utf8',
    });
    assert.match(output, /^key=(iphone|android)-apps-[a-f0-9]{20}\s*$/);
  }
});

void test('the main ruleset can check both direct candidates and pull requests', () => {
  const { on, jobs } = workflow('apps');
  assert.deepEqual(on.push, { branches: ['main', 'check/**'] });
  assert.equal(on.pull_request, null);
  assert.equal(jobs.apps.name, 'App structure and store metadata');
  assert.ok(jobs.apps.steps.some(({ run }) => run === 'node scripts/verify/app.mjs'));
});
