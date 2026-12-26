CREATE TABLE IF NOT EXISTS reports (
  received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  player TEXT NOT NULL CHECK(player IN ('Explorer','WebWigo')),
  note TEXT NOT NULL,
  cartridge TEXT NOT NULL,
  details TEXT NOT NULL,
  id TEXT PRIMARY KEY NOT NULL
);
CREATE INDEX IF NOT EXISTS reports_by_player_time ON reports(player, received_at);
