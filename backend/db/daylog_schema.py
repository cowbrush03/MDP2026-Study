"""기존 DB에도 추가할 수 있는 오늘로그 테이블 정의 (init.sql과 동일)."""
DAYLOG_TABLES = (
    """
    CREATE TABLE IF NOT EXISTS users (
      id VARCHAR(40) PRIMARY KEY,
      email VARCHAR(254) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      name VARCHAR(100) NOT NULL,
      created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
    ) ENGINE=InnoDB
    """,
    """
    CREATE TABLE IF NOT EXISTS study_sessions (
      id VARCHAR(40) PRIMARY KEY,
      user_id VARCHAR(40) NOT NULL,
      study_date DATE NOT NULL,
      start_time DATETIME(6) NOT NULL,
      end_time DATETIME(6) NOT NULL,
      total_study_seconds BIGINT NOT NULL,
      drowsiness_count BIGINT NOT NULL,
      posture_warning_count BIGINT NOT NULL,
      created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      INDEX idx_sessions_user_date (user_id, study_date, start_time)
    ) ENGINE=InnoDB
    """,
    """
    CREATE TABLE IF NOT EXISTS detection_logs (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      session_id VARCHAR(40) NOT NULL,
      time DATETIME(6) NOT NULL,
      type VARCHAR(16) NOT NULL,
      FOREIGN KEY (session_id) REFERENCES study_sessions(id) ON DELETE CASCADE,
      INDEX idx_detection_session_time (session_id, time)
    ) ENGINE=InnoDB
    """,
    """
    CREATE TABLE IF NOT EXISTS pending_study_results (
      result_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
      creation_id CHAR(36) NOT NULL UNIQUE,
      payload_json JSON NULL,
      payload_hash CHAR(64) NOT NULL,
      expires_at DATETIME(6) NOT NULL,
      claimed_at DATETIME(6) NULL,
      claimed_user_id VARCHAR(40) NULL,
      session_id VARCHAR(40) NULL,
      FOREIGN KEY (claimed_user_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (session_id) REFERENCES study_sessions(id) ON DELETE SET NULL,
      INDEX idx_pending_expiry (expires_at)
    ) ENGINE=InnoDB
    """,
)
