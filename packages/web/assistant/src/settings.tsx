import { useAccount } from '@tupa/account/react';
import {
  AsyncButton,
  Button,
  Card,
  HoldButton,
  SelectField,
  TextField,
  useField,
} from '@tupa/controls';
import {
  type AssistantModelChoice,
  type AssistantModels,
  type AssistantProvider,
  type AssistantState,
  assistantTiers,
} from '@tupa/schemas/assistant';
import { CloudError } from '@tupa/sdk';
import { use, useEffect, useState } from 'react';
import type { AssistantMessages } from './messages';
import { Agree } from './agree';
import { canAnswer, Context, offerOf, useAssistantContext } from './context';
import { Face } from './face';

/** Where a person gets a key, and who receives what they ask. */
const providers = {
  anthropic: {
    company: 'Anthropic',
    host: 'api.anthropic.com',
    keys: 'https://platform.claude.com/settings/keys',
  },
  openai: {
    company: 'OpenAI',
    host: 'api.openai.com',
    keys: 'https://platform.openai.com/api-keys',
  },
  deepseek: {
    company: 'DeepSeek',
    host: 'api.deepseek.com',
    keys: 'https://platform.deepseek.com/api_keys',
  },
};

/** A person knows the name of a company better than its address. */
const companyOf = ({ provider, host }: NonNullable<AssistantState['settings']>) =>
  provider === 'own' ? host : providers[provider].company;

/** The card for the settings of every app. */
export const AssistantSection = () => {
  const assistant = use(Context);
  const { state: account } = useAccount();
  const [open, setOpen] = useState<'key' | 'agree'>();
  const [problem, setProblem] = useState('');
  const online = account.status === 'signed-in' && !account.offline;
  const { client, setState } = assistant ?? {};
  useEffect(() => {
    if (online && client && setState) client.assistant.state().then(setState, () => {});
  }, [client, online, setState]);
  if (!assistant) return null;
  const { state, reader, text } = assistant;
  const settings = state?.settings;
  // It answers until the person chooses another one, and reads the lines of forms as well.
  const server = settings || !state?.server?.agreedAt ? undefined : state.server;
  const offer = offerOf(state);
  const close = () => setOpen(undefined);
  return (
    <Card as="section" className="ts-section">
      <header>
        <Face lit={state !== undefined && canAnswer(state)} />
        <h2 className="t-heading">{text.title}</h2>
      </header>
      {/* In place, because a settings sheet cannot open a second sheet over itself. */}
      {open === 'agree' && offer ? (
        <Agree titled offer={offer} onAgreed={close} onLater={close} />
      ) : open === 'key' ? (
        <SetUp onDone={close} onBack={close} />
      ) : (
        <>
          <p>
            {settings
              ? `${text.on(settings.model, companyOf(settings))}${text.where}`
              : server
                ? `${text.onServer(server.company ?? server.host)}${text.where}`
                : offer
                  ? text.offered(offer.company)
                  : text.off}
          </p>
          {reader?.by === 'server' && !reader.host && (
            <p className="ts-quiet">{text.readsServer}</p>
          )}
          <p className="ts-refusal" role="alert">
            {problem}
          </p>
          <div className="ts-ways">
            <Button disabled={!state} onClick={() => setOpen('key')}>
              {settings ? text.change : server || offer ? text.ownKey : text.setUp}
            </Button>
            {/* Turning it on and off take the same place, so the first button never moves. */}
            {offer && <Button onClick={() => setOpen('agree')}>{text.turnOn}</Button>}
            {server && (
              <Button
                onClick={() => {
                  setProblem('');
                  assistant.client.assistant
                    .agree({ host: server.host, agreed: false })
                    .then(assistant.setState, (error: unknown) => setProblem(explain(error, text)));
                }}
              >
                {text.stopServer}
              </Button>
            )}
          </div>
        </>
      )}
    </Card>
  );
};

const explain = (error: unknown, text: AssistantMessages) => {
  if (!(error instanceof CloudError)) return text.offline;
  const { message } = error;
  if (message === 'invalid_endpoint') return text.badAddress;
  if (message === 'model_missing') return text.noModels;
  return message in text.failures
    ? text.failures[message as keyof typeof text.failures]
    : text.failures.failed;
};
class Unfinished extends Error {}

