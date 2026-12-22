import { exportAccount } from '@tupa/sdk/account-archive';
import { AsyncButton, Card } from '@tupa/controls';
import { useState } from 'react';
import { explain, useAccount, useAccountContext } from './context';
import { accountMessages } from './messages';

/** A copy of everything, as one file. Put it on a settings page. */
export const DataSection = () => {
  const { account, state } = useAccount();
  const text = accountMessages(useAccountContext().language);
  const [problem, setProblem] = useState<string>();
  if (!account || state.status !== 'signed-in') return null;
  const download = async () => {
    setProblem(undefined);
    const now = new Date();
    const file = await exportAccount(account.client, now);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()];
    link.download = `tupa-${day.map((part) => String(part).padStart(2, '0')).join('-')}.zip`;
    link.click();
    // Safari reads the file after the click.
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  };
  return (
    <Card as="section" className="ta-data">
      <h2 className="t-heading">{text.data}</h2>
      <p role="status">{problem ?? text.dataHint}</p>
      <div>
        <AsyncButton
          action={download}
          busy={text.downloading}
          done={text.downloaded}
          onError={(error) => setProblem(explain(error, text))}
        >
          {text.downloadCopy}
        </AsyncButton>
      </div>
    </Card>
  );
};
