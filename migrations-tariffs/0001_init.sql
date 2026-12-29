-- Agreed rates. Once a tariff is approved, the triggers below refuse any change
-- to it, whatever the app does. Corrections and amendments are new versions.
CREATE TABLE tariffs (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('reading', 'draft', 'failed', 'approved', 'replaced', 'rejected')),
  insurer TEXT NOT NULL DEFAULT '',
  tpa TEXT NOT NULL DEFAULT '',
  network TEXT NOT NULL DEFAULT '',
  hospital TEXT NOT NULL DEFAULT '',
  party_key TEXT NOT NULL DEFAULT '', -- the four names above, without case or punctuation
  reference TEXT NOT NULL DEFAULT '',
  valid_from TEXT, -- YYYY-MM-DD, as agreed
  valid_to TEXT,
  ends_on TEXT, -- valid_to, or earlier if a newer version took over
  version INTEGER,
  revision INTEGER NOT NULL DEFAULT 1, -- goes up with every edit of a draft
  warnings TEXT NOT NULL DEFAULT '[]',
  error TEXT,
  file_name TEXT NOT NULL,
  file_mime TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  file_sha256 TEXT NOT NULL,
  uploaded_by TEXT NOT NULL,
  uploaded_at INTEGER NOT NULL,
  approved_by TEXT,
  approved_at INTEGER,
  backed_up_at INTEGER
);
CREATE UNIQUE INDEX tariffs_one_file ON tariffs (file_sha256) WHERE status NOT IN ('failed', 'rejected');
CREATE UNIQUE INDEX tariffs_version ON tariffs (party_key, version) WHERE version IS NOT NULL;

CREATE TABLE rates (
  id TEXT PRIMARY KEY,
  tariff_id TEXT NOT NULL REFERENCES tariffs(id),
  position INTEGER NOT NULL,
  section TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  room TEXT NOT NULL, -- '' where the rate does not depend on the room
  unit TEXT NOT NULL,
  amount INTEGER, -- in paise
  amount_text TEXT NOT NULL, -- where the rate is not a number, such as "At invoice price"
  stay TEXT NOT NULL,
  includes TEXT NOT NULL,
  source TEXT NOT NULL,
  problem TEXT
);
CREATE INDEX rates_by_tariff ON rates (tariff_id, position);

CREATE TABLE rules (
  id TEXT PRIMARY KEY,
  tariff_id TEXT NOT NULL REFERENCES tariffs(id),
  position INTEGER NOT NULL,
  kind TEXT NOT NULL,
  value TEXT NOT NULL,
  text TEXT NOT NULL, -- the exact wording
  source TEXT NOT NULL
);
CREATE INDEX rules_by_tariff ON rules (tariff_id, position);

CREATE TABLE history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tariff_id TEXT NOT NULL REFERENCES tariffs(id),
  at INTEGER NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('uploaded', 'read', 'failed', 'edited', 'approved', 'rejected', 'ended', 'replaced')),
  detail TEXT NOT NULL
);
CREATE INDEX history_by_tariff ON history (tariff_id, id);

CREATE TRIGGER tariffs_keep BEFORE DELETE ON tariffs
BEGIN SELECT RAISE(ABORT, 'tariffs are never deleted'); END;

CREATE TRIGGER tariffs_start BEFORE INSERT ON tariffs WHEN NEW.status <> 'reading'
BEGIN SELECT RAISE(ABORT, 'a tariff starts as reading'); END;

CREATE TRIGGER tariffs_file BEFORE UPDATE ON tariffs
WHEN NEW.id <> OLD.id OR NEW.file_name <> OLD.file_name OR NEW.file_mime <> OLD.file_mime OR NEW.file_size <> OLD.file_size
  OR NEW.file_sha256 <> OLD.file_sha256 OR NEW.uploaded_by <> OLD.uploaded_by OR NEW.uploaded_at <> OLD.uploaded_at
BEGIN SELECT RAISE(ABORT, 'the original file never changes'); END;

CREATE TRIGGER tariffs_steps BEFORE UPDATE OF status ON tariffs
WHEN NEW.status <> OLD.status AND OLD.status || '>' || NEW.status NOT IN
  ('reading>draft', 'reading>failed', 'draft>approved', 'draft>rejected', 'approved>replaced')
BEGIN SELECT RAISE(ABORT, 'that step is not allowed'); END;

