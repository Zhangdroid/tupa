import { AsyncButton, Button, Card, HoldButton, RadioGroup, Sheet, Switch } from '@tupa/controls';
import { type ReactNode, useState, useSyncExternalStore } from 'react';
import { accountMessages } from '../messages';
import { Row } from '../row';
import { askDemo, demoState } from './connect';
import { type DemoRequest, type DemoSituation, demoSituations, demoVisits } from './index';
import { demoMessages } from './messages';

/** Says on every page of the demo that nothing here is real, and lets a visitor try other days. */
export const DemoNote = ({ language }: { language: string }) => {
  const text = demoMessages(language);
  const { copy, copied } = accountMessages(language);
  const state = useSyncExternalStore(demoState.subscribe, demoState.get, () => undefined);
  const [isOpen, setIsOpen] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  if (state && 'reason' in state)
    return (
      <Card className="ta-demo-failed">
        <p role="alert">{text.failed}</p>
        <div>
          <strong>{location.origin}</strong>
          <AsyncButton
            action={() => navigator.clipboard.writeText(location.origin)}
            busy={copy}
            done={copied}
          >
            {copy}
          </AsyncButton>
        </div>
        <small>{state.reason}</small>
      </Card>
    );
  const ask = async (request: DemoRequest, reload = true) => {
    setIsBusy(true);
    try {
      const { next } = await askDemo(request);
      // Another page starts afresh, so that nothing of the other server stays on the screen.
      if (next) location.assign(next);
      if (next?.startsWith(`${location.pathname}#`) || (!next && reload)) location.reload();
    } finally {
      setIsBusy(false);
    }
  };
  const { situation, connected } = state ?? { situation: undefined, connected: true };
  return (
    <>
      <button
        type="button"
        className="ta-demo"
        aria-label={text.open}
        title={text.open}
        disabled={!state}
        onClick={() => setIsOpen(true)}
      >
        <span>{text.open}</span>
        <span>{text.short}</span>
      </button>
      <Sheet open={isOpen} onOpenChange={setIsOpen} title={text.title}>
        <div className="ta-demo-sheet">
          <p>{text.body}</p>
          <Section>
            <Row label={text.own} detail={text.ownHint}>
              <Button variant="primary" href="https://tupa.one/install">
                {text.ownAction}
              </Button>
            </Row>
          </Section>
          <Section title={text.situation}>
            <RadioGroup<DemoSituation>
              aria-label={text.situation}
              items={demoSituations.map((value) => ({ value, label: text.situations[value] }))}
              {...(situation && { value: situation })}
              onValueChange={(next) => void ask({ do: 'change', situation: next })}
            />
            <Row label={text.connected} detail={text.connectedHint}>
              <Switch
                aria-label={text.connected}
                checked={connected}
                disabled={isBusy}
                onCheckedChange={(next) => void ask({ do: 'change', connected: next }, false)}
              />
            </Row>
          </Section>
          <Section>
            {demoVisits.map((what) => (
              <Row key={what} label={text.visits[what][0]}>
                <Button
                  disabled={isBusy || !connected || situation === 'setup'}
                  onClick={() => void ask({ do: 'visit', what })}
                >
                  {text.visits[what][1]}
                </Button>
              </Row>
            ))}
          </Section>
          <Section>
            <Row label={text.password} detail={text.passwordHint} />
            <Row label={text.again} detail={text.againHint}>
              <HoldButton onConfirm={() => void ask({ do: 'again' })}>{text.hold}</HoldButton>
            </Row>
          </Section>
        </div>
      </Sheet>
    </>
  );
};

const Section = ({ title, children }: { title?: string; children: ReactNode }) => (
  <Card as="section">
    {title && <h2 className="t-heading">{title}</h2>}
    {children}
  </Card>
);
