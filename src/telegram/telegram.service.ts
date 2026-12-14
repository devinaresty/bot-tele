import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BotFlow, Customer, OnboardingStep } from '@prisma/client';
import { Bot, Context, InlineKeyboard } from 'grammy';
import { CatalogService } from '../catalog/catalog.service';
import { formatRupiah } from '../common/formatters';
import {
  CustomerService,
  CustomerWithSession,
} from '../customer/customer.service';
import { OrderService } from '../order/order.service';
import { PrismaService } from '../prisma/prisma.service';
import { AI_BRIDGE_PORT, AiBridgePort } from './ai-bridge.interface';
import {
  formatAccountSummary,
  formatCatalogPage,
  formatCompletedOrderReceipt,
  formatOrderConfirmation,
  formatStockSummary,
  formatWelcomeMessage,
} from './telegram.formatters';
import {
  buildAccountInlineKeyboard,
  buildCatalogPaginationKeyboard,
  buildDepositAmountKeyboard,
  buildDepositPaymentKeyboard,
  buildInsufficientBalanceKeyboard,
  buildMainReplyKeyboard,
  buildNumberGridKeyboard,
  buildOrderConfirmationKeyboard,
  buildPaymentMethodKeyboard,
  buildQrisOrderKeyboard,
  buildWelcomeInlineKeyboard,
  MENU_BUTTONS,
} from './telegram.keyboards';

const CATALOG_PAGE_SIZE = 5;

/**
 * Orchestrates Telegram Bot updates (Webhook or Polling), onboarding,
 * button-driven catalog & order flows, deposits, and AI fallback delegation.
 */
