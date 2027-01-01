import { useAccount, useRegion } from '@tupa/account/react';
import { AsyncButton, Grow } from '@tupa/controls';
import type { RecoveryStatus, ServerCheck } from '@tupa/schemas/server-status';
import { useEffect, useState } from 'react';
import { useMessages } from '../../core/messages';
import { useLanguage } from '../../core/preferences';

export function useRecovery() {
  const { account } = useAccount();
  const [jobs, setJobs] = useState<RecoveryStatus>();
  const [report, setReport] = useState<ServerCheck>();
  const [failed, setFailed] = useState(false);
  const client = account?.client;
  useEffect(() => {
    let current = true;
    void client?.recoveryStatus().then(
      (value) => {
        if (current) setJobs(value);
      },
      () => {
        if (current) setFailed(true);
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
      setJobs(next);
      setReport(result);
    } catch {
      setFailed(true);
    }
  };
  return { jobs, report, failed, run };
}

export function Recovery({ jobs, report, failed, run }: ReturnType<typeof useRecovery>) {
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
      <section className="ths-numbers" aria-labelledby="ths-recovery" data-page>
        <h2 className="t-heading" id="ths-recovery">
          {text.title}
        </h2>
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
                        : failed
                          ? text.unreadable
                          : text.checking}
                    {job?.success && job.state !== 'verified' && <small>{text[job.state]}</small>}
                  </dd>
                </div>
              );
            })}
          </dl>
          <div className="ths-report" aria-live="polite">
            <p>{text.how}</p>
            <div>
              <a
                className="ths-link"
                href="https://github.com/Zhangdroid/tupa/blob/main/docs/operate/recovery.md"
                target="_blank"
                rel="noreferrer"
              >
                {text.guide}
              </a>
            </div>
          </div>
        </Grow>
      </section>
      <section className="ths-numbers" data-page aria-labelledby="ths-storage">
        <h2 className="t-heading" id="ths-storage">
          {text.storage}
        </h2>
        <Grow>
          <div className="ths-report" aria-live="polite">
            <div>
              <AsyncButton action={run} busy={text.checking} done={text.check}>
                {text.check}
              </AsyncButton>
            </div>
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
          </div>
        </Grow>
      </section>
    </>
  );
}
