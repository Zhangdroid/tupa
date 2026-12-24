export {
  addDays,
  dayRange,
  daysBetween,
  deviceZone,
  localClock,
  toInstant,
  today,
} from '@tupa/app-web/time';

const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
/** When a plan ends that starts at another time and lasts as long as before. */
export function movedEnd(start: string, end: string, next: string) {
  if (!start || !end || !next) return end;
  const at = (minutes(end) + minutes(next) - minutes(start) + 1440) % 1440;
  return [Math.floor(at / 60), at % 60].map((part) => String(part).padStart(2, '0')).join(':');
}
