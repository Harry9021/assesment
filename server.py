import http.server
import socketserver
import os
import json
import urllib.parse
import sys
import fitz  # PyMuPDF
import io

PORT = 8000
WORKSPACE_DIR = os.path.dirname(os.path.abspath(__file__))
PUBLIC_DIR = os.path.join(WORKSPACE_DIR, "public")
SHAPES_DIR = os.path.join(PUBLIC_DIR, "shapes")

# Standard bounding boxes for Code Breaker.pdf shapes
# format: (x0, y0, x1, y1)
DEFAULT_SHAPE_RECTS = {
    1: {"name": "Car", "bbox": (91, 90, 363, 277), "type": "raster", "category": "Icons", "label": "Shape-1"},
    2: {"name": "Jeep", "bbox": (404, 80, 674, 277), "type": "raster", "category": "Icons", "label": "Shape-2"},
    3: {"name": "Bunny", "bbox": (142, 310, 313, 553), "type": "raster", "category": "Icons", "label": "Shape-3"},
    4: {"name": "Ghost", "bbox": (432, 310, 646, 553), "type": "raster", "category": "Icons", "label": "Shape-4"},
    5: {"name": "Column PV-1000", "bbox": (150, 610, 248, 830), "type": "vector", "category": "Process Equipment", "default_tag": "PV-1000", "label": "Shape-5"},
    6: {"name": "Control Loop PIC-101", "bbox": (310, 670, 370, 830), "type": "vector", "category": "Instruments", "default_tag": "PIC-101 / PT-102 / PE-100", "label": "Shape-6"},
    7: {"name": "HEX-300", "bbox": (420, 670, 500, 830), "type": "vector", "category": "Process Equipment", "default_tag": "HEX-300", "label": "Shape-7"},
    8: {"name": "Heat Exchanger Shape-8", "bbox": (538, 715, 640, 810), "type": "raster", "category": "Process Equipment", "label": "Shape-8"},
    9: {"name": "Pump P-XXX A", "bbox": (150, 880, 248, 950), "type": "vector", "category": "Process Equipment", "default_tag": "P-XXX", "label": "Shape-9"},
    10: {"name": "Pump P-XXX B", "bbox": (290, 880, 388, 950), "type": "vector", "category": "Process Equipment", "default_tag": "P-XXX", "label": "Shape-10"},
    11: {"name": "Pump P-XXX C", "bbox": (420, 880, 510, 950), "type": "vector", "category": "Process Equipment", "default_tag": "P-XXX", "label": "Shape-11"},
    12: {"name": "Control Station Shape-12", "bbox": (540, 880, 638, 950), "type": "vector", "category": "Instruments", "label": "Shape-12"},
    13: {"name": "HEX-500", "bbox": (150, 1000, 248, 1070), "type": "vector", "category": "Process Equipment", "default_tag": "HEX-500", "label": "Shape-13"},
    14: {"name": "Valve XV-200 A", "bbox": (290, 1000, 388, 1070), "type": "vector", "category": "Valves", "default_tag": "XV-200", "label": "Shape-14"},
    15: {"name": "Valve XV-200 B", "bbox": (420, 1000, 510, 1070), "type": "vector", "category": "Valves", "default_tag": "XV-200", "label": "Shape-15"},
    16: {"name": "Valve XV-200 C", "bbox": (540, 1000, 638, 1070), "type": "vector", "category": "Valves", "default_tag": "XV-200", "label": "Shape-16"}
}

