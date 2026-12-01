export type PairScannerState = {
  ready: boolean;
  granted: boolean;
  canAsk: boolean;
  requestPermission: () => void;
  onBarcodeScanned: (result: { data: string }) => void;
};
