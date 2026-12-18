import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";
import { databaseMode } from "@workspace/db";
import { demoMode } from "../lib/ai";
import { authMode } from "../middlewares/auth";

const router: IRouter = Router();

router.get("/healthz", (_req, res) => {
  const data = HealthCheckResponse.parse({ status: "ok" });
  res.json(data);
});

// Lets the web app label demo data and hide sign-out in local mode.
router.get("/status", (_req, res) => {
  res.json({ demo: demoMode, auth: authMode, database: databaseMode });
});

export default router;
