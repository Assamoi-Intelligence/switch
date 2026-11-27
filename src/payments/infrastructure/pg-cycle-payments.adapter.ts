import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { CyclePayments } from '../../cycles/application/ports';
import { PG_POOL } from '../../shared/database/database.module';

@Injectable()
export class PgCyclePaymentsAdapter implements CyclePayments {

    constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

    async countPending(cycleId: number): Promise<number> {
        const { rows } = await this.pool.query<{ n: number }>(
            `SELECT count(*)::int AS n FROM payments WHERE cycle_id = $1 AND status IN ('PENDING', 'CANCELLING')`,
            [cycleId],
        );
        return rows[0].n;
    }

    async netPositions(cycleId: number): Promise<Map<string, number>> {
        const { rows } = await this.pool.query<{ participant_id: string; net: string }>(
            `SELECT participant_id, SUM(delta)::bigint AS net
            FROM (
                SELECT receiver_id AS participant_id, amount AS delta
                FROM payments WHERE cycle_id = $1 AND status IN ('ACCEPTED', 'SETTLED')
                UNION ALL
                SELECT sender_id, -amount
                FROM payments WHERE cycle_id = $1 AND status IN ('ACCEPTED', 'SETTLED')
            ) movements
            GROUP BY participant_id`,
            [cycleId],
        );
        return new Map(rows.map((r) => [r.participant_id, Number(r.net)]));
    }

    async markSettled(cycleId: number): Promise<number> {
        const { rowCount } = await this.pool.query(
            `UPDATE payments SET status = 'SETTLED', updated_at = now() WHERE cycle_id = $1 AND status = 'ACCEPTED'`,
            [cycleId],
        );
        return rowCount ?? 0;
    }
}