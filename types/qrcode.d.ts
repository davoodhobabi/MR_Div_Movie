declare module 'qrcode/lib/core/qrcode' {
  type QrMatrix = {
    size: number;
    get: (row: number, col: number) => boolean;
  };

  const core: {
    create: (
      value: string,
      options?: { errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H' },
    ) => { modules: QrMatrix };
  };

  export default core;
}
