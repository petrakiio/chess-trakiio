ALTER TABLE `Game`
  ADD COLUMN `trainerMode` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `trainerPlayerRating` INTEGER NOT NULL DEFAULT 1200,
  ADD COLUMN `trainerDetail` VARCHAR(191) NOT NULL DEFAULT 'STANDARD',
  ADD COLUMN `trainerHintFrequency` VARCHAR(191) NOT NULL DEFAULT 'OCCASIONAL',
  ADD COLUMN `trainerShowEvaluation` BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE `GameTrainerAnalysis` (
  `id` VARCHAR(191) NOT NULL,
  `gameId` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NOT NULL,
  `ply` INTEGER NOT NULL,
  `status` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
  `category` VARCHAR(191) NOT NULL DEFAULT 'calculation',
  `classification` VARCHAR(191) NOT NULL DEFAULT 'pending',
  `playerMove` BOOLEAN NOT NULL DEFAULT false,
  `analysisJson` LONGTEXT NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `GameTrainerAnalysis_gameId_ply_key`(`gameId`, `ply`),
  INDEX `GameTrainerAnalysis_userId_createdAt_idx`(`userId`, `createdAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `GameTrainerAnalysis`
  ADD CONSTRAINT `GameTrainerAnalysis_gameId_fkey`
  FOREIGN KEY (`gameId`) REFERENCES `Game`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `GameTrainerAnalysis_userId_fkey`
  FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
