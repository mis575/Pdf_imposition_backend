/**
 * Curated Offset Packaging & Prepress Knowledge Base (Kodak Preps / Pandora standards).
 * Used by the hybrid RAG retriever and Live Prepress Copilot.
 */
export const PREPRESS_KNOWLEDGE_BASE = [
    {
        id: "die-cut-clearance",
        title: "Die-Cut Knife Clearances (0 mm Butt-Cut vs 3.0 mm Die Gap)",
        category: "Die-Cutting & Nesting",
        tags: ["gap", "gutter", "3mm", "0mm", "butt-cut", "knife", "clearance", "bleed", "overlap"],
        content:
            "For folding cartons without full-bleed color touching between ups, a 0.00 mm (common-knife / butt-cut) layout maximizes sheet utilization and shares a single cutting rule. When cartons carry bleed, varnish, or separate die rules, maintain a minimum 3.0 mm (0.118 in) uniform knife clearance in both X and Y so steel rules do not crush adjacent board fibers."
    },
    {
        id: "rte-vs-ste-interlock",
        title: "180° Carton Interlocking: Direct (RTE) vs Shuffled (STE)",
        category: "Packaging Interlocking",
        tags: ["interlock", "180", "rte", "ste", "reverse tuck", "straight tuck", "flap", "nest", "shift"],
        content:
            "Reverse Tuck End (RTE) cartons have opposing tuck flaps on opposite sides and typically nest with Direct 180° Interlock (shiftX = 0 mm), dropping the flipped row's tuck flap into the adjacent open valley. Straight Tuck End (STE) cartons have both flaps on the same side and often require Shuffled 180° Interlock (shiftX != 0 mm) so flaps clear each other horizontally. Always keep 2.0–3.0 mm silhouette clearance between opposing cutting rules."
    },
    {
        id: "gripper-margins",
        title: "Press Gripper Edge & Sheet Margins",
        category: "Press & Sheet Setup",
        tags: ["gripper", "margin", "6.35", "10mm", "12mm", "sheet", "offset", "waste"],
        content:
            "Sheetfed offset presses require 10–12 mm along the lead gripper edge where mechanical fingers hold the sheet (no ink or die rules should enter the gripper bite). Digital presses and tight guillotine-first workflows commonly use 6.35 mm (0.25 in) margins all around. Keep side and tail margins at least 5–6 mm for trim and registration."
    },
    {
        id: "physical-scale-1to1",
        title: "1:1 Physical Dieline Scale Integrity",
        category: "CAD & Geometry",
        tags: ["scale", "1:1", "distortion", "size", "mm", "fitMode", "shrink"],
        content:
            "Packaging CAD dielines must always be imposed at exact 1:1 physical scale (scale = 1.0000). Never apply SCALE_TO_FIT to a structural carton dieline; instead, expand or customize the press sheet or reduce N-up count so finished carton dimensions remain exact."
    },
    {
        id: "artbox-trimbox-frames",
        title: "TrimBox, ArtBox, and Outer CAD Frame Stripping",
        category: "CAD & Geometry",
        tags: ["trim", "whitespace", "frame", "artbox", "cropbox", "header", "margin", "space"],
        content:
            "CAD exports from ArtiosCAD or Illustrator often wrap the dieline inside an outer rectangular ArtBox frame or title block header. Stripping the outer perimeter frame and blank whitespace isolates the true 1-up carton footprint so step-and-repeat grids and interlock calculations pack tightly without phantom gaps."
    },
    {
        id: "grain-direction",
        title: "Paperboard Grain Direction & Carton Rotation (0° vs 90°)",
        category: "Substrate & Finishing",
        tags: ["grain", "rotation", "90", "0", "350gsm", "sbs", "fbb", "score", "crack"],
        content:
            "On 300–400 gsm SBS/FBB folding board, running the primary height/score lines perpendicular to paper grain improves stiffness and prevents cracking on high-speed folder-gluers. When grain is flexible, testing both 0° and 90° carton rotation often increases ups per sheet by 15–30%."
    },
    {
        id: "gang-run-rules",
        title: "Multi-File & Multi-Page Gang Run Optimization",
        category: "Gang Run",
        tags: ["gang", "multi-file", "multipage", "pack", "efficiency", "collision"],
        content:
            "Gang runs combine 2–4 distinct cartons or multi-page artwork onto one master sheet to share plate and make-ready costs. Maintain at least 3.0 mm knife clearance between heterogeneous items, align rows/columns cleanly for straight guillotine first-cuts, and keep total ink coverage balanced across zones."
    },
    {
        id: "preflight-color-ink",
        title: "Preflight QA: CMYK, Spot Dielines, DPI & Fonts",
        category: "Preflight & Quality",
        tags: ["preflight", "cmyk", "rgb", "spot", "dieline", "dpi", "resolution", "font", "overprint"],
        content:
            "Production-ready packaging PDFs should use CMYK + dedicated Spot channels (e.g., Cut/Crease set to Overprint Stroke so dielines never knock out underlying artwork), >= 300 DPI raster images, embedded fonts, and >= 3 mm bleed outside the TrimBox."
    },
    {
        id: "production-marks",
        title: "Crop Marks, Color Bars & Camera Registration Marks",
        category: "Marks & Finishing",
        tags: ["marks", "crop", "colorbar", "camera", "slug", "registration"],
        content:
            "Include corner crop marks outside the trim, CMYK/spot color control bars on the tail edge for densitometer/spectrophotometer scanning, and job slug metadata (Job ID, Sheet Size, N-Up, Date) outside the live die area."
    },
    {
        id: "post-imposition-audit",
        title: "Post-Imposition Verification Before Plate/RIP",
        category: "Quality Assurance",
        tags: ["verify", "audit", "trust", "clipping", "overlap", "rip", "plate"],
        content:
            "Before sending an imposed PDF to RIP/CTP plate-making, verify four invariants directly from the output PDF content stream: (1) 1.000x physical scale on every placed XObject, (2) zero unintended bounding-box overlaps, (3) zero clipping beyond sheet MediaBox, and (4) symmetric margins."
    }
];
