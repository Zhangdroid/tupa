import { createContext, use, useRef, type ReactNode, type RefObject } from 'react';

/** What the plus in the corner can do with the note that is open. */
export interface Writing {
  insert: () => void;
}
const Context = createContext<RefObject<Writing | null>>({ current: null });
export const useWriting = () => use(Context);

export function WritingProvider({ children }: { children: ReactNode }) {
  return <Context value={useRef<Writing | null>(null)}>{children}</Context>;
}
