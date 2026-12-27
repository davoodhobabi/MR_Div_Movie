import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { mediaadConfig } from '../constants/mediaad';
import type { MediaadFrame } from './MediaadSlot.type';

export function mediaadLoaderSrc() {
  return `https://s1.mediaad.org/serve/${mediaadConfig.publisherDomain}/loader.js`;
}

export function ensureMediaadLoader() {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  document.querySelector('script[data-dmovie-mediaad]')?.remove();
  const script = document.createElement('script');
  script.async = true;
  script.src = mediaadLoaderSrc();
  script.dataset.dmovieMediaad = '1';
  document.head.appendChild(script);
}

export function mediaadSlotHtml() {
  const slotId = mediaadConfig.slotId;
  return `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;background:transparent"><div id="${slotId}"></div><script async src="${mediaadLoaderSrc()}"></script><script>function send(){var el=document.getElementById('${slotId}');var h=el?Math.ceil(el.getBoundingClientRect().height):0;if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(String(h));}new MutationObserver(send).observe(document.body,{childList:true,subtree:true,attributes:true});setInterval(send,800);</script></body></html>`;
}

export function useMediaadFrame(): MediaadFrame {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    ensureMediaadLoader();
  }, []);
  return {
    height,
    html: mediaadSlotHtml(),
    onMessage(next: number) {
      if (!Number.isFinite(next) || next <= 0) return;
      setHeight(Math.min(Math.ceil(next), 420));
    },
  };
}
