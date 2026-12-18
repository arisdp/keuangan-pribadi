import express from "express";
import { coreAnalyticsRouter } from "./ai/coreAnalyticsRoutes";
import { reportingAndAnomalyRouter } from "./ai/reportingAndAnomalyRoutes";
import { planningAndDebtRouter } from "./ai/planningAndDebtRoutes";

export const aiRouter = express.Router();

// Modularized Gemini AI routes:
// 1. Core analytics, trends, natural language parser & category cleanup
aiRouter.use(coreAnalyticsRouter);
// 2. Income statement summary, savings/yield projections & anomaly insights/chat
aiRouter.use(reportingAndAnomalyRouter);
// 3. Budget projection, financial insights, goal tracker & debt/refinancing advisors
aiRouter.use(planningAndDebtRouter);
