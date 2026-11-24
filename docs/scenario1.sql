BEGIN;

INSERT INTO payments
  (id, reference, sender_id, receiver_id, amount, cycle_id, status, idempotency_key, request_hash)
VALUES
  (gen_random_uuid(), 'PAY-0001', 'wave', 'orange', 5000, (SELECT id FROM cycles WHERE status = 'OPEN'), 'PENDING', 'cmd-001', 'empreinte-fictive');


UPDATE payments SET status = 'ACCEPTED', blnk_transaction_id = 'txn_fictif_123', updated_at = now()
WHERE reference = 'PAY-0001';


INSERT INTO outbox_events (participant_id, type, payload) VALUES
  ('wave',   'payment.accepted', '{"reference":"PAY-0001","direction":"debit","amount":5000}'),
  ('orange', 'payment.accepted', '{"reference":"PAY-0001","direction":"credit","amount":5000}');

SELECT reference, sender_id, receiver_id, amount, status FROM payments;
SELECT participant_id, type, status FROM outbox_events;

INSERT INTO payments
  (id, reference, sender_id, receiver_id, amount, cycle_id, status, idempotency_key, request_hash)
VALUES
  (gen_random_uuid(), 'PAY-0002', 'wave', 'orange', 5000,(SELECT id FROM cycles WHERE status = 'OPEN'),'PENDING', 'cmd-001', 'empreinte-fictive');

ROLLBACK;