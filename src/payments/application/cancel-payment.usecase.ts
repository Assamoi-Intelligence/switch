import { assertCancellable, assertIsSender, Payment } from "../domain/payment";
import { PaymentNotFoundError } from "./get-payment.query";
import {
  ExposureLimitPort,
  LedgerPort,
  LedgerUnavailableError,
  PaymentRepository,
  reversalReference,
  TransferResult,
} from './ports';

export interface CancelPaymentResult {
  payment: Payment;
  alreadyCancelled: boolean;
}

export class CycleClosedError extends Error {
  readonly name = 'CycleClosedError';
}

export class CancellationInProgressError extends Error {
  readonly name = 'CancellationInProgressError';
}

export class CancellationExceedsReceiverLimitError extends Error {
  readonly name = 'CancellationExceedsReceiverLimitError';
}

export class LedgerBusyError extends Error {
  readonly name = 'LedgerBusyError';
}

export class CancelPayment {
    constructor(
        private readonly payments: PaymentRepository,
        private readonly ledger: LedgerPort,
        private readonly limits: ExposureLimitPort
    ) {}

    async execute(reference: string, participantId: string): Promise<CancelPaymentResult> {
        const payment = await this.payments.findByReference(reference);
        if (!payment) throw new PaymentNotFoundError(`Payment ${reference} not found`);

        assertIsSender(payment, participantId);
        if (payment.status === 'CANCELLED') return { payment, alreadyCancelled: true };
        if (payment.status === 'CANCELLING') throw new CancellationInProgressError(`Cancellation of ${reference} is in progress`);
        assertCancellable(payment);

        const started = await this.payments.startCancellation(payment);
        if (started.kind === 'cycle_not_open') throw new CycleClosedError(`Cycle ${payment.cycleId} is closing or closed`);
        if (started.kind === 'status_changed') {
            if (started.payment.status === 'CANCELLED') return { payment: started.payment, alreadyCancelled: true };
            if (started.payment.status === 'CANCELLING') throw new CancellationInProgressError(`Cancellation of ${reference} is in progress`);
            assertCancellable(started.payment);
        }

        let result: TransferResult;
        try {
            const exposureLimit = await this.limits.getLimit(payment.receiverId);
            result = await this.ledger.transfer({
                reference: reversalReference(payment.id),
                senderId: payment.receiverId,
                receiverId: payment.senderId,
                cycleId: payment.cycleId,
                amount: payment.amount,
                currency: payment.currency,
                exposureLimit,
            });
        } catch (error) {
            if (error instanceof LedgerUnavailableError) return { payment: { ...payment, status: 'CANCELLING' }, alreadyCancelled: false };
            throw error;
        }

        if (result.outcome === 'APPLIED') return { payment: await this.payments.completeCancellation(payment.id, result.transactionId), alreadyCancelled: false };

        await this.payments.abortCancellation(payment.id);
        if (result.outcome === 'LIMIT_EXCEEDED') throw new CancellationExceedsReceiverLimitError(`Cancelling ${reference} would push ${payment.receiverId} beyond its exposure limit`);
        throw new LedgerBusyError('Ledger is busy, retry later');
    }
}
