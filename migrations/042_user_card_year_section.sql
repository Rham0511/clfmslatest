ALTER TABLE users
  ADD COLUMN card_no VARCHAR(255) NULL AFTER student_number,
  ADD COLUMN year_section VARCHAR(255) NULL AFTER section,
  ADD UNIQUE KEY users_card_no_unique (card_no);
