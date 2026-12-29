-- Estimates of unpublished fund prices. Kept apart from official prices and never changed after they are made.
CREATE TABLE simplicity_estimates (
  series_id TEXT NOT NULL,
  for_date TEXT NOT NULL,
  base_date TEXT NOT NULL,
  market_until TEXT NOT NULL,
  method TEXT NOT NULL,
  made_at INTEGER NOT NULL,
  lag INTEGER NOT NULL CHECK(lag BETWEEN 0 AND 2),
  base_price REAL NOT NULL CHECK(base_price > 0),
  price REAL NOT NULL,
  low REAL NOT NULL CHECK(low > 0),
  high REAL NOT NULL,
  tests INTEGER NOT NULL,
  average_error REAL NOT NULL,
  no_change_error REAL NOT NULL,
  PRIMARY KEY(series_id, for_date, base_date, market_until, method),
  CHECK(for_date > base_date),
  CHECK(low <= price AND price <= high)
);
CREATE TRIGGER simplicity_estimates_no_update BEFORE UPDATE ON simplicity_estimates BEGIN SELECT RAISE(ABORT, 'Estimates are append only'); END;
CREATE TRIGGER simplicity_estimates_no_delete BEFORE DELETE ON simplicity_estimates BEGIN SELECT RAISE(ABORT, 'Estimates are append only'); END;
