export const SUPPORTED_CURRENCIES = ['XOF'] as const;
export type Currency = (typeof SUPPORTED_CURRENCIES)[number];

export type PaymentStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'CANCELLING' | 'CANCELLED' | 'SETTLED';
export type RejectionReason = 'EXPOSURE_LIMIT_EXCEEDED' | 'LEDGER_BUSY' | 'LEDGER_UNAVAILABLE';

export interface Payment {
    id: string,
    reference: string,
    senderId: string,
    receiverId: string,
    amount: number,
    currency: Currency,
    cycleId: number,
    status: PaymentStatus,
    rejectionReason: RejectionReason | null,
    idempotencyKey: string,
    requestHash: string,
    ledgerTransactionId: string | null,
    reversalTransactionId: string | null,
    createdAt: Date
}

export type PaymentRuleCode = 'SAME_PARTICIPANT' | 'INVALID_AMOUNT' | 'UNSUPPORTED_CURRENCY';

export class PaymentRuleViolation extends Error {
    constructor(readonly code: PaymentRuleCode, message: string) {
        super(message);
        this.name = 'PaymentRuleViolation';
    }
}

export interface PaymentRequest {
    senderId: string,
    receiverId: string,
    amount: number,
    currency: string
}

export function assertValidPaymentRequest(request: PaymentRequest): asserts request is PaymentRequest & {currency: Currency} {
    if (request.senderId === request.receiverId) throw new PaymentRuleViolation("SAME_PARTICIPANT", 'Sender and receiver must be different participants');
    if (!Number.isSafeInteger(request.amount) || request.amount <= 0) throw new PaymentRuleViolation("INVALID_AMOUNT", 'Amount must be a positive integer in minor units');
    if (!(SUPPORTED_CURRENCIES as readonly string[]).includes(request.currency)) throw new PaymentRuleViolation('UNSUPPORTED_CURRENCY', `Unsupported currency: ${request.currency}`)
}

export class PaymentAccessDenied extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'PaymentAccessDenied';
    }
}

export class PaymentNotCancellable extends Error {
    constructor(readonly status: PaymentStatus) {
        super(`A payment in status ${status} cannot be cancelled`);
        this.name = 'PaymentNotCancellable';
    }
}

export function assertCanView(payment: Payment, participantId: string): void {
    if (payment.senderId !== participantId && payment.receiverId !== participantId) throw new PaymentAccessDenied(`Participant ${participantId} is not a party to ${payment.reference}`);
}

export function assertIsSender(payment: Payment, participantId: string): void {
    if (payment.senderId !== participantId) throw new PaymentAccessDenied(`Participant ${participantId} is not the sender of ${payment.reference}`);
}

export function assertCancellable(payment: Payment): void {
    if (payment.status !== 'ACCEPTED') throw new PaymentNotCancellable(payment.status);
}