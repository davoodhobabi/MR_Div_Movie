import type { WebVersionPayload } from './update.type';

const VERSION_KEY = 'dmovie.web.version';

function versionKey(payload: WebVersionPayload) {
  return `${payload.version}:${payload.entry}:${payload.builtAt}`;
}

export async function registerPwaWorker() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;
    window.location.reload();
  });
  const registration = await navigator.serviceWorker.register('/sw.js');
  await registration.update();
  if (registration.waiting) {
    registration.waiting.postMessage({ type: 'SKIP_WAITING' });
  }
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    if (!worker) return;
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed' && navigator.serviceWorker.controller) {
        worker.postMessage({ type: 'SKIP_WAITING' });
      }
    });
  });
}

export async function checkWebUpdate() {
  if (typeof window === 'undefined') return;
  try {
    const response = await fetch(`/version.json?t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!response.ok) return;
    const payload = (await response.json()) as WebVersionPayload;
    if (!payload?.version) return;
    const next = versionKey(payload);
    const prev = window.localStorage.getItem(VERSION_KEY);
    window.localStorage.setItem(VERSION_KEY, next);
    if (prev && prev !== next) {
      window.location.reload();
    }
  } catch {
    return;
  }
}
