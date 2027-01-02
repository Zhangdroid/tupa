-- Installation totals only. No record, account, endpoint, model or prompt identifiers.
CREATE TABLE background_usage (
  month TEXT NOT NULL,
  task TEXT NOT NULL,
  calls INTEGER NOT NULL,
  remote INTEGER NOT NULL,
  large INTEGER NOT NULL,
  micros INTEGER NOT NULL,
  PRIMARY KEY(month, task)
);
