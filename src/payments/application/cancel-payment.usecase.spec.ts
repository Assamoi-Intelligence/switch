import { PaymentAccessDenied, PaymentNotCancellable } from '../domain/payment';
import { CancelPayment, CancellationExceedsReceiverLimitError, CycleClosedError } from './cancel-payment.usecase';
import { LedgerLookup, LedgerPort, TransferCommand, TransferResult } from './ports';
import { InMemoryPayments } from './testing/in-memory-payments';

class FakeLedger implements LedgerPort {
  readonly calls: TransferCommand[] = [];
  constructor(private readonly next: TransferResult = { outcome: 'APPLIED', transactionId: 'txn_reversal' }) {}

  transfer(cmd: TransferCommand): Promise<TransferResult> {
    this.calls.push(cmd);
    return Promise.resolve(this.next);
  }

  findByReference(): Promise<LedgerLookup> {
    return Promise.resolve({ status: 'NOT_FOUND' });
  }
}

const limits = { getLimit: (participantId: string) => Promise.resolve(participantId === 'orange' ? 20_000 : 50_000) };

describe('CancelPayment', () => {
  it('annule par une écriture inverse soumise à la limite du destinataire', async () => {
    const payments = new InMemoryPayments();
    payments.seed({ id: 'p1', reference: 'PAY-p1' });
    const ledger = new FakeLedger();

    const { payment } = await new CancelPayment(payments, ledger, limits).execute('PAY-p1', 'wave');

    expect(payment.status).toBe('CANCELLED');
    expect(payment.reversalTransactionId).toBe('txn_reversal');
    expect(ledger.calls[0]).toMatchObject({
      reference: 'CXL-p1',
      senderId: 'orange',
      receiverId: 'wave',
      amount: 5_000,
      exposureLimit: 20_000,
    });
  });

  it('refuse l’annulation par un participant qui n’est pas l’émetteur', async () => {
    const payments = new InMemoryPayments();
    payments.seed({ id: 'p1', reference: 'PAY-p1' });
    const ledger = new FakeLedger();

    await expect(new CancelPayment(payments, ledger, limits).execute('PAY-p1', 'orange')).rejects.toBeInstanceOf(
      PaymentAccessDenied,
    );
    expect(ledger.calls).toHaveLength(0);
  });

  it('rejoue une annulation sans nouvelle écriture', async () => {
    const payments = new InMemoryPayments();
    payments.seed({ id: 'p1', reference: 'PAY-p1', status: 'CANCELLED' });
    const ledger = new FakeLedger();

    const result = await new CancelPayment(payments, ledger, limits).execute('PAY-p1', 'wave');

    expect(result.alreadyCancelled).toBe(true);
    expect(ledger.calls).toHaveLength(0);
  });

  it('refuse l’annulation d’un paiement réglé', async () => {
    const payments = new InMemoryPayments();
    payments.seed({ id: 'p1', reference: 'PAY-p1', status: 'SETTLED' });

    await expect(new CancelPayment(payments, new FakeLedger(), limits).execute('PAY-p1', 'wave')).rejects.toBeInstanceOf(
      PaymentNotCancellable,
    );
  });

  it('refuse l’annulation si le cycle n’est plus ouvert', async () => {
    const payments = new InMemoryPayments();
    payments.seed({ id: 'p1', reference: 'PAY-p1', cycleId: 1 });
    payments.openCycleId = 2;

    await expect(new CancelPayment(payments, new FakeLedger(), limits).execute('PAY-p1', 'wave')).rejects.toBeInstanceOf(
      CycleClosedError,
    );
  });

  it('remet le paiement en ACCEPTED si l’annulation dépasserait la limite du destinataire', async () => {
    const payments = new InMemoryPayments();
    payments.seed({ id: 'p1', reference: 'PAY-p1' });
    const ledger = new FakeLedger({ outcome: 'LIMIT_EXCEEDED' });

    await expect(new CancelPayment(payments, ledger, limits).execute('PAY-p1', 'wave')).rejects.toBeInstanceOf(
      CancellationExceedsReceiverLimitError,
    );
    expect(payments.rows.get('p1')?.status).toBe('ACCEPTED');
  });
});
