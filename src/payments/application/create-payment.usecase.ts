import { createHash, randomUUID } from "node:crypto";
import { assertValidPaymentRequest, Payment } from "../domain/payment";
import {
  ExposureLimitPort,
  LedgerPort,
  LedgerUnavailableError,
  PaymentRepository,
  TransferResult,
} from './ports';

export interface CreatePaymentCommand {
  senderId: string;
  receiverId: string;
  amount: number;
  currency: string;
  idempotencyKey: string;
}

export interface CreatePaymentResult {
  payment: Payment;
  replayed: boolean;
}

export class IdempotencyConflictError extends Error {
  readonly name = 'IdempotencyConflictError';
}

export class UnknownReceiverError extends Error {
  readonly name = 'UnknownReceiverError';
}

export class NoOpenCycleError extends Error {
  readonly name = 'NoOpenCycleError';
}

export class CreatePayment {
    constructor(
        private readonly payments: PaymentRepository,
        private readonly ledger: LedgerPort,
        private limits: ExposureLimitPort
    ) {}

    async execute(command: CreatePaymentCommand): Promise<CreatePaymentResult> {
        assertValidPaymentRequest(command);
        const requestHash = fingerprint(command);
        const id = randomUUID();
        const inserted = await this.payments.insertPending({
            id, 
            reference: `PAY-${id}`,
            senderId: command.senderId,
            receiverId: command.receiverId,
            amount: command.amount,
            currency: command.currency,
            idempotencyKey: command.idempotencyKey,
            requestHash
        });

        if(inserted.kind === 'duplicate') {
            if (inserted.existing.requestHash !== requestHash) {
                throw new IdempotencyConflictError('Idempotency key already used with a different request');
            }
            return {payment: inserted.existing, replayed: true};
        }

        if (inserted.kind === 'unknown_receiver') {
            throw new UnknownReceiverError(`Unknown receiver : ${command.receiverId}`);
        }

        if (inserted.kind === 'no_open_cycle') {
            throw new NoOpenCycleError('No open cycle');
        }

        const payment = inserted.payment;
        let result: TransferResult;
        try {
            const exposureLimit = await this.limits.getLimit(payment.senderId);
            result = await this.ledger.transfer({
                reference: payment.reference,
                senderId: payment.senderId,
                receiverId: payment.receiverId,
                cycleId: payment.cycleId,
                amount: payment.amount,
                currency: payment.currency,
                exposureLimit,
            });
        } catch (error) {
            if (error instanceof LedgerUnavailableError) return { payment, replayed: false };
            throw error;
        }

        if (result.outcome === 'APPLIED') return { payment: await this.payments.markAccepted(payment.id, result.transactionId), replayed: false};
        const reason = result.outcome === 'LIMIT_EXCEEDED' ? 'EXPOSURE_LIMIT_EXCEEDED' : 'LEDGER_BUSY';
        return {payment: await this.payments.markRejected(payment.id, reason), replayed: false};
    }
}


function fingerprint(command: CreatePaymentCommand): string {
    return createHash('sha256').update(JSON.stringify([command.receiverId, command.amount, command.currency])).digest('hex');
}
