import { Headline } from '@tupa/controls';
import { useCopy } from '../content';
import { Code } from './code';
import { Page } from './kit';

/** Typed into a fresh folder as they stand here before this page was published. */
const COMMANDS = {
  run: [
    `git clone https://github.com/Zhangdroid/tupa
cd tupa
pnpm install
node scripts/start.mjs local --apply`,
  ],
  own: ['node scripts/setup.mjs --link'],
  // The question for the password ends a block, or it would take the next line for the answer.
  token: [
    `TUPA=http://localhost:8787
EMAIL=you@example.com
read -rs PASSWORD`,
    `SESSION=$(curl -s $TUPA/v1/auth/login \\
  -H "Content-Type: application/json" \\
  -d "{\\"email\\":\\"$EMAIL\\",\\"password\\":\\"$PASSWORD\\"}" |
  sed 's/.*"accessToken":"\\([^"]*\\).*/\\1/')

TUPA_TOKEN=$(curl -s $TUPA/v1/me/tokens \\
  -H "Authorization: Bearer $SESSION" \\
  -H "Content-Type: application/json" \\
  -d '{"label":"My first script","scope":"write"}' |
  sed 's/.*"token":"\\([^"]*\\).*/\\1/')`,
  ],
  save: [
    `curl -s $TUPA/v1/records \\
  -H "Authorization: Bearer $TUPA_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"type":"tupa.note","payload":{"title":"Spare key","content":"Mei has it."}}'

curl -s "$TUPA/v1/search?q=key" -H "Authorization: Bearer $TUPA_TOKEN"`,
  ],
};
const PATHS = {
  app: '/guides/build/new-app',
  api: '/api',
  tools: '/tools',
  types: '/types',
  language: '/openapi.json',
};

export const Start = () => {
  const { start: words, nav } = useCopy();
  return (
    <Page title={words.title} lead={words.lead} tab={nav.start}>
      <p>{words.needs}</p>
      <ol className="lessons">
        {(Object.keys(COMMANDS) as (keyof typeof COMMANDS)[]).map((step, i) => {
          const [title, text] = words.steps[step]!;
          return (
            <li key={step} className="part">
              <div>
                <h2 className="t-heading">
                  {i + 1}. {title}
                </h2>
                <p>{text}</p>
              </div>
              <div>
                {COMMANDS[step].map((code) => (
                  <Code key={code} language="sh" code={code} label={title!} />
                ))}
              </div>
            </li>
          );
        })}
      </ol>
      <section className="part">
        <Headline of={words.next} />
        <Ways
          of={Object.entries(words.paths).map(([path, [title, text]]) => ({
            href: PATHS[path as keyof typeof PATHS],
            title: title!,
            text: text!,
          }))}
        />
      </section>
    </Page>
  );
};

/** Places to go to, with what is there. */
export const Ways = ({ of }: { of: { href: string; title: string; text: string }[] }) => (
  <ul className="board ways">
    {of.map(({ href, title, text }) => (
      <li key={href}>
        <a href={href}>
          <b>{title}</b>
          <span>{text}</span>
        </a>
      </li>
    ))}
  </ul>
);
