export type PlayAdResult = 'shown' | 'failed' | 'skipped';

export type TapsellPlayAdApi = {
  hold: (contentKey: string, isCurrent: () => boolean) => Promise<void>;
  dismiss: () => void;
};

export type TapsellWebAd = {
  adId: string;
  title: string;
  description: string;
  logo: string;
  imageUrl: string;
  cta: string;
};
