import {
    PDFDocument,
    PDFName,
    PDFDict,
    PDFStream,
    PDFArray,
    decodePDFRawStream
} from "pdf-lib";

const PT_TO_MM = 25.4 / 72;
const round1 = (v) => Math.round(v * 10) / 10;
const round2 = (v) => Math.round(v * 100) / 100;

function decodeStreamText(stream) {
    try {
        const bytes = decodePDFRawStream(stream).decode();
        return Buffer.from(bytes).toString("latin1");
    } catch {
        return "";
    }
}

function mulMatrix(m1, m2) {
    return [
        m1[0] * m2[0] + m1[1] * m2[2],
        m1[0] * m2[1] + m1[1] * m2[3],
        m1[2] * m2[0] + m1[3] * m2[2],
        m1[2] * m2[1] + m1[3] * m2[3],
        m1[4] * m2[0] + m1[5] * m2[2] + m2[4],
        m1[4] * m2[1] + m1[5] * m2[3] + m2[5]
    ];
}

function applyPoint(m, x, y) {
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function parsePlacementsFromStream(contentStr, xobjects) {
    const stack = [];
    let ctm = [1, 0, 0, 1, 0, 0];
    const placements = [];
    const tokens = contentStr.match(/\/[^\s\[\]()<>\/]+|\[[^\]]*\]|[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?|[a-zA-Z*']+|\S/g) || [];
    const nums = [];
    let lastName = null;

    for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i];
        if (/^[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?$/.test(t)) {
            nums.push(parseFloat(t));
        } else if (t.startsWith("/")) {
            lastName = t.slice(1);
        } else if (t === "q") {
            stack.push([...ctm]);
            nums.length = 0;
        } else if (t === "Q") {
            ctm = stack.pop() || [1, 0, 0, 1, 0, 0];
            nums.length = 0;
        } else if (t === "cm") {
            if (nums.length >= 6) {
                ctm = mulMatrix(nums.slice(-6), ctm);
            }
            nums.length = 0;
        } else if (t === "Do") {
            if (lastName && xobjects[lastName]) {
                const xo = xobjects[lastName];
                const [x0, y0, x1, y1] = xo.bbox;
                const effM = mulMatrix(xo.matrix || [1, 0, 0, 1, 0, 0], ctm);
                const corners = [
                    applyPoint(effM, x0, y0),
                    applyPoint(effM, x1, y0),
                    applyPoint(effM, x1, y1),
                    applyPoint(effM, x0, y1)
                ];
                const xs = corners.map((c) => c[0]);
                const ys = corners.map((c) => c[1]);
                const minX = Math.min(...xs);
                const maxX = Math.max(...xs);
                const minY = Math.min(...ys);
                const maxY = Math.max(...ys);
                const angle = Math.round((Math.atan2(effM[1], effM[0]) * 180) / Math.PI);
                const sx = Math.hypot(effM[0], effM[1]);
                const sy = Math.hypot(effM[2], effM[3]);

                placements.push({
                    xMM: round2(minX * PT_TO_MM),
                    yMM: round2(minY * PT_TO_MM),
                    wMM: round2((maxX - minX) * PT_TO_MM),
                    hMM: round2((maxY - minY) * PT_TO_MM),
                    rotDeg: ((angle % 360) + 360) % 360,
                    scaleX: Math.round(sx * 10000) / 10000,
                    scaleY: Math.round(sy * 10000) / 10000
                });
            }
            lastName = null;
            nums.length = 0;
        } else {
            nums.length = 0;
        }
    }
    return placements;
}

/**
 * Post-imposition QA verifier: inspects the actual generated PDF bytes to verify
 * 1:1 physical scale, zero unintended overlaps, zero sheet clipping, and exact margins.
 */
export async function verifyImposedPdfBuffer(pdfBuffer, options = {}) {
    const { isInterlocking = false } = options;
    const doc = await PDFDocument.load(pdfBuffer);
    const pageCount = doc.getPageCount();

    let totalPlacements = 0;
    let clippingCount = 0;
    let overlapCount = 0;
    let minScale = Infinity;
    let maxScale = 0;
    let sheetWidthMM = 0;
    let sheetHeightMM = 0;
    let usedAreaMM2 = 0;
    let marginsMM = { left: 0, right: 0, bottom: 0, top: 0 };
    const warnings = [];

    for (let p = 0; p < pageCount; p++) {
        const page = doc.getPage(p);
        const { width, height } = page.getSize();
        const sW = round2(width * PT_TO_MM);
        const sH = round2(height * PT_TO_MM);
        if (p === 0) {
            sheetWidthMM = sW;
            sheetHeightMM = sH;
        }

        const res = page.node.Resources();
        const xobjDict = res?.lookup(PDFName.of("XObject"), PDFDict);
        const xobjects = {};
        if (xobjDict) {
            for (const [k, v] of xobjDict.entries()) {
                const key = k.decodeText();
                const obj = doc.context.lookup(v);
                if (obj && obj.dict) {
                    const bboxArr = obj.dict.lookup(PDFName.of("BBox"), PDFArray);
                    const bbox = bboxArr ? bboxArr.asArray().map((n) => n.asNumber()) : [0, 0, 0, 0];
                    const matArr = obj.dict.lookup(PDFName.of("Matrix"), PDFArray);
                    const matrix = matArr ? matArr.asArray().map((n) => n.asNumber()) : [1, 0, 0, 1, 0, 0];
                    xobjects[key] = { bbox, matrix };
                }
            }
        }

        const contents = page.node.Contents();
        let streamText = "";
        if (contents instanceof PDFArray) {
            for (const ref of contents.asArray()) {
                const s = doc.context.lookup(ref);
                if (s instanceof PDFStream) streamText += decodeStreamText(s) + "\n";
            }
        } else if (contents instanceof PDFStream) {
            streamText = decodeStreamText(contents);
        }

        const placements = parsePlacementsFromStream(streamText, xobjects);
        totalPlacements += placements.length;

        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;

        for (let i = 0; i < placements.length; i++) {
            const a = placements[i];
            minScale = Math.min(minScale, a.scaleX, a.scaleY);
            maxScale = Math.max(maxScale, a.scaleX, a.scaleY);
            if (p === 0) usedAreaMM2 += a.wMM * a.hMM;

            minX = Math.min(minX, a.xMM);
            minY = Math.min(minY, a.yMM);
            maxX = Math.max(maxX, a.xMM + a.wMM);
            maxY = Math.max(maxY, a.yMM + a.hMM);

            if (a.xMM < -0.5 || a.yMM < -0.5 || a.xMM + a.wMM > sW + 0.5 || a.yMM + a.hMM > sH + 0.5) {
                clippingCount++;
                warnings.push(`Sheet ${p + 1} placement #${i + 1} extends beyond sheet bounds.`);
            }

            if (!isInterlocking) {
                for (let j = i + 1; j < placements.length; j++) {
                    const b = placements[j];
                    const ox = Math.min(a.xMM + a.wMM, b.xMM + b.wMM) - Math.max(a.xMM, b.xMM);
                    const oy = Math.min(a.yMM + a.hMM, b.yMM + b.hMM) - Math.max(a.yMM, b.yMM);
                    if (ox > 0.3 && oy > 0.3) {
                        overlapCount++;
                        warnings.push(`Sheet ${p + 1} placements #${i + 1} and #${j + 1} overlap by ${round1(ox)}×${round1(oy)} mm.`);
                    }
                }
            }
        }

        if (p === 0 && placements.length > 0) {
            marginsMM = {
                left: round1(minX),
                right: round1(sW - maxX),
                bottom: round1(minY),
                top: round1(sH - maxY)
            };
        }
    }

    const scaleOneToOne = minScale >= 0.995 && maxScale <= 1.005;
    const sheetArea = Math.max(1, sheetWidthMM * sheetHeightMM);
    const paperEfficiencyPct = Math.min(100, round1((usedAreaMM2 / sheetArea) * 100));
    const gripperClearanceOK = marginsMM.bottom >= 9.5 || marginsMM.top >= 9.5;

    if (!gripperClearanceOK && totalPlacements > 0) {
        warnings.push(`Tight margin (${Math.min(marginsMM.bottom, marginsMM.top)} mm) — verify press gripper allowance (10–12 mm standard for sheetfed offset).`);
    }

    return {
        verified: clippingCount === 0 && overlapCount === 0 && totalPlacements > 0,
        pageCount,
        sheetWidthMM,
        sheetHeightMM,
        totalPlacements,
        scaleIntegrity: scaleOneToOne ? "1:1 EXACT" : `${round2(minScale)}x–${round2(maxScale)}x`,
        scaleOneToOne,
        clippingCount,
        overlapCount,
        isInterlocking,
        marginsMM,
        gripperClearanceOK,
        paperEfficiencyPct,
        warnings
    };
}
