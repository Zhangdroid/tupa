-- A checkpoint belongs to one live record job. The record triggers replace
-- that job on any source change. Finishing the job removes all its steps.
CREATE TABLE background_steps (
  zone TEXT NOT NULL,
  id TEXT NOT NULL,
  step TEXT NOT NULL,
  output TEXT NOT NULL,
  PRIMARY KEY(zone,id,step),
  FOREIGN KEY(zone,id) REFERENCES memory_jobs(zone,id) ON DELETE CASCADE
);
