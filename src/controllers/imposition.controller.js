import mongoose from "mongoose";

import ProductionJob from "../models/productionJob.model.js";

import {
    downloadFileFromGridFS,
    uploadFileToGridFS
} from "../services/gridfs.service.js";

import { PDFDocument } from "pdf-lib";
import { detectContentBoundingBox } from "../engines/imposition/imposition.utils.js";

import {
    impositionPdf
} from "../engines/imposition/imposition.engine.js";
import { verifyImposedPdfBuffer } from "../engines/imposition/imposition.verifier.js";


// =====================================================
// IMPOSE PDF
// =====================================================

const imposePdf = async (
    req,
    res
) => {

    let job = null;

    try {

        const {
            jobId
        } = req.params;


        // -------------------------------------------------
        // Validate Job ID
        // -------------------------------------------------

        if (
            !mongoose.Types.ObjectId.isValid(
                jobId
            )
        ) {

            return res.status(400).json({

                success: false,

                message:
                    "Invalid job ID."
            });
        }


        // -------------------------------------------------
        // Find Job
        // -------------------------------------------------

        job =
            await ProductionJob.findById(
                jobId
            );


        if (!job) {

            return res.status(404).json({

                success: false,

                message:
                    "Production job not found."
            });
        }


        // -------------------------------------------------
        // Validate Source File
        // -------------------------------------------------

        if (!job.fileId) {

            return res.status(400).json({

                success: false,

                message:
                    "Source PDF file not found for this job."
            });
        }


        // -------------------------------------------------
        // Update Status
        // -------------------------------------------------

        job.status =
            "PROCESSING";

        job.errorMessage =
            undefined;

        await job.save();


        // -------------------------------------------------
        // Download Source PDF From GridFS
        // -------------------------------------------------

        const sourceFileId = job.productionConfig?.crop?.outputFileId || job.fileId;
        const inputBuffer =
            await downloadFileFromGridFS(
                sourceFileId
            );


        if (
            !inputBuffer ||
            !Buffer.isBuffer(inputBuffer)
        ) {

            throw new Error(
                "Downloaded source PDF is not a valid Buffer."
            );
        }


        if (
            inputBuffer.length === 0
        ) {

            throw new Error(
                "Downloaded source PDF is empty."
            );
        }


        // -------------------------------------------------
        // Configuration
        // -------------------------------------------------

        /*
            Configuration can come from:

            1. req.body
            2. Existing job.productionConfig

            Request body takes priority.
        */

        const requestConfig =
            req.body &&
                typeof req.body === "object"
                ? req.body
                : {};


        const savedConfig =
            job.productionConfig &&
                typeof job.productionConfig === "object"
                ? job.productionConfig
                : {};


        // In gang runs or when requestConfig explicitly specifies gang/packaging settings,
        // do NOT let savedConfig single-carton trims (e.g. trimTop, trimMargins) bleed into requestConfig!
        const isGangRequest = Boolean(
            requestConfig.packaging?.gangPlacements ||
            requestConfig.packaging?.multiPageGang ||
            requestConfig.boxConfig?.gangPlacements ||
            requestConfig.boxConfig?.multiPageGang ||
            requestConfig.boxConfig?.isGangJob ||
            requestConfig.isGangJob ||
            job.productionConfig?.isGangJob
        );

        let baseConfig = { ...savedConfig };
        if (isGangRequest) {
            delete baseConfig.trimMargins;
            delete baseConfig.trimTop;
            delete baseConfig.trimBottom;
            delete baseConfig.trimLeft;
            delete baseConfig.trimRight;
            if (baseConfig.boxConfig) {
                baseConfig.boxConfig = { ...baseConfig.boxConfig };
                delete baseConfig.boxConfig.trimMargins;
                delete baseConfig.boxConfig.trimTop;
                delete baseConfig.boxConfig.trimBottom;
                delete baseConfig.boxConfig.trimLeft;
                delete baseConfig.boxConfig.trimRight;
                delete baseConfig.boxConfig.trimTopMM;
                delete baseConfig.boxConfig.trimBottomMM;
                delete baseConfig.boxConfig.trimLeftMM;
                delete baseConfig.boxConfig.trimRightMM;
                baseConfig.boxConfig.removeWhiteSpace = false;
            }
        }

        const config = {

            ...baseConfig,

            ...requestConfig
        };


        /*
            If productionConfig contains an old nested
            imposition object, preserve it as well.
        */

        if (
            savedConfig.imposition &&
            typeof savedConfig.imposition === "object" &&
            requestConfig.imposition === undefined
        ) {

            config.imposition = {

                ...savedConfig.imposition
            };
        }


        // -------------------------------------------------
        // Run Imposition Engine
        // -------------------------------------------------

        const result =
            await impositionPdf({

                /*
                    IMPORTANT:

                    Updated engine expects
                    sourcePdfBytes, NOT pdfBuffer.
                */

                sourcePdfBytes:
                    inputBuffer,

                config,

                jobInfo: {

                    jobId:
                        jobId,

                    originalFileName:
                        job.originalFileName ??
                        "source.pdf"
                }
            });


        // -------------------------------------------------
        // Validate Engine Output
        // -------------------------------------------------

        if (
            !result
        ) {

            throw new Error(
                "Imposition engine returned no result."
            );
        }


        if (
            !result.pdfBytes ||
            !Buffer.isBuffer(
                result.pdfBytes
            )
        ) {

            throw new Error(
                "Imposition engine did not return a valid PDF Buffer."
            );
        }


        if (
            result.pdfBytes.length === 0
        ) {

            throw new Error(
                "Imposition engine returned an empty PDF."
            );
        }


        // -------------------------------------------------
        // Upload Output PDF To GridFS
        // -------------------------------------------------

        const originalFileName =
            job.originalFileName ??
            "source.pdf";


        const outputFileName =
            `imposed_${originalFileName}`;


        const outputFile =
            await uploadFileToGridFS(

                result.pdfBytes,

                outputFileName,

                "application/pdf"
            );


        // -------------------------------------------------
        // Validate GridFS Response
        // -------------------------------------------------

        if (
            !outputFile ||
            !outputFile.fileId
        ) {

            throw new Error(
                "GridFS upload completed but no output fileId was returned."
            );
        }


        // -------------------------------------------------
        // Save Production Configuration
        // -------------------------------------------------

        job.productionConfig = {

            ...(job.productionConfig || {}),

            imposition:
                config
        };


        // -------------------------------------------------
        // Save Output File ID
        // -------------------------------------------------

        job.outputFileId =
            outputFile.fileId;


        // -------------------------------------------------
        // Complete Job
        // -------------------------------------------------

        job.status =
            "COMPLETED";

        job.errorMessage =
            undefined;

        await job.save();


        // -------------------------------------------------
        // Post-Imposition QA Verification
        // -------------------------------------------------

        let verification = null;
        try {
            const ilMode = String(
                req.body?.layout?.interlockMode ||
                req.body?.boxConfig?.interlockMode ||
                "STANDARD"
            ).toUpperCase();
            verification = await verifyImposedPdfBuffer(result.pdfBytes, {
                isInterlocking: ilMode === "INTERLOCKING" || ilMode === "DUTCH"
            });
        } catch (verErr) {
            console.warn("Post-imposition verification skipped:", verErr.message);
        }

        // -------------------------------------------------
        // Response
        // -------------------------------------------------

        return res.status(200).json({

            success: true,

            message:
                "PDF imposed successfully.",

            jobId,

            outputFileId:
                job.outputFileId,

            status:
                job.status,

            source:
                result.source,

            sheet:
                result.sheet,

            geometry:
                result.geometry,

            pattern:
                result.pattern,

            workStyle:
                result.workStyle,

            sides:
                result.sides,

            verification
        });

    } catch (error) {

        console.error(
            "Imposition Error:",
            error
        );


        // -------------------------------------------------
        // Update FAILED Status
        // -------------------------------------------------

        try {

            if (
                job &&
                job._id
            ) {

                job.status =
                    "FAILED";

                job.errorMessage =
                    error?.message ??
                    "Unknown imposition error.";

                await job.save();

            } else {

                const {
                    jobId
                } = req.params;


                if (
                    mongoose.Types.ObjectId.isValid(
                        jobId
                    )
                ) {

                    await ProductionJob.findByIdAndUpdate(

                        jobId,

                        {
                            status:
                                "FAILED",

                            errorMessage:
                                error?.message ??
                                "Unknown imposition error."
                        }
                    );
                }
            }

        } catch (
        updateError
        ) {

            console.error(
                "Failed to update job status:",
                updateError
            );
        }


        // -------------------------------------------------
        // Error Response
        // -------------------------------------------------

        return res.status(500).json({

            success: false,

            message:
                "Failed to impose PDF.",

            error:
                error?.message ??
                "Unknown imposition error."
        });
    }
};


