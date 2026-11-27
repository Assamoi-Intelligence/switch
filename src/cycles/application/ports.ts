import { Settlement } from '../domain/settlement';

export const CYCLE_REPOSITORY = Symbol('CYCLE_REPOSITORY');
export const CYCLE_PAYMENTS = Symbol('CYCLE_PAYMENTS');
export const POSITION_READER = Symbol('POSITION_READER');
export const CLOSING_LOCK = Symbol('CLOSING_LOCK');

export interface SettlementFile extends Settlement {
    triggeredBy: string;
    checksum: string;
}

export interface ClosingCycle {
    cycleId: number;
    nextCycleId: number | null;
}

export interface CycleRepository {
    startClosing(): Promise<ClosingCycle | null>;
    listParticipantIds(): Promise<string[]>;
    finalize(file: SettlementFile): Promise<void>;
    findSettlementFile(cycleId: number): Promise<SettlementFile | null>;
}

export interface CyclePayments {
    countPending(cycleId: number): Promise<number>;
    netPositions(cycleId: number): Promise<Map<string, number>>;
    markSettled(cycleId: number): Promise<number>;
}

export interface PositionReader {
    getPosition(participantId: string, cycleId: number, currency: string): Promise<number>;
}

export interface ClosingLock {
    runExclusive<T>(fn: () => Promise<T>): Promise<T>;
}

export class ClosingInProgressError extends Error {
    readonly name = 'ClosingInProgressError';
}