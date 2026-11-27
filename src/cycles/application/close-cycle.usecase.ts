import { createHash } from 'node:crypto';
import { buildSettlement } from '../domain/settlement';
import { canonicalJson } from './canonical-json';
import { ClosingLock, CyclePayments, CycleRepository, PositionReader, SettlementFile } from './ports';

export class NoCycleToCloseError extends Error {
    readonly name = 'NoCycleToCloseError';
}
export class PendingPaymentsTimeoutError extends Error {
    readonly name = 'PendingPaymentsTimeoutError';
}

export interface CloseCycleOptions {
    currency: string;
    pendingTimeoutMs: number;
    pollIntervalMs: number;
}

const DEFAULT_OPTIONS: CloseCycleOptions = { currency: 'XOF', pendingTimeoutMs: 120_000, pollIntervalMs: 1_000 };

export class CloseCycle {
    constructor(
        private readonly cycles: CycleRepository,
        private readonly payments: CyclePayments,
        private readonly positions: PositionReader,
        private readonly lock: ClosingLock,
        private readonly options: CloseCycleOptions = DEFAULT_OPTIONS,
    ) {}

    execute(triggeredBy: string): Promise<SettlementFile> {
        return this.lock.runExclusive(async () => {
            const closing = await this.cycles.startClosing();
            if (!closing) throw new NoCycleToCloseError('No cycle to close');
            const { cycleId } = closing;
            await this.waitForPendingPayments(cycleId);
            const participantIds = await this.cycles.listParticipantIds();
            const ledgerPositions = new Map<string, number>();
            for (const participantId of participantIds) {
                ledgerPositions.set(participantId, await this.positions.getPosition(participantId, cycleId, this.options.currency));
            }
            const recordedPositions = await this.payments.netPositions(cycleId);
            const settlement = buildSettlement({
                cycleId,
                currency: this.options.currency,
                participantIds,
                ledgerPositions,
                recordedPositions,
            });
            const content = { ...settlement, triggeredBy };
            const file: SettlementFile = {
                ...content,
                checksum: createHash('sha256').update(canonicalJson(content)).digest('hex'),
            };
            await this.payments.markSettled(cycleId);
            await this.cycles.finalize(file);
            return file;
        });
    }

    private async waitForPendingPayments(cycleId: number): Promise<void> {
        const deadline = Date.now() + this.options.pendingTimeoutMs;
        while ((await this.payments.countPending(cycleId)) > 0) {
            if (Date.now() >= deadline) {
                throw new PendingPaymentsTimeoutError(`Cycle ${cycleId} still has pending payments`);
            }
            await new Promise((resolve) => setTimeout(resolve, this.options.pollIntervalMs));
        }
    }
}