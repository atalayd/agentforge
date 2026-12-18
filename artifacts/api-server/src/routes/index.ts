import { Router, type IRouter } from "express";
import healthRouter from "./health";
import meRouter from "./me";
import agentsRouter from "./agents";
import workflowsRouter from "./workflows";
import runsRouter from "./runs";
import triggersRouter from "./triggers";
import hooksRouter from "./hooks";
import shareRouter from "./share";
import diffRouter from "./diff";
import credentialsRouter from "./credentials";
import templatesRouter from "./templates";
import invitesRouter from "./invites";
import adminRouter from "./admin";

const router: IRouter = Router();

router.use(healthRouter);
router.use(meRouter);
router.use(agentsRouter);
router.use(workflowsRouter);
router.use(runsRouter);
router.use(triggersRouter);
router.use(hooksRouter);
router.use(shareRouter);
router.use(diffRouter);
router.use(credentialsRouter);
router.use(templatesRouter);
router.use(invitesRouter);
router.use(adminRouter);

export default router;
