import { amber, berry, nightPaper, paper, pine, type NeutralScale, type Scale } from './palette';
import type { Sky } from './sky';

export type ColorScheme = 'light' | 'dark';

/** A filled role: sculpted solid gradient, content drawn on it, soft tint and edges. */
export type Role = {
  readonly solid: string;
  readonly solidPressed: string;
  /** Sunlit crown of a sculpted filled control. */
  readonly top: string;
  /** Weighted lower shade of a sculpted filled control. */
  readonly bottom: string;
  /** Subtle outer framing rim of a filled control. */
  readonly edge: string;
  readonly onSolid: string;
  readonly soft: string;
  readonly softTop: string;
  readonly softBottom: string;
  readonly softEdge: string;
  readonly onSoft: string;
};

/** Optical lighting and material finishes derived from the sky and color scheme. */
export type MaterialLight = {
  /** Crisp inner top catchlight on raised paper surfaces. */
  readonly topRim: string;
  /** Delicate inner bottom shading on raised surfaces. */
  readonly bottomRim: string;
  /** Diagonal specular sheen across ceramic surfaces and cards. */
  readonly sheen: string;
  /** Brighter specular sheen across luminous filled controls and sky portals. */
  readonly sheenStrong: string;
  /** Ceramic control crown (secondary buttons, chips, segmented thumbs). */
  readonly ceramicTop: string;
  /** Ceramic control base. */
  readonly ceramicBottom: string;
  /** Ceramic control when pressed down. */
  readonly ceramicPressed: string;
  /** Precision outer hairline of ceramic controls. */
  readonly ceramicEdge: string;
  /** Recessed inner shadow for tracks and text wells. */
  readonly recessed: string;
  /** Lower inner grounding rim of sculpted filled buttons. */
  readonly solidBottomRim: string;
  /** Subtle atmospheric sky wash at the top of the home canvas. */
  readonly ambientWash: string;
  /** Soft colored spotlight glow behind hero stats and active cards. */
  readonly cardGlow: string;
};

export type Colors = {
  readonly bg: {
    readonly canvas: string;
    readonly surface: string;
    readonly elevated: string;
    readonly sunken: string;
    readonly pressed: string;
  };
  readonly text: {
    readonly primary: string;
    readonly secondary: string;
    readonly tertiary: string;
    readonly disabled: string;
  };
  readonly border: {
    readonly subtle: string;
    readonly strong: string;
    readonly focus: string;
  };
  readonly accent: Role;
  readonly danger: Role;
  readonly success: Role;
  readonly warning: Role;
  readonly scrim: string;
  /** Glass laid over imagery (the sky): back buttons, status chips, floating cards. */
  readonly glassOverSky: Glass;
  /** Glass for chrome that floats over content: the tab bar, floating bars. */
  readonly glassChrome: Glass;
  /** Clear refractive Liquid Glass for interactive controls: pills, inputs, droplets. */
  readonly glassClear: Glass;
  /** Text and icons drawn straight on the sky. */
  readonly onSky: string;
  /** The quieter words on the sky, around the ones that matter. */
  readonly onSkySoft: string;
  /** The bright top edge of filled controls, where they catch the light. */
  readonly solidHighlight: string;
  /** Optical surface finishes: catchlights, ceramic gradients, sheen and glow. */
  readonly light: MaterialLight;
  /** The glass kit's materials: clear, frosted and tinted glass, and the stage it sits on. */
  readonly glass: GlassPalette;
};

/** Colors of the glass kit, for one appearance. */
export type GlassPalette = {
  /** The grey page glass is shown on: the reference stage behind controls. */
  readonly stage: string;
  /** Faint lines drawn on a stage, so the bend of clear glass shows. */
  readonly grid: string;
  /** The groove of a slider or switch. */
  readonly track: string;
  /** A sunken well inside glass: a field's inside, a pressed row. */
  readonly well: string;
  /** Frosted glass: its bright middle and its slightly darker edge. */
  readonly frostCenter: string;
  readonly frostEdge: string;
  /** Clear glass where the system draws no real glass: a faint fill over what lies behind. */
  readonly clearFill: string;
  /** The rim light along the top edge, and its weaker bounce along the bottom. */
  readonly rimTop: string;
  readonly rimBottom: string;
  /** The rim's far side darkening, inside the glass. */
  readonly rimShade: string;
  /** The crisp hairline around glass. */
  readonly outline: string;
  /** Shadow under glass at rest, and lifted (pressed, open, dragged). */
  readonly shadow: string;
  readonly shadowLifted: string;
  /** Shadow under a pane that floats over the page (a dialog, a menu, a toast). */
  readonly shadowFloating: string;
  /** The light a press lets into glass (drawn with an opacity). */
  readonly light: string;
  /** Black glass for the one action that leads (Back, Pay), and what is drawn on it. */
  readonly ink: string;
  readonly onInk: string;
  /** The white knob a switch settles to. */
  readonly knob: string;
  /** The dim laid over the page behind a dialog. */
  readonly dim: string;
  /** Content on clear glass. */
  readonly text: string;
  readonly textMuted: string;
};

