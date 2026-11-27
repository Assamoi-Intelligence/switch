import { ApiProperty } from '@nestjs/swagger';
import type { Payment, PaymentStatus, RejectionReason } from '../domain/payment';

export class PaymentResponse {
  reference!: string;

  @ApiProperty({ enum: ['PENDING', 'ACCEPTED', 'REJECTED', 'CANCELLING', 'CANCELLED', 'SETTLED'] })
  status!: PaymentStatus;

  @ApiProperty({ enum: ['EXPOSURE_LIMIT_EXCEEDED', 'LEDGER_BUSY', 'LEDGER_UNAVAILABLE'], nullable: true })
  rejectionReason!: RejectionReason | null;

  senderId!: string;
  receiverId!: string;

  @ApiProperty({ description: 'Montant en unités mineures' })
  amount!: number;

  currency!: string;
  cycleId!: number;
  createdAt!: string;
}

export function toPaymentResponse(p: Payment): PaymentResponse {
  return {
    reference: p.reference,
    status: p.status,
    rejectionReason: p.rejectionReason,
    senderId: p.senderId,
    receiverId: p.receiverId,
    amount: p.amount,
    currency: p.currency,
    cycleId: p.cycleId,
    createdAt: p.createdAt.toISOString(),
  };
}
