/** Tickets, receipts and other papers that a browser and every phone can open. A page dressed as a PDF is not among them. */
export const openTypes = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
/** The largest file that one request carries. */
export const openBytes = 32 * 1024 * 1024;

/** Shows a file as the browser does, in a page of its own. False when it can't be had. */
export async function openFile(read: () => Promise<Blob | undefined>, mime: string | undefined) {
  // Opened before the wait, because a browser blocks a window that comes later.
  const page = window.open('', '_blank');
  if (page) page.opener = null;
  const file = await read().catch(() => undefined);
  const type = openTypes.find((one) => one === mime);
  if (!file || !type) {
    page?.close();
    return false;
  }
  const url = URL.createObjectURL(new Blob([file], { type }));
  if (page) page.location.replace(url);
  else location.assign(url);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}
