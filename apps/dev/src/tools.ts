import type { IconName } from '@tupa/controls';
import type { ToolEntry } from './api';

/** What people want from an assistant, and the tools for it, in the order in which they are shown. */
const GROUPS = [
  ['ask', 'idea', 'get_context search_memory search list_memories'],
  [
    'look',
    'search',
    'get_timeline list_records get_record get_related find_people find_places list_files get_file',
  ],
  [
    'trips',
    'suitcase',
    'list_trips get_trip propose_trip propose_trip_changes complete_proposal propose_expenses',
  ],
  ['decide', 'spark', 'apply_changes undo_changes recent_changes'],
  ['write', 'notebook', 'create_note create_record update_record create_relation'],
  ['allowed', 'key', 'describe_access read_shared_fields'],
] as const satisfies readonly (readonly [string, IconName, string])[];
export interface ToolGroup {
  id: (typeof GROUPS)[number][0] | 'other';
  icon: IconName;
  tools: ToolEntry[];
}

/** Sorts the tools. One that no group names comes last, so a new tool is never missing. */
export const groupTools = (all: readonly ToolEntry[]): ToolGroup[] => {
  const left = new Map(all.map((tool) => [tool.name, tool]));
  const groups: ToolGroup[] = GROUPS.map(([id, icon, names]) => ({
    id,
    icon,
    tools: names.split(' ').flatMap((name) => {
      const tool = left.get(name);
      left.delete(name);
      return tool ?? [];
    }),
  }));
  return [
    ...groups,
    { id: 'other' as const, icon: 'chip' as const, tools: [...left.values()] },
  ].filter(({ tools }) => tools.length);
};

/** What a call does to the data of the person. A proposal waits until it is applied. */
export const effectOf = ({ name, reads }: Pick<ToolEntry, 'name' | 'reads'>) =>
  reads ? 'reads' : /propos/.test(name) ? 'proposes' : 'saves';
