/**
 * The tools that a Tupa server offers to an assistant that signed in. The relay passes on no others,
 * so it can't be used to reach something else. relay.test.ts fails when the server has one more.
 */
export const TOOLS: ReadonlySet<string> = new Set([
  'apply_changes',
  'complete_proposal',
  'describe_access',
  'get_context',
  'get_record',
  'get_timeline',
  'get_trip',
  'list_memories',
  'list_records',
  'list_trips',
  'propose_expenses',
  'propose_trip',
  'propose_trip_changes',
  'read_shared_fields',
  'recent_changes',
  'search',
  'search_memory',
  'undo_changes',
]);
