import type { IconName } from '@tupa/controls';
import words from '../../shared/words.json';
import type { Habit } from '../core/model';

/** The pictures that a habit can have, in the order of the form. */
export const habitIcons = Object.keys(words.icons) as IconName[];
/** An assistant or a newer version may have written one that is not known here. */
export const iconFor = ({ icon }: { icon?: Habit['icon'] | undefined }): IconName =>
  icon && habitIcons.includes(icon) ? icon : 'calendar';
