-- MySQL-only (db-migration 스킬에서 Supabase 전환 시 이 두 줄은 제거한다)
CREATE DATABASE IF NOT EXISTS smart_control
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE smart_control;

-- 1. 디바이스 메타데이터 및 목표/현재 상태 관리 테이블
CREATE TABLE IF NOT EXISTS devices (
  id VARCHAR(50) PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  kind VARCHAR(30) NOT NULL,
  desired_state VARCHAR(30) NULL,   -- 대시보드/트리거가 지정한 목표 상태
  current_state VARCHAR(30) NULL,   -- 파이(또는 Mock)가 보고한 실제 상태
  desired_value JSON NULL,          -- on/off로 안 되는 값 (부저 주파수, 볼륨 등)
  current_value JSON NULL,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 2. 센서 측정치 기록 테이블
CREATE TABLE IF NOT EXISTS sensor_readings (
  id INT AUTO_INCREMENT PRIMARY KEY, -- MySQL-only
  device_id VARCHAR(50) NOT NULL,
  value FLOAT NULL,
  unit VARCHAR(20) NULL,
  value_json JSON NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
);

-- 3. 디바이스 제어 이력 로그 테이블
CREATE TABLE IF NOT EXISTS control_log (
  id INT AUTO_INCREMENT PRIMARY KEY, -- MySQL-only
  device_id VARCHAR(50) NOT NULL,
  action VARCHAR(50) NOT NULL,
  value JSON NULL,
  actor VARCHAR(50) NOT NULL, -- 'user' or 'device' or 'system' or 'trigger'
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
);


-- 4. 영상인식 이벤트 로그 테이블
CREATE TABLE IF NOT EXISTS vision_events (
  id INT AUTO_INCREMENT PRIMARY KEY, -- MySQL-only
  event_type VARCHAR(50) NOT NULL,
  detected BOOLEAN NOT NULL,
  count INT DEFAULT 0,
  confidence FLOAT NULL,
  label VARCHAR(50) NULL,           -- 좌석 또는 감지 상태 라벨 (예: 'SEAT_01')
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 5. 앱 설정 테이블 (서버 재시작 후에도 유지되어야 하는 값)
CREATE TABLE IF NOT EXISTS app_settings (
  setting_key VARCHAR(50) PRIMARY KEY,
  setting_value JSON NULL,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- 오늘로그 앱. 시간은 UTC, 날짜 집계는 QR의 study_date(KST)를 사용한다.
CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(40) PRIMARY KEY,
  email VARCHAR(254) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  name VARCHAR(100) NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
) ENGINE=InnoDB;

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
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS detection_logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  session_id VARCHAR(40) NOT NULL,
  time DATETIME(6) NOT NULL,
  type VARCHAR(16) NOT NULL,
  FOREIGN KEY (session_id) REFERENCES study_sessions(id) ON DELETE CASCADE,
  INDEX idx_detection_session_time (session_id, time)
) ENGINE=InnoDB;

-- QR temporary results; timestamps are UTC.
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
    ) ENGINE=InnoDB;
