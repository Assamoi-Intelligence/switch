import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module';
import { CloseCycle } from './application/close-cycle.usecase';
import { GetSettlementFile } from './application/get-settlement-file.query';
import {
  CLOSING_LOCK,
  ClosingLock,
  CYCLE_PAYMENTS,
  CYCLE_REPOSITORY,
  CyclePayments,
  CycleRepository,
  POSITION_READER,
  PositionReader,
} from './application/ports';
import { BlnkPositionReader } from './infrastructure/blnk-position.reader';
import { PgClosingLock } from './infrastructure/pg-closing.lock';
import { PgCycleRepository } from './infrastructure/pg-cycle.repository';
import { CycleCloseScheduler } from './interface/cycle-close.scheduler';
import { CyclesController } from './interface/cycles.controller';

@Module({
  imports: [PaymentsModule],
  controllers: [CyclesController],
  providers: [
    { provide: CYCLE_REPOSITORY, useClass: PgCycleRepository },
    { provide: POSITION_READER, useClass: BlnkPositionReader },
    { provide: CLOSING_LOCK, useClass: PgClosingLock },
    {
      provide: CloseCycle,
      inject: [CYCLE_REPOSITORY, CYCLE_PAYMENTS, POSITION_READER, CLOSING_LOCK],
      useFactory: (cycles: CycleRepository, payments: CyclePayments, positions: PositionReader, lock: ClosingLock) =>
        new CloseCycle(cycles, payments, positions, lock),
    },
    {
      provide: GetSettlementFile,
      inject: [CYCLE_REPOSITORY],
      useFactory: (cycles: CycleRepository) => new GetSettlementFile(cycles),
    },
    CycleCloseScheduler,
  ],
})
export class CyclesModule {}
