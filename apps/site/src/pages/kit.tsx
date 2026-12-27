import type { ReactNode } from 'react';
import { MAIL } from '../address';

/** A page of text. Main words of the title and the lead stand between asterisks. */
export interface Text {
  /** The name of the browser tab. */
  tab: string;
  title: string[];
  lead: string;
  /** Since when it counts, for the policies. */
  since?: string;
  brief?: { title: string; points: ReactNode[] };
  parts: Part[];
}

export interface Part {
  /** Other sites link to these, so keep them. */
  id: string;
  title: string;
  body: ReactNode;
}

export const Mail = () => <a href={`mailto:${MAIL}`}>{MAIL}</a>;

/** Which service is asked, and exactly what it gets. */
export const Asks = ({ of }: { of: [service: ReactNode, gets: ReactNode][] }) => (
  <dl className="services">
    {of.map(([service, gets], i) => (
      <div key={i}>
        <dt>{service}</dt>
        <dd>{gets}</dd>
      </div>
    ))}
  </dl>
);
