import { ConflictException, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { PaymentRuleViolation } from '../domain/payment';
import { IdempotencyConflictError, NoOpenCycleError, UnknownReceiverError, } from '../application/create-payment.usecase';

export function toHttpError(err: unknown): unknown {
  if (err instanceof PaymentRuleViolation) {
    return new UnprocessableEntityException({ code: err.code, message: err.message });
  }
  if (err instanceof UnknownReceiverError) {
    return new UnprocessableEntityException({ code: 'UNKNOWN_RECEIVER', message: err.message });
  }
  if (err instanceof IdempotencyConflictError) {
    return new ConflictException({ code: 'IDEMPOTENCY_KEY_REUSED', message: err.message });
  }
  if (err instanceof NoOpenCycleError) {
    return new ServiceUnavailableException({ code: 'NO_OPEN_CYCLE', message: err.message });
  }
  return err;
}