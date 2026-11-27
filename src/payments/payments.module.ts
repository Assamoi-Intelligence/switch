import { Module } from '@nestjs/common';
import { CYCLE_PAYMENTS } from '../cycles/application/ports';
import { CreatePayment } from './application/create-payment.usecase';
import {
  EXPOSURE_LIMITS,
  ExposureLimitPort,
  LEDGER,
  LedgerPort,
  PAYMENT_REPOSITORY,
  PaymentRepository,
} from './application/ports';
import { BlnkExposureLimits } from './infrastructure/blnk-exposure-limits';
import { BlnkLedgerAdapter } from './infrastructure/blnk-ledger.adapter';
import { PgCyclePaymentsAdapter } from './infrastructure/pg-cycle-payments.adapter';
import { PaymentsController } from './interface/payments.controller';
import { ReconcilePendingScheduler } from './interface/reconcile-pending.scheduler';
import { ReconcilePendingPayments } from './application/reconcile-pending-payments';
import { PgPaymentRepository } from './infrastructure/pg-paymentrepository';
import { AuthModule } from '../shared/auth/auth.module';
import { GetPayment } from './application/get-payment.query';
import { CancelPayment } from './application/cancel-payment.usecase';

@Module({
    imports: [AuthModule],
    controllers: [PaymentsController],
    providers: [
        { provide: PAYMENT_REPOSITORY, useClass: PgPaymentRepository },
        { provide: LEDGER, useClass: BlnkLedgerAdapter },
        { provide: EXPOSURE_LIMITS, useClass: BlnkExposureLimits },
        { provide: CYCLE_PAYMENTS, useClass: PgCyclePaymentsAdapter },
        {
            provide: CreatePayment,
            inject: [PAYMENT_REPOSITORY, LEDGER, EXPOSURE_LIMITS],
            useFactory: (payments: PaymentRepository, ledger: LedgerPort, limits: ExposureLimitPort) =>
                new CreatePayment(payments, ledger, limits),
            },
        {
        provide: ReconcilePendingPayments,
        inject: [PAYMENT_REPOSITORY, LEDGER],
        useFactory: (payments: PaymentRepository, ledger: LedgerPort) =>
            new ReconcilePendingPayments(payments, ledger),
        },
        {
            provide: GetPayment,
            inject: [PAYMENT_REPOSITORY],
            useFactory: (payments: PaymentRepository) => new GetPayment(payments),
        },
        {
            provide: CancelPayment,
            inject: [PAYMENT_REPOSITORY, LEDGER, EXPOSURE_LIMITS],
            useFactory: (payments: PaymentRepository, ledger: LedgerPort, limits: ExposureLimitPort) =>
                new CancelPayment(payments, ledger, limits),
        },
        ReconcilePendingScheduler,
    ],
    exports: [CYCLE_PAYMENTS],
})
export class PaymentsModule {}