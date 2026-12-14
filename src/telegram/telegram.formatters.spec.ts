import { CatalogItem } from '@prisma/client';
import {
  formatCatalogPage,
  formatOrderConfirmation,
  formatWelcomeMessage,
} from './telegram.formatters';

describe('telegram.formatters', () => {
  const sampleItem: CatalogItem = {
    id: 'item-32',
    catalogNumber: 32,
    name: 'HBO GO MAX 1 BULAN PRIVATE ULTIMATE',
    category: 'Streaming',
    description: 'Akun private HBO Go Max Ultimate.',
    price: 43000,
    stock: 3,
    tags: ['streaming', 'hbo'],
    isActive: true,
    createdAt: new Date('2026-12-14T07:00:00Z'),
    updatedAt: new Date('2026-12-14T07:00:00Z'),
  };

  it('formats welcome message with stats', () => {
    const text = formatWelcomeMessage('Devin', {
      totalUsers: 10,
      totalCompletedTransactions: 25,
    });
    expect(text).toContain('Halo, Devin!');
    expect(text).toContain('Total Pengguna Bot: 10 Orang');
    expect(text).toContain('Total Transaksi Berhasil: 25x');
  });

  it('formats catalog page with numbered items', () => {
    const text = formatCatalogPage([sampleItem], 1, 3);
    expect(text).toContain('Halaman 1/3');
    expect(text).toContain('NOMOR: 32');
    expect(text).toContain('PRODUK: HBO GO MAX 1 BULAN PRIVATE ULTIMATE');
    expect(text).toContain('HARGA: Rp 43.000');
    expect(text).toContain('STOK: 3');
  });

  it('formats order confirmation with dynamic quantity and total', () => {
    const text = formatOrderConfirmation(sampleItem, 2);
    expect(text).toContain('KONFIRMASI PESANAN');
    expect(text).toContain('Jumlah Pesanan: 2 pcs');
    expect(text).toContain('Total Harga: Rp 86.000');
  });
});
