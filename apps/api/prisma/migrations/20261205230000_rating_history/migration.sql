CREATE TABLE `RatingHistory` (
  `id` VARCHAR(191) NOT NULL,
  `gameId` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NOT NULL,
  `mode` ENUM('CLASSIC', 'RAPID', 'AI') NOT NULL,
  `ratingBefore` INTEGER NOT NULL,
  `ratingAfter` INTEGER NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `RatingHistory_gameId_userId_key`(`gameId`, `userId`),
  INDEX `RatingHistory_userId_createdAt_idx`(`userId`, `createdAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `RatingHistory` ADD CONSTRAINT `RatingHistory_gameId_fkey`
  FOREIGN KEY (`gameId`) REFERENCES `Game`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `RatingHistory` ADD CONSTRAINT `RatingHistory_userId_fkey`
  FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
