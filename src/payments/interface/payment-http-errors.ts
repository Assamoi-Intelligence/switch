import { ConflictException, NotFoundException, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { PaymentNotCancellable, PaymentRuleViolation } from '../domain/payment';
import { IdempotencyConflictError, NoOpenCycleError, UnknownReceiverError, } from '../application/create-payment.usecase';
import { CancellationExceedsReceiverLimitError, CancellationInProgressError, CycleClosedError, LedgerBusyError } from '../application/cancel-payment.usecase';
import { PaymentNotFoundError } from '../application/get-payment.query';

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
  if (err instanceof PaymentNotFoundError) {
    return new NotFoundException({ code: 'PAYMENT_NOT_FOUND', message: err.message });
  }
  if (err instanceof PaymentNotCancellable) {
    return new ConflictException({ code: 'PAYMENT_NOT_CANCELLABLE', message: err.message, status: err.status });
  }
  if (err instanceof CycleClosedError) {
    return new ConflictException({ code: 'CYCLE_CLOSED', message: err.message });
  }
  if (err instanceof CancellationInProgressError) {
    return new ConflictException({ code: 'CANCELLATION_IN_PROGRESS', message: err.message });
  }
  if (err instanceof CancellationExceedsReceiverLimitError) {
    return new ConflictException({ code: 'CANCELLATION_EXCEEDS_RECEIVER_LIMIT', message: err.message });
  }
  if (err instanceof LedgerBusyError) {
    return new ServiceUnavailableException({ code: 'LEDGER_BUSY', message: err.message });
  }
  return err;
}
