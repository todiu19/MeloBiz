import { Router } from "express";
import {
  createLocationController,
  getAccountOverviewController,
  listLocationsController,
  updateBusinessController,
  updateProfileController,
} from "../controllers/account.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";

export const accountRouter = Router();

accountRouter.use(requireAuth);
accountRouter.get("/overview", getAccountOverviewController);
accountRouter.patch("/profile", updateProfileController);
accountRouter.patch("/business", updateBusinessController);
accountRouter.get("/locations", listLocationsController);
accountRouter.post("/locations", createLocationController);
