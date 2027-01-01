import { DemoOnlyHere, useAccount } from '@tupa/account/react';
import { Button, Icon } from '@tupa/controls';
import { useEffect, useState } from 'react';
import { encode } from 'uqr';
import { useMessages } from '../core/messages';

type Step =
  | { name: 'making' }
  | { name: 'ready'; address: string; expiresAt: number }
  | { name: 'expired' }
  | { name: 'failed' }
  | { name: 'paired'; device: string | undefined };
const pollMs = 2000;

const QrCode = ({ text, label }: { text: string; label: string }) => {
  const { data, size } = encode(text, { ecc: 'M', border: 0 });
  const path = data
    .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : '')))
    .join('');
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <path d={path} fill="#16211e" />
    </svg>
  );
};

/** Such an address always leads to the device itself, so a phone would look for the server on the phone. */
export const onlyHere = () => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

/** What a phone needs: a code to scan, or first an address that it can reach. */
export const PhoneCode = () => {
  const text = useMessages();
  if (!onlyHere())
    return (
      <>
        <p className="th-hint">{text.scanHint}</p>
        <PairingCode />
      </>
    );
  return (
    <div className="th-steps">
      <p>{text.phoneAway}</p>
      <Button
        variant="primary"
        onClick={() => window.open('https://tupa.one/docs/install#outside', '_blank', 'noopener')}
      >
        {text.phoneAwayHow}
      </Button>
    </div>
  );
};

/** A QR code that signs in a phone. It tells the person when the phone has used it. */
export const PairingCode = () => {
  const text = useMessages();
  const { account } = useAccount();
  const [step, setStep] = useState<Step>({ name: 'making' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!account) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const { client } = account;
    const devices = async () => (await client.loginSessions()).items;
    const start = async () => {
      setStep({ name: 'making' });
      const known = new Set((await devices()).map(({ id }) => id));
      const { code, expiresAt } = await client.pairDevice();
      if (stopped) return;
      setStep({ name: 'ready', address: `${account.origin}/pair#${code}`, expiresAt });
      const poll = async () => {
        // A failed check is tried again. The code itself may already have been used.
        const added = await devices().then(
          (items) => items.find(({ id }) => !known.has(id)),
          () => undefined,
        );
        if (stopped) return;
        if (added) setStep({ name: 'paired', device: added.label });
        else if (Date.now() >= expiresAt) setStep({ name: 'expired' });
        else timer = setTimeout(() => void poll(), pollMs);
      };
      timer = setTimeout(() => void poll(), pollMs);
    };
    start().catch(() => !stopped && setStep({ name: 'failed' }));
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [account, attempt]);

  return (
    <div className="th-pairing">
      <div className="th-code" data-step={step.name}>
        {step.name === 'ready' && <QrCode text={step.address} label={text.codeLabel} />}
        {step.name === 'paired' && <Icon name="check" className="t-draw" />}
        {(step.name === 'expired' || step.name === 'failed') && (
          <Button onClick={() => setAttempt(attempt + 1)}>{text.newCode}</Button>
        )}
      </div>
      <p role="status">
        {step.name === 'paired'
          ? text.paired(step.device ?? text.aDevice)
          : step.name === 'expired'
            ? text.codeExpired
            : step.name === 'failed'
              ? text.codeFailed
              : text.codeSecret}
      </p>
      <DemoOnlyHere />
    </div>
  );
};
