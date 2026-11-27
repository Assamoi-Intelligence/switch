ALTER TABLE payments DROP CONSTRAINT payments_status_check;
ALTER TABLE payments ADD CONSTRAINT payments_status_check
  CHECK (status IN ('PENDING', 'ACCEPTED', 'REJECTED', 'CANCELLING', 'CANCELLED', 'SETTLED'));

ALTER TABLE payments ADD COLUMN blnk_reversal_transaction_id TEXT;
