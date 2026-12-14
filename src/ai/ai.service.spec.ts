import { ConfigService } from '@nestjs/config';
import { BotFlow, OnboardingStep } from '@prisma/client';
import { AiService } from './ai.service';

describe('AiService', () => {
  it('uses local catalog fallback and persists messages when GEMINI_API_KEY is empty', async () => {
    const configService = {
      get: jest.fn().mockReturnValue(''),
    } as unknown as ConfigService;

    const createMessage = jest.fn().mockResolvedValue({});
    const prisma = {
      chatMessage: {
        create: createMessage,
        findMany: jest.fn().mockResolvedValue([]),
      },
    } as any;

    const catalogService = {
      searchItems: jest.fn().mockResolvedValue([
        {
          catalogNumber: 32,
          name: 'HBO GO MAX 1 BULAN PRIVATE ULTIMATE',
          price: 43000,
          stock: 3,
        },
      ]),
    } as any;

    const customerService = {} as any;
    const orderService = {} as any;

    const service = new AiService(
      configService,
      prisma,
      catalogService,
      customerService,
      orderService,
    );

    const action = await service.handleCustomerMessage({
      customer: {
        id: 'cust-1',
        telegramId: BigInt(123),
        username: 'devin',
        firstName: 'Devin',
        lastName: null,
        phone: '628123456789',
        email: 'devin@example.com',
        isRegistered: true,
        onboardingStep: OnboardingStep.COMPLETED,
        depositBalance: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      session: {
        id: 'sess-1',
        customerId: 'cust-1',
        currentFlow: BotFlow.IDLE,
        catalogPage: 1,
        draftItemId: null,
        draftQuantity: 1,
        activeOrderId: null,
        activeDepositId: null,
        lastInteractionId: null,
        updatedAt: new Date(),
      },
      messageText: 'hbo',
    });

    expect(action.recommendedCatalogNumbers).toEqual([32]);
    expect(action.replyText).toContain('HBO GO MAX');
    expect(createMessage).toHaveBeenCalledTimes(2);
  });
});