def extract_standard_shapes():
    """Extract standard shapes from Code Breaker.pdf and write them to public/shapes/."""
    pdf_path = os.path.join(WORKSPACE_DIR, "Code Breaker.pdf")
    if not os.path.exists(pdf_path):
        print(f"Error: Default PDF not found at {pdf_path}")
        return []

    print("Extracting shapes from default PDF...")
    os.makedirs(SHAPES_DIR, exist_ok=True)

    doc = fitz.open(pdf_path)
    page = doc[0]
    drawings = page.get_drawings()
    words = page.get_text("words")

    shapes_list = []

    for shape_id, meta in DEFAULT_SHAPE_RECTS.items():
        coords = meta["bbox"]
        rx0, ry0, rx1, ry1 = coords
        rect = fitz.Rect(rx0, ry0, rx1, ry1)

        # 1. Generate PNG Cropped Image
        zoom = 4.0
        matrix = fitz.Matrix(zoom, zoom)
        pix = page.get_pixmap(matrix=matrix, clip=rect)
        png_filename = f"shape_{shape_id}.png"
        png_path = os.path.join(SHAPES_DIR, png_filename)
        pix.save(png_path)

        # 2. Generate SVG File
        svg_width = rx1 - rx0
        svg_height = ry1 - ry0
        svg_lines = [
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {svg_width:.2f} {svg_height:.2f}" width="{svg_width:.2f}" height="{svg_height:.2f}">'
        ]

        if meta["type"] == "raster":
            # For raster shapes, embed the cropped PNG as a base64 or reference
            svg_lines.append(f'  <image href="/shapes/{png_filename}" x="0" y="0" width="{svg_width:.2f}" height="{svg_height:.2f}" />')
        else:
            # For vector shapes, extract paths overlapping this bounding box
            shape_drawings = []
            for d in drawings:
                d_rect = d["rect"]
                d_area = d_rect.width * d_rect.height
                if d_area == 0:
                    if rect.contains(d_rect):
                        shape_drawings.append(d)
                    continue

                inter = rect & d_rect
                if inter.width > 0 and inter.height > 0:
                    inter_area = inter.width * inter.height
                    if rect.contains(d_rect) or (inter_area > 0.5 * d_area):
                        shape_drawings.append(d)

            for d in shape_drawings:
                path_str = ""
                for item in d["items"]:
                    cmd = item[0]
                    if cmd == "l":
                        p1, p2 = item[1], item[2]
                        path_str += f"M {p1.x - rx0:.2f} {p1.y - ry0:.2f} L {p2.x - rx0:.2f} {p2.y - ry0:.2f} "
                    elif cmd == "c":
                        p1, p2, p3, p4 = item[1], item[2], item[3], item[4]
                        path_str += f"M {p1.x - rx0:.2f} {p1.y - ry0:.2f} C {p2.x - rx0:.2f} {p2.y - ry0:.2f}, {p3.x - rx0:.2f} {p3.y - ry0:.2f}, {p4.x - rx0:.2f} {p4.y - ry0:.2f} "
                    elif cmd == "re":
                        r = item[1]
                        path_str += f"M {r.x0 - rx0:.2f} {r.y0 - ry0:.2f} h {r.width:.2f} v {r.height:.2f} h {-r.width:.2f} Z "
                    elif cmd == "qu":
                        q = item[1]
                        path_str += f"M {q.ul.x - rx0:.2f} {q.ul.y - ry0:.2f} L {q.ur.x - rx0:.2f} {q.ur.y - ry0:.2f} L {q.lr.x - rx0:.2f} {q.lr.y - ry0:.2f} L {q.ll.x - rx0:.2f} {q.ll.y - ry0:.2f} Z "

                if path_str:
                    stroke = "currentColor" # Editable color
                    if d.get("color"):
                        c = d["color"]
                        stroke = f"rgb({int(c[0]*255)}, {int(c[1]*255)}, {int(c[2]*255)})"
                    
                    fill = "none"
                    if d.get("fill"):
                        f_c = d["fill"]
                        fill = f"rgb({int(f_c[0]*255)}, {int(f_c[1]*255)}, {int(f_c[2]*255)})"

                    stroke_width = d.get("width", 1.0)
                    svg_lines.append(f'  <path d="{path_str.strip()}" stroke="{stroke}" fill="{fill}" stroke-width="{stroke_width:.2f}" stroke-linecap="round" stroke-linejoin="round" />')

            # Render text words inside vector shape
            for w in words:
                x0, y0, x1, y1, text, block_no, line_no, word_no = w
                word_rect = fitz.Rect(x0, y0, x1, y1)
                if text.startswith("Shape-"):
                    continue
                if rect.contains(word_rect):
                    tx = x0 - rx0
                    ty = y1 - ry0 - 1.5
                    svg_lines.append(f'  <text x="{tx:.2f}" y="{ty:.2f}" font-family="sans-serif" font-size="9" fill="currentColor">{text}</text>')

        svg_lines.append("</svg>")
        svg_content = "\n".join(svg_lines)
        svg_filename = f"shape_{shape_id}.svg"
        svg_path = os.path.join(SHAPES_DIR, svg_filename)
        with open(svg_path, "w", encoding="utf-8") as f:
            f.write(svg_content)

        # Build shapes metadata
        shapes_list.append({
            "id": f"shape_{shape_id}",
            "name": meta["name"],
            "label": meta["label"],
            "type": meta["type"],
            "category": meta["category"],
            "default_tag": meta.get("default_tag", ""),
            "png_url": f"shapes/{png_filename}",
            "svg_url": f"shapes/{svg_filename}",
            "width": int(svg_width),
            "height": int(svg_height)
        })

    # Save metadata to json
    metadata_path = os.path.join(SHAPES_DIR, "shapes.json")
    with open(metadata_path, "w", encoding="utf-8") as f:
        json.dump(shapes_list, f, indent=2)

    print(f"Successfully extracted {len(shapes_list)} shapes.")
    return shapes_list


