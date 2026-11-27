import { Payment, PaymentRuleViolation, RejectionReason } from '../domain/payment';
import { CreatePayment, IdempotencyConflictError, NoOpenCycleError } from './create-payment.usecase';
import {
  InsertPendingResult,
  LedgerLookup,
  LedgerPort,
  LedgerUnavailableError,
  NewPayment,
  PaymentRepository,
  TransferCommand,
  TransferResult,
} from './ports';

class InMemoryPayments implements PaymentRepository {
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
      createdAt: new Date(),
    };
    this.rows.set(p.id, payment);
    return Promise.resolve({ kind: 'created', payment });
  }

  markAccepted(id: string, ledgerTransactionId: string): Promise<Payment> {
    return Promise.resolve(this.update(id, { status: 'ACCEPTED', ledgerTransactionId }));
  }

  markRejected(id: string, reason: RejectionReason): Promise<Payment> {
    return Promise.resolve(this.update(id, { status: 'REJECTED', rejectionReason: reason }));
  }

  private update(id: string, patch: Partial<Payment>): Payment {
    const updated = { ...this.rows.get(id)!, ...patch };
    this.rows.set(id, updated);
    return updated;
  }

  findStalePending(): Promise<Payment[]> {
    return Promise.resolve([...this.rows.values()].filter((p) => p.status === 'PENDING'));
  }
}

class FakeLedger implements LedgerPort {
  readonly calls: TransferCommand[] = [];
  constructor(private readonly next: TransferResult | Error = { outcome: 'APPLIED', transactionId: 'txn_1' }) {}

  transfer(cmd: TransferCommand): Promise<TransferResult> {
    this.calls.push(cmd);
    return this.next instanceof Error ? Promise.reject(this.next) : Promise.resolve(this.next);
  }

  findByReference(): Promise<LedgerLookup> {
    return Promise.resolve({ status: 'NOT_FOUND' });
  }
}

const limits = { getLimit: () => Promise.resolve(50_000) };
const request = {
  senderId: 'wave',
  receiverId: 'orange',
  amount: 5_000,
  currency: 'XOF',
  idempotencyKey: 'key-00000001',
};

describe('CreatePayment', () => {
  it('accepte un paiement et transmet la limite d’exposition au ledger', async () => {
    const ledger = new FakeLedger();
    const { payment, replayed } = await new CreatePayment(new InMemoryPayments(), ledger, limits).execute(request);

    expect(payment.status).toBe('ACCEPTED');
    expect(replayed).toBe(false);
    expect(ledger.calls[0]).toMatchObject({
      senderId: 'wave',
      receiverId: 'orange',
      cycleId: 1,
      amount: 5_000,
      exposureLimit: 50_000,
    });
  });

  it('rejette un paiement qui dépasserait la limite d’exposition', async () => {
    const ledger = new FakeLedger({ outcome: 'LIMIT_EXCEEDED' });
    const { payment } = await new CreatePayment(new InMemoryPayments(), ledger, limits).execute(request);

    expect(payment.status).toBe('REJECTED');
    expect(payment.rejectionReason).toBe('EXPOSURE_LIMIT_EXCEEDED');
  });

  it('rejoue une requête identique sans nouvel appel au ledger', async () => {
    const ledger = new FakeLedger();
    const useCase = new CreatePayment(new InMemoryPayments(), ledger, limits);

    const first = await useCase.execute(request);
    const second = await useCase.execute(request);

    expect(second.replayed).toBe(true);
    expect(second.payment.reference).toBe(first.payment.reference);
    expect(ledger.calls).toHaveLength(1);
  });

  it('refuse la réutilisation d’une clé d’idempotence avec une requête différente', async () => {
    const useCase = new CreatePayment(new InMemoryPayments(), new FakeLedger(), limits);
    await useCase.execute(request);

    await expect(useCase.execute({ ...request, amount: 9_000 })).rejects.toBeInstanceOf(IdempotencyConflictError);
  });

  it('laisse le paiement en PENDING si l’issue du ledger est inconnue', async () => {
    const ledger = new FakeLedger(new LedgerUnavailableError('timeout'));
    const { payment } = await new CreatePayment(new InMemoryPayments(), ledger, limits).execute(request);

    expect(payment.status).toBe('PENDING');
  });

  it('refuse un paiement vers soi-même sans appeler le ledger', async () => {
    const ledger = new FakeLedger();
    const useCase = new CreatePayment(new InMemoryPayments(), ledger, limits);

    await expect(useCase.execute({ ...request, receiverId: 'wave' })).rejects.toBeInstanceOf(PaymentRuleViolation);
    expect(ledger.calls).toHaveLength(0);
  });

  it('refuse un paiement lorsqu’aucun cycle n’est ouvert', async () => {
    const payments = new InMemoryPayments();
    payments.openCycleId = null;

    await expect(new CreatePayment(payments, new FakeLedger(), limits).execute(request)).rejects.toBeInstanceOf(
      NoOpenCycleError,
    );
  });
});