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

void test('the website, hosted deployments and mobile release gate stay independent', () => {
  const { jobs } = workflow('web-release');
  assert.deepEqual(jobs.demo.needs, 'plan');
  assert.deepEqual(jobs.server.needs, 'plan');
  assert.deepEqual(jobs.review.needs, ['server', 'demo', 'services']);
  assert.equal(jobs.review.if, "!cancelled() && needs.server.result == 'success'");
  assert.equal(jobs.promote.outputs.ticket, '${{ steps.send.outputs.ticket }}');
  assert.deepEqual(jobs.confirm.permissions, { contents: 'read', checks: 'read' });
  assert.equal(jobs.confirm.steps.at(-1).env.TICKET, '${{ needs.promote.outputs.ticket }}');
  assert.match(jobs.confirm.steps.at(-1).run, /status.mjs --watch/);
  assert.ok(workflow('report').jobs.film.strategy['max-parallel'] <= 7);
  assert.equal(jobs.promote.permissions.contents, 'write');
  assert.ok(jobs.promote.steps.every((step) => !step.uses));
  assert.match(jobs.promote.steps[0].run, /force=false/);
  assert.ok(!JSON.stringify(workflow('report').jobs.release).includes('heads/live'));
  assert.equal(workflow('review-query').jobs.check.environment.name, 'app-store');
  assert.match(workflow('review-query').jobs.check.if, /refs\/tags\/review-query-v1/);
  assert.ok(!JSON.stringify(jobs).includes('ASC_KEY'));
});
