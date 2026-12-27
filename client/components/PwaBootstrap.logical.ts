import { useEffect } from 'react';
import { capturePwaInstallPrompt } from '../lib/pwa/install';
import { checkWebUpdate, registerPwaWorker } from '../lib/pwa/update';

export function usePwaBootstrap() {
  useEffect(() => {
    capturePwaInstallPrompt();
    void registerPwaWorker();
    void checkWebUpdate();

    const refresh = () => {
      void checkWebUpdate();
      if ('serviceWorker' in navigator) {
        void navigator.serviceWorker.getRegistration().then((registration) => {
          void registration?.update();
        });
      }
    };

    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };

    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, []);
}
