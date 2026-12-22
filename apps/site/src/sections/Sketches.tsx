/* Three small drawings for the promises under "Your data is yours". */

const Glow = ({ id }: { id: string }) => (
  <defs>
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stopColor="#f0a259" />
      <stop offset="1" stopColor="#ffe3ad" />
    </linearGradient>
    <linearGradient id={`${id}-beam`} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stopColor="#f6b978" stopOpacity=".75" />
      <stop offset="1" stopColor="#f6b978" stopOpacity="0" />
    </linearGradient>
  </defs>
);
const arch = (x: number, foot: number, half: number, tall: number) =>
  `M${x - half} ${foot}V${foot - tall + half}a${half} ${half} 0 0 1 ${half * 2} 0V${foot}Z`;

/** A box on its way from one house to the next. */
export const Moving = () => (
  <svg className="sketch" viewBox="0 0 340 190" aria-hidden="true">
    <Glow id="moving" />
    <path className="s-ground" d="M24 152h292" />
    {[70, 270].map((x, i) => (
      <g key={x}>
        <path className="s-stone" d={arch(x, 152, 40, 104)} />
        <path className="s-hole" d={arch(x, 152, 27, 80)} />
        <path className={i ? 's-light' : 's-dusk'} fill="url(#moving)" d={arch(x, 152, 15, 46)} />
        {i === 1 && <path fill="url(#moving-beam)" d="M255 152h30l16 26h-62Z" />}
      </g>
    ))}
    <path className="s-way" d="M106 82C140 34 200 34 234 82" />
    <g className="s-box">
      <rect className="s-crate" x="-23" y="-17" width="46" height="35" rx="5" />
      <path className="s-tape" d="M-5-17H5V-3l-5-4-5 4Z" />
      <path className="s-line" d="M-15 10h12" />
    </g>
  </svg>
);

/** A note that is kept on the phone while the line is down. */
export const Offline = () => (
  <svg className="sketch" viewBox="0 0 340 190" aria-hidden="true">
    <Glow id="offline" />
    <path className="s-ground" d="M24 172h292" />
    <rect className="s-stone" x="64" y="22" width="88" height="150" rx="17" />
    <rect className="s-screen" x="71" y="29" width="74" height="136" rx="11" />
    <rect className="s-dark" x="97" y="35" width="22" height="5" rx="2.5" />
    {[58, 84, 110].map((y, i) => (
      <g key={y} className="s-note" style={{ animationDelay: `${i * 0.5}s` }}>
        <rect className="s-paper" x="79" y={y} width="58" height="20" rx="6" />
        <circle fill="url(#offline)" cx="89" cy={y + 10} r="4.5" />
        <path className="s-line" d={`M99 ${y + 10}h${[28, 20, 25][i]}`} />
      </g>
    ))}
    <path className="s-way" d="M162 98h22m16 0h22" />
    <path className="s-cut" d="m187 91 10 14m0-14-10 14" />
    <path className="s-cloud" d="M250 124a21 21 0 0 1-1-42 30 30 0 0 1 57-5 24 24 0 0 1-1 47Z" />
  </svg>
);

/** A shelf that simply goes on after the fiftieth book. */
export const Shelf = () => {
  const books = [16, 12, 20, 14, 17, 11, 19, 15, 13, 21, 14, 17, 12];
  let x = 34;
  return (
    <svg className="sketch" viewBox="0 0 340 190" aria-hidden="true">
      <Glow id="shelf" />
      {books.map((w, i) => {
        const at = x;
        x += w + 3;
        const h = 78 + ((i * 29) % 37);
        const lit = i === 9;
        return (
          <g key={at} className={lit ? 's-pick' : undefined}>
            <rect
              className={lit ? undefined : `s-book s-book-${i % 4}`}
              fill={lit ? 'url(#shelf)' : undefined}
              x={at}
              y={152 - h - (lit ? 6 : 0)}
              width={w}
              height={h + (lit ? 6 : 0)}
              rx="3"
            />
            <path
              className={lit ? 's-line' : 's-band'}
              d={`M${at + 3.5} ${152 - h + 13}h${w - 7}m${7 - w} 5h${w - 7}`}
            />
            {lit && (
              <text className="s-number" x={at + w / 2} y={138} textAnchor="middle">
                51
              </text>
            )}
          </g>
        );
      })}
      <rect className="s-stone" x="22" y="152" width="296" height="9" rx="4" />
      <path className="s-shade" d="M32 161h276l-8 9H40Z" />
    </svg>
  );
};
