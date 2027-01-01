import { useId } from 'react';

/** The arch of the Tupa icon. Its door opens as the owner moves in, from 0 (shut) to 1. */
export const Doorway = ({ open }: { open: number }) => {
  const id = useId();
  const paint = (name: string) => `url(#${id}${name})`;
  return (
    <svg
      className="th-doorway"
      viewBox="21 12 58 72"
      aria-hidden="true"
      style={{ '--open': open } as React.CSSProperties}
    >
      <defs>
        <linearGradient
          id={`${id}sky`}
          x1="0"
          y1="16"
          x2="0"
          y2="74"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0" stopColor="#0E2F2C" />
          <stop offset=".55" stopColor="#1D5550" />
          <stop offset="1" stopColor="#7FA48F" />
        </linearGradient>
        <radialGradient id={`${id}glow`} cx="50" cy="58" r="25" gradientUnits="userSpaceOnUse">
          <stop offset=".3" stopColor="#FFDFA0" stopOpacity=".6" />
          <stop offset="1" stopColor="#FFDFA0" stopOpacity="0" />
        </radialGradient>
        <linearGradient
          id={`${id}door`}
          x1="0"
          y1="43"
          x2="0"
          y2="69"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0" stopColor="#FFF8EA" />
          <stop offset="1" stopColor="#FFE3AE" />
        </linearGradient>
        <linearGradient
          id={`${id}path`}
          x1="0"
          y1="69"
          x2="0"
          y2="82"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0" stopColor="#FFE3AE" stopOpacity=".75" />
          <stop offset="1" stopColor="#FFE3AE" stopOpacity=".12" />
        </linearGradient>
        <clipPath id={`${id}arch`}>
          <path d="M25 41A25 25 0 0 1 75 41V79Q75 82 72 82H28Q25 82 25 79Z" />
        </clipPath>
        <clipPath id={`${id}frame`}>
          <path d="M40.5 69V52.5a9.5 9.5 0 0 1 19 0V69Z" />
        </clipPath>
      </defs>
      <g clipPath={paint('arch')}>
        <rect width="100" height="100" fill={paint('sky')} />
        <rect className="th-glow" width="100" height="100" fill={paint('glow')} />
        <path d="M20 83V69Q50 62 80 69V83Z" fill="#0A2320" />
        <path className="th-path" d="M40.5 69H59.5L69 83H31Z" fill={paint('path')} />
        <g clipPath={paint('frame')}>
          <rect x="40" y="42" width="20" height="28" fill="#0A2320" />
          <rect className="th-light" x="40.5" y="42" width="19" height="28" fill={paint('door')} />
        </g>
      </g>
    </svg>
  );
};
