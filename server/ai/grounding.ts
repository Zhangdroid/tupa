import type { CloudRecord } from '@tupa/schemas';
export interface GroundingScope {
  zoneId: string;
  limit?: number;
}

export interface GroundedCitation {
  recordId: string;
  type: string;
  excerpt: string;
}

export interface GroundedAnswer {
  answer: string;
  citations: readonly GroundedCitation[];
}

const groundingFields = ['title', 'name', 'subject', 'content'] as const;
const excerptLength = 280;
const terms = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

export function retrieveGroundedContext(
  question: string,
  authorizedRecords: readonly CloudRecord[],
  scope: GroundingScope,
): GroundedCitation[] {
  const query = new Set(terms(question.slice(0, 2048)));
  if (!scope.zoneId || !query.size) return [];
  const limit = Math.min(Math.max(scope.limit ?? 5, 0), 20);
  const matches = authorizedRecords.flatMap((record) => {
    if (record.deleted || record.zoneId !== scope.zoneId) return [];
    const excerpt = groundingFields
      .map((field) => record.payload[field])
      .filter((value): value is string => typeof value === 'string')
      .map((value) => value.slice(0, excerptLength).trim())
      .filter(Boolean)
      .join(' — ')
      .slice(0, excerptLength);
    const score = [...new Set(terms(excerpt))].filter((term) => query.has(term)).length;
    return score ? [{ citation: { recordId: record.id, type: record.type, excerpt }, score }] : [];
  });
  matches.sort(
    (left, right) =>
      right.score - left.score || left.citation.recordId.localeCompare(right.citation.recordId),
  );
  return matches.slice(0, limit).map(({ citation }) => citation);
}

export function mockGroundedAnswer(
  question: string,
  authorizedRecords: readonly CloudRecord[],
  scope: GroundingScope,
): GroundedAnswer {
  const citations = retrieveGroundedContext(question, authorizedRecords, scope);
  return { answer: citations.map(({ excerpt }) => excerpt).join('\n'), citations };
}
