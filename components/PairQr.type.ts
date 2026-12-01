export type QrCells = {
  size: number;
  rows: boolean[][];
};

export type PairQrProps = {
  value: string;
  code: string;
  size: number;
  showTitle?: boolean;
};
