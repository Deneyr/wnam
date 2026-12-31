const ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';

export function randomId(length = 12) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

/** Room code that can be read aloud (no 0/O nor 1/I/L). */
export const randomRoomCode = () => randomId(6).toUpperCase();
export const normalizeRoomCode = (text) => String(text).toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 6);
