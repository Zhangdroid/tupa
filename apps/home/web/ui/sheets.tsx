import { connectionsOf, DemoOnlyHere, useAccount } from '@tupa/account/react';
import { AsyncButton, Button, type Choice, Segmented, Sheet } from '@tupa/controls';
import { useEffect, useState } from 'react';
import { useMessages } from '../core/messages';
import { onlyHere, PhoneCode } from './pairing';

interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** The code is for another device, so a phone does not offer it for itself. */
export const onPhone = () => matchMedia('(pointer: coarse) and (max-width: 600px)').matches;

/** Lets another device in with a code. */
export const DeviceSheet = ({ open, onOpenChange }: SheetProps) => {
  const text = useMessages();
  const phone = onPhone() ? text.otherDevice : text.phone;
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={onlyHere() || onPhone() ? phone : text.scan}
    >
      {open && <PhoneCode />}
    </Sheet>
  );
};

/** Whether the owner can connect ChatGPT or Claude. A server without that answers 404. */
export const useAssistants = () => {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    fetch('/.well-known/oauth-authorization-server').then(
      (response) =>
        setReady(response.ok && /json/.test(response.headers.get('Content-Type') ?? '')),
      () => {},
    );
  }, []);
  return ready;
};

/** Kept for the next visit to the home page, so its line does not change under the eyes. */
let lastNames: string[] = [];

/** The names of the assistants that are let in. */
export const useAssistantNames = () => {
  const { account, state } = useAccount();
  const [names, setNames] = useState(lastNames);
  const online = state.status === 'signed-in' && !state.offline;
  useEffect(() => {
    if (!account || !online) return;
    let current = true;
    account.client.authorizations().then(
      (value) => {
        lastNames = connectionsOf(value).map(({ name }) => name);
        if (current) setNames(lastNames);
      },
      () => {},
    );
    return () => {
      current = false;
    };
  }, [account, online]);
  return names;
};

type Guided = 'chatgpt' | 'claude';
const guided: Choice<Guided>[] = [
  { value: 'chatgpt', label: 'ChatGPT' },
  { value: 'claude', label: 'Claude' },
];

/** The address for an assistant, and where it goes in the one that the person has. */
export const AssistantSheet = ({ open, onOpenChange }: SheetProps) => {
  const text = useMessages();
  const guide = text.assistantGuide;
  const [which, setWhich] = useState<Guided>('chatgpt');
  const address = `${location.origin}/mcp`;
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={text.assistant}>
      <div className="th-steps">
        <DemoOnlyHere />
        <code>{address}</code>
        <AsyncButton
          variant="primary"
          action={() => navigator.clipboard.writeText(address)}
          busy={text.copy}
          done={text.copied}
        >
          {text.copy}
        </AsyncButton>
        <Segmented
          aria-label={text.whichAssistant}
          items={guided}
          value={which}
          onValueChange={setWhich}
        />
        <ol>
          <li>{guide[which]}</li>
          <li>{guide.paste}</li>
          <li>{guide.choose}</li>
        </ol>
        <p>{guide.ask}</p>
      </div>
    </Sheet>
  );
};

/** Lets one more device in, below those that are signed in. */
export const AddDevice = () => {
  const text = useMessages();
  const [open, setOpen] = useState(false);
  return (
    <div>
      <Button onClick={() => setOpen(true)}>{onPhone() ? text.otherDevice : text.phone}</Button>
      <DeviceSheet open={open} onOpenChange={setOpen} />
    </div>
  );
};

/** Lets one more assistant in, below those that are connected. */
export const AddAssistant = () => {
  const text = useMessages();
  const canConnect = useAssistants();
  const [open, setOpen] = useState(false);
  if (!canConnect) return null;
  return (
    <div>
      <Button onClick={() => setOpen(true)}>{text.assistant}</Button>
      <AssistantSheet open={open} onOpenChange={setOpen} />
    </div>
  );
};
