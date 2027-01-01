import { Chip } from '@tupa/controls';
import { useEffect, useState } from 'react';
import { Choices } from '../forms';
import { useTranslations } from '../../core/i18n';
import { rates, voicesFor, type Aloud } from './aloud';

/** How fast, and with which voice of this device. */
export function VoiceSettings({
  language,
  look: { rate, voice },
  onChange,
}: {
  language: string;
  look: Aloud;
  onChange: (change: Partial<Aloud>) => void;
}) {
  const t = useTranslations('reading.aloud');
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>();
  useEffect(() => {
    let isCurrent = true;
    void voicesFor(language).then((found) => isCurrent && setVoices(found));
    return () => {
      isCurrent = false;
    };
  }, [language]);
  const names = [...new Set(voices?.map(({ name }) => name))].slice(0, 12);
  if (!voices) return <div aria-busy="true" />;
  if (!names.length) return <p className="a-form-note">{t('noVoice')}</p>;
  return (
    <div className="a-reading">
      <Choices label={t('rate')}>
        {rates.map((one) => (
          <Chip key={one} pressed={rate === one} onPressedChange={() => onChange({ rate: one })}>
            {t('times', { rate: one })}
          </Chip>
        ))}
      </Choices>
      <Choices label={t('voice')}>
        <Chip pressed={!names.includes(voice)} onPressedChange={() => onChange({ voice: '' })}>
          {t('usualVoice')}
        </Chip>
        {names.map((name) => (
          <Chip
            key={name}
            pressed={voice === name}
            onPressedChange={() => onChange({ voice: name })}
          >
            {name}
          </Chip>
        ))}
      </Choices>
    </div>
  );
}
