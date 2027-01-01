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

void test('CI runs a whole code check and exactly one assigned slice of browser checks', () => {
  const { plan, verify } = workflow('ci').jobs;
  assert.equal(verify.needs, 'plan');
  assert.match(plan.steps.at(-1).run, /scripts\/verify\/plan\.mjs/);
  assert.equal(verify.strategy.matrix.part, '${{ fromJSON(needs.plan.outputs.checks) }}');
  const run = (part, scope, since = '') =>
    execFileSync('bash', ['-euc', 'pnpm() { printf "%s\\n" "$@"; }\n' + verify.steps.at(-1).run], {
      env: { PATH: process.env.PATH, PART: part, SCOPE: scope, SINCE: since },
      encoding: 'utf8',
    })
      .trim()
      .split('\n');
  assert.deepEqual(run('code', 'backend'), ['verify', '--group', 'code', '--backend']);
  assert.deepEqual(run('pages:2/3', 'changed', 'base'), [
    'verify',
    '--group',
    'pages',
    '--shard',
    '2/3',
    '--since',
    'base',
  ]);
  assert.deepEqual(run('pages:1/2', 'all'), [
    'verify',
    '--group',
    'pages',
    '--shard',
    '1/2',
    '--all',
  ]);
  assert.deepEqual(run('pages:1/1', 'frontend'), [
    'verify',
    '--group',
    'pages',
    '--shard',
    '1/1',
    '--frontend',
  ]);
  assert.equal(verify['timeout-minutes'], workflow('report').jobs.check['timeout-minutes']);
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

void test('a missed Mac never requests an absent archive or suppresses Android pictures', () => {
  const jobs = workflow('phones').jobs;
  const request = jobs.screens.steps.at(-1);
  assert.deepEqual(jobs.screens.needs, ['ios-app', 'ios-build', 'android-build', 'ios', 'android']);
  assert.doesNotMatch(jobs.screens.if, /run_attempt/);
  assert.match(jobs['ios-app'].outputs['cached-at'], /cache-hit == 'true' && github.run_attempt/);
  assert.match(jobs['ios-build'].outputs['built-at'], /app == 'built' && github.run_attempt/);
  assert.match(request.env.ANDROID_BUILD, /android-build.result == 'success'/);
  const dispatch = (attempt, cache, ios, android) =>
    execFileSync('bash', ['-euc', 'gh() { printf "%s\\n" "$@"; }\n' + request.run], {
      env: {
        PATH: process.env.PATH,
        GITHUB_RUN_ATTEMPT: attempt,
        GITHUB_SHA: 'source',
        GITHUB_REPOSITORY: 'owner/repo',
        IOS_CACHE: cache,
        IOS_BUILD: ios,
        ANDROID_BUILD: android,
      },
      encoding: 'utf8',
    })
      .split('\n')
      .filter((line) => line.startsWith('inputs['));
  const wanted = (platform) => ['inputs[commit]=source', 'inputs[platform]=' + platform];
  assert.deepEqual(dispatch('1', '', '', '1'), wanted('android'));
  assert.deepEqual(dispatch('1', '1', '', '1'), wanted('both'));
  assert.deepEqual(dispatch('1', '', '1', '1'), wanted('both'));
  assert.deepEqual(dispatch('1', '', '', ''), []);
  assert.deepEqual(dispatch('2', '', '2', '1'), wanted('ios'));
  assert.deepEqual(dispatch('2', '1', '', '2'), wanted('android'));
  assert.deepEqual(dispatch('2', '', '1', '1'), []);
  const screens = workflow('phone-screens');
  assert.equal(screens.on.workflow_dispatch.inputs.platform.default, 'both');
  for (const [name, other] of [
    ['ios', 'android'],
    ['android', 'ios'],
  ]) {
    const job = screens.jobs[name];
    assert.ok(job.if.includes("inputs.platform != '" + other + "'"));
    const restore = job.steps.find((step) => step.uses?.startsWith('actions/cache/restore'));
    assert.equal(restore.with['fail-on-cache-miss'], true);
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
  const report = workflow('report').jobs;
  const limits = [report.check, report.film].map((job) => job.strategy['max-parallel']);
  assert.ok(limits.every((limit) => Number.isInteger(limit) && limit > 0));
  assert.ok(
    limits[0] + limits[1] <= 15,
    'Reserve at least five runners for releases and app checks.',
  );
  assert.equal(jobs.promote.permissions.contents, 'write');
  assert.ok(jobs.promote.steps.every((step) => !step.uses));
  assert.match(jobs.promote.steps[0].run, /force=false/);
  assert.ok(!JSON.stringify(workflow('report').jobs.release).includes('heads/live'));
  assert.equal(workflow('review-query').jobs.check.environment.name, 'app-store');
  assert.match(workflow('review-query').jobs.check.if, /refs\/tags\/review-query-v1/);
  assert.ok(!JSON.stringify(jobs).includes('ASC_KEY'));
});

void test('continuous pushes can advance live without letting older jobs undo a release', () => {
  const step = workflow('web-release').jobs.promote.steps[0].run;
  const boundary = step.indexOf('source=$(gh api');
  assert.ok(boundary > 0);
  // Run the actual eligibility check with a local stand-in. Never invoke the GitHub CLI.
  const check = (env = {}) =>
    execFileSync(
      'bash',
      [
        '-c',
        `
    gh() {
      case "$2" in
        git/ref/heads/main) echo "$MAIN" ;;
        git/ref/heads/live) echo ticket ;;
        git/commits/ticket) echo '{"message":"deploy: {\\"source\\":\\"${'a'.repeat(40)}\\"}"}' ;;
        repos/org/repo/compare/${'a'.repeat(40)}...candidate?per_page=1) echo "$PROGRESS" ;;
        repos/org/repo/compare/candidate...newer?per_page=1) echo "$LINEAGE" ;;
        *) exit 2 ;;
      esac
    }
    ${step.slice(0, boundary)}
    echo eligible
  `,
      ],
      {
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH,
          API: 'git',
          GITHUB_REPOSITORY: 'org/repo',
          GITHUB_SHA: 'candidate',
          MAIN: 'newer',
          GITHUB_RUN_ATTEMPT: '1',
          GITHUB_EVENT_NAME: 'push',
          PROGRESS: 'ahead',
          LINEAGE: 'ahead',
          ...env,
        },
      },
    )
      .trim()
      .endsWith('eligible');
  assert.ok(check());
  for (const status of ['behind', 'identical', 'diverged', '']) {
    assert.ok(!check({ PROGRESS: status }));
    assert.ok(!check({ LINEAGE: status }));
  }
  assert.ok(!check({ GITHUB_RUN_ATTEMPT: '2' }));
  assert.ok(!check({ GITHUB_EVENT_NAME: 'schedule' }));
  assert.ok(!check({ GITHUB_EVENT_NAME: 'workflow_dispatch' }));
  assert.ok(check({ GITHUB_EVENT_NAME: 'schedule', MAIN: 'candidate' }));
});
