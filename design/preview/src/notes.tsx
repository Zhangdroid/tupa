import { Card, tokens } from '@tupa/controls';

import { useMessages } from './messages';

export const Notes = () => {
  const t = useMessages().notes;
  const topics = [
    [
      t.platforms,
      [
        ['iOS', t.ios],
        ['Android', t.android],
        [t.webName, t.web],
      ],
    ],
    [
      t.where,
      [
        [t.movingTitle, t.moving],
        [t.quietTitle, t.quiet],
        [t.adaptTitle, t.adapt],
      ],
    ],
  ] as const;
  return (
    <Card as="section" className="notes" id="how">
      {topics.map(([heading, items]) => (
        <div key={heading}>
          <h2>{heading}</h2>
          <div className="two">
            {items.map(([title, text]) => (
              <div key={title}>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            ))}
          </div>
        </div>
      ))}
      <div>
        <h2>{t.motion}</h2>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>{t.use}</th>
                <th>{t.spring}</th>
                <th>iOS (SwiftUI)</th>
                <th>Android (Compose)</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(tokens.spring).map(([name, { duration, bounce }]) => {
                const stiffness = Math.round(((2 * Math.PI) / duration) ** 2);
                const damping = Number((1 - bounce).toFixed(2));
                return (
                  <tr key={name}>
                    <th>{name}</th>
                    <td className="t-num">{t.seconds(duration, bounce)}</td>
                    <td>
                      <code>{`.spring(duration: ${duration}, bounce: ${bounce})`}</code>
                    </td>
                    <td>
                      <code>{`spring(${damping}f, ${stiffness}f)`}</code>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </Card>
  );
};
