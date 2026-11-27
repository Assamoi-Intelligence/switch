import { Injectable } from '@nestjs/common';
import { BlnkClient, BlnkResponse, blnkErrorMessage } from '../../shared/ledger/blnk.client';
import { positionIndicator } from '../../shared/ledger/position';
import { LedgerLookup, LedgerPort, LedgerUnavailableError, TransferCommand, TransferResult } from '../application/ports';
const XOF_PRECISION = 1;

interface BlnkTransaction {
  transaction_id: string;
  status: string;
}

@Injectable()
export class BlnkLedgerAdapter implements LedgerPort {
    constructor(private readonly blnk: BlnkClient) {}

    async transfer(command: TransferCommand): Promise<TransferResult> {
        const response = await this.call('POST', '/transactions', {
            reference: command.reference,
            amount: command.amount,
            precision: XOF_PRECISION,
            currency: command.currency,
            source: positionIndicator(command.senderId, command.cycleId),
            destination: positionIndicator(command.receiverId, command.cycleId),

            allow_overdraft: false,
            overdraft_limit: command.exposureLimit,

            skip_queue: true,
            description: `Payment ${command.reference}`,
            meta_data: { payment_reference: command.reference, cycle_id: command.cycleId },
        });
        if (response.status === 201) return {outcome: "APPLIED", transactionId: (response.body as BlnkTransaction).transaction_id};
        if (response.status === 409) return this.resolveExisting(command.reference);
        if (response.status === 400 && /overdraft|insufficient funds/i.test(blnkErrorMessage(response.body))) return {outcome: "LIMIT_EXCEEDED"};
        if (response.status === 423) return {outcome: "BUSY"};

        throw new LedgerUnavailableError(`Unexpected Blnk response ${response.status}: ${blnkErrorMessage(response.body)}`);
    }

    private async resolveExisting(reference: string): Promise<TransferResult> {
        const found = await this.findByReference(reference);
        if (found.status === 'APPLIED') return { outcome: 'APPLIED', transactionId: found.transactionId };
        throw new LedgerUnavailableError(`Cannot resolve existing transaction ${reference}`);
    }

    private async call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<BlnkResponse> {
        try {
            return await this.blnk.request(method, path, body);
        }catch (error) {
            throw new LedgerUnavailableError(`Blnk unreachable: ${(error as Error).message}`)
        }
    }

    async findByReference(reference: string): Promise<LedgerLookup> {
        const response = await this.call('GET', `/transactions/reference/${encodeURIComponent(reference)}`);
        if (response.status === 404) return { status: 'NOT_FOUND' };
        if (response.status !== 200) throw new LedgerUnavailableError(`Transaction lookup failed: ${response.status} ${blnkErrorMessage(response.body)}`);
        const txn = response.body as BlnkTransaction;
        return txn.status === "APPLIED" ? { status: 'APPLIED', transactionId: txn.transaction_id } : { status: 'OTHER', ledgerStatus: txn.status };
    }
}