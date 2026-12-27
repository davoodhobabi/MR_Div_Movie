import { unregisterPushToken } from './api';

let registeredToken = '';

export function rememberPushToken(token: string) {
  registeredToken = token;
}

export async function unregisterRegisteredPush() {
  const token = registeredToken;
  registeredToken = '';
  if (!token) return;
  await unregisterPushToken(token);
}
