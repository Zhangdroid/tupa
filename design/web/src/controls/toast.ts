export interface ToastOptions {
  /** Adds an undo button. */
  onUndo?: () => void;
}
export type ShowToast = (message: string, options: ToastOptions) => void;
/** The toolbar knows the words of the app, so it tells the sheet what undo is called. */
type ShowInSheet = (message: string, options: ToastOptions & { undoLabel: string }) => void;

/** How long a message stays. One with a way back stays longer: it has to be read, then decided. */
export const toastTime = ({ onUndo }: ToastOptions) => (onUndo ? 8000 : 3800);

let dock: { show: ShowToast; hide: () => void; undoLabel: string } | undefined;
/** Open sheets. The last one lies on top. */
const sheets: { show: ShowInSheet; hide: () => void }[] = [];

/** The toolbar shows messages from now on, or a screen without one. Returns how to stop. */
export function setDockToast(show: ShowToast, hide: () => void, undoLabel: string) {
  const own = { show, hide, undoLabel };
  dock = own;
  return () => {
    if (dock === own) dock = undefined;
  };
}
/** An open sheet covers the toolbar, so it shows messages itself. Returns how to stop. */
export function addSheetToast(show: ShowInSheet, hide: () => void) {
  const own = { show, hide };
  sheets.push(own);
  return () => {
    sheets.splice(sheets.indexOf(own), 1);
  };
}

/**
 * Shows a short message that separates from the toolbar, or at the top of an open sheet. Needs a
 * Dock on the page. It is safe to close the sheet right after it.
 */
export const toast: (message: string, options?: ToastOptions) => void = (message, options = {}) => {
  dock?.show(message, options);
  // A sheet that closes with this message leaves it to the toolbar.
  setTimeout(
    () => sheets.at(-1)?.show(message, { ...options, undoLabel: dock?.undoLabel ?? '' }),
    60,
  );
};

/** Takes the message away, for when what it says is no longer true. */
export const hideToast = () => {
  dock?.hide();
  for (const { hide } of sheets) hide();
};
