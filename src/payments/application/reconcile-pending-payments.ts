import { LedgerPort, LedgerUnavailableError, PaymentRepository, reversalReference } from "./ports";

export const STALE_PENDING_AFTER_MS = 60_000;
const BATCH_SIZE = 100;

export class ReconcilePendingPayments {
    constructor(private readonly payments: PaymentRepository, private readonly ledger: LedgerPort) {}

    async execute(olderThanMs = STALE_PENDING_AFTER_MS): Promise<number> {
        let resolved = 0;
        try {
            resolved += await this.resolvePending(olderThanMs);
            resolved += await this.resolveCancelling(olderThanMs);
        } catch (error) {
            if (!(error instanceof LedgerUnavailableError)) throw error;
        }
        return resolved;
    }

    private async resolvePending(olderThanMs: number): Promise<number> {
        let resolved = 0;
        for (const payment of await this.payments.findStalePending(olderThanMs, BATCH_SIZE)) {
            const lookup = await this.ledger.findByReference(payment.reference);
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

    private async resolveCancelling(olderThanMs: number): Promise<number> {
        let resolved = 0;
        for (const payment of await this.payments.findStaleCancelling(olderThanMs, BATCH_SIZE)) {
            const lookup = await this.ledger.findByReference(reversalReference(payment.id));
            if (lookup.status === "APPLIED") {
                await this.payments.completeCancellation(payment.id, lookup.transactionId);
                resolved++;
            } else if (lookup.status === "NOT_FOUND") {
                await this.payments.abortCancellation(payment.id);
                resolved++;
            }
        }
        return resolved;
    }
}
