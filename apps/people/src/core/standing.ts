import type { AppStanding } from '@tupa/app-web/standing';
import { comingDays, leading, lineType, personType, readLibrary } from './model';

export const standing: AppStanding = {
  types: [personType, lineType],
  read(records, { day, zones, user }) {
    const lead = leading(comingDays(readLibrary(records, zones, user), day));
    const [first] = lead;
    if (!first) return undefined;
    // Two who share a birthday share the line.
    const births = lead.filter(({ line }) => !line);
    const some = births.length ? births : [first];
    return {
      say: 'day',
      names: some.flatMap(({ people }) => people.map(({ name }) => name)),
      ...(births.length === 1 && first.years && { years: first.years }),
      ...(!births.length && { title: first.line!.text }),
      left: first.left,
    };
  },
};
