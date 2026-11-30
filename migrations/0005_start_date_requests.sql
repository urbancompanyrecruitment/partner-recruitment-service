ALTER TABLE recruiter_locks ADD COLUMN requested_start_date DATE NULL;

ALTER TABLE partner_notifications DROP CONSTRAINT ck_partner_notifications_type;

ALTER TABLE partner_notifications ADD CONSTRAINT ck_partner_notifications_type CHECK (type IN ('verified', 'placement', 'start_date'));
