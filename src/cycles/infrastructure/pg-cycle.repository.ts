import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../../shared/database/database.module';
import { ClosingCycle, CycleRepository, SettlementFile } from '../application/ports';

@Injectable()
export class PgCycleRepository implements CycleRepository {
    constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

    async startClosing(): Promise<ClosingCycle | null> {
        const client = await this.pool.connect();
        try {
            await client.query('BEGIN');
            const resumed = await client.query<{ id: string }>(`SELECT id FROM cycles WHERE status = 'CLOSING' ORDER BY id LIMIT 1 FOR UPDATE`);
            if (resumed.rows[0]) {
                await client.query('COMMIT');
                return { cycleId: Number(resumed.rows[0].id), nextCycleId: null };
            }
            const closing = await client.query<{ id: string }>(`UPDATE cycles SET status = 'CLOSING' WHERE status = 'OPEN' RETURNING id`);
            if (!closing.rows[0]) {
                await client.query('ROLLBACK');
                return null;
            }
            const next = await client.query<{ id: string }>(`INSERT INTO cycles (status) VALUES ('OPEN') RETURNING id`);
            await client.query('COMMIT');
            return { cycleId: Number(closing.rows[0].id), nextCycleId: Number(next.rows[0].id) };
        } catch (err) {
            await client.query('ROLLBACK');
            throw err;
        } finally {
            client.release();
        }
    }

    async listParticipantIds(): Promise<string[]> {
        const { rows } = await this.pool.query<{ id: string }>('SELECT id FROM participants ORDER BY id');
        return rows.map((r) => r.id);
    }

    async finalize(file: SettlementFile): Promise<void> {
        const { checksum, ...content } = file;
        const client = await this.pool.connect();
        try {
            await client.query('BEGIN');
            await client.query('INSERT INTO settlement_files (cycle_id, content, checksum) VALUES ($1, $2, $3)', [
                file.cycleId,
                JSON.stringify(content),
                checksum,
            ]);
            const closed = await client.query(`UPDATE cycles SET status = 'CLOSED', closed_at = now() WHERE id = $1 AND status = 'CLOSING'`,
                [file.cycleId],
            );
            if (closed.rowCount !== 1) throw new Error(`Cycle ${file.cycleId} is not CLOSING`);
            for (const line of file.lines) {
                await client.query(`INSERT INTO outbox_events (participant_id, type, payload) VALUES ($1, 'cycle.settled', $2)`, [
                    line.participantId,
                    JSON.stringify({
                        cycleId: file.cycleId,
                        currency: file.currency,
                        netPosition: line.netPosition,
                        action: line.action,
                        amount: line.amount,
                        checksum,
                    }),
                ]);
            }
            await client.query('COMMIT');
        } catch (err) {
            await client.query('ROLLBACK');
            throw err;
        } finally {
            client.release();
        }
    }

    async findSettlementFile(cycleId: number): Promise<SettlementFile | null> {
        const { rows } = await this.pool.query<{ content: Omit<SettlementFile, 'checksum'>; checksum: string }>(
            'SELECT content, checksum FROM settlement_files WHERE cycle_id = $1',
            [cycleId],
        );
        return rows[0] ? { ...rows[0].content, checksum: rows[0].checksum } : null;
    }
}