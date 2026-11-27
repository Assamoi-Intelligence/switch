import { LedgerLookup, LedgerPort, LedgerUnavailableError, PaymentRepository } from "./ports";

export const STALE_PENDING_AFTER_MS = 60_000;
const BATCH_SIZE = 100;

export class ReconcilePendingPayments {
    constructor(private readonly payments: PaymentRepository, private readonly ledger: LedgerPort) {}

    async execute(olderThanMs = STALE_PENDING_AFTER_MS): Promise<number> {
        const stale = await this.payments.findStalePending(olderThanMs, BATCH_SIZE);
        let resolved = 0;
        for (const payment of stale) {
            let lookup: LedgerLookup;
            try {
                lookup = await this.ledger.findByReference(payment.reference);
            } catch (error) {
                if (error instanceof LedgerUnavailableError) return resolved;
                throw error;
            }
            if (lookup.status === "APPLIED") {
                await this.payments.markAccepted(payment.id, lookup.transactionId);
                resolved++;
            } else if (lookup.status === "NOT_FOUND") {
                await this.payments.markRejected(payment.id, 'LEDGER_UNAVAILABLE');
                resolved++;
            }
        }
        return resolved;
    }
}