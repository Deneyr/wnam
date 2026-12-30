const ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';

export function randomId(length = 12) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

/** Code de room lisible à voix haute (sans 0/O ni 1/I/L). */
export const randomRoomCode = () => randomId(6).toUpperCase();
export const normalizeRoomCode = (text) => String(text).toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 6);
