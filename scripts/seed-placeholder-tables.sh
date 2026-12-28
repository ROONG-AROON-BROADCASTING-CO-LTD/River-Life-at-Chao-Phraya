#!/usr/bin/env bash
# Adds placeholder tables of several sizes (2, 6, 8 and 10 seats) to the LOCAL test
# sailing, and lets two of them take extra seats. Local development only. Safe to
# re-run. A sailing that already has reservations is left alone, as the admin
# screen would also refuse to edit it.
set -euo pipefail
cd "$(dirname "$0")/.."
docker compose exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
BEGIN;
WITH target AS (
  SELECT id FROM sailings s
  WHERE s.title LIKE 'TEST-%' AND NOT EXISTS (SELECT 1 FROM cruise_reservations r WHERE r.sailing_id=s.id)
), seed(tid,deck,seats,price,seat_price,extra,x,y) AS (VALUES
  ('3','upper',2,220000,120000,0,300,200),
  ('4','upper',6,660000,120000,2,400,330),
  ('5','upper',8,880000,120000,2,550,200),
  ('6','lower',10,1100000,110000,0,500,330)
)
INSERT INTO sailing_tables(sailing_id,id,deck,seats,price,x,y,seat_price,max_extra_seats)
SELECT target.id,seed.tid,seed.deck,seed.seats,seed.price,seed.x,seed.y,seed.seat_price,seed.extra FROM target,seed
ON CONFLICT (sailing_id,id) DO NOTHING;
UPDATE sailing_tables SET max_extra_seats=2 WHERE id='1' AND seat_price>0
  AND sailing_id IN (SELECT id FROM sailings s WHERE s.title LIKE 'TEST-%' AND NOT EXISTS (SELECT 1 FROM cruise_reservations r WHERE r.sailing_id=s.id));
COMMIT;
SELECT id,deck,seats,price/100 AS table_baht,seat_price/100 AS seat_baht,max_extra_seats FROM sailing_tables ORDER BY deck,id;
SQL
