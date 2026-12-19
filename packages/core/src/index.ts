// @tupa/core: pure TypeScript domain logic shared by the apps and the MCP
// server. No React, no React Native, no platform APIs.

export * from './booking';
export * from './capture';
export * from './config';
export * from './expense';
export * from './itinerary';
export * from './link';
export * from './merge';
export {
  addDays,
  dateOf,
  daysBetween,
  isLocalDate,
  isTimeZone,
  normalizeMoment,
  timeOf,
} from './time';
export type { LocalDate, LocalDateTime } from './time';
export {
  formatIssues,
  normalizeAdditions,
  normalizeExpense,
  normalizeExpenses,
  normalizeItem,
  normalizeTrip,
  parseAdditions,
  parseExpenses,
  parseTrip,
} from './validate';
export type { ErrorCode, Issue, Result } from './validate';
