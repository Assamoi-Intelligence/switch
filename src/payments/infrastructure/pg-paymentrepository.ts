import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../../shared/database/database.module';
import { Currency, Payment, PaymentStatus, RejectionReason } from '../domain/payment';
import { InsertPendingResult, NewPayment, PaymentRepository, StartCancellationResult } from '../application/ports';

const FOREIGN_KEY_VIOLATION = '23503';

interface PaymentRow {
  id: string;
  reference: string;
  sender_id: string;
  receiver_id: string;
  amount: string; // BIGINT est renvoyé sous forme de chaîne par pg
  currency: Currency;
  cycle_id: string;
  status: PaymentStatus;
  rejection_reason: RejectionReason | null;
  idempotency_key: string;
  request_hash: string;
  blnk_transaction_id: string | null;
  blnk_reversal_transaction_id: string | null;
  created_at: Date;
}

const MAX_INSERT_ATTEMPTS = 3;

@Injectable()
export class PgPaymentRepository implements PaymentRepository {
    constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

    async insertPending(p: NewPayment): Promise<InsertPendingResult> {
        for (let attempt = 1; attempt <= MAX_INSERT_ATTEMPTS; attempt++) {
            let rows: PaymentRow[];
            try {
                ({ rows } = await this.pool.query<PaymentRow>(
                `INSERT INTO payments
                    (id, reference, sender_id, receiver_id, amount, currency, cycle_id, status, idempotency_key, request_hash)
                SELECT $1::uuid, $2, $3, $4, $5::bigint, $6, c.id, 'PENDING', $7, $8
                FROM cycles c
                WHERE c.status = 'OPEN'
                FOR SHARE OF c
                ON CONFLICT (sender_id, idempotency_key) DO NOTHING
                RETURNING *`,
                [p.id, p.reference, p.senderId, p.receiverId, p.amount, p.currency, p.idempotencyKey, p.requestHash],
                ));
            } catch (err) {
                if ((err as { code?: string }).code === FOREIGN_KEY_VIOLATION) return { kind: 'unknown_receiver' };
                throw err;
            }
            if (rows[0]) return { kind: 'created', payment: toPayment(rows[0]) };

            const existing = await this.pool.query<PaymentRow>(
                'SELECT * FROM payments WHERE sender_id = $1 AND idempotency_key = $2',
                [p.senderId, p.idempotencyKey],
            );
            if (existing.rows[0]) return { kind: 'duplicate', existing: toPayment(existing.rows[0]) };
        }
        return { kind: 'no_open_cycle' };
    }

    async findStalePending(olderThanMs: number, limit: number): Promise<Payment[]> {
        const {rows} = await this.pool.query<PaymentRow>(
            `SELECT * FROM payments
             WHERE status = 'PENDING' AND created_at < now() - ($1::int * interval '1 millisecond')
             ORDER BY created_at
             LIMIT $2`,
            [olderThanMs, limit]
        );
        return rows.map(toPayment);
    }
    
    markAccepted(id: string, ledgerTransactionId: string): Promise<Payment> {
        return this.transition(
            `UPDATE payments SET status = 'ACCEPTED', blnk_transaction_id = $2, updated_at = now()
            WHERE id = $1 AND status = 'PENDING' RETURNING *`,
            [id, ledgerTransactionId]
        );
    }

    markRejected(id: string, reason: RejectionReason): Promise<Payment> {
        return this.transition(
            `UPDATE payments SET status = 'REJECTED', rejection_reason = $2, updated_at = now()
            WHERE id = $1 AND status = 'PENDING' RETURNING *`,
            [id, reason]
        );
    }

    async findByReference(reference: string): Promise<Payment | null> {
        const { rows } = await this.pool.query<PaymentRow>('SELECT * FROM payments WHERE reference = $1', [reference]);
        return rows[0] ? toPayment(rows[0]) : null;
    }

    async startCancellation(payment: Payment): Promise<StartCancellationResult> {
        const { rows } = await this.pool.query<PaymentRow>(
            `WITH open_cycle AS (
                SELECT id FROM cycles WHERE id = $2 AND status = 'OPEN' FOR SHARE
            )
            UPDATE payments p
            SET status = 'CANCELLING', updated_at = now()
            FROM open_cycle c
            WHERE p.id = $1 AND p.cycle_id = c.id AND p.status = 'ACCEPTED'
            RETURNING p.*`,
            [payment.id, payment.cycleId]
        );
        if (rows[0]) return { kind: 'started', payment: toPayment(rows[0]) };

        const current = await this.findByReference(payment.reference);
        if (current && current.status !== 'ACCEPTED') return { kind: 'status_changed', payment: current };
        return { kind: 'cycle_not_open' };
    }

    completeCancellation(id: string, reversalTransactionId: string): Promise<Payment> {
        return this.transition(
            `UPDATE payments SET status = 'CANCELLED', blnk_reversal_transaction_id = $2, updated_at = now()
            WHERE id = $1 AND status = 'CANCELLING' RETURNING *`,
            [id, reversalTransactionId]
        );
    }

    abortCancellation(id: string): Promise<Payment> {
        return this.transition(
            `UPDATE payments SET status = 'ACCEPTED', updated_at = now()
            WHERE id = $1 AND status = 'CANCELLING' RETURNING *`,
            [id]
        );
    }

    async findStaleCancelling(olderThanMs: number, limit: number): Promise<Payment[]> {
        const {rows} = await this.pool.query<PaymentRow>(
            `SELECT * FROM payments
             WHERE status = 'CANCELLING' AND updated_at < now() - ($1::int * interval '1 millisecond')
             ORDER BY updated_at
             LIMIT $2`,
            [olderThanMs, limit]
        );
        return rows.map(toPayment);
    }

    private async transition(sql: string, params: unknown[]): Promise<Payment> {
        const { rows } = await this.pool.query<PaymentRow>(sql, params);
        if (!rows[0]) throw new Error(`Payment ${String(params[0])} is not in the expected status`);
        return toPayment(rows[0]);
    }
}

function toPayment(row: PaymentRow): Payment {
  return {
    id: row.id,
    reference: row.reference,
    senderId: row.sender_id,
    receiverId: row.receiver_id,
    amount: Number(row.amount),
    currency: row.currency,
    cycleId: Number(row.cycle_id),
    status: row.status,
    rejectionReason: row.rejection_reason,
    idempotencyKey: row.idempotency_key,
    requestHash: row.request_hash,
    ledgerTransactionId: row.blnk_transaction_id,
    reversalTransactionId: row.blnk_reversal_transaction_id,
    createdAt: row.created_at,
  };
}