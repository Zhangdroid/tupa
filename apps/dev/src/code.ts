import type { Ready } from './live/samples';

export type Language = 'curl' | 'js' | 'python';
export const HOST = 'https://tupa.example.com';

const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;
const indent = (text: string, by: string) => text.replaceAll('\n', `\n${by}`);
/** JSON as Python writes it. Words inside a string stay as they are. */
const python = (json: string) =>
  json.replace(
    /"(?:[^"\\]|\\.)*"|\b(?:true|false|null)\b/g,
    (part) => ({ true: 'True', false: 'False', null: 'None' })[part] ?? part,
  );

/** JSON as people write it in JavaScript. */
const script = (json: string) => json.replace(/^(\s*)"([a-zA-Z_]\w*)":/gm, '$1$2:');

/** A request as people would write it in their own program. */
export const writeCode = (
  language: Language,
  { method, path, headers, body, file }: Ready,
  signedIn: boolean,
) => {
  const all = { ...(signedIn && { Authorization: 'Bearer $TUPA_TOKEN' }), ...headers };
  const entries = Object.entries(all);
  if (language === 'curl')
    return [
      `curl${method === 'GET' ? '' : ` -X ${method}`} ${quote(HOST + path)}`,
      ...entries.map(([name, value]) =>
        name === 'Authorization' ? `-H "${name}: ${value}"` : `-H ${quote(`${name}: ${value}`)}`,
      ),
      ...(body ? [`-d ${quote(body)}`] : []),
      ...(file ? ['--data-binary @photo.png'] : []),
    ].join(' \\\n  ');
  if (language === 'js') {
    const lines = [
      ...(method === 'GET' ? [] : [`method: '${method}',`]),
      ...(entries.length
        ? [
            'headers: {',
            ...entries.map(([name, value]) =>
              name === 'Authorization'
                ? '  Authorization: `Bearer ${token}`,'
                : `  '${name}': '${value}',`,
            ),
            '},',
          ]
        : []),
      ...(body ? [`body: JSON.stringify(${indent(script(body), '  ')}),`] : []),
      ...(file ? ['body: photo,'] : []),
    ];
    const options = lines.length ? `, {\n  ${lines.join('\n  ')}\n}` : '';
    return `const response = await fetch('${HOST}${path}'${options});\nconst answer = await response.json();`;
  }
  const json = body && headers['Content-Type'] === 'application/json';
  const sent = entries.filter(([name]) => !(json && name === 'Content-Type'));
  const values = [
    `'${HOST}${path}'`,
    ...(sent.length
      ? [
          `headers={\n${sent
            .map(([name, value]) =>
              name === 'Authorization'
                ? `        'Authorization': f'Bearer {token}',`
                : `        '${name}': '${value}',`,
            )
            .join('\n')}\n    }`,
        ]
      : []),
    ...(body ? [`json=${indent(python(body), '    ')}`] : []),
    ...(file ? [`data=open('photo.png', 'rb')`] : []),
  ];
  return `import requests\n\nresponse = requests.${method.toLowerCase()}(\n    ${values.join(',\n    ')},\n)\nanswer = response.json()`;
};
