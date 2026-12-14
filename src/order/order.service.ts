import { Injectable } from '@nestjs/common';
import {
  BotFlow,
  Deposit,
  DepositStatus,
  Order,
  OrderItem,
  OrderStatus,
  PaymentMethod,
} from '@prisma/client';
import { generateCode } from '../common/formatters';
import { PrismaService } from '../prisma/prisma.service';

export type OrderWithItems = Order & { items: OrderItem[] };

export type CheckoutResult =
  | { ok: true; order: OrderWithItems }
  | {
      ok: false;
      reason: 'ITEM_NOT_FOUND' | 'INSUFFICIENT_STOCK' | 'INSUFFICIENT_BALANCE';
      availableStock?: number;
      currentBalance?: number;
      totalAmount?: number;
    };

/**
 * Handles transactional order creation, QRIS simulation, cancellation, and deposits.
 */
@Injectable()
export class OrderService {
  constructor(private readonly prisma: PrismaService) {}

  private buildDummyDeliveryNote(
    productName: string,
    quantity: number,
    orderCode: string,
  ): string {
    const lines = Array.from({ length: quantity }, (_, idx) => {
      const suffix = `${orderCode.slice(-4)}${idx + 1}`.toLowerCase();
      return `• Unit #${idx + 1}: user_${suffix}@demo.local | pass: Demo#${suffix}`;
    });
    return `[DUMMY DELIVERY - ${productName}]\n${lines.join('\n')}`;
  }

  async checkoutWithDeposit(
    customerId: string,
    itemId: string,
    quantity: number,
  ): Promise<CheckoutResult> {
    return this.prisma.$transaction(async (tx) => {
      const item = await tx.catalogItem.findFirst({
        where: { id: itemId, isActive: true },
      });
      if (!item) {
        return { ok: false, reason: 'ITEM_NOT_FOUND' };
      }
      if (item.stock < quantity) {
        return {
          ok: false,
          reason: 'INSUFFICIENT_STOCK',
          availableStock: item.stock,
        };
      }

      const totalAmount = item.price * quantity;
      const customer = await tx.customer.findUniqueOrThrow({
        where: { id: customerId },
      });
      if (customer.depositBalance < totalAmount) {
        return {
          ok: false,
          reason: 'INSUFFICIENT_BALANCE',
          currentBalance: customer.depositBalance,
          totalAmount,
        };
      }

      const stockUpdate = await tx.catalogItem.updateMany({
        where: { id: item.id, stock: { gte: quantity } },
        data: { stock: { decrement: quantity } },
      });
      if (stockUpdate.count === 0) {
        return {
          ok: false,
          reason: 'INSUFFICIENT_STOCK',
          availableStock: 0,
        };
      }

      const balanceUpdate = await tx.customer.updateMany({
        where: { id: customerId, depositBalance: { gte: totalAmount } },
        data: { depositBalance: { decrement: totalAmount } },
      });
      if (balanceUpdate.count === 0) {
        throw new Error('Concurrent balance update detected');
      }

      const orderCode = generateCode('ORD');
      const deliveryNote = this.buildDummyDeliveryNote(
        item.name,
        quantity,
        orderCode,
      );

      const order = await tx.order.create({
        data: {
          orderCode,
          customerId,
          status: OrderStatus.COMPLETED,
          paymentMethod: PaymentMethod.DEPOSIT,
          totalAmount,
          deliveryNote,
          paidAt: new Date(),
          items: {
            create: {
              catalogItemId: item.id,
              productName: item.name,
              unitPrice: item.price,
              quantity,
              subtotal: totalAmount,
            },
          },
        },
        include: { items: true },
      });

      await tx.botSession.update({
        where: { customerId },
        data: {
          currentFlow: BotFlow.IDLE,
          draftItemId: null,
          draftQuantity: 1,
          activeOrderId: order.id,
        },
      });

      return { ok: true, order };
    });
  }

  async createQrisOrder(
    customerId: string,
    itemId: string,
    quantity: number,
  ): Promise<CheckoutResult> {
    return this.prisma.$transaction(async (tx) => {
      const item = await tx.catalogItem.findFirst({
        where: { id: itemId, isActive: true },
      });
      if (!item) {
        return { ok: false, reason: 'ITEM_NOT_FOUND' };
      }
      if (item.stock < quantity) {
        return {
          ok: false,
          reason: 'INSUFFICIENT_STOCK',
          availableStock: item.stock,
        };
      }

      // Reserve stock immediately so concurrent QRIS orders cannot oversell.
      const stockUpdate = await tx.catalogItem.updateMany({
        where: { id: item.id, stock: { gte: quantity } },
        data: { stock: { decrement: quantity } },
      });
      if (stockUpdate.count === 0) {
        return {
          ok: false,
          reason: 'INSUFFICIENT_STOCK',
          availableStock: 0,
        };
      }

      const totalAmount = item.price * quantity;
      const orderCode = generateCode('ORD');

      const order = await tx.order.create({
        data: {
          orderCode,
          customerId,
          status: OrderStatus.PENDING_PAYMENT,
          paymentMethod: PaymentMethod.QRIS,
          totalAmount,
          items: {
            create: {
              catalogItemId: item.id,
              productName: item.name,
              unitPrice: item.price,
              quantity,
              subtotal: totalAmount,
            },
          },
        },
        include: { items: true },
      });

      await tx.botSession.update({
        where: { customerId },
        data: {
          currentFlow: BotFlow.AWAITING_QRIS_PAYMENT,
          draftItemId: null,
          draftQuantity: 1,
          activeOrderId: order.id,
        },
      });

      return { ok: true, order };
    });
  }

