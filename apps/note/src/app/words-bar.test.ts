import { describe, expect, it } from 'vite-plus/test';
import { addressFrom, editable } from './words-bar';

describe('changing the address of a link', () => {
  it.each([
    ['https://example.com/fuses', 'example.com/fuses'],
    ['https://www.example.com/', 'www.example.com/'],
    ['http://example.com', 'http://example.com'],
    ['http://192.168.1.2:8080/a', 'http://192.168.1.2:8080/a'],
    ['https://localhost:3000/a', 'localhost:3000/a'],
    ['mailto:ann@example.com', 'ann@example.com'],
    ['mailto:ann@example.com?subject=Hi', 'mailto:ann@example.com?subject=Hi'],
    ['tel:+4912345', 'tel:+4912345'],
  ])('keeps %s as it was when nothing is changed', (href, shown) => {
    expect(editable(href)).toBe(shown);
    expect(addressFrom(shown)).toBe(href);
  });
});
