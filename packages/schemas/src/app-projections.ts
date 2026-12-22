import { z } from 'zod';
import { kind } from './index';
import { fieldName, scalars, type RecordTypeDeclaration } from './apps';

const scalar = z.enum(['text', 'integer', 'number', 'boolean', 'date', 'datetime']);
const prefix = 'app.selected.v1';
const shape = z.tuple([
  z.literal(prefix),
  kind.refine((name) => !name.startsWith('tupa.') && name.split('.').length >= 3),
  z
    .array(z.tuple([fieldName.refine((key) => key !== 'personalSelectionV1'), scalar]))
    .min(1)
    .max(8)
    .refine((fields) => fields.every(([key], i) => !i || key > fields[i - 1]![0])),
]);
function decode(name: string) {
  const [version, type, fields, ...extra] = name.split(':');
  return shape.safeParse([
    version,
    type,
    fields?.split(',').map((field) => field.split('=')),
    ...extra,
  ]);
}

// Bind every selection and approval to the exact source and output contract.
// Changing fields (including their scalar types) needs new consent.
export const appPurpose = z
  .templateLiteral([prefix, ':', z.string(), ':', z.string()])
  .refine((name) => name.length <= 1280 && decode(name).success);
export function appProjectionPurpose(
  type: string,
  spec: Pick<RecordTypeDeclaration, 'projects' | 'fields'>,
) {
  const fields = [...(spec.projects ?? [])]
    .sort()
    .map((key) => key + '=' + spec.fields?.[key]?.type);
  return appPurpose.parse([prefix, type, fields.join(',')].join(':'));
}

export const appProjectionFields = z.strictObject({
  values: z.record(fieldName, z.union([z.string(), z.boolean(), z.number()])),
});
export const personalSelection = z.strictObject({
  participantId: z.uuidv7(),
  selected: z.boolean(),
  purpose: appPurpose,
});
// A delayed write must not reselect a withdrawn record or transfer previously
// reviewed fields to another participant. Other extension fields retain LWW.
export function selectedRecord(
  type: string,
  previous?: Record<string, unknown>,
  patch?: Record<string, unknown>,
) {
  return (
    !type.startsWith('tupa.') &&
    [previous, patch].some(
      (data) =>
        data?.personalSelectionV1 !== undefined &&
        personalSelection.safeParse(data.personalSelectionV1).success,
    )
  );
}

export function appProjectionContract(name: string) {
  const result = decode(name);
  if (!result.success) throw Error('invalid_projection_purpose');
  const [, type, fields] = result.data;
  const keys = fields.map(([key]) => key);
  function valid(values: Record<string, unknown>) {
    return fields.every(([key, rule]) => scalars[rule].safeParse(values[key]).success);
  }
  return { type, keys, valid };
}
export function validProjectionItems(page: {
  purpose: string;
  items: { values: Record<string, unknown> }[];
}) {
  if (!appPurpose.safeParse(page.purpose).success) return false;
  const { keys, valid } = appProjectionContract(page.purpose);
  return page.items.every(
    ({ values }) => Object.keys(values).length === keys.length && valid(values),
  );
}
