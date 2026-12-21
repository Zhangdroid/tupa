import { Fragment } from 'react';

export const Lines = ({ of }: { of: string[] }) =>
  of.map((line, i) => (
    <Fragment key={line}>
      {i > 0 && ' '}
      {i > 0 && <br />}
      {line}
    </Fragment>
  ));