def segment_custom_pdf(pdf_bytes):
    """Automatically segments drawing regions and image regions of a custom PDF page."""
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    if len(doc) == 0:
        return []

    page = doc[0]
    drawings = page.get_drawings()
    images_info = page.get_image_info()

    # Bounding boxes to crop
    raw_rects = []
    
    # 1. Add image bounding boxes
    for img in images_info:
        bbox = img["bbox"]
        raw_rects.append(fitz.Rect(bbox))

    # 2. Add drawings bounding boxes
    for d in drawings:
        raw_rects.append(fitz.Rect(d["rect"]))

    # 3. Merge overlapping or near bounding boxes
    merged_rects = []
    threshold = 25  # merge threshold in points

    for rect in raw_rects:
        # Ignore extremely small drawings (like tiny lines or dots)
        if rect.width < 5 or rect.height < 5:
            continue
        
        # Check if it overlaps/is close to any already merged rect
        merged = False
        for i, m_rect in enumerate(merged_rects):
            # Compute distance or overlap
            inflated_m = fitz.Rect(m_rect).inflate(threshold, threshold)
            if inflated_m.intersects(rect):
                merged_rects[i] = m_rect | rect  # Union operator
                merged = True
                break
        if not merged:
            merged_rects.append(rect)

    # 4. Filter out huge background boxes (e.g. page borders)
    final_rects = []
    page_area = page.rect.width * page.rect.height
    for rect in merged_rects:
        area = rect.width * rect.height
        if area > 0.8 * page_area:
            continue # Page border
        if rect.width > 20 and rect.height > 20: # Minimum size for a shape
            final_rects.append(rect)

    print(f"Custom PDF Dynamic Segmentation: detected {len(final_rects)} shape regions.")
    
    # Crop and write
    os.makedirs(SHAPES_DIR, exist_ok=True)
    custom_shapes = []
    zoom = 4.0
    matrix = fitz.Matrix(zoom, zoom)

    for idx, rect in enumerate(final_rects):
        shape_id = f"custom_{idx + 1}"
        
        # Get bounding box coords
        rx0, ry0, rx1, ry1 = rect.x0, rect.y0, rect.x1, rect.y1
        
        # PNG
        pix = page.get_pixmap(matrix=matrix, clip=rect)
        png_filename = f"{shape_id}.png"
        png_path = os.path.join(SHAPES_DIR, png_filename)
        pix.save(png_path)

        # SVG
        svg_width = rx1 - rx0
        svg_height = ry1 - ry0
        svg_lines = [
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {svg_width:.2f} {svg_height:.2f}" width="{svg_width:.2f}" height="{svg_height:.2f}">'
        ]
        
        # Check if there are drawing paths inside this area
        shape_drawings = []
        for d in drawings:
            d_rect = d["rect"]
            d_area = d_rect.width * d_rect.height
            if d_area == 0:
                if rect.contains(d_rect):
                    shape_drawings.append(d)
                continue
            inter = rect & d_rect
            if inter.width > 0 and inter.height > 0:
                if rect.contains(d_rect) or ((inter.width * inter.height) > 0.5 * d_area):
                    shape_drawings.append(d)

        # If it's mostly vector
        if len(shape_drawings) > 0:
            for d in shape_drawings:
                path_str = ""
                for item in d["items"]:
                    cmd = item[0]
                    if cmd == "l":
                        p1, p2 = item[1], item[2]
                        path_str += f"M {p1.x - rx0:.2f} {p1.y - ry0:.2f} L {p2.x - rx0:.2f} {p2.y - ry0:.2f} "
                    elif cmd == "c":
                        p1, p2, p3, p4 = item[1], item[2], item[3], item[4]
                        path_str += f"M {p1.x - rx0:.2f} {p1.y - ry0:.2f} C {p2.x - rx0:.2f} {p2.y - ry0:.2f}, {p3.x - rx0:.2f} {p3.y - ry0:.2f}, {p4.x - rx0:.2f} {p4.y - ry0:.2f} "
                    elif cmd == "re":
                        r = item[1]
                        path_str += f"M {r.x0 - rx0:.2f} {r.y0 - ry0:.2f} h {r.width:.2f} v {r.height:.2f} h {-r.width:.2f} Z "
                    elif cmd == "qu":
                        q = item[1]
                        path_str += f"M {q.ul.x - rx0:.2f} {q.ul.y - ry0:.2f} L {q.ur.x - rx0:.2f} {q.ur.y - ry0:.2f} L {q.lr.x - rx0:.2f} {q.lr.y - ry0:.2f} L {q.ll.x - rx0:.2f} {q.ll.y - ry0:.2f} Z "

                if path_str:
                    stroke = "currentColor"
                    if d.get("color"):
                        c = d["color"]
                        stroke = f"rgb({int(c[0]*255)}, {int(c[1]*255)}, {int(c[2]*255)})"
                    fill = "none"
                    if d.get("fill"):
                        f_c = d["fill"]
                        fill = f"rgb({int(f_c[0]*255)}, {int(f_c[1]*255)}, {int(f_c[2]*255)})"
                    stroke_width = d.get("width", 1.0)
                    svg_lines.append(f'  <path d="{path_str.strip()}" stroke="{stroke}" fill="{fill}" stroke-width="{stroke_width:.2f}" stroke-linecap="round" stroke-linejoin="round" />')
            
            # Text inside
            words = page.get_text("words")
            for w in words:
                x0, y0, x1, y1, text, block_no, line_no, word_no = w
                word_rect = fitz.Rect(x0, y0, x1, y1)
                if rect.contains(word_rect):
                    tx = x0 - rx0
                    ty = y1 - ry0 - 1.5
                    svg_lines.append(f'  <text x="{tx:.2f}" y="{ty:.2f}" font-family="sans-serif" font-size="9" fill="currentColor">{text}</text>')
        else:
            svg_lines.append(f'  <image href="/shapes/{png_filename}" x="0" y="0" width="{svg_width:.2f}" height="{svg_height:.2f}" />')

        svg_lines.append("</svg>")
        svg_content = "\n".join(svg_lines)
        svg_filename = f"{shape_id}.svg"
        svg_path = os.path.join(SHAPES_DIR, svg_filename)
        with open(svg_path, "w", encoding="utf-8") as f:
            f.write(svg_content)

        # Detect tag candidate from nearby text
        default_tag = ""
        words = page.get_text("words")
        for w in words:
            x0, y0, x1, y1, text, block_no, line_no, word_no = w
            word_rect = fitz.Rect(x0, y0, x1, y1)
            # If word is inside rect, set as default tag (e.g. tag label in equipment)
            if rect.contains(word_rect) and len(text) > 2 and text not in ["Shape-", "Shape", "custom"]:
                default_tag = text
                break

        custom_shapes.append({
            "id": shape_id,
            "name": f"Extracted Shape {idx + 1}",
            "label": f"Custom-{idx + 1}",
            "type": "vector" if len(shape_drawings) > 0 else "raster",
            "category": "Extracted",
            "default_tag": default_tag,
            "png_url": f"shapes/{png_filename}",
            "svg_url": f"shapes/{svg_filename}",
            "width": int(svg_width),
            "height": int(svg_height)
        })

    return custom_shapes


