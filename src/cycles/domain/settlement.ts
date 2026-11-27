export type SettlementAction = 'PAY' | 'RECEIVE' | 'NONE';

export interface SettlementLine {
    participantId: string;
    netPosition: number;
    action: SettlementAction;
    amount: number;
}

export interface Settlement {
    cycleId: number;
    currency: string;
    lines: SettlementLine[];
    controlSum: number;
}

export class SettlementInvariantViolation extends Error {
    readonly name = 'SettlementInvariantViolation';
}

export interface SettlementInput {
    cycleId: number;
    currency: string;
    participantIds: string[];
    ledgerPositions: ReadonlyMap<string, number>;
    recordedPositions: ReadonlyMap<string, number>;
}

export function buildSettlement(input: SettlementInput): Settlement {
    const lines = [...input.participantIds].sort().map((participantId): SettlementLine => {
        const ledger = input.ledgerPositions.get(participantId) ?? 0;
        const recorded = input.recordedPositions.get(participantId) ?? 0;
        if (ledger !== recorded) {
        throw new SettlementInvariantViolation(
            `Position mismatch for ${participantId}: ledger ${ledger}, payments ${recorded}`,
        );
        }
        return {
        participantId,
        netPosition: ledger,
        action: ledger < 0 ? 'PAY' : ledger > 0 ? 'RECEIVE' : 'NONE',
        amount: Math.abs(ledger),
        };
    });

    const controlSum = lines.reduce((sum, line) => sum + line.netPosition, 0);
    if (controlSum !== 0) {
        throw new SettlementInvariantViolation(`Settlement does not balance: control sum ${controlSum}`);
    }
    return { cycleId: input.cycleId, currency: input.currency, lines, controlSum };
}