const glassLight: GlassPalette = {
  stage: '#E9EAEC',
  grid: 'rgba(0, 0, 0, 0.07)',
  track: '#C6C5C9',
  well: 'rgba(0, 0, 0, 0.055)',
  frostCenter: 'rgba(249, 250, 252, 0.9)',
  frostEdge: 'rgba(226, 228, 233, 0.86)',
  clearFill: 'rgba(255, 255, 255, 0.16)',
  rimTop: 'rgba(255, 255, 255, 0.48)',
  rimBottom: 'rgba(255, 255, 255, 0.09)',
  rimShade: 'rgba(0, 0, 0, 0.06)',
  outline: 'rgba(0, 0, 0, 0.06)',
  shadow: '0px 6px 16px -4px rgba(0, 0, 0, 0.14), 0px 1px 3px 0px rgba(0, 0, 0, 0.06)',
  shadowLifted: '0px 14px 30px -6px rgba(0, 0, 0, 0.2), 0px 2px 6px 0px rgba(0, 0, 0, 0.08)',
  shadowFloating: '0px 24px 60px -12px rgba(0, 0, 0, 0.26), 0px 4px 12px 0px rgba(0, 0, 0, 0.08)',
  light: '#FFFFFF',
  ink: '#111113',
  onInk: '#FFFFFF',
  knob: '#FFFFFF',
  dim: 'rgba(0, 0, 0, 0.32)',
  text: '#1D1D1F',
  textMuted: '#6E6E75',
};

const glassDark: GlassPalette = {
  stage: '#17181C',
  grid: 'rgba(255, 255, 255, 0.07)',
  track: '#34353B',
  well: 'rgba(255, 255, 255, 0.06)',
  frostCenter: 'rgba(42, 44, 49, 0.9)',
  frostEdge: 'rgba(28, 29, 33, 0.88)',
  clearFill: 'rgba(18, 22, 32, 0.48)',
  rimTop: 'rgba(255, 255, 255, 0.2)',
  rimBottom: 'rgba(255, 255, 255, 0.09)',
  rimShade: 'rgba(0, 0, 0, 0.3)',
  outline: 'rgba(255, 255, 255, 0.1)',
  shadow: '0px 6px 18px -4px rgba(0, 0, 0, 0.5), 0px 1px 3px 0px rgba(0, 0, 0, 0.3)',
  shadowLifted: '0px 14px 32px -6px rgba(0, 0, 0, 0.6), 0px 2px 6px 0px rgba(0, 0, 0, 0.35)',
  shadowFloating: '0px 24px 60px -12px rgba(0, 0, 0, 0.7), 0px 4px 12px 0px rgba(0, 0, 0, 0.4)',
  light: '#FFFFFF',
  ink: '#F5F5F7',
  onInk: '#111113',
  knob: '#F5F5F7',
  dim: 'rgba(0, 0, 0, 0.55)',
  text: '#F5F5F7',
  textMuted: '#8D8D95',
};

export type Glass = {
  readonly tint: string;
  /** Inner top highlight, where studio light catches the upper bevel. */
  readonly highlight: string;
  /** Hairline rim around the glass perimeter. */
  readonly edge: string;
  /** Bright anisotropic upper-left specular catchlight. */
  readonly specular: string;
  /** Subtle lower caustic bounce light along the bottom edge. */
  readonly refraction: string;
  /** Concave inner edge shade giving the glass physical thickness. */
  readonly inner: string;
  /** Crisp outer framing hairline. */
  readonly outline: string;
  /** Ambient dual-layer floating shadow beneath the glass body. */
  readonly shadow: string;
  /** Subtle luminous glaze across frosted glass. */
  readonly sheen: string;
};

