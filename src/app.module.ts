import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { HealthController } from './shared/health.controller';
import { DatabaseModule } from './shared/database/database.module';
import { AuthModule } from './shared/auth/auth.module';
import { LedgerModule } from './shared/ledger/ledger.module';
import { ScheduleModule } from '@nestjs/schedule';
import { PaymentsModule } from './payments/payments.module';
import { CyclesModule } from './cycles/cycles.module';

@Module({
  imports: [ScheduleModule.forRoot(), DatabaseModule, AuthModule, LedgerModule, PaymentsModule, CyclesModule],
  controllers: [AppController, HealthController],
  providers: [AppService],
})
export class AppModule {}
