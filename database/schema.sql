BEGIN;

CREATE TABLE IF NOT EXISTS administrators (
  id            SERIAL PRIMARY KEY,
  username      VARCHAR(80) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  session_id       TEXT PRIMARY KEY,
  administrator_id INTEGER NOT NULL REFERENCES administrators(id) ON DELETE CASCADE,
  ip_address       VARCHAR(45),
  user_agent       VARCHAR(500),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at       TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS students (
  id                     SERIAL PRIMARY KEY,
  student_name           VARCHAR(200) NOT NULL,
  seat_number            VARCHAR(16) NOT NULL,
  academic_year          VARCHAR(20) NOT NULL,
  governorate            VARCHAR(100) NOT NULL,
  school_name            VARCHAR(200) NOT NULL,
  educational_department VARCHAR(50)  NOT NULL,
  total_score            NUMERIC(8,2) NOT NULL DEFAULT 0,
  maximum_score          NUMERIC(8,2) NOT NULL DEFAULT 0,
  percentage             NUMERIC(5,2) NOT NULL DEFAULT 0,
  result_status          VARCHAR(30)  NOT NULL,
  is_published           BOOLEAN NOT NULL DEFAULT FALSE,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT students_seat_year_unique UNIQUE (seat_number, academic_year),
  CONSTRAINT students_scores_check CHECK (total_score >= 0 AND maximum_score > 0 AND total_score <= maximum_score),
  CONSTRAINT students_percentage_check CHECK (percentage >= 0 AND percentage <= 100)
);

CREATE TABLE IF NOT EXISTS subjects (
  id             SERIAL PRIMARY KEY,
  student_id     INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  subject_name   VARCHAR(100) NOT NULL,
  score          NUMERIC(6,2) NOT NULL,
  maximum_score  NUMERIC(6,2) NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT subjects_scores_check CHECK (score >= 0 AND maximum_score > 0 AND score <= maximum_score)
);

CREATE TABLE IF NOT EXISTS import_history (
  id                SERIAL PRIMARY KEY,
  administrator_id  INTEGER NOT NULL REFERENCES administrators(id) ON DELETE CASCADE,
  file_type         VARCHAR(10) NOT NULL,
  total_rows        INTEGER NOT NULL DEFAULT 0,
  successful_rows   INTEGER NOT NULL DEFAULT 0,
  failed_rows       INTEGER NOT NULL DEFAULT 0,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT import_history_type_check CHECK (file_type IN ('xml', 'pdf', 'csv', 'xlsx'))
);

CREATE TABLE IF NOT EXISTS audit_log (
  id                SERIAL PRIMARY KEY,
  administrator_id  INTEGER REFERENCES administrators(id) ON DELETE SET NULL,
  action            VARCHAR(60) NOT NULL,
  target_type       VARCHAR(40),
  target_id         INTEGER,
  metadata          JSONB,
  ip_address        VARCHAR(45),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_administrators_updated_at ON administrators;
CREATE TRIGGER trg_administrators_updated_at
  BEFORE UPDATE ON administrators
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_students_updated_at ON students;
CREATE TRIGGER trg_students_updated_at
  BEFORE UPDATE ON students
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMIT;
