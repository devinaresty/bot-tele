import { BotSession, Customer } from '@prisma/client';

export interface AiReplyAction {
  replyText: string;
  recommendedCatalogNumbers?: number[];
  directOrderCatalogNumber?: number;
  directOrderQuantity?: number;
}

export interface AiBridgePort {
  handleCustomerMessage(params: {
    customer: Customer;
    session: BotSession;
    messageText: string;
  }): Promise<AiReplyAction>;
}

export const AI_BRIDGE_PORT = Symbol('AI_BRIDGE_PORT');
