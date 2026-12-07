import { PREPRESS_KNOWLEDGE_BASE } from "../data/prepressKnowledgeBase.js";

const STOP_WORDS = new Set([
    "a", "an", "the", "is", "are", "was", "were", "be", "to", "of", "and", "or",
    "in", "on", "at", "for", "with", "how", "what", "why", "when", "should", "can",
    "do", "does", "i", "my", "this", "that", "it", "use", "using", "make"
]);

function tokenize(text = "") {
    return String(text)
        .toLowerCase()
        .replace(/[^a-z0-9.°]+/g, " ")
        .split(/\s+/)
        .filter((t) => t.length > 1 && !STOP_WORDS.has(t));
}

/**
 * Hybrid BM25 + tag-weighted RAG retriever over the Prepress Knowledge Base.
 */
export function retrievePrepressDocs(query, topK = 3) {
    const qTokens = tokenize(query);
    if (qTokens.length === 0) {
        return PREPRESS_KNOWLEDGE_BASE.slice(0, topK).map((doc) => ({ ...doc, score: 1 }));
    }

    const avgLen =
        PREPRESS_KNOWLEDGE_BASE.reduce((acc, d) => acc + tokenize(`${d.title} ${d.content}`).length, 0) /
        PREPRESS_KNOWLEDGE_BASE.length;
    const k1 = 1.5;
    const b = 0.75;

    const scored = PREPRESS_KNOWLEDGE_BASE.map((doc) => {
        const docTokens = tokenize(`${doc.title} ${doc.category} ${doc.content}`);
        const tfMap = new Map();
        for (const t of docTokens) tfMap.set(t, (tfMap.get(t) || 0) + 1);

        let score = 0;
        for (const qt of qTokens) {
            const tf = tfMap.get(qt) || 0;
            if (tf > 0) {
                const idf = Math.log(1 + PREPRESS_KNOWLEDGE_BASE.length / (1 + PREPRESS_KNOWLEDGE_BASE.filter((d) => `${d.title} ${d.content}`.toLowerCase().includes(qt)).length));
                const num = tf * (k1 + 1);
                const den = tf + k1 * (1 - b + b * (docTokens.length / avgLen));
                score += idf * (num / den);
            }
            if (doc.tags.some((tag) => tag.includes(qt) || qt.includes(tag))) {
                score += 1.6;
            }
            if (doc.title.toLowerCase().includes(qt)) {
                score += 1.2;
            }
        }
        return { ...doc, score: Math.round(score * 100) / 100 };
    });

    scored.sort((a, bScore) => bScore.score - a.score);
    const filtered = scored.filter((d) => d.score > 0);
    return (filtered.length > 0 ? filtered : PREPRESS_KNOWLEDGE_BASE).slice(0, topK);
}

/**
 * Inspects the active job/imposition context and returns deterministic,
 * actionable prepress recommendations with 1-click preset actions.
 */
export function analyzeJobContext(jobContext = {}) {
    const recommendations = [];
    const effW = Number(jobContext.effW) || 0;
    const effH = Number(jobContext.effH) || 0;
    const sheetW = Number(jobContext.sheetWidthMM) || 0;
    const sheetH = Number(jobContext.sheetHeightMM) || 0;
    const cols = Number(jobContext.cols) || 1;
    const rows = Number(jobContext.rows) || 1;
    const gutterX = Number(jobContext.gutterX);
    const gutterY = Number(jobContext.gutterY);
    const marginBottom = Number(jobContext.marginBottomMM) || 0;
    const marginTop = Number(jobContext.marginTopMM) || 0;
    const interlockMode = String(jobContext.interlockMode || "STANDARD").toUpperCase();
    const efficiencyPct = Number(jobContext.efficiencyPct) || 0;

    if (sheetW > 0 && sheetH > 0 && effW > 0 && effH > 0) {
        if (efficiencyPct > 0 && efficiencyPct < 65) {
            recommendations.push({
                severity: "warn",
                title: `Low Paper Efficiency (${efficiencyPct}%)`,
                detail: "Try 180° Interlock or 90° Carton Rotation + Tight Custom Sheet to cut trim waste.",
                action: "INTERLOCK"
            });
        } else if (efficiencyPct >= 75) {
            recommendations.push({
                severity: "ok",
                title: `High Sheet Efficiency (${efficiencyPct}%)`,
                detail: `${cols}×${rows} (${cols * rows}-Up) fits cleanly on ${sheetW} × ${sheetH} mm.`
            });
        }
    }

    if (marginBottom > 0 && marginBottom < 9.5 && marginTop < 9.5) {
        recommendations.push({
            severity: "info",
            title: `Tight Margin (${marginBottom} mm)`,
            detail: "Great for digital/tight trim. For sheetfed offset presses, consider 10–12 mm on the lead gripper edge."
        });
    }

    if (interlockMode === "STANDARD" && rows >= 2 && gutterY > 0) {
        recommendations.push({
            severity: "tip",
            title: "Tuck-Flap Nesting Available",
            detail: "If your carton has protruding RTE/STE tuck flaps, 180° Interlock can reduce sheet height without overlapping.",
            action: "INTERLOCK"
        });
    }

    if (gutterX === 0 && gutterY === 0 && cols * rows > 1) {
        recommendations.push({
            severity: "info",
            title: "Common-Knife Butt-Cut Active (0.00 mm)",
            detail: "Zero gap shares cutting rules. If artwork has full-bleed color, switch to 3.0 mm Die Gap to avoid bleed contamination.",
            action: "TIGHT_3MM"
        });
    }

    if (jobContext.verification) {
        const v = jobContext.verification;
        recommendations.unshift({
            severity: v.verified ? "ok" : "warn",
            title: v.verified
                ? `Output Verified (${v.scaleIntegrity}, 0 Clipping, 0 Overlap)`
                : `Output Warning (${v.clippingCount} Clipping, ${v.overlapCount} Overlap)`,
            detail: `Sheet ${v.sheetWidthMM} × ${v.sheetHeightMM} mm • ${v.totalPlacements} placements • Margins L/R/B/T: ${v.marginsMM?.left}/${v.marginsMM?.right}/${v.marginsMM?.bottom}/${v.marginsMM?.top} mm`
        });
    }

    return recommendations;
}

