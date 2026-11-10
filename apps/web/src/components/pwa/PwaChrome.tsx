import { PwaInstallPrompt } from './PwaInstallPrompt';
import { PwaRegister } from './PwaRegister';

/** Service worker + optional install dialog. Skips platform/admin internally. */
export function PwaChrome() {
  return (
    <>
      <PwaRegister />
      <PwaInstallPrompt />
    </>
  );
}