// =====================================================
// DETECT ARTWORK MARGINS
// =====================================================

const detectArtworkMargins = async (req, res) => {
    try {
        const { jobId } = req.params;
        if (!mongoose.Types.ObjectId.isValid(jobId)) {
            return res.status(400).json({ success: false, message: "Invalid job ID." });
        }
        const job = await ProductionJob.findById(jobId);
        if (!job) {
            return res.status(404).json({ success: false, message: "Job not found." });
        }
        const sourceFileId = job.productionConfig?.crop?.outputFileId || job.fileId;
        const inputBuffer = await downloadFileFromGridFS(sourceFileId);
        if (!inputBuffer) {
            return res.status(404).json({ success: false, message: "Source PDF not found." });
        }

        const sourcePdf = await PDFDocument.load(inputBuffer);
        const firstPage = sourcePdf.getPage(0);
        const mediaBox = firstPage.getMediaBox();
        const detected = detectContentBoundingBox(firstPage);

        const sourceW_mm = Math.round(mediaBox.width * 25.4 / 72 * 10) / 10;
        const sourceH_mm = Math.round(mediaBox.height * 25.4 / 72 * 10) / 10;

        if (!detected) {
            return res.json({
                success: true,
                detected: false,
                margins: { leftMM: 0, bottomMM: 0, rightMM: 0, topMM: 0 },
                sourceSize: { widthMM: sourceW_mm, heightMM: sourceH_mm }
            });
        }

        const trimmedW_mm = Math.round((sourceW_mm - detected.leftMM - detected.rightMM) * 10) / 10;
        const trimmedH_mm = Math.round((sourceH_mm - detected.topMM - detected.bottomMM) * 10) / 10;

        return res.json({
            success: true,
            detected: true,
            margins: detected,
            dielineMargins: detected.dielineOnly || null,
            sourceSize: { widthMM: sourceW_mm, heightMM: sourceH_mm },
            trimmedSize: { widthMM: trimmedW_mm, heightMM: trimmedH_mm },
            dielineTrimmedSize: detected.dielineOnly ? {
                widthMM: detected.dielineOnly.widthMM,
                heightMM: detected.dielineOnly.heightMM
            } : null
        });
    } catch (err) {
        return res.status(500).json({
            success: false,
            message: "Failed to detect artwork margins.",
            error: err.message
        });
    }
};


// =====================================================
// EXPORT
// =====================================================

export {
    imposePdf,
    detectArtworkMargins
};