const overSky: Glass = {
  tint: 'rgba(20, 23, 32, 0.34)',
  highlight: 'rgba(255, 255, 255, 0.36)',
  edge: 'rgba(255, 255, 255, 0.24)',
  specular: 'rgba(255, 255, 255, 0.44)',
  refraction: 'rgba(255, 255, 255, 0.16)',
  inner: 'rgba(0, 0, 0, 0.18)',
  outline: 'rgba(255, 255, 255, 0.18)',
  shadow: '0px 10px 28px -6px rgba(0, 0, 0, 0.24), 0px 2px 6px -1px rgba(0, 0, 0, 0.14)',
  sheen: 'rgba(255, 255, 255, 0.1)',
};

function role(scale: Scale, scheme: ColorScheme, neutral: NeutralScale): Role {
  return scheme === 'light'
    ? {
        solid: scale[600],
        solidPressed: scale[700],
        top: scale[600],
        bottom: scale[700],
        edge: scale[800],
        onSolid: neutral[0],
        soft: scale[100],
        softTop: scale[50],
        softBottom: scale[100],
        softEdge: scale[200],
        onSoft: scale[800],
      }
    : {
        solid: scale[400],
        solidPressed: scale[300],
        top: scale[400],
        bottom: scale[500],
        edge: scale[300],
        onSolid: neutral[975],
        soft: scale[900],
        softTop: scale[800],
        softBottom: scale[900],
        softEdge: scale[700],
        onSoft: scale[200],
      };
}

/** Amber is too light to carry white text, so its solid always takes dark ink. */
function warningRole(scheme: ColorScheme, neutral: NeutralScale): Role {
  return scheme === 'light'
    ? {
        solid: amber[400],
        solidPressed: amber[500],
        top: amber[300],
        bottom: amber[500],
        edge: amber[600],
        onSolid: neutral[975],
        soft: amber[100],
        softTop: amber[50],
        softBottom: amber[100],
        softEdge: amber[200],
        onSoft: amber[800],
      }
    : {
        solid: amber[400],
        solidPressed: amber[300],
        top: amber[300],
        bottom: amber[500],
        edge: amber[200],
        onSolid: neutral[975],
        soft: amber[900],
        softTop: amber[800],
        softBottom: amber[900],
        softEdge: amber[700],
        onSoft: amber[200],
      };
}

