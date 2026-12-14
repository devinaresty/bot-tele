import {
  formatRupiah,
  isValidEmail,
  parseIndonesianPhone,
} from './formatters';

describe('formatters', () => {
  describe('parseIndonesianPhone', () => {
    it('accepts numbers starting with 0 and normalizes to 62', () => {
      expect(parseIndonesianPhone('081234567890')).toBe('6281234567890');
      expect(parseIndonesianPhone('0812-3456-7890')).toBe('6281234567890');
    });

    it('accepts numbers starting with 62 or +62', () => {
      expect(parseIndonesianPhone('6281234567890')).toBe('6281234567890');
      expect(parseIndonesianPhone('+62 812 3456 7890')).toBe('6281234567890');
    });

    it('rejects invalid prefixes or too-short numbers', () => {
      expect(parseIndonesianPhone('1234567890')).toBeNull();
      expect(parseIndonesianPhone('0812')).toBeNull();
      expect(parseIndonesianPhone('abc')).toBeNull();
    });
  });

  describe('isValidEmail', () => {
    it('validates standard email formats', () => {
      expect(isValidEmail('customer@example.com')).toBe(true);
      expect(isValidEmail('invalid-email')).toBe(false);
    });
  });

  describe('formatRupiah', () => {
    it('formats IDR amounts with dot separators', () => {
      expect(formatRupiah(43000)).toBe('Rp 43.000');
    });
  });
});