/**
 * Optional GenAI synthesis when GEMINI_API_KEY or OPENAI_API_KEY is configured in Backend/.env;
 * falls back cleanly to deterministic RAG synthesis when offline / unkeyed.
 */
async function synthesizeWithOptionalLlm(query, docs, jobContext, recommendations) {
    const geminiKey = process.env.GEMINI_API_KEY;
    const openaiKey = process.env.OPENAI_API_KEY;

    const contextBlock = docs.map((d, i) => `[${i + 1}] ${d.title}: ${d.content}`).join("\n");
    const jobSummary = jobContext && Object.keys(jobContext).length > 0
        ? `Active Job: ${JSON.stringify(jobContext)}\nChecks: ${recommendations.map((r) => `${r.title} (${r.detail})`).join("; ")}`
        : "No active job metadata provided.";

    const systemPrompt =
        "You are a senior Kodak Preps / Pandora prepress packaging engineer. Answer concisely and accurately using ONLY the provided Prepress Knowledge Base and Active Job context. Never invent measurements.";

    if (geminiKey) {
        try {
            const resp = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        contents: [{ role: "user", parts: [{ text: `${systemPrompt}\n\nKnowledge Base:\n${contextBlock}\n\n${jobSummary}\n\nOperator Question: ${query}` }] }]
                    })
                }
            );
            if (resp.ok) {
                const data = await resp.json();
                const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
                if (text) return { text, provider: "gemini-rag" };
            }
        } catch {
            // Fall back to deterministic RAG synthesis
        }
    }

    if (openaiKey) {
        try {
            const resp = await fetch("https://api.openai.com/v1/chat/completions", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${openaiKey}`
                },
                body: JSON.stringify({
                    model: "gpt-4o-mini",
                    messages: [
                        { role: "system", content: systemPrompt },
                        { role: "user", content: `Knowledge Base:\n${contextBlock}\n\n${jobSummary}\n\nOperator Question: ${query}` }
                    ],
                    temperature: 0.2
                })
            });
            if (resp.ok) {
                const data = await resp.json();
                const text = data?.choices?.[0]?.message?.content;
                if (text) return { text, provider: "openai-rag" };
            }
        } catch {
            // Fall back to deterministic RAG synthesis
        }
    }

    // Deterministic offline RAG synthesis (100% reliable, zero hallucination)
    const primary = docs[0];
    const secondary = docs[1];
    const lines = [];
    if (primary) {
        lines.push(`**${primary.title}**`);
        lines.push(primary.content);
    }
    if (secondary && secondary.score > 1) {
        lines.push(`\n**Related (${secondary.title}):** ${secondary.content}`);
    }
    if (recommendations.length > 0) {
        lines.push("\n**Live Job Check:**");
        recommendations.slice(0, 3).forEach((r) => {
            lines.push(`- **${r.title}**: ${r.detail}`);
        });
    }
    return { text: lines.join("\n"), provider: "local-rag" };
}

export async function askPrepressCopilot(query, jobContext = {}) {
    const docs = retrievePrepressDocs(query, 3);
    const recommendations = analyzeJobContext(jobContext);
    const { text, provider } = await synthesizeWithOptionalLlm(query, docs, jobContext, recommendations);

    return {
        answer: text,
        provider,
        sources: docs.map((d) => ({ id: d.id, title: d.title, category: d.category, score: d.score })),
        recommendations
    };
}
