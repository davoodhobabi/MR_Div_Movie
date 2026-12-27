export type PushPlatform = 'ios' | 'android';

export type PushRegisterInput = {
  token: string;
  platform: PushPlatform;
};