/** `#RRGGBB` as `r, g, b`, for translucent washes inside tokens. */
function hexRgb(hex: string): string {
  const n = Number.parseInt(hex.slice(1, 7), 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}

export function colors(scheme: ColorScheme, sky: Sky): Colors {
  const neutral = scheme === 'light' ? paper : nightPaper;
  const accentRole = role(sky.accent, scheme, neutral);
  const accentRgb = hexRgb(sky.accent[scheme === 'light' ? 500 : 400]);
  if (scheme === 'light') {
    return {
      bg: {
        canvas: neutral[25],
        surface: neutral[0],
        elevated: neutral[0],
        sunken: neutral[100],
        pressed: neutral[100],
      },
      text: {
        primary: neutral[900],
        secondary: neutral[600],
        tertiary: neutral[500],
        disabled: neutral[400],
      },
      border: { subtle: neutral[200], strong: neutral[300], focus: accentRole.solid },
      accent: accentRole,
      danger: role(berry, scheme, neutral),
      success: role(pine, scheme, neutral),
      warning: warningRole(scheme, neutral),
      scrim: 'rgba(0, 0, 0, 0.34)',
      glassOverSky: overSky,
      glassChrome: {
        tint: 'rgba(255, 255, 255, 0.78)',
        highlight: 'rgba(255, 255, 255, 0.94)',
        edge: 'rgba(0, 0, 0, 0.08)',
        specular: 'rgba(255, 255, 255, 0.96)',
        refraction: 'rgba(255, 255, 255, 0.42)',
        inner: 'rgba(0, 0, 0, 0.045)',
        outline: 'rgba(0, 0, 0, 0.1)',
        shadow: '0px 12px 30px -6px rgba(0, 0, 0, 0.08), 0px 2px 8px -2px rgba(0, 0, 0, 0.05)',
        sheen: 'rgba(255, 255, 255, 0.24)',
      },
      glassClear: {
        tint: 'rgba(255, 255, 255, 0.74)',
        highlight: 'rgba(255, 255, 255, 0.96)',
        edge: 'rgba(0, 0, 0, 0.1)',
        specular: 'rgba(255, 255, 255, 0.98)',
        refraction: 'rgba(255, 255, 255, 0.5)',
        inner: 'rgba(0, 0, 0, 0.055)',
        outline: 'rgba(0, 0, 0, 0.12)',
        shadow: '0px 6px 18px -4px rgba(0, 0, 0, 0.075), 0px 1px 4px 0px rgba(0, 0, 0, 0.045)',
        sheen: 'rgba(255, 255, 255, 0.28)',
      },
      onSky: neutral[0],
      onSkySoft: 'rgba(255, 255, 255, 0.84)',
      solidHighlight: 'rgba(255, 255, 255, 0.14)',
      light: {
        topRim: 'rgba(255, 255, 255, 0.78)',
        bottomRim: 'rgba(23, 21, 28, 0.025)',
        sheen: 'rgba(255, 255, 255, 0.06)',
        sheenStrong: 'rgba(255, 255, 255, 0.06)',
        ceramicTop: '#FFFFFF',
        ceramicBottom: '#FBFAFC',
        ceramicPressed: '#F1EFF4',
        ceramicEdge: 'rgba(23, 21, 28, 0.075)',
        recessed: 'rgba(23, 21, 28, 0.045)',
        solidBottomRim: 'rgba(0, 0, 0, 0.08)',
        ambientWash: `rgba(${accentRgb}, 0.05)`,
        cardGlow: `rgba(${accentRgb}, 0.03)`,
      },
      glass: glassLight,
    };
  }
  return {
    bg: {
      canvas: neutral[950],
      surface: neutral[900],
      elevated: neutral[800],
      sunken: neutral[900],
      pressed: neutral[800],
    },
    text: {
      primary: neutral[50],
      secondary: neutral[300],
      tertiary: neutral[400],
      disabled: neutral[600],
    },
    border: { subtle: neutral[800], strong: neutral[700], focus: accentRole.solid },
    accent: accentRole,
    danger: role(berry, scheme, neutral),
    success: role(pine, scheme, neutral),
    warning: warningRole(scheme, neutral),
    scrim: 'rgba(0, 0, 0, 0.62)',
    glassOverSky: overSky,
    glassChrome: {
      tint: 'rgba(26, 28, 34, 0.74)',
      highlight: 'rgba(255, 255, 255, 0.28)',
      edge: 'rgba(255, 255, 255, 0.16)',
      specular: 'rgba(255, 255, 255, 0.36)',
      refraction: 'rgba(255, 255, 255, 0.1)',
      inner: 'rgba(0, 0, 0, 0.3)',
      outline: 'rgba(255, 255, 255, 0.14)',
      shadow: '0px 14px 32px -6px rgba(0, 0, 0, 0.36), 0px 2px 8px -1px rgba(0, 0, 0, 0.22)',
      sheen: 'rgba(255, 255, 255, 0.08)',
    },
    glassClear: {
      tint: 'rgba(40, 42, 48, 0.62)',
      highlight: 'rgba(255, 255, 255, 0.36)',
      edge: 'rgba(255, 255, 255, 0.22)',
      specular: 'rgba(255, 255, 255, 0.45)',
      refraction: 'rgba(255, 255, 255, 0.14)',
      inner: 'rgba(0, 0, 0, 0.26)',
      outline: 'rgba(255, 255, 255, 0.18)',
      shadow: '0px 8px 22px -4px rgba(0, 0, 0, 0.32), 0px 1px 4px 0px rgba(0, 0, 0, 0.2)',
      sheen: 'rgba(255, 255, 255, 0.1)',
    },
    onSky: neutral[0],
    onSkySoft: 'rgba(255, 255, 255, 0.84)',
    solidHighlight: 'rgba(255, 255, 255, 0.14)',
    light: {
      topRim: 'rgba(255, 255, 255, 0.06)',
      bottomRim: 'rgba(0, 0, 0, 0.24)',
      sheen: 'rgba(255, 255, 255, 0.04)',
      sheenStrong: 'rgba(255, 255, 255, 0.05)',
      ceramicTop: '#212635',
      ceramicBottom: '#1C212F',
      ceramicPressed: '#161A26',
      ceramicEdge: 'rgba(255, 255, 255, 0.08)',
      recessed: 'rgba(0, 0, 0, 0.32)',
      solidBottomRim: 'rgba(0, 0, 0, 0.18)',
      ambientWash: `rgba(${accentRgb}, 0.08)`,
      cardGlow: `rgba(${accentRgb}, 0.05)`,
    },
    glass: glassDark,
  };
}
