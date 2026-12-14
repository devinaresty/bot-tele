/**
 * Format an integer amount in Indonesian Rupiah (e.g., 43000 -> "Rp 43.000").
 */
export function formatRupiah(amount: number): string {
  return `Rp ${amount.toLocaleString('id-ID')}`;
}

/**
 * Format a Date in DD/MM/YYYY, HH:mm:ss (WIB/local) matching the catalog timestamp style.
 */
export function formatTimestampId(date: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  const day = pad(date.getDate());
  const month = pad(date.getMonth() + 1);
  const year = date.getFullYear();
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  const seconds = pad(date.getSeconds());
  return `${day}/${month}/${year}, ${hours}:${minutes}:${seconds}`;
}

/**
 * Validate and normalize an Indonesian phone number starting with "0" or "62".
 * Returns normalized "62..." string or null if invalid.
 */
export function parseIndonesianPhone(input: string): string | null {
  const cleaned = input.replace(/[\s\-().+]/g, '');
  if (!/^(0|62)[0-9]{8,13}$/.test(cleaned)) {
    return null;
  }
  return cleaned.startsWith('0') ? `62${cleaned.slice(1)}` : cleaned;
}

/**
 * Validate a standard email address.
 */
export function isValidEmail(input: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.trim());
}

/**
 * Generate a readable unique transaction code (e.g. ORD-20261214-A1B2C3).
 */
export function generateCode(prefix: string): string {
  const now = new Date();
  const datePart = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const randomPart = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix}-${datePart}-${randomPart}`;
}
