import { useAccount, useRegion } from '@tupa/account/react';
import { AsyncButton, Button, Grow } from '@tupa/controls';
import type { RecoveryStatus, ServerCheck } from '@tupa/schemas/server-status';
import { useEffect, useState } from 'react';
import { useMessages } from '../../core/messages';
import { useLanguage } from '../../core/preferences';

export function useRecovery() {
  const { account } = useAccount();
  const [jobs, setJobs] = useState<RecoveryStatus>();
  const [report, setReport] = useState<ServerCheck>();
  const [unavailable, setUnavailable] = useState(false);
  const [failed, setFailed] = useState(false);
  const client = account?.client;
  useEffect(() => {
    let current = true;
    void client?.recoveryStatus().then(
      (value) => {
        if (current) setJobs(value);
      },
      () => {
        if (current) setUnavailable(true);
      },
    );
    return () => {
      current = false;
    };
  }, [client]);
  const run = async () => {
    if (!client) return;
    setFailed(false);
    setReport(undefined);
    try {
      const [next, result] = await Promise.all([client.recoveryStatus(), client.checkServer()]);
      setUnavailable(false);
      setJobs(next);
      setReport(result);
    } catch {
      setFailed(true);
    }
  };
  return { jobs, report, unavailable, failed, run };
}

export function Recovery({
  jobs,
  report,
  unavailable,
  failed,
  run,
}: ReturnType<typeof useRecovery>) {
  const all = useMessages();
  const text = all.server.recovery;
  const region = useRegion(useLanguage());
  const broken = report?.services
    .filter((s) => s.state === 'failed')
    .map((s) => all.server.services[s.id]);
  const when = (value: number) =>
    new Date(value).toLocaleString(region, { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <>
      <section className="ths-numbers ths-maintenance" aria-labelledby="ths-recovery" data-page>
        <h2 className="t-heading" id="ths-recovery">
          {text.title}
        </h2>
        <div className="ths-details" aria-live="polite">
          <Grow>
            <dl>
              {(['backup', 'drill'] as const).map((key) => {
                const job = jobs?.[key];
                return (
                  <div key={key}>
                    <dt>{text[key]}</dt>
                    <dd>
                      {job?.success
                        ? when(job.success)
                        : job
                          ? text[job.state]
                          : unavailable
                            ? text.unreadable
                            : text.checking}
                      {job?.success && job.state !== 'verified' && <small>{text[job.state]}</small>}
                    </dd>
                  </div>
                );
              })}
            </dl>
            <p>{text.how}</p>
          </Grow>
        </div>
        <Button
          href="https://github.com/Zhangdroid/tupa/blob/main/docs/operate/recovery.md"
          target="_blank"
          rel="noreferrer"
        >
          {text.guide}
        </Button>
      </section>
      <section className="ths-numbers ths-maintenance" data-page aria-labelledby="ths-storage">
        <h2 className="t-heading" id="ths-storage">
          {text.storage}
        </h2>
        <div className="ths-details" aria-live="polite">
          <Grow>
            <p>{text.scope}</p>
            {failed && <p>{text.unreadable}</p>}
            {report && (
              <>
                <p>{report.database && report.storage ? text.good : text.bad}</p>
                <p>
                  {report.sampled === 0
                    ? text.empty
                    : text.sample
                        .replace('{count}', String(report.sampled))
                        .replace('{failed}', String(report.failed))}
                </p>
                {!!broken?.length && (
                  <dl>
                    <div>
                      <dt>{text.recent}</dt>
                      <dd>{new Intl.ListFormat(region).format(broken)}</dd>
                    </div>
                  </dl>
                )}
                <div>
                  <AsyncButton
                    action={() =>
                      navigator.clipboard.writeText(JSON.stringify({ jobs, report }, null, 2))
                    }
                    busy={text.copy}
                    done={all.copied}
                  >
                    {text.copy}
                  </AsyncButton>
                </div>
              </>
            )}
          </Grow>
        </div>
        <AsyncButton action={run} busy={text.checking} done={text.check}>
          {text.check}
        </AsyncButton>
      </section>
    </>
  );
}
