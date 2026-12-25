-- A trip lies on its first day, not on the day when someone began to plan it.
UPDATE records SET occurred=json_extract(doc,'$.payload.tripV1.startDay')||'T00:00:00.000Z'
WHERE type='tupa.trip' AND json_extract(doc,'$.payload.tripV1.startDay')
  GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]';
