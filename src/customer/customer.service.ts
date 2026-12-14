import { Injectable } from '@nestjs/common';
import {
  BotFlow,
  BotSession,
  Customer,
  OnboardingStep,
  OrderStatus,
} from '@prisma/client';
import { isValidEmail, parseIndonesianPhone } from '../common/formatters';
import { PrismaService } from '../prisma/prisma.service';

export interface TelegramProfileInput {
  telegramId: bigint;
  username?: string;
  firstName?: string;
  lastName?: string;
}

export interface CustomerWithSession {
  customer: Customer;
  session: BotSession;
}

/**
 * Manages Telegram customer profiles, onboarding validation, sessions, and stats.
 */
@Injectable()
export class CustomerService {
  constructor(private readonly prisma: PrismaService) {}

  async findOrCreateByTelegram(
    profile: TelegramProfileInput,
  ): Promise<CustomerWithSession> {
    const customer = await this.prisma.customer.upsert({
      where: { telegramId: profile.telegramId },
      update: {
        username: profile.username ?? undefined,
        firstName: profile.firstName ?? undefined,
        lastName: profile.lastName ?? undefined,
      },
      create: {
        telegramId: profile.telegramId,
        username: profile.username,
        firstName: profile.firstName,
        lastName: profile.lastName,
        onboardingStep: OnboardingStep.AWAITING_PHONE,
        isRegistered: false,
      },
    });

    const initialFlow = customer.isRegistered
      ? BotFlow.IDLE
      : customer.onboardingStep === OnboardingStep.AWAITING_EMAIL
        ? BotFlow.AWAITING_EMAIL
        : BotFlow.AWAITING_PHONE;

    const session = await this.prisma.botSession.upsert({
      where: { customerId: customer.id },
      update: {},
      create: {
        customerId: customer.id,
        currentFlow: initialFlow,
      },
    });

    return { customer, session };
  }

  async submitPhone(
    customerId: string,
    rawPhone: string,
  ): Promise<{ ok: true; normalizedPhone: string } | { ok: false }> {
    const normalizedPhone = parseIndonesianPhone(rawPhone);
    if (!normalizedPhone) {
      return { ok: false };
    }

    await this.prisma.$transaction([
      this.prisma.customer.update({
        where: { id: customerId },
        data: {
          phone: normalizedPhone,
          onboardingStep: OnboardingStep.AWAITING_EMAIL,
        },
      }),
      this.prisma.botSession.update({
        where: { customerId },
        data: { currentFlow: BotFlow.AWAITING_EMAIL },
      }),
    ]);

    return { ok: true, normalizedPhone };
  }

  async submitEmail(
    customerId: string,
    rawEmail: string,
  ): Promise<{ ok: true; email: string } | { ok: false }> {
    const email = rawEmail.trim().toLowerCase();
    if (!isValidEmail(email)) {
      return { ok: false };
    }

    await this.prisma.$transaction([
      this.prisma.customer.update({
        where: { id: customerId },
        data: {
          email,
          isRegistered: true,
          onboardingStep: OnboardingStep.COMPLETED,
        },
      }),
      this.prisma.botSession.update({
        where: { customerId },
        data: { currentFlow: BotFlow.IDLE },
      }),
    ]);

    return { ok: true, email };
  }

  async updateSession(
    customerId: string,
    data: Partial<
      Pick<
        BotSession,
        | 'currentFlow'
        | 'catalogPage'
        | 'draftItemId'
        | 'draftQuantity'
        | 'activeOrderId'
        | 'activeDepositId'
        | 'lastInteractionId'
      >
    >,
  ): Promise<BotSession> {
    return this.prisma.botSession.update({
      where: { customerId },
      data,
    });
  }

  async getBotStats(): Promise<{
    totalUsers: number;
    totalCompletedTransactions: number;
  }> {
    const [totalUsers, totalCompletedTransactions] = await Promise.all([
      this.prisma.customer.count(),
      this.prisma.order.count({
        where: { status: OrderStatus.COMPLETED },
      }),
    ]);

    return { totalUsers, totalCompletedTransactions };
  }

  async getAccountSummary(customerId: string) {
    const [customer, completedOrdersCount, recentOrders] = await Promise.all([
      this.prisma.customer.findUniqueOrThrow({ where: { id: customerId } }),
      this.prisma.order.count({
        where: { customerId, status: OrderStatus.COMPLETED },
      }),
      this.prisma.order.findMany({
        where: { customerId },
        include: { items: true },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
    ]);

    return { customer, completedOrdersCount, recentOrders };
  }

  async getTopBuyers(limit = 5): Promise<
    Array<{
      displayName: string;
      totalSpent: number;
      orderCount: number;
    }>
  > {
    const grouped = await this.prisma.order.groupBy({
      by: ['customerId'],
      where: { status: OrderStatus.COMPLETED },
      _sum: { totalAmount: true },
      _count: { id: true },
      orderBy: { _sum: { totalAmount: 'desc' } },
      take: limit,
    });

    if (grouped.length === 0) {
      return [];
    }

    const customers = await this.prisma.customer.findMany({
      where: { id: { in: grouped.map((g) => g.customerId) } },
    });
    const customerMap = new Map(customers.map((c) => [c.id, c]));

    return grouped.map((row) => {
      const cust = customerMap.get(row.customerId);
      const displayName = cust?.username
        ? `@${cust.username}`
        : cust?.firstName || `User-${row.customerId.slice(-4)}`;
      return {
        displayName,
        totalSpent: row._sum.totalAmount ?? 0,
        orderCount: row._count.id,
      };
    });
  }
}
