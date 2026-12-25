/** Lowercase without accents, so "sifre" finds "Şifrə" and "ежик" finds "ёжик". Turkish İ, I and ı all become i; Azerbaijani ə becomes e. */
export const fold = (s: string) =>
  s
    .replace(/[İIı]/g, 'i')
    .replace(/[əƏ]/g, 'e')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
