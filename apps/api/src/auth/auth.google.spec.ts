import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';

describe('AuthService Google OIDC', () => {
  const prisma = {
    user: { findUnique: jest.fn(), create: jest.fn() },
    userProvider: { findUnique: jest.fn(), deleteMany: jest.fn() },
    userSession: { create: jest.fn() },
  } as unknown as PrismaService;
  const service = new AuthService(prisma);
  let verifyIdToken: jest.SpyInstance;
  const previousGoogleClientId = process.env.GOOGLE_CLIENT_ID;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.GOOGLE_CLIENT_ID = 'configured-google-client';
    verifyIdToken = jest.spyOn(OAuth2Client.prototype, 'verifyIdToken');
    verifyIdToken.mockResolvedValue({
      getPayload: () => ({
        sub: 'google-subject',
        email: 'player@example.test',
        email_verified: true,
        nonce: 'expected-nonce',
      }),
    } as never);
    (prisma.userProvider.findUnique as jest.Mock).mockResolvedValue({ userId: 'player-id' });
    (prisma.userSession.create as jest.Mock).mockResolvedValue({ id: 'session-id' });
  });

  afterEach(() => {
    verifyIdToken.mockRestore();
    if (previousGoogleClientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = previousGoogleClientId;
  });

  it('creates a platform session only for a valid Google token with the expected nonce', async () => {
    const session = await service.loginWithGoogle('signed-google-token', 'expected-nonce');

    expect(verifyIdToken).toHaveBeenCalledWith({
      idToken: 'signed-google-token',
      audience: 'configured-google-client',
    });
    expect(prisma.userSession.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ userId: 'player-id' }),
    }));
    expect(session.accessToken).toEqual(expect.any(String));
    expect(session.refreshToken).toEqual(expect.any(String));
  });

  it('rejects a Google ID token with a mismatched nonce', async () => {
    await expect(service.loginWithGoogle('signed-google-token', 'another-nonce'))
      .rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.userProvider.findUnique).not.toHaveBeenCalled();
  });

  it('creates a passwordless account from a verified, previously unlinked identity', async () => {
    (prisma.userProvider.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.user.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.user.create as jest.Mock).mockResolvedValue({ id: 'new-player' });
    (verifyIdToken as jest.Mock).mockResolvedValue({
      getPayload: () => ({
        sub: 'google-subject',
        email: 'player@example.test',
        email_verified: true,
        nonce: 'expected-nonce',
        name: 'New Player',
        picture: 'https://example.test/avatar.jpg',
      }),
    });

    await service.loginWithGoogle('signed-google-token', 'expected-nonce');

    expect(prisma.user.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        email: 'player@example.test',
        emailVerified: true,
        profile: { create: expect.objectContaining({ displayName: 'New Player' }) },
        providers: {
          create: expect.objectContaining({
            provider: 'GOOGLE',
            providerAccountId: 'google-subject',
          }),
        },
      }),
    }));
  });

  it('prevents unlinking the only login method', async () => {
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({
      passwordHash: null,
      providers: [{ provider: 'GOOGLE' }],
    });

    await expect(service.unlinkGoogle('player-id')).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.userProvider.deleteMany).not.toHaveBeenCalled();
  });

  it('fails explicitly when Google authentication is not configured', async () => {
    delete process.env.GOOGLE_CLIENT_ID;

    await expect(service.loginWithGoogle('signed-google-token', 'expected-nonce'))
      .rejects.toThrow('Login Google não configurado');
    expect(verifyIdToken).not.toHaveBeenCalled();
  });
});
