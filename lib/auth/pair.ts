import { Platform } from 'react-native';

const SITE = 'https://movie.mr-div.ir';

function englishDigits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/\D/g, '');
}

export function pairCodeDigits(value: string): string {
  return englishDigits(value).slice(0, 6);
}

export function normalizePairCode(value: string | null | undefined): string | null {
  if (!value) return null;
  const code = englishDigits(value);
  return /^\d{6}$/.test(code) ? code : null;
}

export function pairCodeFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const match = /[?&]code=([^&#]+)/.exec(url);
  if (!match) return null;
  try {
    return normalizePairCode(decodeURIComponent(match[1]));
  } catch {
    return null;
  }
}

export function pairPageUrl(code: string): string {
  const query = `code=${encodeURIComponent(code)}`;
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return `${window.location.origin}/pair?${query}`;
  }
  return `${SITE}/pair?${query}`;
}
