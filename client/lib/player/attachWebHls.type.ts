export type AttachWebHlsHooks = {
  onReady?: () => void;
  onFatal?: () => void;
};

export type HlsFragState = {
  streamController?: { fragCurrent?: { start?: number } };
};

export type BufferedRange = {
  start: number;
  end: number;
};