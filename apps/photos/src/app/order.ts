import { createContext, use } from 'react';
import type { Photo } from '../core/model';

/** The photos as they hang on the wall, so that the next one is the one beside it. */
const Context = createContext<{ order: readonly Photo[]; reveal: (id: string) => void }>({
  order: [],
  reveal: () => {},
});
export const Order = Context;
export const useOrder = () => use(Context);
