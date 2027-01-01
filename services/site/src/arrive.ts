import { glide } from '@tupa/controls';

const { documentElement: html } = document;

/** Shows this page once it is drawn. Until then the page before it stays, see public/arrive.js. */
export const arrive = (words?: string) => {
  // The glass of the navigation needs a frame of its own.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const direction = html.dataset['awaits'];
      html.setAttribute('data-arrived', '');
      dispatchEvent(new Event('arrive'));
      // Through the door the page comes as a whole.
      if (words && !('door' in html.dataset) && (direction === 'forward' || direction === 'back'))
        glide(direction, document.querySelectorAll<HTMLElement>(words));
    }),
  );
};
