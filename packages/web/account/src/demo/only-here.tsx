import { useAccountContext } from '../context';
import { isDemo } from './index';
import { demoMessages } from './messages';

/** Says next to a code or an address for another device that it leads nowhere from the demo. */
export const DemoOnlyHere = () => {
  const { language } = useAccountContext();
  const { onlyHere, open } = demoMessages(language);
  return isDemo ? <p>{onlyHere(open)}</p> : null;
};
