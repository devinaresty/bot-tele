import { GoogleGenAI } from '@google/genai';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BotSession, Customer } from '@prisma/client';
import { CatalogService } from '../catalog/catalog.service';
import { formatRupiah } from '../common/formatters';
import { CustomerService } from '../customer/customer.service';
import { OrderService } from '../order/order.service';
import { PrismaService } from '../prisma/prisma.service';
import { AiBridgePort, AiReplyAction } from '../telegram/ai-bridge.interface';

interface FunctionCallStepLike {
  type: 'function_call';
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

const SYSTEM_INSTRUCTION = [
  'Kamu adalah asisten Customer Service & Katalog AI untuk toko produk digital di Telegram.',
  'Gunakan bahasa Indonesia yang ramah, jelas, ringkas, dan tidak kaku.',
  'Aturan ketat:',
  '1. Selalu cek katalog atau akun menggunakan tools sebelum menyebutkan nama produk, harga, stok, atau status order. Jangan mengarang harga atau stok.',
  '2. Jika customer bertanya rekomendasi atau mencari produk, panggil tool search_catalog lalu jelaskan pilihan terbaik beserta Nomor Produknya.',
  '3. Jika customer menyatakan ingin membeli produk tertentu (misal "mau beli nomor 32 sebanyak 2" atau "pesan netflix 1"), panggil tool prepare_order_confirmation agar sistem memunculkan kartu Konfirmasi Pesanan & tombol pembayarannya.',
  '4. Jangan pernah menyatakan pesanan sudah lunas atau selesai dari teks saja—pembayaran selalu diselesaikan lewat kartu Konfirmasi Pesanan & tombol metode pembayaran.',
].join('\n');

/**
 * Gemini API assistant using @google/genai Interactions API and Function Calling
 * with PostgreSQL-persisted chat history and previous_interaction_id continuity.
 */
@Injectable()
export class AiService implements AiBridgePort {
  private readonly logger = new Logger(AiService.name);
  private readonly client: GoogleGenAI | null;
  private readonly model: string;

  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly catalogService: CatalogService,
    private readonly customerService: CustomerService,
    private readonly orderService: OrderService,
  ) {
    const apiKey = this.configService.get<string>('GEMINI_API_KEY')?.trim();
    this.model =
      this.configService.get<string>('GEMINI_MODEL')?.trim() ||
      'gemini-3.8-flash';

    this.client = apiKey ? new GoogleGenAI({ apiKey }) : null;
    if (!this.client) {
      this.logger.warn(
        'GEMINI_API_KEY is empty; AI responses will use local catalog search fallback.',
      );
    }
  }

  private getToolDeclarations() {
    return [
      {
        type: 'function' as const,
        name: 'search_catalog',
        description:
          'Mencari produk di katalog toko berdasarkan kata kunci, kategori, harga maksimal, atau ketersediaan stok.',
        parameters: {
          type: 'object',
          properties: {
            keyword: {
              type: 'string',
              description:
                'Kata kunci pencarian (misal: netflix, iqiyi, musik, desain, private).',
            },
            category: {
              type: 'string',
              description:
                'Kategori produk (Streaming, Music, Design & Productivity, AI & Tools).',
            },
            maxPrice: {
              type: 'number',
              description: 'Batas harga maksimal dalam Rupiah.',
            },
            inStockOnly: {
              type: 'boolean',
              description: 'Jika true, hanya tampilkan yang stoknya > 0.',
            },
          },
        },
      },
      {
        type: 'function' as const,
        name: 'get_catalog_item',
        description:
          'Mengambil detail lengkap satu produk berdasarkan nomor katalognya.',
        parameters: {
          type: 'object',
          properties: {
            catalogNumber: {
              type: 'number',
              description: 'Nomor katalog produk (contoh: 12, 32).',
            },
          },
          required: ['catalogNumber'],
        },
      },
      {
        type: 'function' as const,
        name: 'prepare_order_confirmation',
        description:
          'Menyiapkan kartu Konfirmasi Pesanan interaktif untuk customer ketika customer ingin memesan produk tertentu.',
        parameters: {
          type: 'object',
          properties: {
            catalogNumber: {
              type: 'number',
              description: 'Nomor katalog produk yang ingin dibeli.',
            },
            quantity: {
              type: 'number',
              description: 'Jumlah unit yang ingin dibeli (minimal 1).',
            },
          },
          required: ['catalogNumber'],
        },
      },
      {
        type: 'function' as const,
        name: 'get_customer_account_and_orders',
        description:
          'Mengecek saldo deposit dan 5 riwayat pesanan terakhir milik customer yang sedang chat.',
        parameters: {
          type: 'object',
          properties: {},
        },
      },
    ];
  }

