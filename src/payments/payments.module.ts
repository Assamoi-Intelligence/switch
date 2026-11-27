import { Module } from "@nestjs/common";
import { PaymentsController } from "./interface/payments.controller";
import { EXPOSURE_LIMIT, ExposureLimitPort, LEDGER, LedgerPort, PAYMENT_REPOSITORY, PaymentRepository } from "./application/ports";
import { PgPaymentRepository } from "./infrastructure/pg-paymentrepository";
import { BlnkLedgerAdapter } from "./infrastructure/blnk-ledger.adapter";
import { BlnkExposureLimits } from "./infrastructure/blnk-exposure-limits";
import { CreatePayment } from "./application/create-payment.usecase";

@Module({
    controllers: [PaymentsController],
    providers: [
        { provide: PAYMENT_REPOSITORY, useClass: PgPaymentRepository },
        { provide: LEDGER, useClass: BlnkLedgerAdapter },
        { provide: EXPOSURE_LIMIT, useClass: BlnkExposureLimits },
        { 
            provide: CreatePayment, 
            inject: [PAYMENT_REPOSITORY, LEDGER, EXPOSURE_LIMIT], 
            useFactory: (payments: PaymentRepository, ledger: LedgerPort, limits: ExposureLimitPort) =>
                new CreatePayment(payments, ledger, limits),
        }
    ]
})
export class PaymentsModule  {}