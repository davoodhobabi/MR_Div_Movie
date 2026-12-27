export type PushPanelState = {
  title: string;
  body: string;
  devices: number;
  sent: number | null;
  failed: number | null;
  error: string;
  loading: boolean;
  sending: boolean;
  setTitle: (value: string) => void;
  setBody: (value: string) => void;
  send: () => void;
};
