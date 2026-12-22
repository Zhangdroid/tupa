import {
  appProjectionContract,
  appProjectionFields,
  personalSelection,
} from '@tupa/schemas/app-projections';
import { highlightRecord, visitRecord, type LinkedFact } from '@tupa/schemas/selected';
import type { z } from 'zod';
import { purpose, entryHeader } from '@tupa/schemas/projections';
import { projectionContracts, type ProjectionFields } from '@tupa/schemas/projection-registry';
import { personalActivity } from '@tupa/schemas/finance';
import { builtins } from '@tupa/schemas';

export interface Projection<T extends object> {
  types: readonly string[];
  output: z.ZodType<T>;
  link?: LinkedFact;
  project(
    this: void,
    type: string,
    data: unknown,
    participant: string,
    label?: string,
  ): T | undefined;
}
type Purpose = z.infer<typeof purpose>;
type Projectors = { [P in Purpose]: Projection<ProjectionFields<P>>['project'] };

// Build a closed, immutable server catalog before any database reads. The
// index uses the linked type and path in SQL, so validate identifiers here.
export function registerProjections(projectors: Projectors) {
  if (Object.keys(projectors).length !== purpose.options.length)
    throw Error('projection_catalog_mismatch');
  const registered = {} as Record<Purpose, Projection<object>>;
  for (const name of purpose.options) {
    const contract = projectionContracts[name];
    const { types, output, page } = contract;
    const project = projectors[name];
    const fields = Object.keys(output.shape);
    if (
      !Object.hasOwn(projectors, name) ||
      typeof project !== 'function' ||
      page.shape.purpose.value !== name ||
      !types.length ||
      new Set(types).size !== types.length ||
      !types.every((type) => Object.hasOwn(builtins, type)) ||
      !fields.length ||
      fields.some((field) => Object.hasOwn(entryHeader.shape, field))
    )
      throw Error('invalid_projection_contract');
    const link = 'link' in contract ? contract.link : undefined;
    if (
      link &&
      (types.length !== 1 ||
        types[0] !== link.type ||
        !/^tupa\.[a-zA-Z]+$/.test(link.type) ||
        !Object.hasOwn(builtins, link.target) ||
        ![link.field, link.reference, link.label].every((field) =>
          /^[a-zA-Z][a-zA-Z0-9]*$/.test(field),
        ))
    )
      throw Error('invalid_projection_link');
    registered[name] = Object.freeze({
      types: Object.freeze([...types]),
      output,
      project,
      ...(link ? { link: Object.freeze({ ...link }) } : {}),
    });
  }
  return Object.freeze(registered);
}

export const definitions = registerProjections({
  'books.highlights.v1'(_type, data, participant, label) {
    const { highlight } = highlightRecord.parse(data);
    if (highlight.selected && highlight.participantId === participant && label)
      return {
        book: label,
        excerpt: highlight.excerpt,
        ...(highlight.page === undefined ? {} : { page: highlight.page }),
      };
  },
  'places.visits.v1'(_type, data, participant, label) {
    const { visit } = visitRecord.parse(data);
    if (visit.selected && visit.participantId === participant && label)
      return { place: label, day: visit.day };
  },
  'finance.activity.v1': personalActivity,
});

// No app-supplied predicates, joins or paths. The approval names one type,
// one participant binding and an exact set of validated top-level scalars.
export function definitionFor(name: string): Projection<object> {
  const builtin = purpose.safeParse(name);
  if (builtin.success) return definitions[builtin.data];
  const { type, keys, valid } = appProjectionContract(name);
  return {
    types: [type],
    output: appProjectionFields,
    project(_type, data, participant) {
      const payload = data as Record<string, unknown>;
      const selection = personalSelection.safeParse(payload.personalSelectionV1).data;
      if (
        !selection?.selected ||
        selection.participantId !== participant ||
        selection.purpose !== name ||
        !valid(payload)
      )
        return;
      return { values: Object.fromEntries(keys.map((key) => [key, payload[key]])) };
    },
  };
}
