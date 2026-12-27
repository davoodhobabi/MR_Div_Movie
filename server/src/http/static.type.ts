export type StaticFileResult = {
  filePath: string;
  contentType: string;
  cacheControl: string;
  downloadName?: string;
};
