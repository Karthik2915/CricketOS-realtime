export const normalize = (s: string) => s.normalize('NFKD').replace(/[^\p{L}\p{N} ]/gu, '').trim().toLowerCase().replace(/\s+/g, ' ');
export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
