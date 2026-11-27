import { Payment, RejectionReason } from '../../domain/payment';
import { InsertPendingResult, NewPayment, PaymentRepository, StartCancellationResult } from '../ports';

export class InMemoryPayments implements PaymentRepository {
  readonly rows = new Map<string, Payment>();
  openCycleId: number | null = 1;

  insertPending(p: NewPayment): Promise<InsertPendingResult> {
    const existing = [...this.rows.values()].find(
      (r) => r.senderId === p.senderId && r.idempotencyKey === p.idempotencyKey,
    );
    if (existing) return Promise.resolve({ kind: 'duplicate', existing });
    if (this.openCycleId === null) return Promise.resolve({ kind: 'no_open_cycle' });

    const payment: Payment = {
      ...p,
      cycleId: this.openCycleId,
      status: 'PENDING',
      rejectionReason: null,
      ledgerTransactionId: null,
      reversalTransactionId: null,
      createdAt: new Date(),
    };
    this.rows.set(p.id, payment);
    return Promise.resolve({ kind: 'created', payment });
  }

  seed(payment: Partial<Payment> & Pick<Payment, 'id' | 'reference'>): Payment {
    const full: Payment = {
      senderId: 'wave',
      receiverId: 'orange',
      amount: 5_000,
      currency: 'XOF',
      cycleId: 1,
      status: 'ACCEPTED',
      rejectionReason: null,
      idempotencyKey: `key-${payment.id}`,
      requestHash: 'hash',
      ledgerTransactionId: 'txn_original',
      reversalTransactionId: null,
      createdAt: new Date(),
      ...payment,
    };
    this.rows.set(full.id, full);
    return full;
  }

  markAccepted(id: string, ledgerTransactionId: string): Promise<Payment> {
    return Promise.resolve(this.update(id, { status: 'ACCEPTED', ledgerTransactionId }));
  }

  markRejected(id: string, reason: RejectionReason): Promise<Payment> {
    return Promise.resolve(this.update(id, { status: 'REJECTED', rejectionReason: reason }));
  }

  findStalePending(): Promise<Payment[]> {
    return Promise.resolve([...this.rows.values()].filter((p) => p.status === 'PENDING'));
  }

  findByReference(reference: string): Promise<Payment | null> {
    return Promise.resolve([...this.rows.values()].find((p) => p.reference === reference) ?? null);
  }

  startCancellation(payment: Payment): Promise<StartCancellationResult> {
    const current = this.rows.get(payment.id)!;
    if (current.status !== 'ACCEPTED') return Promise.resolve({ kind: 'status_changed', payment: current });
    if (this.openCycleId !== current.cycleId) return Promise.resolve({ kind: 'cycle_not_open' });
    return Promise.resolve({ kind: 'started', payment: this.update(payment.id, { status: 'CANCELLING' }) });
  }

  completeCancellation(id: string, reversalTransactionId: string): Promise<Payment> {
    return Promise.resolve(this.update(id, { status: 'CANCELLED', reversalTransactionId }));
  }

  abortCancellation(id: string): Promise<Payment> {
    return Promise.resolve(this.update(id, { status: 'ACCEPTED' }));
  }

  findStaleCancelling(): Promise<Payment[]> {
    return Promise.resolve([...this.rows.values()].filter((p) => p.status === 'CANCELLING'));
  }

  private update(id: string, patch: Partial<Payment>): Payment {
    const updated = { ...this.rows.get(id)!, ...patch };
    this.rows.set(id, updated);
    return updated;
  }
}
