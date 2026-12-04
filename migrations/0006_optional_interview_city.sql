ALTER TABLE partners ALTER COLUMN interview_city_key DROP NOT NULL;

UPDATE interview_slots
SET instructions = 'Arrive 15 minutes early. Bring your passport. You will do a cleaning test so please wear comfortable clothes.',
    updated_at = LOCALTIMESTAMP(3);
