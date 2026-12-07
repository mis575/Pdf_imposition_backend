import express from "express";
import { askAiCopilot, recommendForJob } from "../controllers/ai.controller.js";

const router = express.Router();

router.post("/ask", askAiCopilot);
router.post("/recommend", recommendForJob);

export default router;
