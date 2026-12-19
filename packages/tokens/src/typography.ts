/**
 * Type is set from font files cut by tooling/fonts/build.py. Each file holds
 * Gabarito for Latin and figures, and a CJK face for Chinese and Japanese:
 * LXGW Marker Gothic in headings, Chiron GoRound TC in everything else.
 */
export type FontRole = 'display' | 'text' | 'strong';

export const fontFamilies: Readonly<Record<FontRole, string>> = {
  display: 'Tupa-Display',
  text: 'Tupa-Text',
  strong: 'Tupa-Strong',
};

export type TextStyle = {
  readonly fontFamily: string;
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly letterSpacing: number;
  readonly textTransform: 'none' | 'uppercase';
};

type Step = {
  readonly size: number;
  readonly line: number;
  readonly role: FontRole;
  /** Tracking in em. Big type tightens; small caps open up. */
  readonly track: number;
  readonly upper?: boolean;
};

/** Sizes sit next to iOS Dynamic Type defaults; reading text gets a looser line. */
const ramp = {
  /** Trip names over the sky. */
  hero: { size: 44, line: 48, role: 'display', track: -0.03 },
  largeTitle: { size: 34, line: 40, role: 'display', track: -0.025 },
  /** Amounts and other figures that lead a card. */
  figure: { size: 32, line: 36, role: 'display', track: -0.035 },
  title1: { size: 28, line: 34, role: 'display', track: -0.02 },
  briefing: { size: 24, line: 30, role: 'display', track: -0.015 },
  title2: { size: 22, line: 28, role: 'display', track: -0.015 },
  title3: { size: 19, line: 24, role: 'display', track: -0.01 },
  headline: { size: 17, line: 22, role: 'strong', track: -0.01 },
  body: { size: 17, line: 24, role: 'text', track: -0.005 },
  callout: { size: 16, line: 22, role: 'text', track: -0.005 },
  label: { size: 15, line: 20, role: 'strong', track: -0.005 },
  subhead: { size: 15, line: 20, role: 'text', track: 0 },
  footnote: { size: 13, line: 18, role: 'text', track: 0 },
  caption: { size: 12, line: 16, role: 'text', track: 0.005 },
  /** Whisper-quiet metadata: photo attributions, secondary counts, fine print. */
  attribution: { size: 10, line: 12, role: 'text', track: 0 },
  micro: { size: 10.5, line: 14, role: 'text', track: 0.01 },
  /** Small labels above titles: dates over a trip name, section names. */
  eyebrow: { size: 11, line: 14, role: 'strong', track: 0.09, upper: true },
  /** Tab bar labels. */
  tab: { size: 11, line: 13, role: 'strong', track: 0.01 },
} as const satisfies Record<string, Step>;

export type TypographyVariant = keyof typeof ramp;

const round = (n: number) => Math.round(n * 100) / 100;

export const typography: Readonly<Record<TypographyVariant, TextStyle>> = Object.fromEntries(
  Object.entries(ramp).map(([name, step]: [string, Step]) => [
    name,
    {
      fontFamily: fontFamilies[step.role],
      fontSize: step.size,
      lineHeight: step.line,
      letterSpacing: round(step.size * step.track),
      textTransform: step.upper ? 'uppercase' : 'none',
    },
  ]),
) as Record<TypographyVariant, TextStyle>;