  async handleCustomerMessage(params: {
    customer: Customer;
    session: BotSession;
    messageText: string;
  }): Promise<AiReplyAction> {
    const { customer, session, messageText } = params;

    await this.prisma.chatMessage.create({
      data: {
        sessionId: session.id,
        role: 'user',
        content: messageText,
      },
    });

    const action = this.client
      ? await this.runGeminiConversation(customer, session, messageText)
      : await this.runFallbackResponse(messageText);

    await this.prisma.chatMessage.create({
      data: {
        sessionId: session.id,
        role: 'assistant',
        content: action.replyText,
      },
    });

    return action;
  }

  private async runGeminiConversation(
    customer: Customer,
    session: BotSession,
    messageText: string,
  ): Promise<AiReplyAction> {
    const recommendedSet = new Set<number>();
    let directOrderCatalogNumber: number | undefined;
    let directOrderQuantity: number | undefined;

    const tools = this.getToolDeclarations();

    const executeLoop = async (
      initialInput: string,
      previousInteractionId?: string,
    ) => {
      let interaction = await this.client!.interactions.create({
        model: this.model,
        system_instruction: SYSTEM_INSTRUCTION,
        tools,
        input: initialInput,
        ...(previousInteractionId
          ? { previous_interaction_id: previousInteractionId }
          : {}),
      });

      for (let round = 0; round < 5; round++) {
        const functionCalls = (interaction.steps ?? []).filter(
          (step): step is FunctionCallStepLike => step.type === 'function_call',
        );
        if (functionCalls.length === 0) {
          break;
        }

        const results = await Promise.all(
          functionCalls.map(async (call) => {
            const output = await this.executeTool(
              call.name,
              call.arguments ?? {},
              customer,
              recommendedSet,
              (num, qty) => {
                directOrderCatalogNumber = num;
                directOrderQuantity = qty;
              },
            );
            return {
              type: 'function_result' as const,
              call_id: call.id,
              name: call.name,
              result: [
                {
                  type: 'text' as const,
                  text: JSON.stringify(output),
                },
              ],
            };
          }),
        );

        interaction = await this.client!.interactions.create({
          model: this.model,
          system_instruction: SYSTEM_INSTRUCTION,
          tools,
          previous_interaction_id: interaction.id,
          input: results,
        });
      }

      return interaction;
    };

    try {
      let interaction;
      try {
        interaction = await executeLoop(
          messageText,
          session.lastInteractionId ?? undefined,
        );
      } catch (err) {
        // Retry once without stale previous_interaction_id using local DB history.
        if (!session.lastInteractionId) {
          throw err;
        }
        const recentHistory = await this.buildFallbackHistoryContext(
          session.id,
        );
        const promptWithHistory = recentHistory
          ? `Konteks percakapan sebelumnya:\n${recentHistory}\n\nPesan terbaru customer: ${messageText}`
          : messageText;
        interaction = await executeLoop(promptWithHistory, undefined);
      }

      if (interaction.id) {
        await this.customerService.updateSession(customer.id, {
          lastInteractionId: interaction.id,
        });
      }

      const replyText =
        interaction.output_text?.trim() ||
        'Maaf, saya belum bisa memproses pesan itu. Silakan pilih menu `KATALOG` atau ketik pertanyaan lain.';

      return {
        replyText,
        recommendedCatalogNumbers: Array.from(recommendedSet),
        directOrderCatalogNumber,
        directOrderQuantity,
      };
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.error(`Gemini API call failed: ${msg}`);
      return this.runFallbackResponse(messageText);
    }
  }

