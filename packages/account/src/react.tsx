import { CloudError } from '@tupa/sdk';
import { AsyncButton, Button, Card, Ground, Grow, TextField, useField } from '@tupa/controls';
import { type ReactNode, useState } from 'react';
import { demoPerson, isDemo } from './demo';
import { dismissed, explain, Unfinished, useAccountContext } from './context';
import { accountMessages } from './messages';

export { AccountProvider, type AccountProviderProps, useAccount } from './context';
export { DemoOnlyHere } from './demo/only-here';
export { loadAccountMessages } from './messages';
export { BrokenPage } from './broken';
export { RecoveryCodes } from './recovery-codes';
export {
  AccountAvatar,
  AccountSection,
  AccountWindow,
  EditAccount,
  useLookSaved,
  useOwnLook,
  useSetLook,
} from './profile';
export { faces, type PersonFace } from './faces';
export { firstCrop, partOf, type Crop } from './crop';
export { CropFrame, CropSheet } from './photo';
export { AccountDetails, SignOut } from './details';
export { AccessSection } from './access';
export { connectionsOf, ConnectionsSection } from './connections';
export { CopyOfAll, DataSection } from './data';
export { DevicesSection } from './devices';
export { PeopleSection } from './people';
export { type FoldName, type FoldState, type FoldWindows, FoldWindowsContext } from './fold';
export { ServerSection } from './server';
export { PreferencesSection } from './choices';
export { Row as SettingLine } from './row';
export { usePreferences, useRegion } from './use-preferences';
export { Brand, PageFooter, type PageFooterProps, pageScript, useSavedScheme } from './frame';

export interface WelcomePageProps {
  /** The app's illustration. It fills its panel: beside the form, or above it on a phone. */
  artwork?: ReactNode;
  /** A new value plays the entrance again, for the next step of the same page. */
  step?: string;
  /** The brand, above the page. */
  header?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

/** The layout of the pages before the app opens, such as signing in and the first setup. */
export const WelcomePage = ({ artwork, step, header, footer, children }: WelcomePageProps) => (
  <div className="ta-page" data-artwork={artwork ? '' : undefined}>
    {header}
    <div className="ta-middle">
      {artwork && (
        <div className="ta-artwork" aria-hidden="true">
          {artwork}
          <Ground light="50%" />
        </div>
      )}
      <div className="ta-side" data-page>
        <Card className="ta-form">
          <Grow>
            <div key={step} className="ta-step">
              {children}
            </div>
          </Grow>
        </Card>
      </div>
    </div>
    {footer}
  </div>
);

export interface SignInScreenProps {
  /** The name of the app. */
  app: string;
  /** The app's illustration. */
  artwork?: ReactNode;
  header?: ReactNode;
  footer?: ReactNode;
  /** Why the person is here, instead of the usual line under the title. */
  notice?: string;
  /** Another way on, below the form. */
  action?: ReactNode;
}

/** The whole page for someone who is signed out. Put it inside the app's `Stage`. */
export const SignInScreen = ({
  app,
  artwork,
  header,
  footer,
  notice,
  action,
}: SignInScreenProps) => {
  const { account, language } = useAccountContext();
  const text = accountMessages(language);
  const email = useField(isDemo ? demoPerson.email : '', (value) =>
    /^\S+@\S+\.\S+$/.test(value.trim()) ? null : text.needEmail,
  );
  const password = useField(isDemo ? demoPerson.password : '', (value) =>
    value ? null : text.needPassword,
  );
  const [problem, setProblem] = useState<string | null>(null);
  const [recovering, setRecovering] = useState(false);

  const signIn = async () => {
    setProblem(null);
    // Check both, and leave the focus on the first that needs attention.
    const passwordReady = password.check();
    if (!email.check() || !passwordReady) throw new Unfinished();
    await account?.signIn({ email: email.value.trim(), password: password.value });
  };
  const report = (error: unknown) => {
    if (error instanceof Unfinished || dismissed(error)) return;
    if (error instanceof CloudError && error.message === 'invalid_credentials')
      password.setError(text.wrong);
    else setProblem(explain(error, text));
  };
  if (recovering)
    return (
      <WelcomePage header={header} footer={footer} artwork={artwork} step="recover">
        <Recover initialEmail={email.value} onBack={() => setRecovering(false)} />
      </WelcomePage>
    );
  return (
    <WelcomePage header={header} footer={footer} artwork={artwork} step="sign-in">
      <form noValidate onSubmit={(event) => event.preventDefault()}>
        <header>
          <h1 className="t-title">{text.title(app)}</h1>
          <p>{notice || text.intro}</p>
        </header>
        <TextField
          label={text.email}
          type="email"
          name="email"
          autoComplete="username webauthn"
          autoCapitalize="none"
          spellCheck={false}
          {...email.props}
        />
        <TextField
          label={text.password}
          type="password"
          name="password"
          autoComplete="current-password"
          {...password.props}
        />
        <AsyncButton
          type="submit"
          variant="primary"
          disabled={!account}
          action={signIn}
          onError={report}
          busy={text.busy}
          done={text.done}
        >
          {text.signIn}
        </AsyncButton>
        <AsyncButton
          variant="ghost"
          disabled={!account}
          action={async () => {
            setProblem(null);
            await account?.signInWithPasskey();
          }}
          onError={report}
          busy={text.passkeyBusy}
          done={text.done}
        >
          {text.passkey}
        </AsyncButton>
        <button type="button" className="ta-link" onClick={() => setRecovering(true)}>
          {text.lost}
        </button>
        {action}
        <p className="ta-problem" role="alert">
          {problem}
        </p>
        <p className="ta-server">{account ? new URL(account.origin).host : '\u00a0'}</p>
      </form>
    </WelcomePage>
  );
};

const Recover = ({ initialEmail, onBack }: { initialEmail: string; onBack: () => void }) => {
  const { account, language } = useAccountContext();
  const text = accountMessages(language);
  const email = useField(initialEmail, (value) =>
    /^\S+@\S+\.\S+$/.test(value.trim()) ? null : text.needEmail,
  );
  const code = useField('', (value) =>
    /^[0-9a-f]{20}$/i.test(value.replace(/[\s-]/g, '')) ? null : text.needCode,
  );
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <form noValidate onSubmit={(event) => event.preventDefault()}>
      <header>
        <h1 className="t-title">{text.recoverTitle}</h1>
        <p>{text.recoverIntro}</p>
      </header>
      <TextField
        label={text.email}
        type="email"
        name="email"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        {...email.props}
      />
      <TextField
        label={text.code}
        name="code"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        {...code.props}
      />
      <AsyncButton
        type="submit"
        variant="primary"
        action={async () => {
          setProblem(null);
          const codeReady = code.check();
          if (!email.check() || !codeReady) throw new Unfinished();
          await account?.recover({ email: email.value.trim(), code: code.value });
        }}
        onError={(error) => {
          if (error instanceof Unfinished) return;
          if (error instanceof CloudError && error.message === 'invalid_code')
            code.setError(text.wrongCode);
          else setProblem(explain(error, text));
        }}
        busy={text.busy}
        done={text.done}
      >
        {text.signIn}
      </AsyncButton>
      <Button variant="ghost" onClick={onBack}>
        {text.back}
      </Button>
      <p className="ta-problem" role="alert">
        {problem}
      </p>
    </form>
  );
};
