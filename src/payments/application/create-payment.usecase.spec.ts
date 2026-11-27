import { PaymentRuleViolation } from '../domain/payment';
import { CreatePayment, IdempotencyConflictError, NoOpenCycleError } from './create-payment.usecase';
import { LedgerLookup, LedgerPort, LedgerUnavailableError, TransferCommand, TransferResult } from './ports';
import { InMemoryPayments } from './testing/in-memory-payments';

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