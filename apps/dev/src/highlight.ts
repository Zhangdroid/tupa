import { refractor } from 'refractor/core';
import bash from 'refractor/bash';
import javascript from 'refractor/javascript';
import json from 'refractor/json';
import python from 'refractor/python';

for (const language of [bash, javascript, json, python]) refractor.register(language);
export { refractor };

/** What a piece of code is. Each has one color, the same in every language. */
export type Kind = 'key' | 'string' | 'value' | 'word' | 'call' | 'note' | 'mark';
export interface Piece {
  text: string;
  is?: Kind;
}

const KINDS: Record<string, Kind> = {
  property: 'key',
  'string-property': 'key',
  'literal-property': 'key',
  parameter: 'key',
  'attr-name': 'key',
  header: 'key',
  'header-name': 'key',
  string: 'string',
  'template-string': 'string',
  'triple-quoted-string': 'string',
  'attr-value': 'string',
  regex: 'string',
  number: 'value',
  boolean: 'value',
  null: 'value',
  constant: 'value',
  variable: 'value',
  keyword: 'word',
  builtin: 'word',
  shebang: 'note',
  function: 'call',
  'class-name': 'call',
  comment: 'note',
  punctuation: 'mark',
  operator: 'mark',
};
type Node = ReturnType<typeof refractor.highlight>['children'][number];

const flatten = (nodes: Node[], around?: Kind): Piece[] =>
  nodes.flatMap((node) => {
    if (node.type === 'text') return [{ text: node.value, ...(around && { is: around }) }];
    if (node.type !== 'element') return [];
    const names = node.properties.className as string[];
    // The plain text between ${ and } is code again.
    const is = names.includes('interpolation')
      ? undefined
      : (names.map((name) => KINDS[name]).find(Boolean) ?? around);
    return flatten(node.children as Node[], is);
  });

/** Splits code into colored pieces. Nothing of it is lost, and an unknown language stays plain. */
export const highlight = (code: string, language: string): Piece[] => {
  if (!refractor.registered(language)) return [{ text: code }];
  const pieces = flatten(refractor.highlight(code, language).children);
  if (language !== 'bash' && language !== 'sh') return pieces;
  // What curl sends is JSON, and as easy to read as anywhere else.
  return pieces.flatMap(({ text, is }) =>
    is === 'string' && /^'\s*[[{][^]*[\]}]\s*'$/.test(text)
      ? [
          { text: "'", is: 'mark' as const },
          ...highlight(text.slice(1, -1), 'json'),
          { text: "'", is: 'mark' as const },
        ]
      : [{ text, ...(is && { is }) }],
  );
};

export const LANGUAGES: Record<string, string> = {
  sh: 'Shell',
  bash: 'Shell',
  curl: 'curl',
  js: 'JavaScript',
  ts: 'TypeScript',
  python: 'Python',
  json: 'JSON',
  yaml: 'YAML',
  http: 'HTTP',
  ini: 'INI',
  dotenv: '.env',
  csv: 'CSV',
  ics: 'iCalendar',
};

export interface Line {
  pieces: Piece[];
  /** The line on which the object or list that starts here ends. */
  end?: number;
  depth: number;
}
/** The lines of printed JSON, with what can be folded together. */
export const readLines = (pieces: Piece[]): Line[] => {
  const lines: Line[] = [{ pieces: [], depth: 0 }];
  for (const { text, is } of pieces)
    text.split('\n').forEach((part, i) => {
      if (i) lines.push({ pieces: [], depth: 0 });
      if (part) lines.at(-1)!.pieces.push({ text: part, ...(is && { is }) });
    });
  const open: number[] = [];
  lines.forEach((line, i) => {
    const text = line.pieces.map((piece) => piece.text).join('');
    if (/^\s*[\]}]/.test(text)) {
      const from = open.pop();
      if (from !== undefined && i > from + 1) lines[from]!.end = i;
    }
    line.depth = open.length;
    if (/[[{]$/.test(text)) open.push(i);
  });
  return lines;
};
