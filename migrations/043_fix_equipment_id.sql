-- Restore the primary key and auto-increment expected by the Equipment model.
ALTER TABLE equipment
  MODIFY COLUMN id INT NOT NULL,
  ADD PRIMARY KEY (id);

ALTER TABLE equipment
  MODIFY COLUMN id INT NOT NULL AUTO_INCREMENT;
