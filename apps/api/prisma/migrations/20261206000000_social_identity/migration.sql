-- AlterTable
ALTER TABLE `User` ADD COLUMN `privacyAcceptedAt` DATETIME(3) NULL,
    ADD COLUMN `termsAcceptedAt` DATETIME(3) NULL,
    MODIFY `passwordHash` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `PlayerProfile` ADD COLUMN `bio` VARCHAR(280) NULL,
    ADD COLUMN `country` VARCHAR(2) NULL,
    ADD COLUMN `displayName` VARCHAR(191) NULL,
    ADD COLUMN `language` VARCHAR(191) NOT NULL DEFAULT 'pt-BR',
    ADD COLUMN `profileComplete` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `timezone` VARCHAR(191) NOT NULL DEFAULT 'America/Sao_Paulo';

-- AlterTable
ALTER TABLE `Game` ADD COLUMN `incrementMs` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `isPrivate` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `rated` BOOLEAN NOT NULL DEFAULT false,
    MODIFY `mode` ENUM('CLASSIC', 'RAPID', 'AI', 'UNTIMED') NOT NULL;

-- AlterTable
ALTER TABLE `RatingHistory` MODIFY `mode` ENUM('CLASSIC', 'RAPID', 'AI', 'UNTIMED') NOT NULL;

-- CreateTable
CREATE TABLE `UserProvider` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `provider` ENUM('GOOGLE', 'DISCORD', 'GITHUB', 'APPLE') NOT NULL,
    `providerAccountId` VARCHAR(191) NOT NULL,
    `email` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `UserProvider_userId_idx`(`userId`),
    UNIQUE INDEX `UserProvider_provider_providerAccountId_key`(`provider`, `providerAccountId`),
    UNIQUE INDEX `UserProvider_userId_provider_key`(`userId`, `provider`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `UserPrivacy` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `profilePublic` BOOLEAN NOT NULL DEFAULT true,
    `showCountry` BOOLEAN NOT NULL DEFAULT true,
    `showStatistics` BOOLEAN NOT NULL DEFAULT true,
    `showGameHistory` BOOLEAN NOT NULL DEFAULT true,
    `allowFriendRequests` BOOLEAN NOT NULL DEFAULT true,
    `allowGameInvitations` BOOLEAN NOT NULL DEFAULT true,
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `UserPrivacy_userId_key`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `UserNotificationPreference` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `inApp` BOOLEAN NOT NULL DEFAULT true,
    `email` BOOLEAN NOT NULL DEFAULT false,
    `friendRequests` BOOLEAN NOT NULL DEFAULT true,
    `gameInvitations` BOOLEAN NOT NULL DEFAULT true,
    `performanceReports` BOOLEAN NOT NULL DEFAULT true,
    `trainingReminders` BOOLEAN NOT NULL DEFAULT false,
    `friendOnline` BOOLEAN NOT NULL DEFAULT false,
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `UserNotificationPreference_userId_key`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `FriendRequest` (
    `id` VARCHAR(191) NOT NULL,
    `senderId` VARCHAR(191) NOT NULL,
    `receiverId` VARCHAR(191) NOT NULL,
    `status` ENUM('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELED') NOT NULL DEFAULT 'PENDING',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `FriendRequest_receiverId_status_createdAt_idx`(`receiverId`, `status`, `createdAt`),
    INDEX `FriendRequest_senderId_status_createdAt_idx`(`senderId`, `status`, `createdAt`),
    UNIQUE INDEX `FriendRequest_senderId_receiverId_key`(`senderId`, `receiverId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Friendship` (
    `id` VARCHAR(191) NOT NULL,
    `userLowId` VARCHAR(191) NOT NULL,
    `userHighId` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `Friendship_userHighId_createdAt_idx`(`userHighId`, `createdAt`),
    UNIQUE INDEX `Friendship_userLowId_userHighId_key`(`userLowId`, `userHighId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Notification` (
    `id` VARCHAR(191) NOT NULL,
    `recipientId` VARCHAR(191) NOT NULL,
    `type` ENUM('FRIEND_REQUEST', 'FRIEND_ACCEPTED', 'GAME_INVITATION', 'GAME_INVITATION_ACCEPTED', 'GAME_INVITATION_DECLINED', 'GAME_INVITATION_EXPIRED', 'FRIEND_ONLINE') NOT NULL,
    `title` VARCHAR(120) NOT NULL,
    `body` VARCHAR(500) NOT NULL,
    `resourceId` VARCHAR(191) NULL,
    `readAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `Notification_recipientId_readAt_createdAt_idx`(`recipientId`, `readAt`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `GameInvitation` (
    `id` VARCHAR(191) NOT NULL,
    `senderId` VARCHAR(191) NOT NULL,
    `recipientId` VARCHAR(191) NOT NULL,
    `status` ENUM('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELED', 'EXPIRED') NOT NULL DEFAULT 'PENDING',
    `mode` ENUM('CLASSIC', 'RAPID', 'AI', 'UNTIMED') NOT NULL,
    `timeMs` INTEGER NOT NULL,
    `incrementMs` INTEGER NOT NULL DEFAULT 0,
    `senderColor` VARCHAR(191) NOT NULL DEFAULT 'random',
    `message` VARCHAR(280) NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `gameId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `GameInvitation_gameId_key`(`gameId`),
    INDEX `GameInvitation_recipientId_status_expiresAt_idx`(`recipientId`, `status`, `expiresAt`),
    INDEX `GameInvitation_senderId_status_expiresAt_idx`(`senderId`, `status`, `expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `UserProvider` ADD CONSTRAINT `UserProvider_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `UserPrivacy` ADD CONSTRAINT `UserPrivacy_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `UserNotificationPreference` ADD CONSTRAINT `UserNotificationPreference_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `FriendRequest` ADD CONSTRAINT `FriendRequest_senderId_fkey` FOREIGN KEY (`senderId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `FriendRequest` ADD CONSTRAINT `FriendRequest_receiverId_fkey` FOREIGN KEY (`receiverId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Friendship` ADD CONSTRAINT `Friendship_userLowId_fkey` FOREIGN KEY (`userLowId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Friendship` ADD CONSTRAINT `Friendship_userHighId_fkey` FOREIGN KEY (`userHighId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Notification` ADD CONSTRAINT `Notification_recipientId_fkey` FOREIGN KEY (`recipientId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `GameInvitation` ADD CONSTRAINT `GameInvitation_senderId_fkey` FOREIGN KEY (`senderId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `GameInvitation` ADD CONSTRAINT `GameInvitation_recipientId_fkey` FOREIGN KEY (`recipientId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `GameInvitation` ADD CONSTRAINT `GameInvitation_gameId_fkey` FOREIGN KEY (`gameId`) REFERENCES `Game`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