  async confirmQrisPayment(
    orderId: string,
    customerId: string,
  ): Promise<OrderWithItems | null> {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({
        where: {
          id: orderId,
          customerId,
          status: OrderStatus.PENDING_PAYMENT,
        },
        include: { items: true },
      });
      if (!order) {
        return null;
      }

      const firstItem = order.items[0];
      const deliveryNote = firstItem
        ? this.buildDummyDeliveryNote(
            firstItem.productName,
            firstItem.quantity,
            order.orderCode,
          )
        : `[DUMMY DELIVERY - ${order.orderCode}]`;

      const updated = await tx.order.update({
        where: { id: order.id },
        data: {
          status: OrderStatus.COMPLETED,
          deliveryNote,
          paidAt: new Date(),
        },
        include: { items: true },
      });

      await tx.botSession.update({
        where: { customerId },
        data: {
          currentFlow: BotFlow.IDLE,
          activeOrderId: null,
        },
      });

      return updated;
    });
  }

  async cancelPendingOrder(
    orderId: string,
    customerId: string,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({
        where: {
          id: orderId,
          customerId,
          status: OrderStatus.PENDING_PAYMENT,
        },
        include: { items: true },
      });
      if (!order) {
        return false;
      }

      await tx.order.update({
        where: { id: order.id },
        data: { status: OrderStatus.CANCELLED },
      });

      for (const item of order.items) {
        await tx.catalogItem.update({
          where: { id: item.catalogItemId },
          data: { stock: { increment: item.quantity } },
        });
      }

      await tx.botSession.update({
        where: { customerId },
        data: {
          currentFlow: BotFlow.IDLE,
          activeOrderId: null,
        },
      });

      return true;
    });
  }

  async createDeposit(customerId: string, amount: number): Promise<Deposit> {
    return this.prisma.$transaction(async (tx) => {
      const deposit = await tx.deposit.create({
        data: {
          depositCode: generateCode('DEP'),
          customerId,
          amount,
          method: 'QRIS',
          status: DepositStatus.PENDING,
        },
      });

      await tx.botSession.update({
        where: { customerId },
        data: {
          currentFlow: BotFlow.AWAITING_DEPOSIT_PAYMENT,
          activeDepositId: deposit.id,
        },
      });

      return deposit;
    });
  }

  async confirmDepositPayment(
    depositId: string,
    customerId: string,
  ): Promise<{ deposit: Deposit; newBalance: number } | null> {
    return this.prisma.$transaction(async (tx) => {
      // Conditional updateMany prevents double-credit if callback is clicked twice.
      const updated = await tx.deposit.updateMany({
        where: {
          id: depositId,
          customerId,
          status: DepositStatus.PENDING,
        },
        data: {
          status: DepositStatus.PAID,
          paidAt: new Date(),
        },
      });
      if (updated.count === 0) {
        return null;
      }

      const deposit = await tx.deposit.findUniqueOrThrow({
        where: { id: depositId },
      });

      const customer = await tx.customer.update({
        where: { id: customerId },
        data: { depositBalance: { increment: deposit.amount } },
      });

      await tx.botSession.update({
        where: { customerId },
        data: {
          currentFlow: BotFlow.IDLE,
          activeDepositId: null,
        },
      });

      return { deposit, newBalance: customer.depositBalance };
    });
  }

  async cancelPendingDeposit(
    depositId: string,
    customerId: string,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.deposit.updateMany({
        where: {
          id: depositId,
          customerId,
          status: DepositStatus.PENDING,
        },
        data: { status: DepositStatus.CANCELLED },
      });
      if (updated.count === 0) {
        return false;
      }

      await tx.botSession.update({
        where: { customerId },
        data: {
          currentFlow: BotFlow.IDLE,
          activeDepositId: null,
        },
      });

      return true;
    });
  }

  async getCustomerOrders(
    customerId: string,
    limit = 5,
  ): Promise<OrderWithItems[]> {
    return this.prisma.order.findMany({
      where: { customerId },
      include: { items: true },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }
}