  private async executeTool(
    name: string,
    args: Record<string, unknown>,
    customer: Customer,
    recommendedSet: Set<number>,
    onPrepareOrder: (catalogNumber: number, quantity: number) => void,
  ): Promise<unknown> {
    switch (name) {
      case 'search_catalog': {
        const items = await this.catalogService.searchItems({
          keyword: typeof args.keyword === 'string' ? args.keyword : undefined,
          category:
            typeof args.category === 'string' ? args.category : undefined,
          maxPrice:
            typeof args.maxPrice === 'number' ? args.maxPrice : undefined,
          inStockOnly:
            typeof args.inStockOnly === 'boolean' ? args.inStockOnly : true,
        });

        items
          .filter((item) => item.stock > 0)
          .slice(0, 5)
          .forEach((item) => recommendedSet.add(item.catalogNumber));

        return items.map((item) => ({
          catalogNumber: item.catalogNumber,
          name: item.name,
          category: item.category,
          price: item.price,
          priceFormatted: formatRupiah(item.price),
          stock: item.stock,
          description: item.description,
        }));
      }

      case 'get_catalog_item': {
        const num = Number(args.catalogNumber);
        if (Number.isNaN(num)) {
          return { found: false, error: 'catalogNumber must be a number' };
        }
        const item = await this.catalogService.findByCatalogNumber(num);
        if (!item) {
          return { found: false };
        }
        if (item.stock > 0) {
          recommendedSet.add(item.catalogNumber);
        }
        return {
          found: true,
          catalogNumber: item.catalogNumber,
          name: item.name,
          category: item.category,
          price: item.price,
          priceFormatted: formatRupiah(item.price),
          stock: item.stock,
          description: item.description,
        };
      }

      case 'prepare_order_confirmation': {
        const num = Number(args.catalogNumber);
        const requestedQty = Math.max(1, Number(args.quantity) || 1);
        const item = await this.catalogService.findByCatalogNumber(num);

        if (!item) {
          return {
            ok: false,
            reason: `Produk nomor ${num} tidak ditemukan di katalog.`,
          };
        }
        if (item.stock <= 0) {
          return {
            ok: false,
            reason: `Stok produk ${item.name} (nomor ${num}) sedang habis.`,
          };
        }

        const safeQty = Math.min(requestedQty, item.stock);
        onPrepareOrder(item.catalogNumber, safeQty);
        return {
          ok: true,
          catalogNumber: item.catalogNumber,
          name: item.name,
          quantity: safeQty,
          unitPrice: formatRupiah(item.price),
          totalPrice: formatRupiah(item.price * safeQty),
          note: 'Kartu konfirmasi pesanan interaktif akan dikirim otomatis setelah balasan ini.',
        };
      }

      case 'get_customer_account_and_orders': {
        const [summary, orders] = await Promise.all([
          this.customerService.getAccountSummary(customer.id),
          this.orderService.getCustomerOrders(customer.id, 5),
        ]);

        return {
          phone: summary.customer.phone,
          email: summary.customer.email,
          depositBalance: formatRupiah(summary.customer.depositBalance),
          completedOrdersCount: summary.completedOrdersCount,
          recentOrders: orders.map((order) => ({
            orderCode: order.orderCode,
            status: order.status,
            paymentMethod: order.paymentMethod,
            totalAmount: formatRupiah(order.totalAmount),
            items: order.items.map((i) => `${i.productName} (${i.quantity}x)`),
          })),
        };
      }

      default:
        return { error: `Unknown tool: ${name}` };
    }
  }

  private async buildFallbackHistoryContext(sessionId: string): Promise<string> {
    const messages = await this.prisma.chatMessage.findMany({
      where: { sessionId },
      orderBy: { createdAt: 'desc' },
      take: 8,
    });
    return messages
      .reverse()
      .slice(0, -1)
      .map((m) => `${m.role === 'user' ? 'Customer' : 'Bot'}: ${m.content}`)
      .join('\n');
  }

  private async runFallbackResponse(
    messageText: string,
  ): Promise<AiReplyAction> {
    const matches = await this.catalogService.searchItems({
      keyword: messageText,
      inStockOnly: true,
    });

    if (matches.length > 0) {
      const top = matches.slice(0, 3);
      return {
        replyText: [
          '🔍 Berikut produk yang cocok dengan pencarian Anda:',
          '',
          ...top.map(
            (item) =>
              `• [${item.catalogNumber}] ${item.name} — ${formatRupiah(item.price)} (Stok: ${item.stock})`,
          ),
          '',
          'Klik tombol di bawah atau buka menu `KATALOG` untuk memesan.',
        ].join('\n'),
        recommendedCatalogNumbers: top.map((i) => i.catalogNumber),
      };
    }

    return {
      replyText:
        '🤖 Asisten AI belum aktif (pastikan `GEMINI_API_KEY` sudah diisi di `.env`). Sementara ini Anda dapat langsung menggunakan menu `KATALOG`, `STOK`, `AKUN`, atau `DEPOSIT`.',
    };
  }
}
