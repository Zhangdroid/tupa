import { Chip, Segmented, Stepper } from '@tupa/controls';
import { useId } from 'react';
import { useTranslations } from '../../core/i18n';
import { Choices } from '../forms';
import { facesFor, fontOf, papers, sizes, steps, type Look, type Step } from './look';

/**
 * Size, typeface, room and paper of a long text. Put it in a sheet: the page behind it follows at
 * once. `language` is the one of the text, because not every typeface exists in every script.
 */
export function LetterSettings({
  look,
  onChange,
  language,
}: {
  look: Look;
  onChange: (change: Partial<Look>) => void;
  language: string;
}) {
  const t = useTranslations('reading');
  return (
    <div className="a-reading">
      <div className="t-row">
        <span>{t('size')}</span>
        <Stepper
          value={look.size}
          min={1}
          max={sizes.length}
          onValueChange={(size) => onChange({ size })}
          labels={{ value: t('size'), less: t('smaller'), more: t('larger') }}
        />
      </div>
      <Papers value={look.paper} onChange={(paper) => onChange({ paper })} />
      <Choices label={t('face')}>
        {facesFor(language).map((face) => (
          <Chip key={face} pressed={look.face === face} onPressedChange={() => onChange({ face })}>
            <span style={{ fontFamily: fontOf(face, language) }}>{t(`faces.${face}`)}</span>
          </Chip>
        ))}
      </Choices>
      <Steps
        label={t('leading')}
        value={look.leading}
        onChange={(leading) => onChange({ leading })}
      />
      <Steps label={t('margin')} value={look.margin} onChange={(margin) => onChange({ margin })} />
    </div>
  );
}

function Steps({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Step;
  onChange: (value: Step) => void;
}) {
  const t = useTranslations('reading.steps');
  return (
    <div className="t-row">
      <span>{label}</span>
      <Segmented
        aria-label={label}
        items={steps.map((step) => ({ value: step, label: t(step) }))}
        value={value}
        onValueChange={onChange}
      />
    </div>
  );
}

function Papers({
  value,
  onChange,
}: {
  value: Look['paper'];
  onChange: (value: Look['paper']) => void;
}) {
  const t = useTranslations('reading');
  const name = useId();
  return (
    <fieldset className="a-papers">
      <legend>{t('paper')}</legend>
      <div>
        {papers.map((paper) => (
          <label key={paper}>
            <input
              type="radio"
              name={name}
              checked={value === paper}
              onChange={() => onChange(paper)}
            />
            <i data-paper={paper} aria-hidden="true">
              {t('sign')}
            </i>
            <span>{t(`papers.${paper}`)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
