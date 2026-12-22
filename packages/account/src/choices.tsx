import { Card, Menu, Segmented, SelectField } from '@tupa/controls';
import type { ReactNode } from 'react';
import { useAccount, useAccountContext } from './context';
import { isDemo } from './demo';
import { languageNames, languages } from './languages';
import { accountMessages } from './messages';
import { currencies, type PreferenceKey, type PreferenceValues, preferences } from './preferences';
import { usePreferences } from './use-preferences';

/** What a person chooses once for all of their apps and devices. Put it on a settings page. */
export const PreferencesSection = () => {
  const { state } = useAccount();
  const { language } = useAccountContext();
  const text = accountMessages(language);
  const names = new Intl.DisplayNames([language], { type: 'currency' });
  return (
    <Card as="section" className="ta-choices">
      <header>
        <h2 className="t-heading">{text.preferences}</h2>
        <p>
          {state.status === 'signed-in' && !isDemo ? text.preferencesHint : text.preferencesHere}
        </p>
      </header>
      <Row label={text.language}>
        <Menu
          aria-label={text.language}
          {...useChoice('language')}
          items={[
            { value: 'auto', label: text.auto },
            ...languages.map((value) => ({ value, label: languageNames[value] })),
          ]}
        />
      </Row>
      <Row label={text.colors}>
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
      <Row label={text.temperature}>
        <Segmented
          aria-label={text.temperature}
          {...useChoice('temperature')}
          items={[
            { value: 'auto', label: text.auto },
            { value: 'celsius', label: '°C' },
            { value: 'fahrenheit', label: '°F' },
          ]}
        />
      </Row>
      <Row label={text.clock}>
        <Segmented
          aria-label={text.clock}
          {...useChoice('clock')}
          items={[
            { value: 'auto', label: text.auto },
            { value: '24', label: '14:00' },
            { value: '12', label: text.twoOClock },
          ]}
        />
      </Row>
      <Row label={text.weekStart}>
        <Menu
          aria-label={text.weekStart}
          {...useChoice('weekStart')}
          items={[
            { value: 'auto', label: text.auto },
            { value: 'monday', label: text.monday },
            { value: 'saturday', label: text.saturday },
            { value: 'sunday', label: text.sunday },
          ]}
        />
      </Row>
      <SelectField
        label={text.currency}
        {...useChoice('currency')}
        items={[
          { value: 'auto', label: text.auto },
          ...currencies.map((value) => ({ value, label: names.of(value) ?? value })),
        ]}
      />
    </Card>
  );
};

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="ta-row">
    <span>{label}</span>
    {children}
  </div>
);

const useChoice = <Key extends PreferenceKey>(key: Key) => {
  type Value = PreferenceValues[Key] | 'auto';
  const value: Value = usePreferences()[key] ?? 'auto';
  return {
    value,
    onValueChange: (next: Value) =>
      preferences.set(key, next === 'auto' ? undefined : (next as PreferenceValues[Key])),
  };
};
