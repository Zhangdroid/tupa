import { useAccount, useRegion } from '@tupa/account/react';
import { AsyncButton, Button, Grow, Menu } from '@tupa/controls';
import type { CopyRule, CopyView, CopyChange } from '@tupa/schemas/copies';
import type { CloudRecord } from '@tupa/schemas';
import { useEffect, useState } from 'react';
import { useMessages } from '../../core/messages';
import { useLanguage } from '../../core/preferences';
import type { Words } from '../../core/data/words';

type Review = { input: CopyChange; count: number; bytes: number };
const same = (a: CopyRule, b: CopyRule) => JSON.stringify(a) === JSON.stringify(b);

/** Inventory and Server share exactly the same preview and confirmation. */
export function Copies({ record, words }: { record?: CloudRecord; words: Words }) {
  const { account } = useAccount();
  const client = account?.client;
  const { server } = useMessages();
  const text = server.copies;
  type Destination = CopyView['targets'][number];
  const provider = (t: Destination) =>
    t.kind === 'google-drive'
      ? text.googleDrive
      : t.kind === 'icloud-drive'
        ? text.icloudDrive
        : t.kind === 'local'
          ? server.disk
          : t.kind.toUpperCase();
  const destinationName = (t: Destination) => [t.id, provider(t)].join(' \u00b7 ');
  const region = useRegion(useLanguage());
  const [view, setView] = useState<CopyView>();
  const [failed, setFailed] = useState(false);
  const [destination, setDestination] = useState('');
  const [choice, setChoice] = useState('');
  const [review, setReview] = useState<Review>();
  const [refresh, reload] = useState(0);
  const id = record?.id,
    zone = record?.zoneId;
  useEffect(() => {
    let current = true;
    setReview(undefined);
    setFailed(false);
    setView(undefined);
    if (client && typeof client.copies === 'function')
      void client.copies(id && zone ? { id, zone } : {}).then(
        (data) => {
          if (current) setView(data);
        },
        () => {
          if (current) setFailed(true);
        },
      );
    return () => {
      current = false;
    };
  }, [client, id, zone, record?.updatedAt, refresh]);
  const target = view?.targets.find((t) => t.id === destination) ?? view?.targets[0];
  const item = record ? view?.items.find((i) => i.id === id) : undefined;
  const scopes: CopyRule[] = record
    ? [
        { scope: 'item', zone: record.zoneId, id: record.id },
        ...(record.type === 'tupa.collection'
          ? [{ scope: 'collection' as const, zone: record.zoneId, id: record.id }]
          : []),
        { scope: 'type', type: record.type },
        { scope: 'zone', zone: record.zoneId },
        { scope: 'exclude', zone: record.zoneId, id: record.id },
      ]
    : [
        { scope: 'all' },
        ...Object.keys(view?.apps ?? {}).map((app) => ({ scope: 'app' as const, app })),
        ...(view?.zones ?? []).map((z) => ({ scope: 'zone' as const, zone: z.id })),
      ];
  const label = (r: CopyRule): string => {
    if (r.scope === 'app') return words.appName('app.' + r.app);
    if (r.scope === 'zone') return view?.zones.find((z) => z.id === r.zone)?.name ?? text.zone;
    if (r.scope === 'type') return r.type;
    return text[r.scope];
  };
  const rule = scopes.find((r) => JSON.stringify(r) === choice) ?? scopes[0]!;
  const enabled = !target?.rules.some((r) => same(r, rule));
  const action = enabled ? text.add : text.remove;
  const change = async () => {
    if (!client || !view || !target) return;
    setFailed(false);
    try {
      const input = review?.input ?? { rule, target: target.id, revision: view.revision, enabled };
      const result = await client.changeCopies(input);
      if (result.applied) reload((n) => n + 1);
      else
        setReview({
          input: { ...input, confirm: result.confirm },
          count: result.count,
          bytes: result.bytes,
        });
    } catch {
      setFailed(true);
      setReview(undefined);
    }
  };
  const list = new Intl.ListFormat(region);
  const available = view && (!record || item);
  if (!view && !failed) return null;
  const Heading = record ? 'h3' : 'h2';
  return (
    <section className={record ? undefined : 'ths-numbers'} data-page>
      <Heading className="t-heading">{text.title}</Heading>
      <Grow>
        <div className={record ? undefined : 'ths-report'} aria-live="polite">
          {available && (
            <>
              <dl className="thd-facts">
                <div>
                  <dt>{text.record}</dt>
                  <dd>
                    {view.records} ·{' '}
                    {Object.hasOwn(server.places, view.place)
                      ? server.places[view.place as keyof typeof server.places]
                      : view.place}
                  </dd>
                </div>
                {(!record || item?.asset) && (
                  <div>
                    <dt>{text.file}</dt>
                    <dd>{view.files.toLowerCase() === 'local' ? server.disk : view.files}</dd>
                  </div>
                )}
                {view.targets.map((t) => {
                  const location = item?.locations.find((l) => l.target === t.id);
                  const reasons =
                    location?.reasons ??
                    t.rules.filter(
                      (r) => r.scope === 'app' || r.scope === 'all' || r.scope === 'zone',
                    );
                  return (
                    <div key={t.id}>
                      <dt>
                        {t.id}
                        {t.kind === 'google-drive' || t.kind === 'icloud-drive' ? (
                          <br />
                        ) : (
                          ' \u00b7 '
                        )}
                        {provider(t)}
                      </dt>
                      <dd>
                        {location
                          ? text[location.state]
                          : !t.rules.some((r) => r.scope !== 'exclude')
                            ? text.none
                            : text.summary
                                .replace('{ready}', String(t.current))
                                .replace('{total}', String(t.count))}
                        {!record && t.problem && <p>{text[t.problem]}</p>}
                        {location?.verified && (
                          <p>
                            {text.previous} · {new Date(location.verified).toLocaleString(region)}
                          </p>
                        )}
                        {!!reasons.length && (
                          <p>
                            {text.rules} · {list.format(reasons.map(label))}
                          </p>
                        )}
                      </dd>
                    </div>
                  );
                })}
              </dl>
              {!target ? (
                <p className="th-hint">{text.idle}</p>
              ) : review ? (
                <>
                  <p>
                    {action} ·{' '}
                    {rule.scope === 'exclude'
                      ? list.format(view.targets.map(destinationName))
                      : destinationName(target)}{' '}
                    · {label(rule)}
                  </p>
                  {rule.scope === 'app' && (
                    <p>{list.format([...(view.apps[rule.app] ?? []), 'app.' + rule.app + '.*'])}</p>
                  )}
                  <p>
                    {text.cost
                      .replace('{total}', String(review.count))
                      .replace('{size}', words.bytes(review.bytes))}
                  </p>
                  {rule.scope === 'exclude' && <p>{text.limit}</p>}
                  {(!enabled || rule.scope === 'exclude') && <p>{text.retained}</p>}
                  <div className="thd-actions">
                    <AsyncButton
                      action={change}
                      busy={server.recovery.checking}
                      done={text.confirm}
                    >
                      {text.confirm}
                    </AsyncButton>
                    <Button onClick={() => setReview(undefined)}>{text.cancel}</Button>
                  </div>
                </>
              ) : (
                <>
                  {view.targets.length > 1 && (
                    <div className="thd-kind">
                      <span>{text.target}</span>
                      <Menu
                        aria-label={text.target}
                        value={target.id}
                        onValueChange={setDestination}
                        items={view.targets.map((t) => ({
                          value: t.id,
                          label: t.id,
                        }))}
                      />
                    </div>
                  )}
                  <div className="thd-kind">
                    <span>{text.scope}</span>
                    <Menu
                      aria-label={text.scope}
                      value={JSON.stringify(rule)}
                      onValueChange={setChoice}
                      items={scopes.map((r) => ({ value: JSON.stringify(r), label: label(r) }))}
                    />
                  </div>
                  <div className="thd-actions">
                    <AsyncButton action={change} busy={server.recovery.checking} done={action}>
                      {action}
                    </AsyncButton>
                    <Button onClick={() => reload((n) => n + 1)}>{text.refresh}</Button>
                  </div>
                </>
              )}
            </>
          )}
          {(failed || !available) && <p className="th-hint">{server.recovery.unreadable}</p>}
        </div>
      </Grow>
    </section>
  );
}
