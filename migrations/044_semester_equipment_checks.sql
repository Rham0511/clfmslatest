CREATE TABLE IF NOT EXISTS `semester_checks` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `checkCode` VARCHAR(40) NOT NULL,
  `campusId` VARCHAR(255) NOT NULL,
  `academicYear` VARCHAR(20) NOT NULL,
  `semester` VARCHAR(20) NOT NULL,
  `startDate` DATE NOT NULL,
  `endDate` DATE NOT NULL,
  `checkingType` VARCHAR(30) NOT NULL DEFAULT 'full_inventory',
  `frequency` VARCHAR(20) NOT NULL DEFAULT 'once',
  `scheduledDates` JSON NULL,
  `notes` TEXT NULL,
  `status` VARCHAR(20) NOT NULL DEFAULT 'upcoming',
  `createdBy` INT NOT NULL,
  `createdByName` VARCHAR(255) NULL,
  `createdAt` DATETIME NOT NULL,
  `updatedAt` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_semester_checks_check_code` (`checkCode`),
  UNIQUE KEY `semester_check_term_unique` (`campusId`, `academicYear`, `semester`),
  KEY `semester_check_campus_dates` (`campusId`, `startDate`, `endDate`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `semester_check_labs` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `semesterCheckId` INT NOT NULL,
  `labKey` VARCHAR(120) NOT NULL,
  `labName` VARCHAR(150) NOT NULL,
  `roomNumber` VARCHAR(80) NULL,
  `equipmentExpected` INT NOT NULL DEFAULT 0,
  `status` VARCHAR(20) NOT NULL DEFAULT 'not_started',
  `targetDate` DATE NULL,
  `completedAt` DATETIME NULL,
  `createdAt` DATETIME NOT NULL,
  `updatedAt` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `semester_check_lab_unique` (`semesterCheckId`, `labKey`),
  KEY `semester_check_lab_status` (`semesterCheckId`, `status`),
  CONSTRAINT `fk_semester_check_labs_cycle`
    FOREIGN KEY (`semesterCheckId`) REFERENCES `semester_checks` (`id`)
    ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `semester_check_items` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `semesterCheckId` INT NOT NULL,
  `semesterCheckLabId` INT NOT NULL,
  `equipmentId` INT NOT NULL,
  `equipmentCode` VARCHAR(100) NULL,
  `equipmentName` VARCHAR(255) NOT NULL,
  `category` VARCHAR(120) NULL,
  `serialNumber` VARCHAR(100) NULL,
  `setId` VARCHAR(50) NULL,
  `expectedLocation` VARCHAR(255) NULL,
  `result` VARCHAR(20) NULL,
  `conditionAfter` VARCHAR(20) NULL,
  `checkedBy` INT NULL,
  `checkedAt` DATETIME NULL,
  `createdAt` DATETIME NOT NULL,
  `updatedAt` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `semester_check_equipment_unique` (`semesterCheckId`, `equipmentId`),
  KEY `semester_check_item_lab_result` (`semesterCheckLabId`, `result`),
  CONSTRAINT `fk_semester_check_items_cycle`
    FOREIGN KEY (`semesterCheckId`) REFERENCES `semester_checks` (`id`)
    ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT `fk_semester_check_items_lab`
    FOREIGN KEY (`semesterCheckLabId`) REFERENCES `semester_check_labs` (`id`)
    ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
