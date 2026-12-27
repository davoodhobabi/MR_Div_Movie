export type NativeHlsCue = {
  start: number;
  end: number;
  text: string;
};

export type NativeHlsSubtitleTrack = {
  id: string;
  label: string;
  language: string;
  cues: NativeHlsCue[];
};
