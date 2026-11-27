import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../../shared/database/database.module';
import { ClosingInProgressError, ClosingLock } from '../application/ports';

const CYCLE_CLOSING_LOCK_ID = 727002;

@Injectable()
export class PgClosingLock implements ClosingLock {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      const { rows } = await client.query<{ locked: boolean }>('SELECT pg_try_advisory_lock($1) AS locked', [
        CYCLE_CLOSING_LOCK_ID,
      ]);
      if (!rows[0].locked) throw new ClosingInProgressError('A cycle closing is already in progress');
      try {
        return await fn();
      } finally {
        await client.query('SELECT pg_advisory_unlock($1)', [CYCLE_CLOSING_LOCK_ID]);
      }
    } finally {
      client.release();
    }
  }
}
