import { Router } from "express";
import { lookupLicenseController } from "../controllers/license.controller.js";
import { createRateLimiter } from "../middleware/security.middleware.js";

const licenseLookupLimiter = createRateLimiter({
  keyPrefix: "license-lookup",
  max: 30,
  windowSeconds: 60,
  message: "Bạn tra cứu quá nhanh. Vui lòng thử lại sau 1 phút.",
});

export const licenseRouter = Router();

licenseRouter.post("/lookup", licenseLookupLimiter, lookupLicenseController);
