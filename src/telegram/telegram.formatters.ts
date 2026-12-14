import { CatalogItem, Customer } from '@prisma/client';
import { formatRupiah, formatTimestampId } from '../common/formatters';
import { OrderWithItems } from '../order/order.service';

export function formatWelcomeMessage(
  displayName: string,
  stats: { totalUsers: number; totalCompletedTransactions: number },
): string {
  return [
    `Halo, ${displayName}! Selamat datang di Toko Katalog AI 👋`,
    '',
    `┌ • Total Pengguna Bot: ${stats.totalUsers} Orang`,
    `└ • Total Transaksi Berhasil: ${stats.totalCompletedTransactions}x`,
  ].join('\n');
}

export function formatCatalogPage(
  items: CatalogItem[],
  page: number,
  totalPages: number,
): string {
  if (items.length === 0) {
    return 'Belum ada produk di katalog saat ini.';
  }

  const blocks = items.map((item) =>
    [
      `NOMOR: ${item.catalogNumber}`,
      `PRODUK: ${item.name}`,
      `HARGA: ${formatRupiah(item.price)}`,
      `STOK: ${item.stock}`,
      `DESKRIPSI: ${item.description || '-'}`,
    ].join('\n'),
  );

  return [
    `📦 KATALOG PRODUK (Halaman ${page}/${totalPages})`,
    '',
    blocks.join('\n\n'),
    '',
    `🕒 Diperbaharui: ${formatTimestampId()}`,
    '👇 Pilih nomor produk lewat tombol angka di bawah untuk memesan.',
  ].join('\n');
}

export function formatOrderConfirmation(
  item: CatalogItem,
  quantity: number,
): string {
  const total = item.price * quantity;
  return [
    'KONFIRMASI PESANAN',
    '',
    `Produk: ${item.name}`,
    `Stok Tersedia: ${item.stock} pcs`,
    `Harga Satuan: ${formatRupiah(item.price)}`,
    '--------------------',
    `Jumlah Pesanan: ${quantity} pcs`,
    `Total Harga: ${formatRupiah(total)}`,
    '--------------------',
    `Deskripsi Produk: ${item.description || '-'}`,
  ].join('\n');
}

export function formatStockSummary(items: CatalogItem[]): string {
  if (items.length === 0) {
    return 'Belum ada data stok produk.';
  }

  const lines = items.map((item) => {
    const badge = item.stock > 0 ? '✅' : '❌';
    return `${badge} [${item.catalogNumber}] ${item.name} — Stok: ${item.stock} (${formatRupiah(item.price)})`;
  });

  return [
    '📊 RINGKASAN STOK PRODUK',
    '',
    ...lines,
    '',
    `🕒 Diperbaharui: ${formatTimestampId()}`,
  ].join('\n');
}

export function formatAccountSummary(
  customer: Customer,
  completedOrdersCount: number,
): string {
  const name = customer.username
    ? `@${customer.username}`
    : customer.firstName || 'Customer';

  return [
    '👤 INFORMASI AKUN',
    '',
    `• Nama / Username: ${name}`,
    `• Telegram ID: ${customer.telegramId.toString()}`,
    `• No. HP: ${customer.phone || '-'}`,
    `• Email: ${customer.email || '-'}`,
    `• Saldo Deposit: ${formatRupiah(customer.depositBalance)}`,
    `• Transaksi Selesai: ${completedOrdersCount}x`,
  ].join('\n');
}

export function formatCompletedOrderReceipt(order: OrderWithItems): string {
  const item = order.items[0];
  return [
    '✅ PEMBAYARAN BERHASIL & PESANAN SELESAI',
    '',
    `Kode Order: ${order.orderCode}`,
    `Produk: ${item ? `${item.productName} (${item.quantity}x)` : '-'}`,
    `Metode: ${order.paymentMethod}`,
    `Total Bayar: ${formatRupiah(order.totalAmount)}`,
    '',
    '📦 Detail Pengiriman (Dummy):',
    order.deliveryNote || '-',
  ].join('\n');
}
