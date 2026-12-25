-- An expense and a payment lie on their own day, not on the day when someone wrote them down.
UPDATE records SET occurred=coalesce(
  json_extract(doc,'$.payload.purchase.day'),
  json_extract(doc,'$.payload.repayment.day'),
  json_extract(doc,'$.payload.reversal.day'))||'T00:00:00.000Z'
WHERE type IN ('tupa.purchase','tupa.repayment','tupa.repaymentReversal') AND coalesce(
  json_extract(doc,'$.payload.purchase.day'),
  json_extract(doc,'$.payload.repayment.day'),
  json_extract(doc,'$.payload.reversal.day')) GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]';
