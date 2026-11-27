import { buildSettlement, SettlementInvariantViolation } from "./settlement";

const base = { cycleId: 1, currency: 'XOF', participantIds: ['wave', 'orange', 'ecobank'] };

describe('buildSettlement', () => {
  it('produit le règlement net lorsque les positions concordent et s’équilibrent', () => {
    const positions = new Map([['wave', -3_000], ['orange', 4_000], ['ecobank', -1_000]]);
    const settlement = buildSettlement({ ...base, ledgerPositions: positions, recordedPositions: positions });

    expect(settlement.controlSum).toBe(0);
    expect(settlement.lines).toEqual([
      { participantId: 'ecobank', netPosition: -1_000, action: 'PAY', amount: 1_000 },
      { participantId: 'orange', netPosition: 4_000, action: 'RECEIVE', amount: 4_000 },
      { participantId: 'wave', netPosition: -3_000, action: 'PAY', amount: 3_000 },
    ]);
  });

  it('refuse un règlement si le ledger diverge des paiements', () => {
    expect(() =>
      buildSettlement({
        ...base,
        ledgerPositions: new Map([['wave', -3_000], ['orange', 3_000]]),
        recordedPositions: new Map([['wave', -2_000], ['orange', 2_000]]),
      }),
    ).toThrow(SettlementInvariantViolation);
  });

  it('refuse un règlement dont la somme n’est pas nulle', () => {
    const positions = new Map([['wave', -3_000], ['orange', 2_000]]);
    expect(() => buildSettlement({ ...base, ledgerPositions: positions, recordedPositions: positions })).toThrow(
      SettlementInvariantViolation,
    );
  });
});