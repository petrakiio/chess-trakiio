CREATE TABLE `BoardPreferences` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `theme` VARCHAR(16) NOT NULL DEFAULT 'classic',
    `pieceSet` VARCHAR(16) NOT NULL DEFAULT 'unicode',
    `animationSpeedMs` INTEGER NOT NULL DEFAULT 180,
    `coordinates` BOOLEAN NOT NULL DEFAULT true,
    `moveEffects` BOOLEAN NOT NULL DEFAULT true,
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `BoardPreferences_userId_key`(`userId`),
    PRIMARY KEY (`id`),
    CONSTRAINT `BoardPreferences_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
