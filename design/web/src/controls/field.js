import { icon } from '../icons.js';
import { calm } from '../motion.js';

/** A text field with validation. The error clears as soon as the value becomes valid. */
export const mountField = (element, { validate }) => {
  const input = element.querySelector('input');
  const clear = () => {
    element.removeAttribute('data-invalid');
    input.removeAttribute('aria-invalid');
  };
  input.addEventListener('input', () => {
    if (!input.value || validate(input.value)) clear();
  });
  return {
    /** Returns whether the value is valid. Shows the error and moves focus when it is not. */
    check() {
      if (validate(input.value)) {
        clear();
        return true;
      }
      element.dataset.invalid = '';
      input.setAttribute('aria-invalid', 'true');
      if (!calm) {
        element.querySelector('.t-field-box').animate(
          [0, -4, 3, -1.5, 0.6, 0].map((x) => ({
            transform: `translateX(${x}px)`,
            easing: 'ease-in-out',
          })),
          { duration: 340 },
        );
      }
      input.focus({ preventScroll: true });
      return false;
    },
  };
};

/** A search field whose clear button fades the old text out. */
export const mountSearch = (element) => {
  const input = element.querySelector('input');
  const button = element.querySelector('.t-field-clear');
  button.innerHTML = icon('close');
  button.addEventListener('click', () => {
    const copy = document.createElement('span');
    copy.className = 't-clearing-text';
    copy.textContent = input.value;
    input.parentNode.append(copy);
    input.value = '';
    input.classList.add('t-clearing');
    input.focus({ preventScroll: true });
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const duration = calm ? 1 : 150;
    copy.animate([{ opacity: 1 }, { opacity: 0, filter: 'blur(2px)' }], {
      duration,
      fill: 'forwards',
      easing: 'ease-out',
    });
    setTimeout(() => {
      copy.remove();
      input.classList.remove('t-clearing');
    }, duration);
  });
};
