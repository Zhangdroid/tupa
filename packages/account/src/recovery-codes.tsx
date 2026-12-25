import { AsyncButton, Button } from '@tupa/controls';
import { useState } from 'react';
import { useAccountContext } from './context';
import { accountMessages } from './messages';

/** Shows new recovery codes. The person cannot see them again. */
export const RecoveryCodes = ({
  codes,
  onKept,
  onSaved,
  wait,
}: {
  codes: string[];
  /** They were copied or downloaded, so nothing is lost when they go. */
  onKept?: () => void;
  onSaved: () => void | Promise<void>;
  /** What the button says while `onSaved` runs and after it, when the page then leaves. */
  wait?: { busy: string; done: string };
}) => {
  const { account, language } = useAccountContext();
  const text = accountMessages(language);
  const [copied, setCopied] = useState(false);
  const download = () => {
    const host = new URL(account!.origin).host;
    const url = URL.createObjectURL(
      new Blob([`Tupa, ${host}\n${text.codesHint}\n\n${codes.join('\n')}\n`], {
        type: 'text/plain',
      }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = `tupa-recovery-codes-${host.replace(/[^a-z0-9.-]/gi, '-')}.txt`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onKept?.();
  };
  return (
    <div className="ta-codes">
      <ul>
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div>
        <Button
          onClick={() => {
            navigator.clipboard.writeText(codes.join('\n')).then(
              () => {
                setCopied(true);
                onKept?.();
              },
              () => setCopied(false),
            );
          }}
        >
          {copied ? text.copied : text.copy}
        </Button>
        <Button onClick={download}>{text.download}</Button>
      </div>
      {wait ? (
        <AsyncButton variant="primary" action={async () => onSaved()} {...wait} stays>
          {text.saved}
        </AsyncButton>
      ) : (
        <Button variant="primary" onClick={() => void onSaved()}>
          {text.saved}
        </Button>
      )}
    </div>
  );
};
