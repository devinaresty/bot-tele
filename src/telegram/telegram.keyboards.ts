import { InlineKeyboard, Keyboard } from 'grammy';

export const MENU_BUTTONS = {
  START: 'START',
  PRIVATE_MESSAGE: 'PRIVATE MESSAGE',
  KATALOG: 'KATALOG',
  STOK: 'STOK',
  AKUN: 'AKUN',
  DEPOSIT: 'DEPOSIT',
  BACK_TO_MENU: '🔙 MENU UTAMA',
} as const;

/**
 * Persistent 2x3 main menu reply keyboard matching the bot layout.
 */
export function buildMainReplyKeyboard(): Keyboard {
  return new Keyboard()
    .text(MENU_BUTTONS.START)
    .text(MENU_BUTTONS.PRIVATE_MESSAGE)
    .row()
    .text(MENU_BUTTONS.KATALOG)
    .text(MENU_BUTTONS.STOK)
    .row()
    .text(MENU_BUTTONS.AKUN)
    .text(MENU_BUTTONS.DEPOSIT)
    .resized()
    .persistent();
}

/**
 * Reply keyboard showing all active catalog numbers with available stock (> 0).
 */
export function buildNumberGridKeyboard(numbers: number[]): Keyboard {
  const keyboard = new Keyboard();
  const columns = 7;

  numbers.forEach((num, idx) => {
    keyboard.text(String(num));
    const isEndOfRow = (idx + 1) % columns === 0;
    const isLast = idx === numbers.length - 1;
    if (isEndOfRow && !isLast) {
      keyboard.row();
    }
  });

  if (numbers.length > 0) {
    keyboard.row();
  }
  keyboard.text(MENU_BUTTONS.BACK_TO_MENU);

  return keyboard.resized().persistent();
}

export function buildWelcomeInlineKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text('🔝 Produk Teratas', 'top:products')
    .row()
    .text('🎖️ Pembeli Teratas', 'top:buyers')
    .row()
    .text('🛍️ Buka Katalog', 'cat:page:1');
}

export function buildCatalogPaginationKeyboard(
  page: number,
  totalPages: number,
): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  if (page > 1) {
    keyboard.text('⬅️ Sebelumnya', `cat:page:${page - 1}`);
  }
  if (page < totalPages) {
    keyboard.text('Selanjutnya ➡️', `cat:page:${page + 1}`);
  }
  return keyboard;
}

export function buildOrderConfirmationKeyboard(itemId: string): InlineKeyboard {
  return new InlineKeyboard()
    .text('- Semua', `qty:min:${itemId}`)
    .text('+ Semua', `qty:max:${itemId}`)
    .row()
    .text('-5', `qty:delta:${itemId}:-5`)
    .text('-1', `qty:delta:${itemId}:-1`)
    .text('+1', `qty:delta:${itemId}:1`)
    .text('+5', `qty:delta:${itemId}:5`)
    .row()
    .text('Pilih metode pembayaran', `pay:choose:${itemId}`)
    .row()
    .text('Batalkan', 'order:cancel');
}

export function buildPaymentMethodKeyboard(itemId: string): InlineKeyboard {
  return new InlineKeyboard()
    .text('SALDO DEPOSIT', `pay:deposit:${itemId}`)
    .text('QRIS', `pay:qris:${itemId}`)
    .row()
    .text('Kembali', `pay:back:${itemId}`)
    .row()
    .text('Batalkan', 'order:cancel');
}

export function buildQrisOrderKeyboard(orderId: string): InlineKeyboard {
  return new InlineKeyboard()
    .text('✅ Simulasi Bayar Sukses', `qris:simulate:${orderId}`)
    .row()
    .text('❌ Batalkan Pesanan', `qris:cancel:${orderId}`);
}

export function buildInsufficientBalanceKeyboard(
  itemId: string,
): InlineKeyboard {
  return new InlineKeyboard()
    .text('💳 Isi Deposit', 'acc:deposit')
    .text('QRIS Saja', `pay:qris:${itemId}`)
    .row()
    .text('Kembali', `pay:back:${itemId}`)
    .row()
    .text('Batalkan', 'order:cancel');
}

export function buildDepositAmountKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text('Rp 10.000', 'dep:amount:10000')
    .text('Rp 25.000', 'dep:amount:25000')
    .row()
    .text('Rp 50.000', 'dep:amount:50000')
    .text('Rp 100.000', 'dep:amount:100000')
    .row()
    .text('❌ Batalkan', 'dep:abort');
}

export function buildDepositPaymentKeyboard(depositId: string): InlineKeyboard {
  return new InlineKeyboard()
    .text('✅ Simulasi Bayar Deposit', `dep:simulate:${depositId}`)
    .row()
    .text('❌ Batalkan Deposit', `dep:cancel:${depositId}`);
}

export function buildAccountInlineKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text('📜 Riwayat Order', 'acc:orders')
    .text('💳 Isi Deposit', 'acc:deposit')
    .row()
    .text('✏️ Ubah No. HP / Email', 'acc:edit');
}