/** Choosing who answers. Nothing is saved before the provider has accepted the key. */
export const SetUp = ({
  onDone,
  onBack,
}: {
  onDone: () => void;
  /** Leaves without a choice, where there is something to go back to. */
  onBack?: (() => void) | undefined;
}) => {
  const { client, state, setState, text } = useAssistantContext();
  const saved = state?.settings ?? null;
  const [provider, setProvider] = useState<AssistantProvider>(saved?.provider ?? 'anthropic');
  const [problem, setProblem] = useState('');
  const isSaved = saved?.provider === provider;
  const own = provider === 'own';
  const keeps = isSaved && saved.hasKey;
  const key = useField('', (value) => (own || keeps || value.trim() ? null : text.needKey));
  const address = useField(saved?.endpoint ?? '', (value) =>
    value.trim() ? null : text.needAddress,
  );
  const show = (settings: AssistantState['settings']) =>
    setState({ ownAddress: false, server: null, offer: null, ...state, settings });

  const save = async () => {
    setProblem('');
    if (!(own ? address : key).check()) throw new Unfinished();
    const settings = await client.assistant.save({
      provider,
      ...(key.value.trim() ? { key: key.value.trim() } : {}),
      ...(own ? { endpoint: address.value.trim() } : {}),
    });
    key.setValue('');
    show(settings);
  };
  const names = (Object.keys(text.providers) as AssistantProvider[]).filter(
    (name) => name !== 'own' || state?.ownAddress,
  );
  return (
    <div className="ts-setup">
      <p>{state?.server || state?.offer ? text.ownKeyIntro : text.setUpIntro}</p>
      <SelectField
        label={text.provider}
        value={provider}
        onValueChange={(next) => {
          setProvider(next);
          setProblem('');
          key.setError(null);
        }}
        items={names.map((value) => ({ value, label: text.providers[value] }))}
      />
      <form noValidate onSubmit={(event) => event.preventDefault()}>
        {own && (
          <TextField
            label={text.address}
            example="http://127.0.0.1:11434"
            type="url"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            {...address.props}
          />
        )}
        <TextField
          label={keeps ? text.keySaved : own ? text.keyOptional : text.key}
          type="password"
          // A password manager must not offer to save it as the password of this server.
          autoComplete="off"
          data-1p-ignore=""
          data-lpignore="true"
          autoCapitalize="none"
          spellCheck={false}
          {...key.props}
        />
        <p className="ts-quiet">
          {own
            ? text.addressHint
            : `${text.goesTo(providers[provider].company, providers[provider].host)}${text.bills}`}{' '}
          {!own && (
            <a href={providers[provider].keys} target="_blank" rel="noreferrer noopener">
              {text.getKey}
            </a>
          )}
        </p>
        <p className="ts-refusal" role="alert">
          {problem}
        </p>
        <AsyncButton
          type="submit"
          variant={isSaved ? 'default' : 'primary'}
          action={save}
          onError={(error) => {
            if (!(error instanceof Unfinished)) setProblem(explain(error, text));
          }}
          busy={text.checking}
          done={text.accepted}
        >
          {own ? text.check : text.agreeKey}
        </AsyncButton>
      </form>
      {!saved && onBack && (
        <Button variant="ghost" onClick={onBack}>
          {text.back}
        </Button>
      )}
      {isSaved && (
        <>
          <ModelChoice onProblem={(error) => setProblem(explain(error, text))} onSaved={show} />
          <Button variant="primary" onClick={onDone}>
            {text.done}
          </Button>
          <div className="ts-off">
            <HoldButton
              onConfirm={() =>
                void client.assistant.turnOff().then(
                  () => show(null),
                  (error: unknown) => setProblem(explain(error, text)),
                )
              }
            >
              {text.turnOff}
            </HoldButton>
            <p className="ts-quiet">{text.turnOffHint}</p>
          </div>
        </>
      )}
    </div>
  );
};

const automatic = 'automatic';
const each = 'each';

/** Most people leave it to Tupa. Whoever wants to can use one model, or one for each kind of work. */
const ModelChoice = ({
  onSaved,
  onProblem,
}: {
  onSaved: (settings: NonNullable<AssistantState['settings']>) => void;
  onProblem: (error: unknown) => void;
}) => {
  const { client, state, text } = useAssistantContext();
  const { provider, models, host } = state!.settings!;
  const [offer, setOffer] = useState<AssistantModels>();
  useEffect(() => {
    let current = true;
    client.assistant.models().then(
      (next) => current && setOffer(next),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [client, provider, host]);
  const names = assistantTiers.map((tier) => models[tier]);
  const [first] = names;
  const single = first && names.every((name) => name === first) ? first : undefined;
  const [open, setOpen] = useState(!single && names.some(Boolean));
  const save = (next: AssistantModelChoice) =>
    void client.assistant.save({ provider, models: next }).then(onSaved, onProblem);
  const all = [...new Set([...names.flatMap((name) => name ?? []), ...(offer?.items ?? [])])];
  const plain = all.map((value) => ({ value, label: value }));
  return (
    <>
      <SelectField
        label={text.model}
        value={open ? each : (single ?? automatic)}
        onValueChange={(next) => {
          setOpen(next === each);
          if (next === automatic) save({});
          else if (next !== each) save({ quick: next, daily: next, deep: next });
        }}
        items={[
          { value: automatic, label: text.automatic },
          { value: each, label: text.eachKind },
          ...plain,
        ]}
      />
      {open &&
        assistantTiers.map((tier) => {
          const [label, hint] = text.tiers[tier];
          return (
            <div key={tier} className="ts-tier">
              <SelectField
                label={label}
                value={models[tier] ?? automatic}
                onValueChange={(next) => {
                  const { [tier]: _, ...others } = models;
                  save(next === automatic ? others : { ...others, [tier]: next });
                }}
                items={[
                  {
                    value: automatic,
                    label: offer ? text.chosenByTupa(offer.recommended[tier]) : text.automatic,
                  },
                  ...plain,
                ]}
              />
              <p className="ts-quiet">{hint}</p>
            </div>
          );
        })}
    </>
  );
};
