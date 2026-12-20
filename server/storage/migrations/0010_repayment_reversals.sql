CREATE UNIQUE INDEX one_reversal_per_payment ON records(zone,json_extract(doc,'$.payload.reversal.repaymentId'))
  WHERE type='tupa.repaymentReversal';
