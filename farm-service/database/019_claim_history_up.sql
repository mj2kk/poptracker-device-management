CREATE TABLE IF NOT EXISTS device_claim_history (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    observed_at DATETIME(6) NOT NULL,
    source ENUM('farm','nginx') NOT NULL,
    http_method VARCHAR(16) CHARACTER SET ascii NOT NULL,
    http_status SMALLINT UNSIGNED NOT NULL,
    outcome VARCHAR(64) CHARACTER SET ascii NOT NULL,
    device_id CHAR(36) CHARACTER SET ascii NULL,
    device_online BOOLEAN NULL,
    request_json JSON NULL,
    request_filtered BOOLEAN NULL,
    task_id CHAR(36) CHARACTER SET ascii NULL,
    attempt_id CHAR(36) CHARACTER SET ascii NULL,
    task_type VARCHAR(40) CHARACTER SET ascii NULL,
    legacy_key BINARY(32) NULL,
    UNIQUE KEY unique_legacy_claim (legacy_key),
    INDEX device_time (device_id,observed_at,id),
    INDEX history_time (observed_at,id)
) ENGINE=InnoDB;
