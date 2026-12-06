import type { NextFunction, Request, Response } from "express";
import { AppError } from "../errors/app-error";
import { authService, isSessionValid } from "../services/identity/auth.service";
import { userRepository } from "../repositories/identity/user.repository";
import { marketingBlogIntegrationCredentialService } from "../services/marketing/marketing-blog-integration-credential.service";
import { assertMarketingBlogIntegrationApiEnabled } from "../utils/marketing/marketing-blog-integration-api";
import {
  marketingBlogCredentialActor,
  marketingBlogHumanActor,
  type MarketingBlogActor,
} from "../types/marketing-blog-actor";

declare module "express-serve-static-core" {
  interface Request {
    marketingBlogActor?: MarketingBlogActor;
  }
}

const readBearer = (req: Request): string | null => {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    return null;
  }
  const token = header.slice("Bearer ".length).trim();
  return token || null;
};

const readIntegrationKey = (req: Request): string | null => {
  const headerKey = req.header("X-Marketing-Blog-Api-Key")?.trim();
  if (headerKey) {
    return headerKey;
  }
  const bearer = readBearer(req);
  if (bearer?.startsWith("mblog_")) {
    return bearer;
  }
  return null;
};

export const authenticateMarketingBlog = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  void (async () => {
    try {
      const integrationKey = readIntegrationKey(req);
      if (integrationKey) {
        assertMarketingBlogIntegrationApiEnabled();
        const auth = await marketingBlogIntegrationCredentialService.authenticateRawApiKey(
          integrationKey,
        );
        req.marketingBlogActor = marketingBlogCredentialActor(
          auth.credentialId,
          auth.integrationIdentityId,
        );
        next();
        return;
      }

      const token = readBearer(req);
      if (!token) {
        res.status(401).json({
          error: { code: "UNAUTHORIZED", message: "Autenticación requerida." },
        });
        return;
      }

      const payload = authService.verifyToken(token);
      const user = await userRepository.findById(payload.userId);
      if (!user || !isSessionValid(user, payload.tokenVersion)) {
        res.status(401).json({
          error: { code: "INVALID_TOKEN", message: "Token inválido o expirado." },
        });
        return;
      }
      req.auth = {
        userId: user.id,
        email: user.email,
        role: user.role,
        tokenVersion: payload.tokenVersion,
      };
      req.marketingBlogActor = marketingBlogHumanActor(user.id);
      next();
    } catch (error) {
      if (error instanceof AppError) {
        res.status(error.statusCode).json({
          error: { code: error.code, message: error.message },
        });
        return;
      }
      next(error);
    }
  })();
};

export const requireMarketingBlogActor = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  if (!req.marketingBlogActor) {
    res.status(401).json({
      error: { code: "UNAUTHORIZED", message: "Autenticación requerida." },
    });
    return;
  }
  next();
};