class CustomRequestHandler(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path):
        # Serve static assets from PUBLIC_DIR instead of root
        path = super().translate_path(path)
        rel_path = os.path.relpath(path, WORKSPACE_DIR)
        
        # If it's a request to root or index.html, serve public/index.html
        if rel_path == "." or rel_path == "index.html" or rel_path == "":
            return os.path.join(PUBLIC_DIR, "index.html")
            
        # Serve standard paths from public
        resolved_path = os.path.join(PUBLIC_DIR, rel_path)
        
        # If file is requested from workspace directory but not public, check public first
        if not os.path.exists(resolved_path) and os.path.exists(os.path.join(PUBLIC_DIR, path)):
            return os.path.join(PUBLIC_DIR, path)

        return resolved_path

    def end_headers(self):
        # Disable caching for development
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        super().end_headers()

    def do_GET(self):
        # Route API requests
        parsed_url = urllib.parse.urlparse(self.path)
        path = parsed_url.path

        if path == "/api/shapes":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            
            # Read shapes.json
            metadata_path = os.path.join(SHAPES_DIR, "shapes.json")
            if os.path.exists(metadata_path):
                with open(metadata_path, "r", encoding="utf-8") as f:
                    self.wfile.write(f.read().encode("utf-8"))
            else:
                # Extract if not exists
                shapes = extract_standard_shapes()
                self.wfile.write(json.dumps(shapes).encode("utf-8"))
            return

        super().do_GET()

    def do_POST(self):
        parsed_url = urllib.parse.urlparse(self.path)
        path = parsed_url.path

        if path == "/api/upload":
            # Parse multipart PDF upload
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length)

            # Get boundary
            content_type = self.headers.get('Content-Type', '')
            if 'boundary=' not in content_type:
                self.send_error_json(400, "Content-Type must be multipart/form-data with a boundary")
                return
            
            boundary = content_type.split('boundary=')[1]
            files = self.parse_multipart(body, boundary)
            
            if 'pdfFile' not in files:
                self.send_error_json(400, "Missing 'pdfFile' in form data")
                return

            pdf_file = files['pdfFile']
            if not pdf_file['filename'].lower().endswith('.pdf'):
                self.send_error_json(400, "Only PDF files are supported")
                return

            try:
                # Segment shapes
                shapes = segment_custom_pdf(pdf_file['content'])
                
                # Append/write to shapes.json if desired, or return list
                # For this session, we return them directly to be added to the library
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps(shapes).encode('utf-8'))
            except Exception as e:
                self.send_error_json(500, f"Error processing PDF: {str(e)}")
            return




        self.send_error(404, "Endpoint not found")

    def parse_multipart(self, body, boundary):
        boundary_bytes = b'--' + boundary.encode('utf-8')
        parts = body.split(boundary_bytes)
        files = {}
        for part in parts:
            if not part or part == b'--\r\n' or part == b'--':
                continue
            if b'\r\n\r\n' in part:
                headers, content = part.split(b'\r\n\r\n', 1)
                # Strip trailing CRLF
                if content.endswith(b'\r\n'):
                    content = content[:-2]
                elif content.endswith(b'\n'):
                    content = content[:-1]
                
                headers_str = headers.decode('utf-8', errors='ignore')
                if 'filename="' in headers_str:
                    filename = headers_str.split('filename="')[1].split('"')[0]
                    name = headers_str.split('name="')[1].split('"')[0]
                    files[name] = {"filename": filename, "content": content}
        return files

    def send_error_json(self, status_code, message):
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps({"error": message}).encode('utf-8'))


if __name__ == "__main__":
    # Pre-extract standard shapes on server startup
    try:
        extract_standard_shapes()
    except Exception as e:
        print("Failed standard shapes pre-extraction:", e)

    # Start Server
    handler = CustomRequestHandler
    # Bind to localhost
    with socketserver.TCPServer(("127.0.0.1", PORT), handler) as httpd:
        print(f"Server started at http://localhost:{PORT}")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nShutting down server...")
            httpd.shutdown()
            sys.exit(0)
