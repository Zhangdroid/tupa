import { AsyncButton, Button, Grow, Icon, type IconName } from '@tupa/controls';
import { type Problem, problemText } from '@tupa/schemas/problems';
import { useId, useState } from 'react';
import { useWords } from '../../core/data/words';
import { useMessages } from '../../core/messages';

/** Where someone may post a report. The words are in the address, and nothing is sent before they do. */
const developers = 'https://github.com/Zhangdroid/tupa/issues/new';
const addressOf = (problem: Problem) => {
  const { app, platform, name } = problem.report;
  const title = `${name} in ${app} (${platform})`;
  return `${developers}?${new URLSearchParams({ title, body: `\`\`\`\n${problemText(problem)}\n\`\`\`` })}`;
};

const icons: Record<Problem['report']['platform'], IconName> = {
  web: 'computer',
  ios: 'phone',
  android: 'phone',
  server: 'server',
};

export interface ProblemsProps {
  problems: readonly Problem[];
  onForget: (id: string) => Promise<void>;
}

/** What broke in the apps and the server, the latest first. Nothing stands here while nothing did. */
export const Problems = ({ problems, onForget }: ProblemsProps) => {
  const text = useMessages().server.problems;
  const [open, setOpen] = useState<string>();
  return (
    // The page below moves up smoothly when the last line goes.
    <Grow>
      {problems.length > 0 && (
        <section className="ths-problems" aria-labelledby="ths-problems" data-page>
          <h2 className="t-heading" id="ths-problems">
            {text.title}
          </h2>
          <p>{text.about}</p>
          <ul>
            {problems.map((problem) => (
              <Line
                key={problem.id}
                problem={problem}
                open={open === problem.id}
                onOpen={(next) => setOpen(next ? problem.id : undefined)}
                onForget={() => onForget(problem.id)}
              />
            ))}
          </ul>
        </section>
      )}
    </Grow>
  );
};

const Line = ({
  problem,
  open,
  onOpen,
  onForget,
}: {
  problem: Problem;
  open: boolean;
  onOpen: (open: boolean) => void;
  onForget: () => Promise<void>;
}) => {
  const all = useMessages();
  const text = all.server.problems;
  const words = useWords([]);
  const id = useId();
  const { report, count, lastAt } = problem;
  const isServer = report.platform === 'server';
  const app = isServer
    ? text.server
    : report.app === 'home'
      ? 'Tupa'
      : words.appName(`app.${report.app}`);
  const where = report.platform === 'server' ? [] : [text[report.platform]];
  return (
    <li>
      <Grow>
        <h3>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={id}
            onClick={() => onOpen(!open)}
          >
            <Icon name={icons[report.platform]} />
            <span>
              {text[report.kind](app)}
              <small>{[...where, text.last(words.ago(lastAt))].join(' · ')}</small>
            </span>
            <b>{count}×</b>
            <Icon name="down" />
          </button>
        </h3>
        {open && (
          <div id={id} className="ths-report">
            <pre>{problemText(problem)}</pre>
            <p>{text.sendHow}</p>
            <div>
              <Button
                variant="primary"
                onClick={() => window.open(addressOf(problem), '_blank', 'noopener')}
              >
                {text.send}
              </Button>
              <AsyncButton
                action={() => navigator.clipboard.writeText(problemText(problem))}
                busy={all.copy}
                done={all.copied}
              >
                {all.copy}
              </AsyncButton>
              <AsyncButton variant="ghost" action={onForget} busy={text.forget} done={text.forget}>
                {text.forget}
              </AsyncButton>
            </div>
          </div>
        )}
      </Grow>
    </li>
  );
};
