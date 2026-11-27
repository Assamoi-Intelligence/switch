import { Injectable, Logger } from "@nestjs/common";
import { ReconcilePendingPayments } from "../application/reconcile-pending-payments";
import { Interval } from "@nestjs/schedule";

@Injectable()
export class ReconcilePendingScheduler {
    private logger = new Logger(ReconcilePendingScheduler.name);
    private running = false;

    constructor(private readonly reconcile: ReconcilePendingPayments) {}

    @Interval(10_0000)
    async run(): Promise<void> {
        if (this.running) return;
        this.running = true;
        try {
            const resolved = await this.reconcile.execute();
            if (resolved > 0) this.logger.log(`${resolved} pending payment(s) reconciled`);
        } catch (error) {
            this.logger.error(`Pending payment reconciliation failed: ${(error as Error).message}`);
        } finally {
            this.running = false;
        }
    }
}