-- After approval only three things may change: an earlier end, being replaced, and the backup time.
CREATE TRIGGER tariffs_locked BEFORE UPDATE ON tariffs
WHEN OLD.status IN ('approved', 'replaced', 'rejected', 'failed') AND (
  NEW.insurer <> OLD.insurer OR NEW.tpa <> OLD.tpa OR NEW.network <> OLD.network OR NEW.hospital <> OLD.hospital
  OR NEW.party_key <> OLD.party_key OR NEW.reference <> OLD.reference OR NEW.valid_from IS NOT OLD.valid_from
  OR NEW.valid_to IS NOT OLD.valid_to OR NEW.version IS NOT OLD.version OR NEW.revision <> OLD.revision
  OR NEW.warnings <> OLD.warnings OR NEW.error IS NOT OLD.error OR NEW.approved_by IS NOT OLD.approved_by
  OR NEW.approved_at IS NOT OLD.approved_at OR (NEW.ends_on IS NOT OLD.ends_on AND NOT (NEW.ends_on < OLD.ends_on AND NEW.ends_on >= OLD.valid_from)))
BEGIN SELECT RAISE(ABORT, 'this tariff is locked'); END;

CREATE TRIGGER tariffs_approval BEFORE UPDATE OF status ON tariffs
WHEN NEW.status = 'approved' AND OLD.status = 'draft'
BEGIN
  SELECT RAISE(ABORT, 'details are missing') WHERE NEW.insurer = '' OR NEW.hospital = '' OR NEW.party_key = ''
    OR NEW.valid_from IS NULL OR NEW.valid_to IS NULL OR NEW.valid_from > NEW.valid_to OR NEW.ends_on IS NOT NEW.valid_to
    OR NEW.version IS NULL OR NEW.approved_by IS NULL OR NEW.approved_at IS NULL;
  SELECT RAISE(ABORT, 'somebody else must approve') WHERE NEW.approved_by = OLD.uploaded_by
    OR EXISTS (SELECT 1 FROM history WHERE tariff_id = OLD.id AND action = 'edited' AND actor = NEW.approved_by);
  SELECT RAISE(ABORT, 'rates need checking') WHERE EXISTS (SELECT 1 FROM rates WHERE tariff_id = OLD.id AND problem IS NOT NULL)
    OR NOT EXISTS (SELECT 1 FROM rates WHERE tariff_id = OLD.id);
  SELECT RAISE(ABORT, 'overlaps another version') WHERE EXISTS (SELECT 1 FROM tariffs t WHERE t.id <> OLD.id AND t.status = 'approved'
    AND t.party_key = NEW.party_key AND t.valid_from <= NEW.ends_on AND t.ends_on >= NEW.valid_from);
END;

CREATE TRIGGER rates_insert BEFORE INSERT ON rates WHEN (SELECT status FROM tariffs WHERE id = NEW.tariff_id) NOT IN ('reading', 'draft')
BEGIN SELECT RAISE(ABORT, 'this tariff is locked'); END;
CREATE TRIGGER rates_update BEFORE UPDATE ON rates WHEN NEW.tariff_id <> OLD.tariff_id OR (SELECT status FROM tariffs WHERE id = OLD.tariff_id) NOT IN ('reading', 'draft')
BEGIN SELECT RAISE(ABORT, 'this tariff is locked'); END;
CREATE TRIGGER rates_delete BEFORE DELETE ON rates WHEN (SELECT status FROM tariffs WHERE id = OLD.tariff_id) NOT IN ('reading', 'draft')
BEGIN SELECT RAISE(ABORT, 'this tariff is locked'); END;

CREATE TRIGGER rules_insert BEFORE INSERT ON rules WHEN (SELECT status FROM tariffs WHERE id = NEW.tariff_id) NOT IN ('reading', 'draft')
BEGIN SELECT RAISE(ABORT, 'this tariff is locked'); END;
CREATE TRIGGER rules_update BEFORE UPDATE ON rules WHEN NEW.tariff_id <> OLD.tariff_id OR (SELECT status FROM tariffs WHERE id = OLD.tariff_id) NOT IN ('reading', 'draft')
BEGIN SELECT RAISE(ABORT, 'this tariff is locked'); END;
CREATE TRIGGER rules_delete BEFORE DELETE ON rules WHEN (SELECT status FROM tariffs WHERE id = OLD.tariff_id) NOT IN ('reading', 'draft')
BEGIN SELECT RAISE(ABORT, 'this tariff is locked'); END;

CREATE TRIGGER history_update BEFORE UPDATE ON history BEGIN SELECT RAISE(ABORT, 'history never changes'); END;
CREATE TRIGGER history_delete BEFORE DELETE ON history BEGIN SELECT RAISE(ABORT, 'history never changes'); END;
