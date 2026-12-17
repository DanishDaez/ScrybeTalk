import os
import sys
from reportlab.lib.pagesizes import letter
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import (
    SimpleDocTemplate,
    Paragraph,
    Spacer,
    Table,
    TableStyle,
    PageBreak,
    KeepTogether,
    HRFlowable,
)

def create_manual_test_pdf():
    output_pdf_path = os.path.abspath("MANUAL_TESTING_GUIDE.pdf")
    doc = SimpleDocTemplate(
        output_pdf_path,
        pagesize=letter,
        leftMargin=36,
        rightMargin=36,
        topMargin=36,
        bottomMargin=36,
    )

    styles = getSampleStyleSheet()

    # Custom Color Palette
    primary_color = colors.HexColor("#4f46e5")  # Indigo
    dark_slate = colors.HexColor("#0f172a")     # Slate 900
    subtext_color = colors.HexColor("#475569")  # Slate 600
    green_accent = colors.HexColor("#166534")   # Emerald
    amber_accent = colors.HexColor("#92400e")   # Amber
    bg_light = colors.HexColor("#f8fafc")       # Slate 50
    border_color = colors.HexColor("#cbd5e1")   # Slate 300

    # Custom Typography Styles
    title_style = ParagraphStyle(
        "CoverTitle",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=24,
        leading=28,
        textColor=dark_slate,
        spaceAfter=6,
    )
    subtitle_style = ParagraphStyle(
        "CoverSubtitle",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=12,
        leading=16,
        textColor=subtext_color,
        spaceAfter=14,
    )
    section_title_style = ParagraphStyle(
        "SectionTitle",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=13,
        leading=16,
        textColor=primary_color,
        spaceBefore=12,
        spaceAfter=6,
    )
    test_id_style = ParagraphStyle(
        "TestID",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=10,
        leading=13,
        textColor=primary_color,
    )
    test_name_style = ParagraphStyle(
        "TestName",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=10,
        leading=13,
        textColor=dark_slate,
    )
    cell_bold_style = ParagraphStyle(
        "CellBold",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=8.5,
        leading=11,
        textColor=colors.HexColor("#334155"),
    )
    cell_text_style = ParagraphStyle(
        "CellText",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=8.5,
        leading=11,
        textColor=colors.HexColor("#1e293b"),
    )
    expected_style = ParagraphStyle(
        "ExpectedText",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=8.5,
        leading=11,
        textColor=green_accent,
    )
    warn_style = ParagraphStyle(
        "WarnText",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=8,
        leading=11,
        textColor=amber_accent,
    )
    meta_style = ParagraphStyle(
        "MetaText",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=8.5,
        leading=12,
        textColor=colors.HexColor("#334155"),
    )

    story = []

    # ─── COVER & INTRO ────────────────────────────────────────────────────────
    story.append(Spacer(1, 15))
    story.append(Paragraph("TRANSCRIBE STUDIO", ParagraphStyle("Badge", fontName="Helvetica-Bold", fontSize=9, leading=11, textColor=primary_color)))
    story.append(Paragraph("Manual Testing & QA Protocol", title_style))
    story.append(Paragraph("Comprehensive Step-by-Step Directions, Expected Results & QA Logging Guide", subtitle_style))
    story.append(HRFlowable(width="100%", thickness=1.5, color=primary_color, spaceBefore=4, spaceAfter=14))

    meta_table_data = [
        [Paragraph("<b>Target Frontend:</b> http://localhost:3000", meta_style), Paragraph("<b>Target Backend API:</b> http://localhost:4000", meta_style)],
        [Paragraph("<b>WebSocket Stream:</b> ws://localhost:4000/ws/live", meta_style), Paragraph("<b>Audio Format:</b> 16 kHz Mono 16-bit PCM", meta_style)],
        [Paragraph("<b>Supported Inputs:</b> WAV, MP3, MP4, M4A, FLAC, Live Mic", meta_style), Paragraph("<b>Environment:</b> Windows (PowerShell, No local GPU)", meta_style)],
    ]
    meta_table = Table(meta_table_data, colWidths=[270, 270])
    meta_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), bg_light),
        ("BOX", (0, 0), (-1, -1), 0.5, border_color),
        ("INNERGRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#e2e8f0")),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ("LEFTPADDING", (0, 0), (-1, -1), 8),
        ("RIGHTPADDING", (0, 0), (-1, -1), 8),
    ]))
    story.append(meta_table)
    story.append(Spacer(1, 14))

    intro_p = Paragraph(
        "<b>Testing Purpose:</b> This manual protocol provides instructions for validating every core module of "
        "Transcribe Studio: WAV file upload, FFmpeg normalization, background queue workers, audio seeking with HTTP 206 "
        "partial content, speaker diarization, multi-language translation, live WebSocket streaming, and AI chat search. "
        "Follow the directions below and record observed latencies and any bottlenecks in the defect table at the end.",
        cell_text_style,
    )
    story.append(intro_p)
    story.append(Spacer(1, 14))

    # Helper function to create a standardized test card
    def make_test_card(test_id, test_name, direction, expected, failure_note, timing_label="Latency Observed"):
        card_content = [
            [Paragraph(f"<b>{test_id}</b>", test_id_style), Paragraph(f"<b>{test_name}</b>", test_name_style)],
            [Paragraph("<b>Action / Direction:</b>", cell_bold_style), Paragraph(direction, cell_text_style)],
            [Paragraph("<b>Expected Result:</b>", cell_bold_style), Paragraph(f"<b>PASS CRITERIA:</b> {expected}", expected_style)],
            [Paragraph("<b>Bottlenecks / Watch:</b>", cell_bold_style), Paragraph(failure_note, warn_style)],
            [
                Paragraph("<b>QA Sign-off:</b>", cell_bold_style),
                Paragraph(f"[  ] PASS &nbsp;&nbsp;&nbsp;&nbsp; [  ] FAIL &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; <b>{timing_label}:</b> _______________", cell_bold_style),
            ],
        ]
        t = Table(card_content, colWidths=[120, 420])
        t.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#f1f5f9")),
            ("BACKGROUND", (0, 1), (-1, -1), colors.white),
            ("BOX", (0, 0), (-1, -1), 0.75, border_color),
            ("INNERGRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#e2e8f0")),
            ("TOPPADDING", (0, 0), (-1, -1), 5),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ("LEFTPADDING", (0, 0), (-1, -1), 8),
            ("RIGHTPADDING", (0, 0), (-1, -1), 8),
        ]))
        return KeepTogether([t, Spacer(1, 8)])

    # ─── SECTION 1: PRE-FLIGHT & HEALTH ──────────────────────────────────────
    story.append(Paragraph("1. System Pre-Flight & Health Checks", section_title_style))
    story.append(make_test_card(
        "TC-01",
        "Backend API Health Endpoint Check",
        "Open browser or run curl to <code>http://localhost:4000/api/health</code>.",
        "Returns JSON <code>{'ok': true}</code> with HTTP 200 in &lt; 200 ms.",
        "If connection fails, verify <code>npm run dev:api</code> is running in PowerShell.",
        "API Latency",
    ))
    story.append(make_test_card(
        "TC-02",
        "Frontend Health Status Indicator",
        "Open <code>http://localhost:3000</code>. Look at the top-right header badge.",
        "Pill badge displays green checkmark reading 'API Connected'. Clean header layout.",
        "Red 'API Offline' badge indicates backend server is stopped or CORS is blocking.",
        "Connection Status",
    ))

    # ─── SECTION 2: WAV FILE PIPELINE ────────────────────────────────────────
    story.append(Spacer(1, 8))
    story.append(Paragraph("2. WAV File Upload & Processing Pipeline", section_title_style))
    story.append(make_test_card(
        "TC-03",
        "Standard WAV Upload & Asynchronous Normalization",
        "Go to <b>Upload</b> tab. Drag and drop <code>apps/api/data/clip1.wav</code>. Choose English (US). Click 'Transcribe Audio'.",
        "Upload progress bar advances to 100%. Job transitions: 'Queued' &rarr; 'Processing' &rarr; 'Done' in 3–8s.",
        "If stuck in 'Queued', Redis or BullMQ worker is idle. If 'Failed', check FFmpeg install.",
        "Total Processing Time",
    ))
    story.append(make_test_card(
        "TC-04",
        "Invalid Format & Oversized File Validation",
        "1. Attempt uploading a non-audio file (e.g. .pdf or .png).<br/>2. Attempt uploading a file &gt; 50 MB.",
        "Upload is rejected immediately with a friendly error toast. Server does not crash.",
        "Ensure no 500 internal server error occurs on malformed input.",
        "Validation Check",
    ))

    # ─── SECTION 3: TRANSCRIPT VIEWER & AUDIO SEEKING ────────────────────────
    story.append(PageBreak())
    story.append(Paragraph("3. Transcript Viewer, Playback & Audio Seeking", section_title_style))
    story.append(make_test_card(
        "TC-05",
        "HTTP 206 Partial Content Audio Range Seeking",
        "In <b>Jobs</b>, click on the completed job. Press Play on audio bar. Drag seek slider to middle.",
        "Audio starts immediately without stuttering. Dragging seeks instantly (HTTP 206 Partial Content).",
        "If audio restarts from 0:00 or halts on drag, range requests failed.",
        "Seek Latency",
    ))
    story.append(make_test_card(
        "TC-06",
        "Bi-Directional Click-to-Seek Synchronization",
        "1. Click on any speaker turn card in the transcript list.<br/>2. Let audio play and observe active card.",
        "Clicking jumps audio immediately to that turn's start time. Active turn highlights with purple border and auto-scrolls.",
        "Check that timestamps match spoken audio exactly.",
        "Sync Accuracy",
    ))
    story.append(make_test_card(
        "TC-07",
        "Playback Speed & Speaker Renaming",
        "1. Cycle playback speed (1.0x &rarr; 1.25x &rarr; 1.5x &rarr; 2.0x &rarr; 0.75x).<br/>2. Click speaker label, type 'Dr. Alice', press Enter.",
        "Audio speed changes smoothly. Renaming instantly updates all turns for that speaker across the transcript.",
        "Ensure speaker rename persists while navigating tabs.",
        "Rename Result",
    ))

    # ─── SECTION 4: EXPORTERS & TRANSLATION ──────────────────────────────────
    story.append(Spacer(1, 8))
    story.append(Paragraph("4. Subtitle Exporters & Multi-Language Translation", section_title_style))
    story.append(make_test_card(
        "TC-08",
        "SRT, VTT, TXT & JSON Subtitle Export",
        "In Viewer, click <b>Export</b> menu. Download all 4 formats (SRT, VTT, TXT, JSON). Open files in notepad.",
        "SRT has valid <code>00:00:01,200 --&gt; 00:00:04,500</code> formatting. VTT starts with WEBVTT. JSON is valid array.",
        "Ensure no overlapping timestamp errors or missing speaker labels.",
        "Export Validation",
    ))
    story.append(make_test_card(
        "TC-09",
        "Multi-Language Translation with Speaker Retention",
        "In Viewer, select 'Spanish (es)' from Translate dropdown. Wait for translation. Toggle 'Original' vs 'Translated'.",
        "Turns translate into Spanish accurately. Speaker numbers and timestamps remain identical. Toggle switches instantly.",
        "Translation latency should be &lt; 4 seconds. Check Gemini API key if error occurs.",
        "Translation Latency",
    ))

    # ─── SECTION 5: LIVE MICROPHONE & WEBSOCKET STREAMING ────────────────────
    story.append(PageBreak())
    story.append(Paragraph("5. Live Microphone & WebSocket Streaming", section_title_style))
    story.append(make_test_card(
        "TC-10",
        "Microphone Capture & AudioWorklet 16kHz Streaming",
        "Navigate to <b>Live Mic</b> tab. Click 'Start Recording'. Allow browser mic prompt. Speak clearly for 5 seconds.",
        "Pulsing red recording indicator appears. Timer increments. Real-time VU audio meter reacts to voice.",
        "If browser blocks mic, ensure you are on <code>localhost</code> (secure context).",
        "Audio Level (VU)",
    ))
    story.append(make_test_card(
        "TC-11",
        "Real-Time Partials vs VAD Final Turn Transition",
        "Speak continuously for 4s, then pause completely for 1.5s.",
        "Interim text appears in gray italic (&lt; 1s latency). Upon pause (~600ms silence), text finalizes into solid speaker turn.",
        "Note the delay between speaking and text appearing. Over 2 seconds indicates latency bottleneck.",
        "Perceived Speech Latency",
    ))
    story.append(make_test_card(
        "TC-12",
        "Session Finalization, WAV Packaging & Database Save",
        "After recording 3 sentences, click 'Stop & Save Session'.",
        "Recording stops. Server builds 16kHz WAV, saves Job to PostgreSQL, shows 'Open Saved Transcript' button. Clicking opens full viewer.",
        "Verify the saved audio can be played and seeked in the viewer.",
        "Finalization Latency",
    ))

    # ─── SECTION 6: AI AGENT & DIAGNOSTICS ───────────────────────────────────
    story.append(Spacer(1, 8))
    story.append(Paragraph("6. Cross-Transcript AI Agent & Built-in Diagnostics", section_title_style))
    story.append(make_test_card(
        "TC-13",
        "AI Agent Search & Clickable Citations",
        "In <b>AI Agent</b> tab, ask: 'What did the speakers discuss regarding AI in healthcare?'",
        "Agent answers with factual bullet points and clickable citation pills (e.g. <code>[clip1.wav @ 0:20 - 0:33]</code>). Clicking seeks audio.",
        "Ensure agent never hallucinates without citing a transcript segment.",
        "Citation Seeking",
    ))
    story.append(make_test_card(
        "TC-14",
        "In-Browser Pipeline Diagnostics Suite",
        "In <b>Diagnostics</b> tab, click 'Test Mic & AudioWorklet', then 'Test Live WebSocket Stream'. Click 'Copy Diagnostic Report'.",
        "Live VU meter reacts to voice. Streaming test measures handshake, partial latency, and final turn latency. Report copies to clipboard.",
        "Compare displayed latencies against &lt; 200ms API, &lt; 100ms WS, &lt; 1200ms Partial.",
        "Copied Log Output",
    ))

    # ─── SECTION 7: DEFECT & BOTTLENECK LOGGING SHEET ────────────────────────
    story.append(PageBreak())
    story.append(Paragraph("7. QA Bottleneck & Defect Documentation Sheet", section_title_style))
    story.append(Paragraph(
        "Use this sheet to document any performance bottlenecks, audio drops, UI bugs, or latency issues observed during manual testing. "
        "Copy or share these notes with the engineering assistant to fix.",
        cell_text_style,
    ))
    story.append(Spacer(1, 10))

    log_sheet_data = [
        [
            Paragraph("<b>Test ID</b>", cell_bold_style),
            Paragraph("<b>Bottleneck / Issue Description</b>", cell_bold_style),
            Paragraph("<b>Observed Latency / Timing</b>", cell_bold_style),
            Paragraph("<b>Severity</b>", cell_bold_style),
            Paragraph("<b>Reproduction Notes / Errors</b>", cell_bold_style),
        ],
        [Paragraph("TC-___", cell_text_style), Paragraph("", cell_text_style), Paragraph("", cell_text_style), Paragraph("[ ] Low  [ ] Med  [ ] High", cell_text_style), Paragraph("", cell_text_style)],
        [Paragraph("TC-___", cell_text_style), Paragraph("", cell_text_style), Paragraph("", cell_text_style), Paragraph("[ ] Low  [ ] Med  [ ] High", cell_text_style), Paragraph("", cell_text_style)],
        [Paragraph("TC-___", cell_text_style), Paragraph("", cell_text_style), Paragraph("", cell_text_style), Paragraph("[ ] Low  [ ] Med  [ ] High", cell_text_style), Paragraph("", cell_text_style)],
        [Paragraph("TC-___", cell_text_style), Paragraph("", cell_text_style), Paragraph("", cell_text_style), Paragraph("[ ] Low  [ ] Med  [ ] High", cell_text_style), Paragraph("", cell_text_style)],
        [Paragraph("TC-___", cell_text_style), Paragraph("", cell_text_style), Paragraph("", cell_text_style), Paragraph("[ ] Low  [ ] Med  [ ] High", cell_text_style), Paragraph("", cell_text_style)],
        [Paragraph("TC-___", cell_text_style), Paragraph("", cell_text_style), Paragraph("", cell_text_style), Paragraph("[ ] Low  [ ] Med  [ ] High", cell_text_style), Paragraph("", cell_text_style)],
        [Paragraph("TC-___", cell_text_style), Paragraph("", cell_text_style), Paragraph("", cell_text_style), Paragraph("[ ] Low  [ ] Med  [ ] High", cell_text_style), Paragraph("", cell_text_style)],
        [Paragraph("TC-___", cell_text_style), Paragraph("", cell_text_style), Paragraph("", cell_text_style), Paragraph("[ ] Low  [ ] Med  [ ] High", cell_text_style), Paragraph("", cell_text_style)],
    ]

    log_table = Table(log_sheet_data, colWidths=[55, 145, 95, 80, 165])
    log_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#f1f5f9")),
        ("BOX", (0, 0), (-1, -1), 1, border_color),
        ("INNERGRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
        ("TOPPADDING", (0, 0), (-1, -1), 7),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
    ]))
    story.append(log_table)

    story.append(Spacer(1, 25))
    sign_off_box = Paragraph(
        "<b>Tester Name:</b> ___________________________ &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; "
        "<b>Date:</b> ______________ &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; "
        "<b>Overall Status:</b> [  ] READY FOR PRODUCTION &nbsp;&nbsp;&nbsp; [  ] BOTTLENECKS FOUND",
        cell_bold_style,
    )
    story.append(sign_off_box)

    doc.build(story)
    print(f"Successfully generated {output_pdf_path} (size: {os.path.getsize(output_pdf_path)} bytes)")

if __name__ == "__main__":
    create_manual_test_pdf()
