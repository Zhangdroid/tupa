import { Button, Card, Segmented, SelectField } from '@tupa/controls';
import { useAccount, useAccountContext } from './context';
import { isDemo } from './demo';
import { languageNames, languages, matchLanguage } from './languages';
import { accountMessages } from './messages';
import {
  currencies,
  homeCurrency,
  type PreferenceKey,
  type PreferenceValues,
  preferences,
} from './preferences';
import { Row } from './row';
import { Tiles } from './tiles';
import { usePreferences } from './use-preferences';

/** These have no choice "Auto" of their own. */
const byDevice = ['weekStart', 'clock', 'temperature'] as const;

/** What a person chooses once for all of their apps and devices. Put it on a settings page. */
export const PreferencesSection = () => {
  const { state } = useAccount();
  const { language } = useAccountContext();
  const text = accountMessages(language);
  const names = new Intl.DisplayNames([language], { type: 'currency' });
  const chosen = usePreferences();
  const isChanged = byDevice.some((key) => chosen[key] !== undefined);
  return (
    <Card as="section" className="ta-choices">
      <header>
        <h2 className="t-heading">{text.preferences}</h2>
        <p>
          {state.status === 'signed-in' && !isDemo ? text.preferencesHint : text.preferencesHere}
        </p>
      </header>
      <Row icon="palette" lit label={text.colors}>
        <Segmented
          aria-label={text.colors}
          {...useChoice('colors')}
          items={[
            { value: 'auto', label: text.auto },
            { value: 'light', label: text.light },
            { value: 'dark', label: text.dark },
          ]}
        />
      </Row>
      <Tiles />
      <div className="ta-lists">
        <SelectField
          icon="talk"
          label={text.language}
          {...useChoice('language')}
          items={[
            { value: 'auto', label: text.autoAs(languageNames[matchLanguage([language])]) },
            ...languages.map((value) => ({ value, label: languageNames[value] })),
          ]}
        />
        <SelectField
          icon="coin"
          label={text.currency}
          {...useChoice('currency')}
          items={[
            { value: 'auto', label: text.autoAs(names.of(homeCurrency({})) ?? '') },
            ...currencies.map((value) => ({ value, label: names.of(value) ?? value })),
          ]}
        />
      </div>
      {isChanged && (
        <Button
          variant="ghost"
          onClick={() => {
            for (const key of byDevice) preferences.set(key, undefined);
          }}
        >
          {text.followDevice}
        </Button>
      )}
    </Card>
  );
};

const useChoice = <Key extends PreferenceKey>(key: Key) => {
  type Value = PreferenceValues[Key] | 'auto';
  const value: Value = usePreferences()[key] ?? 'auto';
  return {
    value,
    onValueChange: (next: Value) =>
      preferences.set(key, next === 'auto' ? undefined : (next as PreferenceValues[Key])),
  };
};
