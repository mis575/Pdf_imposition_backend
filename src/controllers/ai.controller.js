import { askPrepressCopilot, analyzeJobContext } from "../services/prepressRag.service.js";

export const askAiCopilot = async (req, res) => {
    try {
        const { question, jobContext } = req.body || {};
        if (!question || typeof question !== "string" || !question.trim()) {
            return res.status(400).json({
                success: false,
                message: "Please provide a prepress question."
            });
        }

        const result = await askPrepressCopilot(question.trim(), jobContext || {});
        return res.status(200).json({
            success: true,
            ...result
        });
    } catch (error) {
        console.error("AI Copilot Error:", error);
        return res.status(500).json({
            success: false,
            message: error.message || "Failed to process prepress query."
        });
    }
};

export const recommendForJob = async (req, res) => {
    try {
        const { jobContext } = req.body || {};
        const recommendations = analyzeJobContext(jobContext || {});
        return res.status(200).json({
            success: true,
            recommendations
        });
    } catch (error) {
        console.error("AI Recommend Error:", error);
        return res.status(500).json({
            success: false,
            message: error.message || "Failed to analyze job."
        });
    }
};
