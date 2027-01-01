/** Hands a file to the person under a name. */
export function saveFile(file: Blob, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  // Some systems refuse these signs in a name.
  link.download = name.replace(/[\\/:*?"<>|]/g, '-');
  link.click();
  // Safari reads the file after the click.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
