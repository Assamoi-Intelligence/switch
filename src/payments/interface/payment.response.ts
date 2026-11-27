import { Payment } from '../domain/payment';

export function toPaymentResponse(p: Payment) {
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