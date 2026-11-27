import { Injectable } from '@nestjs/common';
import { BlnkClient, blnkErrorMessage } from '../../shared/ledger/blnk.client';
import { positionIndicator } from '../../shared/ledger/position';
import { PositionReader } from '../application/ports';

@Injectable()
export class BlnkPositionReader implements PositionReader {
    constructor(private readonly blnk: BlnkClient) {}

    async getPosition(participantId: string, cycleId: number, currency: string): Promise<number> {
        const indicator = encodeURIComponent(positionIndicator(participantId, cycleId));
        const res = await this.blnk.request('GET', `/balances/indicator/${indicator}/currency/${currency}`);

        if (res.status === 404) return 0;
        if (res.status !== 200) {
          throw new Error(`Balance lookup failed for ${participantId}: ${res.status} ${blnkErrorMessage(res.body)}`);
        }

        const balance = Number((res.body as { balance: number | string }).balance);
        if (!Number.isSafeInteger(balance)) throw new Error(`Invalid balance for ${participantId}: ${balance}`);
        return balance;
    }
}
