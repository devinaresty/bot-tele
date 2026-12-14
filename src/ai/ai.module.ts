import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { CustomerModule } from '../customer/customer.module';
import { OrderModule } from '../order/order.module';
import { AI_BRIDGE_PORT } from '../telegram/ai-bridge.interface';
import { AiService } from './ai.service';

@Module({
  imports: [CatalogModule, CustomerModule, OrderModule],
  providers: [
    AiService,
    {
      provide: AI_BRIDGE_PORT,
      useExisting: AiService,
    },
  ],
  exports: [AiService, AI_BRIDGE_PORT],
})
export class AiModule {}