@Injectable()
export class TelegramService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TelegramService.name);
  private bot: Bot<Context> | null = null;
  private readonly mode: string;

  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly catalogService: CatalogService,
    private readonly customerService: CustomerService,
    private readonly orderService: OrderService,
    @Optional()
    @Inject(AI_BRIDGE_PORT)
    private readonly aiBridge?: AiBridgePort,
  ) {
    this.mode = (
      this.configService.get<string>('TELEGRAM_MODE') || 'polling'
    ).toLowerCase();
  }

  async onModuleInit(): Promise<void> {
    const token = this.configService.get<string>('TELEGRAM_BOT_TOKEN')?.trim();
    if (!token) {
      this.logger.warn(
        'TELEGRAM_BOT_TOKEN is empty; Telegram bot will not start.',
      );
      return;
    }

    this.bot = new Bot<Context>(token);
    this.registerHandlers(this.bot);

    if (this.mode === 'webhook') {
      const webhookUrl = this.configService
        .get<string>('TELEGRAM_WEBHOOK_URL')
        ?.trim();
      const secretToken = this.configService
        .get<string>('TELEGRAM_WEBHOOK_SECRET')
        ?.trim();
      if (webhookUrl) {
        await this.bot.api.setWebhook(webhookUrl, {
          secret_token: secretToken || undefined,
        });
        this.logger.log(`Telegram webhook registered at ${webhookUrl}`);
      } else {
        this.logger.warn(
          'TELEGRAM_MODE=webhook but TELEGRAM_WEBHOOK_URL is empty.',
        );
      }
      return;
    }

    // Delete any stale webhook before starting long-polling in local dev.
    await this.bot.api.deleteWebhook({ drop_pending_updates: false });
    this.bot.start({
      onStart: (botInfo) => {
        this.logger.log(
          `Telegram bot @${botInfo.username} started in polling mode`,
        );
      },
    });
  }

  async onModuleDestroy(): Promise<void> {
    if (this.bot && this.mode !== 'webhook') {
      await this.bot.stop();
    }
  }

  getBotInstance(): Bot<Context> | null {
    return this.bot;
  }

  private registerHandlers(bot: Bot<Context>): void {
    bot.catch((err) => {
      this.logger.error('Unhandled Telegram update error', err.error);
    });

    // Guard against duplicate webhook retries via update_id idempotency.
    bot.use(async (ctx, next) => {
      const updateId = ctx.update.update_id;
      try {
        await this.prisma.processedTelegramUpdate.create({
          data: { updateId: BigInt(updateId) },
        });
      } catch {
        return;
      }
      await next();
    });

    bot.command('start', async (ctx) => this.handleStart(ctx));
    bot.command('reset', async (ctx) => this.handleReset(ctx));

    bot.on('callback_query:data', async (ctx) =>
      this.handleCallbackQuery(ctx),
    );
    bot.on('message:text', async (ctx) => this.handleTextMessage(ctx));
  }

  private async resolveCustomer(
    ctx: Context,
  ): Promise<CustomerWithSession | null> {
    if (!ctx.from) return null;
    return this.customerService.findOrCreateByTelegram({
      telegramId: BigInt(ctx.from.id),
      username: ctx.from.username,
      firstName: ctx.from.first_name,
      lastName: ctx.from.last_name,
    });
  }

  private async handleStart(ctx: Context): Promise<void> {
    const resolved = await this.resolveCustomer(ctx);
    if (!resolved) return;

    const { customer } = resolved;
    if (!customer.isRegistered) {
      await this.promptOnboardingStep(ctx, customer);
      return;
    }

    await this.customerService.updateSession(customer.id, {
      currentFlow: BotFlow.IDLE,
      draftItemId: null,
      draftQuantity: 1,
    });
    await this.sendMainMenu(ctx, customer);
  }

  private async handleReset(ctx: Context): Promise<void> {
    const resolved = await this.resolveCustomer(ctx);
    if (!resolved) return;
    if (!resolved.customer.isRegistered) {
      await this.promptOnboardingStep(ctx, resolved.customer);
      return;
    }

    await this.customerService.updateSession(resolved.customer.id, {
      currentFlow: BotFlow.IDLE,
      draftItemId: null,
      draftQuantity: 1,
      lastInteractionId: null,
    });
    await ctx.reply('🔄 Sesi percakapan dan keranjang berhasil di-reset.', {
      reply_markup: buildMainReplyKeyboard(),
    });
  }

  private async promptOnboardingStep(
    ctx: Context,
    customer: Customer,
  ): Promise<void> {
    if (customer.onboardingStep === OnboardingStep.AWAITING_EMAIL) {
      await ctx.reply(
        '📧 Silakan masukkan **alamat Email** Anda yang aktif untuk menyelesaikan pendaftaran:',
        { parse_mode: 'Markdown' },
      );
      return;
    }

    await ctx.reply(
      [
        '👋 Selamat datang! Sebelum menggunakan bot, silakan lengkapi data diri terlebih dahulu.',
        '',
        '📱 Masukkan **Nomor HP / WhatsApp** Anda (wajib diawali `0` atau `62`, contoh: `081234567890` atau `6281234567890`):',
      ].join('\n'),
      { parse_mode: 'Markdown' },
    );
  }

  private async sendMainMenu(ctx: Context, customer: Customer): Promise<void> {
    const stats = await this.customerService.getBotStats();
    const displayName =
      customer.firstName ||
      (customer.username ? `@${customer.username}` : 'Kak');

    await ctx.reply(formatWelcomeMessage(displayName, stats), {
      reply_markup: buildWelcomeInlineKeyboard(),
    });

    await ctx.reply(
      'Silakan tekan tombol yang tersedia untuk memeriksa katalog, stok, akun, melakukan deposit, dan pembelian — atau ketik pertanyaan Anda untuk asisten AI kami.',
      {
        reply_markup: buildMainReplyKeyboard(),
      },
    );
  }

  private async handleTextMessage(ctx: Context): Promise<void> {
    const text = ctx.message?.text?.trim();
    if (!text) return;

    const resolved = await this.resolveCustomer(ctx);
    if (!resolved) return;
    const { customer, session } = resolved;

    if (!customer.isRegistered) {
      await this.handleOnboardingInput(ctx, customer, text);
      return;
    }

    switch (text) {
      case MENU_BUTTONS.START:
      case MENU_BUTTONS.BACK_TO_MENU:
        await this.customerService.updateSession(customer.id, {
          currentFlow: BotFlow.IDLE,
          draftItemId: null,
        });
        await this.sendMainMenu(ctx, customer);
        return;

      case MENU_BUTTONS.KATALOG:
        await this.showCatalog(ctx, customer.id, 1);
        return;

      case MENU_BUTTONS.STOK:
        await this.showStock(ctx);
        return;

      case MENU_BUTTONS.AKUN:
        await this.showAccount(ctx, customer.id);
        return;

      case MENU_BUTTONS.DEPOSIT:
        await this.showDepositMenu(ctx, customer);
        return;

      case MENU_BUTTONS.PRIVATE_MESSAGE:
        await this.customerService.updateSession(customer.id, {
          currentFlow: BotFlow.PRIVATE_MESSAGE,
        });
        await ctx.reply(
          '💬 Mode **Asisten AI & Customer Service** aktif.\nSilakan ketik pertanyaan atau kebutuhan produk Anda (atau tekan `🔙 MENU UTAMA` kapan saja untuk kembali).',
          {
            parse_mode: 'Markdown',
            reply_markup: buildMainReplyKeyboard(),
          },
        );
        return;
    }

    // Handle custom deposit nominal input when user is in deposit flow.
    if (session.currentFlow === BotFlow.DEPOSIT_SELECT_AMOUNT) {
      const numeric = Number(text.replace(/[^0-9]/g, ''));
      if (!Number.isNaN(numeric) && numeric >= 1000) {
        await this.initiateDeposit(ctx, customer.id, numeric);
        return;
      }
      await ctx.reply(
        'Masukkan nominal deposit minimal Rp 1.000 (contoh: `20000`), atau pilih tombol nominal di atas.',
        { parse_mode: 'Markdown' },
      );
      return;
    }

    // Handle tapping or typing an exact catalog number (e.g. "32").
    if (/^\d+$/.test(text)) {
      const catalogNumber = Number(text);
      const opened = await this.openOrderConfirmationByNumber(
        ctx,
        customer.id,
        catalogNumber,
      );
      if (opened) return;
    }

    // Free-text fallback -> Gemini AI assistant (when wired) or clean guidance.
    await this.handleFreeTextWithAi(ctx, resolved, text);
  }

  private async handleOnboardingInput(
    ctx: Context,
    customer: Customer,
    text: string,
  ): Promise<void> {
    if (customer.onboardingStep === OnboardingStep.AWAITING_PHONE) {
      const result = await this.customerService.submitPhone(customer.id, text);
      if (!result.ok) {
        await ctx.reply(
          '❌ Format nomor HP tidak valid. Pastikan nomor dimulai dari `0` atau `62` (10–15 digit), contoh: `081234567890` atau `6281234567890`.',
          { parse_mode: 'Markdown' },
        );
        return;
      }

      await ctx.reply(
        `✅ Nomor HP (${result.normalizedPhone}) tersimpan.\n\n📧 Sekarang masukkan **alamat Email** Anda:`,
        { parse_mode: 'Markdown' },
      );
      return;
    }

    if (customer.onboardingStep === OnboardingStep.AWAITING_EMAIL) {
      const result = await this.customerService.submitEmail(customer.id, text);
      if (!result.ok) {
        await ctx.reply(
          '❌ Format email tidak valid. Contoh yang benar: `nama@email.com`. Silakan coba lagi:',
          { parse_mode: 'Markdown' },
        );
        return;
      }

      await ctx.reply(
        `🎉 Pendaftaran selesai! Email (${result.email}) berhasil disimpan.`,
      );
      const updated = await this.resolveCustomer(ctx);
      if (updated) {
        await this.sendMainMenu(ctx, updated.customer);
      }
    }
  }

  private async showCatalog(
    ctx: Context,
    customerId: string,
    page: number,
  ): Promise<void> {
    const result = await this.catalogService.getPaginatedCatalog(
      page,
      CATALOG_PAGE_SIZE,
    );

    await this.customerService.updateSession(customerId, {
      currentFlow: BotFlow.BROWSING_CATALOG,
      catalogPage: result.page,
    });

    await ctx.reply(
      formatCatalogPage(result.items, result.page, result.totalPages),
      {
        reply_markup: buildCatalogPaginationKeyboard(
          result.page,
          result.totalPages,
        ),
      },
    );

    await ctx.reply(
      `🔢 Tersedia ${result.availableNumbers.length} nomor produk siap dipesan. Ketuk nomor di bawah ini:`,
      {
        reply_markup: buildNumberGridKeyboard(result.availableNumbers),
      },
    );
  }

  private async showStock(ctx: Context): Promise<void> {
    const items = await this.catalogService.getAllActiveItems();
    await ctx.reply(formatStockSummary(items), {
      reply_markup: buildMainReplyKeyboard(),
    });
  }

  private async showAccount(ctx: Context, customerId: string): Promise<void> {
    const summary = await this.customerService.getAccountSummary(customerId);
    await ctx.reply(
      formatAccountSummary(summary.customer, summary.completedOrdersCount),
      {
        reply_markup: buildAccountInlineKeyboard(),
      },
    );
  }

  private async showDepositMenu(
    ctx: Context,
    customer: Customer,
  ): Promise<void> {
    await this.customerService.updateSession(customer.id, {
      currentFlow: BotFlow.DEPOSIT_SELECT_AMOUNT,
    });

    await ctx.reply(
      [
        '💳 DEPOSIT SALDO',
        '',
        `Saldo Anda saat ini: ${formatRupiah(customer.depositBalance)}`,
        'Pilih nominal deposit di bawah ini atau ketik nominal langsung (contoh: `20000`):',
      ].join('\n'),
      {
        parse_mode: 'Markdown',
        reply_markup: buildDepositAmountKeyboard(),
      },
    );
  }

  private async initiateDeposit(
    ctx: Context,
    customerId: string,
    amount: number,
  ): Promise<void> {
    const deposit = await this.orderService.createDeposit(customerId, amount);
    await ctx.reply(
      [
        '🧾 TAGIHAN DEPOSIT QRIS (DUMMY)',
        '',
        `Kode Deposit: ${deposit.depositCode}`,
        `Nominal: ${formatRupiah(deposit.amount)}`,
        'Status: Menunggu Pembayaran',
        '',
        'Silakan tekan tombol simulasi di bawah untuk menguji top-up saldo:',
      ].join('\n'),
      {
        reply_markup: buildDepositPaymentKeyboard(deposit.id),
      },
    );
  }

  private async openOrderConfirmationByNumber(
    ctx: Context,
    customerId: string,
    catalogNumber: number,
    initialQuantity = 1,
  ): Promise<boolean> {
    const item = await this.catalogService.findByCatalogNumber(catalogNumber);
    if (!item) {
      return false;
    }
    if (item.stock <= 0) {
      await ctx.reply(
        `❌ Maaf, stok untuk produk nomor ${item.catalogNumber} (${item.name}) sedang habis.`,
      );
      return true;
    }

    const qty = Math.min(Math.max(1, initialQuantity), item.stock);
    await this.customerService.updateSession(customerId, {
      currentFlow: BotFlow.CONFIRMING_ORDER,
      draftItemId: item.id,
      draftQuantity: qty,
    });

    await ctx.reply(formatOrderConfirmation(item, qty), {
      reply_markup: buildOrderConfirmationKeyboard(item.id),
    });
    return true;
  }

  private async handleCallbackQuery(ctx: Context): Promise<void> {
    const data = ctx.callbackQuery?.data;
    if (!data) return;

    const resolved = await this.resolveCustomer(ctx);
    if (!resolved) return;
    const { customer, session } = resolved;

    if (!customer.isRegistered) {
      await ctx.answerCallbackQuery({
        text: 'Silakan selesaikan pendaftaran No. HP & Email dulu.',
        show_alert: true,
      });
      return;
    }

    // 1. Pagination catalog
    if (data.startsWith('cat:page:')) {
      const targetPage = Number(data.split(':')[2]) || 1;
      const result = await this.catalogService.getPaginatedCatalog(
        targetPage,
        CATALOG_PAGE_SIZE,
      );
      await this.customerService.updateSession(customer.id, {
        currentFlow: BotFlow.BROWSING_CATALOG,
        catalogPage: result.page,
      });
      await this.safeEditMessage(
        ctx,
        formatCatalogPage(result.items, result.page, result.totalPages),
        buildCatalogPaginationKeyboard(result.page, result.totalPages),
      );
      await ctx.answerCallbackQuery();
      return;
    }

    // 2. Top products & top buyers
    if (data === 'top:products') {
      const topProducts = await this.catalogService.getTopProducts(5);
      const body =
        topProducts.length === 0
          ? '🔝 Belum ada transaksi selesai untuk Produk Teratas.'
          : [
              '🔝 PRODUK TERATAS',
              '',
              ...topProducts.map(
                (p, idx) =>
                  `${idx + 1}. [${p.catalogNumber}] ${p.name} — Terjual ${p.totalSold}x (${formatRupiah(p.price)})`,
              ),
            ].join('\n');
      await ctx.answerCallbackQuery();
      await ctx.reply(body);
      return;
    }

    if (data === 'top:buyers') {
      const topBuyers = await this.customerService.getTopBuyers(5);
      const body =
        topBuyers.length === 0
          ? '🎖️ Belum ada data Pembeli Teratas.'
          : [
              '🎖️ PEMBELI TERATAS',
              '',
              ...topBuyers.map(
                (b, idx) =>
                  `${idx + 1}. ${b.displayName} — ${b.orderCount}x order (${formatRupiah(b.totalSpent)})`,
              ),
            ].join('\n');
      await ctx.answerCallbackQuery();
      await ctx.reply(body);
      return;
    }

    // 3. Quick order button (e.g. from AI recommendation)
    if (data.startsWith('order:quick:')) {
      const catalogNumber = Number(data.split(':')[2]);
      await ctx.answerCallbackQuery();
      await this.openOrderConfirmationByNumber(ctx, customer.id, catalogNumber);
      return;
    }

    // 4. Order quantity adjustment (- Semua, + Semua, -5, -1, +1, +5)
    if (data.startsWith('qty:')) {
      const [, action, itemId, rawDelta] = data.split(':');
      const item = await this.catalogService.findById(itemId);
      if (!item || item.stock <= 0) {
        await ctx.answerCallbackQuery({
          text: 'Produk tidak tersedia atau stok habis.',
          show_alert: true,
        });
        return;
      }

      const currentQty =
        session.draftItemId === item.id ? session.draftQuantity : 1;
      let nextQty = currentQty;

      if (action === 'min') {
        nextQty = 1;
      } else if (action === 'max') {
        nextQty = item.stock;
      } else if (action === 'delta') {
        const delta = Number(rawDelta) || 0;
        nextQty = Math.min(Math.max(1, currentQty + delta), item.stock);
      }

      await this.customerService.updateSession(customer.id, {
        currentFlow: BotFlow.CONFIRMING_ORDER,
        draftItemId: item.id,
        draftQuantity: nextQty,
      });

      await this.safeEditMessage(
        ctx,
        formatOrderConfirmation(item, nextQty),
        buildOrderConfirmationKeyboard(item.id),
      );
      await ctx.answerCallbackQuery();
      return;
    }

    // 5. Choose / Back / Cancel payment method
    if (data.startsWith('pay:choose:')) {
      const itemId = data.split(':')[2];
      await this.customerService.updateSession(customer.id, {
        currentFlow: BotFlow.SELECTING_PAYMENT,
        draftItemId: itemId,
      });
      await this.safeEditMessage(
        ctx,
        'Silakan pilih metode pembayaran di bawah',
        buildPaymentMethodKeyboard(itemId),
      );
      await ctx.answerCallbackQuery();
      return;
    }

    if (data.startsWith('pay:back:')) {
      const itemId = data.split(':')[2];
      const item = await this.catalogService.findById(itemId);
      if (!item) {
        await ctx.answerCallbackQuery({
          text: 'Produk tidak ditemukan.',
          show_alert: true,
        });
        return;
      }
      const qty = Math.min(
        Math.max(1, session.draftQuantity || 1),
        Math.max(1, item.stock),
      );
      await this.customerService.updateSession(customer.id, {
        currentFlow: BotFlow.CONFIRMING_ORDER,
        draftItemId: item.id,
        draftQuantity: qty,
      });
      await this.safeEditMessage(
        ctx,
        formatOrderConfirmation(item, qty),
        buildOrderConfirmationKeyboard(item.id),
      );
      await ctx.answerCallbackQuery();
      return;
    }

    if (data === 'order:cancel') {
      await this.customerService.updateSession(customer.id, {
        currentFlow: BotFlow.IDLE,
        draftItemId: null,
        draftQuantity: 1,
      });
      await this.safeEditMessage(ctx, 'Pembelian dibatalkan.');
      await ctx.answerCallbackQuery({ text: 'Pembelian dibatalkan.' });
      return;
    }

    // 6. Execute payment: SALDO DEPOSIT or QRIS
    if (data.startsWith('pay:deposit:')) {
      const itemId = data.split(':')[2];
      const qty =
        session.draftItemId === itemId ? Math.max(1, session.draftQuantity) : 1;
      const result = await this.orderService.checkoutWithDeposit(
        customer.id,
        itemId,
        qty,
      );

      if (!result.ok) {
        if (result.reason === 'INSUFFICIENT_BALANCE') {
          await this.safeEditMessage(
            ctx,
            [
              '❌ Saldo Deposit tidak mencukupi.',
              `• Saldo Anda: ${formatRupiah(result.currentBalance ?? 0)}`,
              `• Total Tagihan: ${formatRupiah(result.totalAmount ?? 0)}`,
              '',
              'Silakan isi deposit terlebih dahulu atau bayar menggunakan QRIS:',
            ].join('\n'),
            buildInsufficientBalanceKeyboard(itemId),
          );
          await ctx.answerCallbackQuery({ text: 'Saldo tidak mencukupi' });
          return;
        }

        await ctx.answerCallbackQuery({
          text: 'Stok produk berubah atau habis. Silakan ulangi dari katalog.',
          show_alert: true,
        });
        return;
      }

      await this.safeEditMessage(ctx, formatCompletedOrderReceipt(result.order));
      await ctx.answerCallbackQuery({ text: 'Pembayaran berhasil!' });
      return;
    }

    if (data.startsWith('pay:qris:')) {
      const itemId = data.split(':')[2];
      const qty =
        session.draftItemId === itemId ? Math.max(1, session.draftQuantity) : 1;
      const result = await this.orderService.createQrisOrder(
        customer.id,
        itemId,
        qty,
      );

      if (!result.ok) {
        await ctx.answerCallbackQuery({
          text: 'Stok tidak mencukupi atau produk tidak tersedia.',
          show_alert: true,
        });
        return;
      }

      await this.safeEditMessage(
        ctx,
        [
          '🧾 INVOICE PEMBAYARAN QRIS (DUMMY)',
          '',
          `Kode Order: ${result.order.orderCode}`,
          `Total Bayar: ${formatRupiah(result.order.totalAmount)}`,
          'Status: Menunggu Pembayaran',
          '',
          'Klik tombol di bawah untuk simulasi pembayaran QRIS:',
        ].join('\n'),
        buildQrisOrderKeyboard(result.order.id),
      );
      await ctx.answerCallbackQuery();
      return;
    }

    if (data.startsWith('qris:simulate:')) {
      const orderId = data.split(':')[2];
      const completed = await this.orderService.confirmQrisPayment(
        orderId,
        customer.id,
      );
      if (!completed) {
        await ctx.answerCallbackQuery({
          text: 'Order sudah diproses atau tidak ditemukan.',
          show_alert: true,
        });
        return;
      }
      await this.safeEditMessage(ctx, formatCompletedOrderReceipt(completed));
      await ctx.answerCallbackQuery({ text: 'QRIS terkonfirmasi!' });
      return;
    }

    if (data.startsWith('qris:cancel:')) {
      const orderId = data.split(':')[2];
      const cancelled = await this.orderService.cancelPendingOrder(
        orderId,
        customer.id,
      );
      if (!cancelled) {
        await ctx.answerCallbackQuery({
          text: 'Order tidak bisa dibatalkan.',
          show_alert: true,
        });
        return;
      }
      await this.safeEditMessage(ctx, 'Pembelian dibatalkan.');
      await ctx.answerCallbackQuery({ text: 'Order dibatalkan.' });
      return;
    }

    // 7. Deposit callbacks
    if (data.startsWith('dep:amount:')) {
      const amount = Number(data.split(':')[2]);
      await ctx.answerCallbackQuery();
      await this.initiateDeposit(ctx, customer.id, amount);
      return;
    }

    if (data.startsWith('dep:simulate:')) {
      const depositId = data.split(':')[2];
      const res = await this.orderService.confirmDepositPayment(
        depositId,
        customer.id,
      );
      if (!res) {
        await ctx.answerCallbackQuery({
          text: 'Deposit sudah diproses atau dibatalkan.',
          show_alert: true,
        });
        return;
      }
      await this.safeEditMessage(
        ctx,
        [
          '✅ DEPOSIT BERHASIL',
          '',
          `Kode: ${res.deposit.depositCode}`,
          `Nominal Masuk: ${formatRupiah(res.deposit.amount)}`,
          `Saldo Terbaru: ${formatRupiah(res.newBalance)}`,
        ].join('\n'),
      );
      await ctx.answerCallbackQuery({ text: 'Saldo bertambah!' });
      return;
    }

    if (data.startsWith('dep:cancel:')) {
      const depositId = data.split(':')[2];
      await this.orderService.cancelPendingDeposit(depositId, customer.id);
      await this.safeEditMessage(ctx, 'Deposit dibatalkan.');
      await ctx.answerCallbackQuery({ text: 'Deposit dibatalkan.' });
      return;
    }

    if (data === 'dep:abort') {
      await this.customerService.updateSession(customer.id, {
        currentFlow: BotFlow.IDLE,
      });
      await this.safeEditMessage(ctx, 'Permintaan deposit dibatalkan.');
      await ctx.answerCallbackQuery();
      return;
    }

    // 8. Account sub-menus
    if (data === 'acc:orders') {
      const orders = await this.orderService.getCustomerOrders(customer.id, 5);
      const body =
        orders.length === 0
          ? '📜 Anda belum memiliki riwayat pesanan.'
          : [
              '📜 5 PESANAN TERAKHIR',
              '',
              ...orders.map((o) => {
                const first = o.items[0];
                return `• ${o.orderCode} | ${first ? `${first.productName} (${first.quantity}x)` : '-'} | ${formatRupiah(o.totalAmount)} | ${o.status}`;
              }),
            ].join('\n');
      await ctx.answerCallbackQuery();
      await ctx.reply(body);
      return;
    }

    if (data === 'acc:deposit') {
      await ctx.answerCallbackQuery();
      await this.showDepositMenu(ctx, customer);
      return;
    }

    if (data === 'acc:edit') {
      await this.prisma.customer.update({
        where: { id: customer.id },
        data: {
          isRegistered: false,
          onboardingStep: OnboardingStep.AWAITING_PHONE,
        },
      });
      await this.customerService.updateSession(customer.id, {
        currentFlow: BotFlow.AWAITING_PHONE,
      });
      await ctx.answerCallbackQuery();
      await ctx.reply(
        '📱 Masukkan **Nomor HP baru** Anda (diawali `0` atau `62`):',
        { parse_mode: 'Markdown' },
      );
      return;
    }

    await ctx.answerCallbackQuery();
  }

  private async handleFreeTextWithAi(
    ctx: Context,
    resolved: CustomerWithSession,
    text: string,
  ): Promise<void> {
    if (!this.aiBridge) {
      await ctx.reply(
        '🤖 Asisten AI sedang disiapkan. Sementara ini gunakan tombol menu di bawah (seperti `KATALOG`, `STOK`, `AKUN`, atau `DEPOSIT`).',
        {
          parse_mode: 'Markdown',
          reply_markup: buildMainReplyKeyboard(),
        },
      );
      return;
    }

    await ctx.replyWithChatAction('typing');
    const action = await this.aiBridge.handleCustomerMessage({
      customer: resolved.customer,
      session: resolved.session,
      messageText: text,
    });

    if (action.directOrderCatalogNumber) {
      await ctx.reply(action.replyText);
      const opened = await this.openOrderConfirmationByNumber(
        ctx,
        resolved.customer.id,
        action.directOrderCatalogNumber,
        action.directOrderQuantity ?? 1,
      );
      if (opened) return;
    }

    let inlineKeyboard: InlineKeyboard | undefined;
    if (
      action.recommendedCatalogNumbers &&
      action.recommendedCatalogNumbers.length > 0
    ) {
      inlineKeyboard = new InlineKeyboard();
      action.recommendedCatalogNumbers.slice(0, 5).forEach((num, idx) => {
        inlineKeyboard!.text(`🛒 Pesan #${num}`, `order:quick:${num}`);
        if (idx % 2 === 1) {
          inlineKeyboard!.row();
        }
      });
    }

    await ctx.reply(action.replyText, {
      reply_markup: inlineKeyboard ?? buildMainReplyKeyboard(),
    });
  }

  private async safeEditMessage(
    ctx: Context,
    text: string,
    replyMarkup?: InlineKeyboard,
  ): Promise<void> {
    try {
      await ctx.editMessageText(text, {
        reply_markup: replyMarkup,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('message is not modified')) {
        return;
      }
      this.logger.warn(`Failed to edit Telegram message: ${message}`);
    }
  }
}
