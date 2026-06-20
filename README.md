# P&ID Symbol Studio

P&ID Symbol Studio is a lightweight, interactive web-based diagramming workspace. It automatically extracts symbols from P&ID PDF documents and allows you to place them on an interactive grid canvas, connect them with bezier line routings, and assign custom key-value metadata to each node.

## Features

- **Automated Symbol Extraction:** Extracts and organizes symbols from PDF documents using Python's `PyMuPDF` (fitz) library.
- **Dynamic PDF Upload:** Upload any new PDF layout, and the backend dynamically segments shape regions, cropping and loading them directly into the sidebar library.
- **Interactive Grid Workspace:** Supports smooth drag-and-drop node placement, snapping to grid, zoom features, and canvas clearing.
- **Smart Connection Routing:** Route bezier curves dynamically between Top, Right, Bottom, and Left edge anchors on placed symbols.
- **Live Properties Editor:** Select any node to customize its Element Name, Tag Label, and status. Add, update, or delete any custom key-value property.
- **Real-Time Canvas Labels:** Custom properties (e.g. `Material: Carbon Steel`) render instantly as elegant badge overlays directly beneath the shape tags on the canvas.

## Technology Stack

- **Backend:** Python (Standard `http.server` for routing, `fitz` PyMuPDF for PDF layout segmentation and cropping).
- **Frontend:** Vanilla HTML5, CSS3, and JavaScript.

## Setup & Running Locally

1. **Install Dependencies:**
   Ensure you have Python installed, then install the required libraries:
   ```bash
   pip install -r requirements.txt
   ```

2. **Run the Server:**
   Start the local development server from the project root folder:
   ```bash
   python server.py
   ```

3. **Launch the App:**
   Open your browser and navigate to:
   ```url
   http://localhost:8000
   ```
