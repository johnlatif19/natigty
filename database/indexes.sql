BEGIN;

CREATE INDEX IF NOT EXISTS idx_students_seat_published
  ON students (seat_number, is_published);

CREATE INDEX IF NOT EXISTS idx_students_published_created
  ON students (is_published, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_students_year
  ON students (academic_year);

CREATE INDEX IF NOT EXISTS idx_students_name_trgm
  ON students USING gin (student_name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_students_governorate
  ON students (governorate);

CREATE INDEX IF NOT EXISTS idx_students_department
  ON students (educational_department);

CREATE INDEX IF NOT EXISTS idx_subjects_student
  ON subjects (student_id);

CREATE INDEX IF NOT EXISTS idx_admin_sessions_admin
  ON admin_sessions (administrator_id);

CREATE INDEX IF NOT EXISTS idx_admin_sessions_expires
  ON admin_sessions (expires_at);

CREATE INDEX IF NOT EXISTS idx_import_history_admin
  ON import_history (administrator_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_log_admin
  ON audit_log (administrator_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_log_action
  ON audit_log (action, created_at DESC);

COMMIT;
