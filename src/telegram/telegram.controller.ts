import {
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { webhookCallback } from 'grammy';
import { TelegramService } from './telegram.service';

/**
 * Exposes the Telegram Bot API Webhook endpoint when TELEGRAM_MODE=webhook.
 */
@Controller('telegram')
export class TelegramController {
  constructor(
    private readonly telegramService: TelegramService,
    private readonly configService: ConfigService,
  ) {}

  @Post('webhook')
  @HttpCode(HttpStatus.OK)
  async handleWebhook(
    @Req() req: Request,
    @Res() res: Response,
    @Headers('x-telegram-bot-api-secret-token') secretHeader?: string,
  ): Promise<void> {
    const expectedSecret = this.configService
      .get<string>('TELEGRAM_WEBHOOK_SECRET')
      ?.trim();

    if (expectedSecret && secretHeader !== expectedSecret) {
      throw new UnauthorizedException('Invalid Telegram webhook secret');
    }

    const bot = this.telegramService.getBotInstance();
    if (!bot) {
      res.status(HttpStatus.SERVICE_UNAVAILABLE).json({ ok: false });
      return;
    }

    const handler = webhookCallback(bot, 'express', {
      secretToken: expectedSecret || undefined,
    });
    await handler(req, res);
  }
}
