import { assertCanView, Payment } from "../domain/payment";
import { PaymentRepository } from "./ports";

export class PaymentNotFoundError extends Error {
  readonly name = 'PaymentNotFoundError';
}

export class GetPayment {
    constructor(private readonly payments: PaymentRepository) {}

    async execute(reference: string, participantId: string): Promise<Payment> {
        const payment = await this.payments.findByReference(reference);
        if (!payment) throw new PaymentNotFoundError(`Payment ${reference} not found`);
        assertCanView(payment, participantId);
        return payment;
    }
}
