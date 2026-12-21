const SITE = 'https://movie.mr-div.ir';

export function rewriteBrandText(text: string) {
  return text
    .replace(
      /(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me|instagram\.com|rubika\.ir|eitaa\.com|splus\.ir|ble\.ir|daramet\.com)\/[^\s)\]]*donya[\s._-]*ye[\s._-]*serial[^\s)\]]*/gi,
      SITE,
    )
    .replace(
      /(?:https?:\/\/)?(?:www\.)?(?:[a-z0-9-]+\.)*(?:donyayeserial|donya[\s._-]*ye[\s._-]*serial)\.(?:com|ir|net|org|xyz|top|info|me)(?:\/[^\s)\]]*?)?(?=$|[\s)\]،.])/gi,
      SITE,
    )
    .replace(/donya[\s._-]*ye[\s._-]*serial/gi, 'دیو مووی')
    .replace(/دن[یي]ا[یي][\s\u200c]*سر[یي]ال/g, 'دیو مووی');
}

export function rewriteSubtitleText(text: string) {
  return rewriteBrandText(text);
}
