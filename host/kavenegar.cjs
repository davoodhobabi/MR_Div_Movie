function receptor(phone) {
  return `0${phone.slice(2)}`;
}

async function sendVerifyCode(phone, code) {
  const key = typeof process.env.KAVENEGAR_API_KEY === 'string' ? process.env.KAVENEGAR_API_KEY.trim() : '';
  const template =
    typeof process.env.KAVENEGAR_TEMPLATE === 'string' ? process.env.KAVENEGAR_TEMPLATE.trim() : '';
  if (!key || !template) {
    console.log(`[dmovie-auth] dev otp ${phone} ${code}`);
    return true;
  }
  const body = new URLSearchParams({
    receptor: receptor(phone),
    token: code,
    template,
  });
  try {
    const response = await fetch(`https://api.kavenegar.com/v1/${key}/verify/lookup.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!response.ok) return false;
    const payload = await response.json();
    return payload?.return?.status === 200;
  } catch {
    return false;
  }
}

module.exports = {
  sendVerifyCode,
};
