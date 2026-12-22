import { Fragment } from 'react';

/** Text whose main words, written between asterisks, are darker and heavier than the rest. */
export const Words = ({ of }: { of: string }) =>
  of.split('*').map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));

export const Lines = ({ of }: { of: string[] }) =>
  of.map((line, i) => (
    <Fragment key={line}>
      {i > 0 && ' '}
      {i > 0 && <br />}
      <Words of={line} />
    </Fragment>
  ));
