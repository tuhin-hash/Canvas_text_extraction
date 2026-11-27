# CanvasText – Smart Canvas Text Extractor

A lightweight, Manifest V3 Google Chrome extension for detecting HTML5 `<canvas>` elements, intercepting 2D Canvas text rendering calls in real time, and extracting readable text from `<fit-semantics>` / `<flt-semantics>` accessibility trees (including open Shadow DOM roots) with local text tools, UTF-8 `.txt` export, and local extraction history management.

---

## Key Features

### 1. Canvas Detection & Interception
- **Canvas Discovery & Tracking**: Detects all `<canvas>` elements on initial load and dynamically via `MutationObserver` and `ResizeObserver` (`scripts/canvas-detector.js`).
- **MAIN-World 2D Interception**: Wraps `CanvasRenderingContext2D.prototype.fillText()` / `strokeText()` (and `OffscreenCanvasRenderingContext2D` where supported) at `document_start` without altering page rendering (`scripts/canvas-interceptor.js`).
- **Capture Controls**: Live **Pause**, **Resume**, **Clear**, and bridge health diagnostics.

### 2. Fit Semantics Text Extraction
- **DOM & Open Shadow DOM Traversal**: Extracts readable text from `<fit-semantics>` and `<flt-semantics>` elements and descendant `<span>` nodes (`scripts/fit-semantics-extractor.js`).
- **Reading Order & Paragraph Preservation**: Reconstructs natural reading order and paragraph breaks while ignoring empty/duplicate nodes.
- **100% Client-Side**: Zero external network requests, telemetry, or analytics.

### 3. Extracted Text Tools (P1)
- **Word & Character Counters**: Live word count, characters with spaces, and characters excluding whitespace.
- **In-Popup Search**: Case-insensitive search across extracted text with `<mark>` highlighting, match counts, and Previous/Next navigation.
- **Select All & Copy All Text**: One-click selection and clipboard copying of the complete extracted text.

### 4. UTF-8 TXT Export (P2)
- **Download TXT**: Exports the complete original extracted text as `CanvasText_Extracted_YYYY-MM-DD_HHmmss.txt` with UTF-8 encoding, preserving paragraphs, line breaks, Unicode, and emojis.

### 5. Extraction History & Management (P3–P4)
- **Explicit Local Save**: Saves snapshots to `chrome.storage.local` only when explicitly clicked (never auto-saves, and never stores source webpage URLs).
- **Session Management**: Rename sessions, add/edit/remove notes (up to 1,000 chars), view full text in a safe preview panel, copy, download `.txt`, delete individual sessions, or clear all with confirmation.
- **Search & Date Filters**: Filter history by session name, note, or text combined with date presets (`All dates`, `Today`, `Last 7 days`, `Last 30 days`).
- **JSON Backup Export & Import**: Export all sessions to `CanvasText_History_Backup_YYYY-MM-DD.json` and import validated backups with duplicate-ID skipping and confirmation.
- **Quota & Safety Guardrails**: Enforces a 20-session limit, 250,000-character per-session limit, and ~7 MB serialized storage budget without silent truncation or deletion.

### 6. Smart Paste Assistance (P5)
- **Editor Detection & Focus**: Safely locates visible editable target textareas (`textarea[aria-label^="start typing here"]`), protects existing content with confirmation, copies extracted text to the clipboard, focuses the editor, and reports truthful status (never falsifying insertion when an application blocks paste).

---

## Installation (Load Unpacked in Chrome)

1. Clone or download this repository:
   ```bash
   git clone https://github.com/tuhin-hash/Canvas_text_extraction.git
   ```
2. Open Google Chrome and navigate to `chrome://extensions`.
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the `Canvas_text_extraction` folder.
5. Pin **CanvasText** to your toolbar and open any webpage to inspect canvases or `<fit-semantics>` content.

---

## Project Structure

```text
Canvas_text_extraction/
├── manifest.json                     # Chrome Extension Manifest V3 configuration
├── background.js                     # MV3 service worker (badges & script injection)
├── content.js                        # ISOLATED world message router & editor inspection
├── README.md                         # Project documentation
├── .gitignore                        # Git exclusions
├── assets/icons/                     # Extension SVG & PNG icons (16, 32, 48, 128)
├── popup/
│   ├── popup.html                    # Extension popup UI (Canvases, Capture, Fit Semantics, History)
│   ├── popup.css                     # Dark-theme popup styles
│   └── popup.js                      # Popup controller (P1–P5 tools, history, export/import)
├── scripts/
│   ├── canvas-detector.js            # Canvas DOM & MutationObserver detector
│   ├── canvas-interceptor.js         # MAIN-world 2D Canvas API interceptor & bridge
│   └── fit-semantics-extractor.js    # Fit Semantics & Shadow DOM text extractor
└── tests/
    ├── verify-all.js                 # P1 + P2 automated engine verification (30 tests)
    ├── verify-fit-semantics.js       # Fit Semantics extraction verification (7 tests)
    ├── verify-minimal.js             # 6-stage diagnostic pipeline test
    ├── verify-history.js             # P3 Extraction History verification (15 tests)
    ├── verify-p4-management.js       # P4 Smart Extraction Management verification (18 tests)
    ├── verify-smart-paste.js         # P5 Smart Paste verification
    └── *.html / *.js                 # Sample test pages & diagnostic utilities
```

---

## Verification & Testing

Run the automated Chrome DevTools Protocol (CDP) test suites with Node.js (requires Google Chrome installed):

```bash
node tests/verify-all.js
node tests/verify-fit-semantics.js
node tests/verify-minimal.js
node tests/verify-history.js
node tests/verify-p4-management.js
node tests/verify-smart-paste.js
```
