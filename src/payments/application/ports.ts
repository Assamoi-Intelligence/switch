import { Currency, Payment, RejectionReason } from "../domain/payment";

export const PAYMENT_REPOSITORY = Symbol('PAYMENT_REPOSITORY');
export const LEDGER = Symbol("LEDGER");
export const EXPOSURE_LIMIT = Symbol("EXPOSURE_LIMITS");

export interface NewPayment {
  id: string;
  reference: string;
  senderId: string;
  receiverId: string;
  amount: number;
  currency: Currency;
  idempotencyKey: string;
  requestHash: string;
}

export type InsertPendingResult =
  | { kind: 'created'; payment: Payment }
  | { kind: 'duplicate'; existing: Payment }
  | { kind: 'unknown_receiver' }
  | { kind: 'no_open_cycle' };

export interface PaymentRepository {
    insertPending(payment: NewPayment): Promise<InsertPendingResult>;
    markAccepted(id: string, ledgerTransactionId: string): Promise<Payment>;
    markRejected(id: string, reason: RejectionReason): Promise<Payment>;
}

export interface TransferCommand {
    reference: string, 
    senderId: string,
    receiverId: string,
    cycleId: number,
    amount: number,
    currency: Currency,
    exposureLimit: number
}

export type TransferResult =
  | { outcome: 'APPLIED'; transactionId: string }
  | { outcome: 'LIMIT_EXCEEDED' }
  | { outcome: 'BUSY' };

export interface LedgerPort {
  transfer(command: TransferCommand): Promise<TransferResult>;
}

export interface ExposureLimitPort {
    getLimit(participantId: string): Promise<number>;
}

export class LedgerUnavailableError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'LedgerUnavailableError';
    }
}
