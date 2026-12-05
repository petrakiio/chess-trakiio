ALTER TABLE `TrainingAttempt`
  ADD COLUMN `sourceGameId` VARCHAR(191) NULL,
  ADD COLUMN `sourcePly` INTEGER NULL,
  ADD INDEX `TrainingAttempt_userId_sourceGameId_sourcePly_correct_idx`
    (`userId`, `sourceGameId`, `sourcePly`, `correct`);
