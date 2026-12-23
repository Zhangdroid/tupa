import { existsSync } from 'node:fs';

/** The Chrome or Chromium of this computer. `TUPA_BROWSER` names another one. */
export const findBrowser = () =>
  [
    process.env.TUPA_BROWSER,
    '/opt/pw-browsers/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].find((path) => path && existsSync(path));
