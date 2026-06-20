// Application State
const state = {
    zoom: 1.0,
    gridSnapping: true,
    gridSize: 15,
    connectMode: false,
    shapes: [],
    placedNodes: [],
    wires: [],
    selectedNode: null,
    activeWire: null,
    svgCache: {} // Caches inline SVG content to avoid multiple fetches
};

// DOM References
const dom = {
    libraryGrid: document.getElementById('library-grid'),
    librarySearch: document.getElementById('library-search'),
    tabButtons: document.querySelectorAll('.tab-btn'),
    canvasContainer: document.getElementById('canvas-container'),
    canvasWorkspace: document.getElementById('canvas-workspace'),
    canvasElements: document.getElementById('canvas-elements-container'),
    svgOverlay: document.getElementById('canvas-svg-overlay'),
    zoomIndicator: document.getElementById('zoom-indicator'),
    btnZoomIn: document.getElementById('btn-zoom-in'),
    btnZoomOut: document.getElementById('btn-zoom-out'),
    btnZoomReset: document.getElementById('btn-zoom-reset'),
    btnGridToggle: document.getElementById('btn-grid-toggle'),
    btnWireMode: document.getElementById('btn-wire-mode'),
    btnClearCanvas: document.getElementById('btn-clear-canvas'),
    propertiesPanel: document.getElementById('properties-panel'),
    propertiesEmpty: document.getElementById('properties-empty'),
    propertiesContent: document.getElementById('properties-content'),
    propThumbnail: document.getElementById('prop-thumbnail'),
    propShapeLabel: document.getElementById('prop-shape-label'),
    propShapeType: document.getElementById('prop-shape-type'),
    propName: document.getElementById('prop-name'),
    propTag: document.getElementById('prop-tag'),
    propStatus: document.getElementById('prop-status'),
    customPropertiesList: document.getElementById('custom-properties-list'),
    btnAddProperty: document.getElementById('btn-add-property'),
    uploadZone: document.getElementById('upload-zone'),
    fileInput: document.getElementById('pdf-file-input'),
    uploadStatus: document.getElementById('upload-status'),
    toast: document.getElementById('toast')
};

// Initialize Application
document.addEventListener('DOMContentLoaded', () => {
    loadShapes();
    setupCanvasEvents();
    setupToolbarEvents();
    setupPropertiesPanel();
    setupUploadEvents();
    setupSelectionClearer();
});

// Toast Notifications Helper
function showToast(message, type = 'info') {
    dom.toast.className = `toast show ${type}`;
    dom.toast.innerHTML = `<span>💬</span> ${message}`;
    setTimeout(() => {
        dom.toast.classList.remove('show');
    }, 3000);
}

// ----------------------------------------------------
// 1. Shapes Library & Filtering
// ----------------------------------------------------
async function loadShapes() {
    try {
        const response = await fetch('/api/shapes');
        if (!response.ok) throw new Error("Failed to load shapes metadata");
        state.shapes = await response.ok ? await response.json() : [];
        renderLibraryGrid();
        showToast("Shapes library loaded successfully", "success");
    } catch (error) {
        showToast(error.message, "error");
    }
}

function renderLibraryGrid(filterCategory = 'all', searchQuery = '') {
    dom.libraryGrid.innerHTML = '';
    
    const filtered = state.shapes.filter(shape => {
        const matchCategory = filterCategory === 'all' || shape.category === filterCategory;
        const matchSearch = shape.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
                            shape.label.toLowerCase().includes(searchQuery.toLowerCase()) ||
                            (shape.default_tag && shape.default_tag.toLowerCase().includes(searchQuery.toLowerCase()));
        return matchCategory && matchSearch;
    });

    if (filtered.length === 0) {
        dom.libraryGrid.innerHTML = '<div style="grid-column: span 2; text-align: center; color: var(--text-muted); font-size: 0.75rem; padding: 1rem;">No symbols found</div>';
        return;
    }

    filtered.forEach(shape => {
        const card = document.createElement('div');
        card.className = 'symbol-card';
        card.draggable = true;
        card.setAttribute('data-shape-id', shape.id);
        
        // Inside preview container
        const previewContainer = document.createElement('div');
        previewContainer.className = 'symbol-preview-container';
        
        // Fetch and cache vector SVGs to allow styling, otherwise standard image
        if (shape.type === 'vector') {
            loadSvgInline(shape.svg_url, previewContainer);
        } else {
            const img = document.createElement('img');
            img.src = shape.png_url;
            img.alt = shape.name;
            previewContainer.appendChild(img);
        }

        const nameSpan = document.createElement('span');
        nameSpan.className = 'symbol-name';
        nameSpan.textContent = shape.name;

        const tagSpan = document.createElement('span');
        tagSpan.className = 'symbol-label-tag';
        tagSpan.textContent = shape.default_tag ? shape.default_tag : shape.label;

        card.appendChild(previewContainer);
        card.appendChild(nameSpan);
        card.appendChild(tagSpan);

        // Drag Start event
        card.addEventListener('dragstart', (e) => {
            e.dataTransfer.setData('text/plain', shape.id);
            card.classList.add('dragging-ghost');
        });

        card.addEventListener('dragend', () => {
            card.classList.remove('dragging-ghost');
        });

        dom.libraryGrid.appendChild(card);
    });
}

// Inline SVGs for CSS coloring
async function loadSvgInline(url, container) {
    if (state.svgCache[url]) {
        container.innerHTML = state.svgCache[url];
        return;
    }
    try {
        const res = await fetch(url);
        if (res.ok) {
            const text = await res.text();
            state.svgCache[url] = text;
            container.innerHTML = text;
        }
    } catch (e) {
        console.error("Error fetching inline SVG:", e);
    }
}

// Setup library tabs and search inputs
dom.librarySearch.addEventListener('input', (e) => {
    const activeTab = document.querySelector('.tab-btn.active').getAttribute('data-tab');
    renderLibraryGrid(activeTab, e.target.value);
});

dom.tabButtons.forEach(btn => {
    btn.addEventListener('click', () => {
        dom.tabButtons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const cat = btn.getAttribute('data-tab');
        renderLibraryGrid(cat, dom.librarySearch.value);
    });
});


// ----------------------------------------------------
// 2. Canvas Operations (Drag, Move, Node Placement)
// ----------------------------------------------------
function setupCanvasEvents() {
    const canvas = dom.canvasWorkspace;

    // Standard Drag Over
    canvas.addEventListener('dragover', (e) => {
        e.preventDefault();
    });

    // Drop Item
    canvas.addEventListener('drop', async (e) => {
        e.preventDefault();
        const shapeId = e.dataTransfer.getData('text/plain');
        const shape = state.shapes.find(s => s.id === shapeId);
        if (!shape) return;

        // Calculate positions
        const rect = canvas.getBoundingClientRect();
        let x = (e.clientX - rect.left) / state.zoom;
        let y = (e.clientY - rect.top) / state.zoom;

        // Snapping
        if (state.gridSnapping) {
            x = Math.round(x / state.gridSize) * state.gridSize;
            y = Math.round(y / state.gridSize) * state.gridSize;
        }

        // Center drop position on shape anchor center
        x -= shape.width / 2;
        y -= shape.height / 2;

        createCanvasNode(shape, x, y);
    });
}

function createCanvasNode(shape, x, y) {
    const nodeId = 'node_' + Math.random().toString(36).substr(2, 9);
    const node = {
        id: nodeId,
        shapeId: shape.id,
        name: shape.name,
        label: shape.label,
        tag: shape.default_tag || shape.label,
        type: shape.type,
        png_url: shape.png_url,
        svg_url: shape.svg_url,
        x: x,
        y: y,
        width: shape.width,
        height: shape.height,
        rotation: 0,
        status: 'Active',
        properties: {}
    };

    state.placedNodes.push(node);
    renderNodeElement(node);
    selectNode(node);
}

function renderNodeElement(node) {
    const el = document.createElement('div');
    el.className = 'canvas-node';
    el.id = node.id;
    el.style.left = `${node.x}px`;
    el.style.top = `${node.y}px`;
    el.style.width = `${node.width}px`;
    el.style.height = `${node.height}px`;

    // Load Preview
    if (node.type === 'vector') {
        loadSvgInline(node.svg_url, el);
    } else {
        const img = document.createElement('img');
        img.src = node.png_url;
        img.alt = node.name;
        el.appendChild(img);
    }

    // Add Label Overlay & Custom Properties Container
    const labelContainer = document.createElement('div');
    labelContainer.className = 'node-label-container';
    labelContainer.id = `label_container_${node.id}`;

    const label = document.createElement('div');
    label.className = 'node-label';
    label.id = `label_${node.id}`;
    label.textContent = node.tag;
    labelContainer.appendChild(label);

    const propsList = document.createElement('div');
    propsList.className = 'node-props-list';
    propsList.id = `props_list_${node.id}`;
    labelContainer.appendChild(propsList);

    el.appendChild(labelContainer);

    // Add Anchors (Connecting points)
    const anchors = ['top', 'right', 'bottom', 'left'];
    anchors.forEach(pos => {
        const a = document.createElement('div');
        a.className = `node-anchor anchor-${pos}`;
        a.setAttribute('data-anchor', pos);
        a.setAttribute('data-node-id', node.id);
        el.appendChild(a);
        
        // Attach event listeners for wire drawing
        a.addEventListener('mousedown', (e) => {
            if (state.connectMode) {
                e.stopPropagation();
                startWireDrawing(node.id, pos, e);
            }
        });
    });

    // Node Drag to Move handlers
    el.addEventListener('mousedown', (e) => {
        if (state.connectMode) return; // Prevent drag in connection mode
        e.stopPropagation();
        selectNode(node);
        
        let startX = e.clientX;
        let startY = e.clientY;
        let nodeStartX = node.x;
        let nodeStartY = node.y;

        const onMouseMove = (moveEv) => {
            const dx = (moveEv.clientX - startX) / state.zoom;
            const dy = (moveEv.clientY - startY) / state.zoom;
            
            let newX = nodeStartX + dx;
            let newY = nodeStartY + dy;

            if (state.gridSnapping) {
                newX = Math.round(newX / state.gridSize) * state.gridSize;
                newY = Math.round(newY / state.gridSize) * state.gridSize;
            }

            node.x = newX;
            node.y = newY;
            
            el.style.left = `${newX}px`;
            el.style.top = `${newY}px`;
            
            // Re-render all wires
            drawWires();
        };

        const onMouseUp = () => {
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
        };

        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
    });

    dom.canvasElements.appendChild(el);
}


// ----------------------------------------------------
// 3. Selection & Properties Panel Binding
// ----------------------------------------------------
function selectNode(node) {
    // Remove previous selection classes
    document.querySelectorAll('.canvas-node').forEach(el => el.classList.remove('selected'));
    
    state.selectedNode = node;
    
    if (node) {
        const el = document.getElementById(node.id);
        if (el) el.classList.add('selected');
        
        // Bind properties to panel
        dom.propertiesEmpty.style.display = 'none';
        dom.propertiesContent.style.display = 'flex';
        
        // Thumbnail & Title
        dom.propThumbnail.innerHTML = '';
        if (node.type === 'vector') {
            loadSvgInline(node.svg_url, dom.propThumbnail);
        } else {
            const img = document.createElement('img');
            img.src = node.png_url;
            img.alt = node.name;
            dom.propThumbnail.appendChild(img);
        }

        dom.propShapeLabel.textContent = node.label;
        dom.propShapeType.textContent = node.type;
        
        dom.propName.value = node.name;
        dom.propTag.value = node.tag;
        dom.propStatus.value = node.status;
        
        renderCustomPropertiesList();
    } else {
        dom.propertiesEmpty.style.display = 'flex';
        dom.propertiesContent.style.display = 'none';
    }
}

function setupSelectionClearer() {
    // Clear selection when clicking canvas background
    dom.canvasContainer.addEventListener('mousedown', (e) => {
        if (e.target === dom.canvasContainer || e.target === dom.canvasWorkspace || e.target === dom.svgOverlay) {
            selectNode(null);
        }
    });
}

function setupPropertiesPanel() {
    // Property change listeners
    dom.propName.addEventListener('input', (e) => {
        if (state.selectedNode) {
            state.selectedNode.name = e.target.value;
        }
    });

    dom.propTag.addEventListener('input', (e) => {
        if (state.selectedNode) {
            state.selectedNode.tag = e.target.value;
            // Update Canvas tag label instantly
            const lbl = document.getElementById(`label_${state.selectedNode.id}`);
            if (lbl) lbl.textContent = e.target.value;
        }
    });

    dom.propStatus.addEventListener('change', (e) => {
        if (state.selectedNode) {
            state.selectedNode.status = e.target.value;
        }
    });

    // Custom Properties Adder
    dom.btnAddProperty.addEventListener('click', () => {
        if (!state.selectedNode) return;
        const newKey = `Property_${Object.keys(state.selectedNode.properties).length + 1}`;
        state.selectedNode.properties[newKey] = '';
        renderCustomPropertiesList();
    });
}

function renderCustomPropertiesList() {
    dom.customPropertiesList.innerHTML = '';
    if (!state.selectedNode) return;

    const props = state.selectedNode.properties;
    Object.entries(props).forEach(([key, val]) => {
        const row = document.createElement('div');
        row.className = 'custom-prop-row';

        const keyInput = document.createElement('input');
        keyInput.type = 'text';
        keyInput.value = key;
        keyInput.placeholder = 'Key';
        
        const valInput = document.createElement('input');
        valInput.type = 'text';
        valInput.value = val;
        valInput.placeholder = 'Value';

        const delBtn = document.createElement('button');
        delBtn.className = 'btn-delete-prop';
        delBtn.textContent = '❌';
        delBtn.title = 'Delete Attribute';

        // Keep local key update tracker
        let oldKey = key;
        keyInput.addEventListener('change', (e) => {
            const newKey = e.target.value.trim();
            if (newKey && newKey !== oldKey) {
                // Delete old value, set new value
                state.selectedNode.properties[newKey] = state.selectedNode.properties[oldKey];
                delete state.selectedNode.properties[oldKey];
                oldKey = newKey;
                renderCustomPropertiesList();
            }
        });

        valInput.addEventListener('input', (e) => {
            state.selectedNode.properties[oldKey] = e.target.value;
            updateNodePropertiesLabels(state.selectedNode);
        });

        delBtn.addEventListener('click', () => {
            delete state.selectedNode.properties[oldKey];
            renderCustomPropertiesList();
        });

        row.appendChild(keyInput);
        row.appendChild(valInput);
        row.appendChild(delBtn);

        dom.customPropertiesList.appendChild(row);
    });
    updateNodePropertiesLabels(state.selectedNode);
}

function updateNodePropertiesLabels(node) {
    if (!node) return;
    const propsList = document.getElementById(`props_list_${node.id}`);
    if (!propsList) return;
    propsList.innerHTML = '';
    Object.entries(node.properties).forEach(([key, val]) => {
        if (key.trim()) {
            const item = document.createElement('div');
            item.className = 'node-prop-item';
            item.innerHTML = `<span class="prop-key">${key}</span><span class="prop-val">${val}</span>`;
            propsList.appendChild(item);
        }
    });
}


// ----------------------------------------------------
// 4. Wire Connections Logic (Bezier Curve Routing)
// ----------------------------------------------------
function startWireDrawing(nodeId, anchor, mousedownEvent) {
    const startPoint = getAnchorCoordinate(nodeId, anchor);
    state.activeWire = {
        sourceNodeId: nodeId,
        sourceAnchor: anchor,
        x1: startPoint.x,
        y1: startPoint.y,
        x2: startPoint.x,
        y2: startPoint.y
    };

    // Highlight valid targets (all other anchors)
    document.querySelectorAll('.node-anchor').forEach(el => {
        const nid = el.getAttribute('data-node-id');
        if (nid !== nodeId) {
            el.classList.add('valid-target');
        }
    });

    const onMouseMove = (moveEv) => {
        const rect = dom.canvasWorkspace.getBoundingClientRect();
        state.activeWire.x2 = (moveEv.clientX - rect.left) / state.zoom;
        state.activeWire.y2 = (moveEv.clientY - rect.top) / state.zoom;
        drawWires();
    };

    const onMouseUp = (upEv) => {
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);

        // Remove highlights
        document.querySelectorAll('.node-anchor').forEach(el => el.classList.remove('valid-target'));

        // Check if cursor ended on a valid target anchor
        const target = upEv.target;
        if (target && target.classList.contains('node-anchor') && target.getAttribute('data-node-id') !== nodeId) {
            const targetNodeId = target.getAttribute('data-node-id');
            const targetAnchor = target.getAttribute('data-anchor');
            
            // Avoid duplicate connection
            const dup = state.wires.find(w => 
                (w.sourceNodeId === nodeId && w.sourceAnchor === anchor && w.targetNodeId === targetNodeId && w.targetAnchor === targetAnchor) ||
                (w.sourceNodeId === targetNodeId && w.sourceAnchor === targetAnchor && w.targetNodeId === nodeId && w.targetAnchor === anchor)
            );

            if (!dup) {
                state.wires.push({
                    id: 'wire_' + Math.random().toString(36).substr(2, 9),
                    sourceNodeId: nodeId,
                    sourceAnchor: anchor,
                    targetNodeId: targetNodeId,
                    targetAnchor: targetAnchor
                });
                showToast("Connected nodes successfully", "success");
            }
        }

        state.activeWire = null;
        drawWires();
    };

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
}

function getAnchorCoordinate(nodeId, anchor) {
    const node = state.placedNodes.find(n => n.id === nodeId);
    if (!node) return { x: 0, y: 0 };

    switch (anchor) {
        case 'top':
            return { x: node.x + node.width / 2, y: node.y };
        case 'right':
            return { x: node.x + node.width, y: node.y + node.height / 2 };
        case 'bottom':
            return { x: node.x + node.width / 2, y: node.y + node.height };
        case 'left':
            return { x: node.x, y: node.y + node.height / 2 };
        default:
            return { x: node.x, y: node.y };
    }
}

// Renders all curves inside SVG overlay
function drawWires() {
    // Clear overlay
    dom.svgOverlay.innerHTML = '';

    // Draw saved connections
    state.wires.forEach(wire => {
        const p1 = getAnchorCoordinate(wire.sourceNodeId, wire.sourceAnchor);
        const p2 = getAnchorCoordinate(wire.targetNodeId, wire.targetAnchor);
        
        const pathData = calculateBezierPath(p1, wire.sourceAnchor, p2, wire.targetAnchor);
        
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", pathData);
        path.setAttribute("class", "wire-path active");
        path.setAttribute("id", wire.id);
        
        // Add double click handler to delete connections
        path.style.pointerEvents = 'stroke';
        path.addEventListener('dblclick', () => {
            state.wires = state.wires.filter(w => w.id !== wire.id);
            drawWires();
            showToast("Connection deleted", "info");
        });

        dom.svgOverlay.appendChild(path);
    });

    // Draw temporary connection line if user is currently routing one
    if (state.activeWire) {
        const p1 = { x: state.activeWire.x1, y: state.activeWire.y1 };
        const p2 = { x: state.activeWire.x2, y: state.activeWire.y2 };
        
        // Rough estimate direction based on source anchor
        const pathData = calculateBezierPath(p1, state.activeWire.sourceAnchor, p2, getOppositeAnchor(state.activeWire.sourceAnchor));
        
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", pathData);
        path.setAttribute("class", "wire-path temp");
        dom.svgOverlay.appendChild(path);
    }
}

function getOppositeAnchor(anchor) {
    if (anchor === 'top') return 'bottom';
    if (anchor === 'bottom') return 'top';
    if (anchor === 'left') return 'right';
    return 'left';
}

function calculateBezierPath(p1, a1, p2, a2) {
    // Distance/Offset for control points
    const dx = Math.abs(p2.x - p1.x);
    const dy = Math.abs(p2.y - p1.y);
    const offset = Math.max(30, Math.min(100, Math.max(dx, dy) / 2));

    let cp1x = p1.x;
    let cp1y = p1.y;
    let cp2x = p2.x;
    let cp2y = p2.y;

    // Offset control point 1 based on anchor direction
    if (a1 === 'top') cp1y -= offset;
    else if (a1 === 'bottom') cp1y += offset;
    else if (a1 === 'left') cp1x -= offset;
    else if (a1 === 'right') cp1x += offset;

    // Offset control point 2 based on anchor direction
    if (a2 === 'top') cp2y -= offset;
    else if (a2 === 'bottom') cp2y += offset;
    else if (a2 === 'left') cp2x -= offset;
    else if (a2 === 'right') cp2x += offset;

    return `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
}


// ----------------------------------------------------
// 5. Toolbar Actions (Zoom, Snapping, Connection Modes)
// ----------------------------------------------------
function setupToolbarEvents() {
    // Zoom In
    dom.btnZoomIn.addEventListener('click', () => {
        if (state.zoom < 2.0) {
            state.zoom += 0.1;
            applyZoom();
        }
    });

    // Zoom Out
    dom.btnZoomOut.addEventListener('click', () => {
        if (state.zoom > 0.5) {
            state.zoom -= 0.1;
            applyZoom();
        }
    });

    // Zoom Reset
    dom.btnZoomReset.addEventListener('click', () => {
        state.zoom = 1.0;
        applyZoom();
    });

    // Snap to Grid
    dom.btnGridToggle.addEventListener('click', () => {
        state.gridSnapping = !state.gridSnapping;
        dom.btnGridToggle.className = `toolbar-btn ${state.gridSnapping ? 'active' : ''}`;
        showToast(state.gridSnapping ? "Grid Snapping: On" : "Grid Snapping: Off", "info");
    });

    // Connection Mode (Connect wires)
    dom.btnWireMode.addEventListener('click', () => {
        state.connectMode = !state.connectMode;
        dom.btnWireMode.className = `toolbar-btn ${state.connectMode ? 'active' : ''}`;
        
        if (state.connectMode) {
            document.body.classList.add('wire-routing-mode');
            showToast("Connection Mode Active: drag anchor dots to link shapes", "info");
        } else {
            document.body.classList.remove('wire-routing-mode');
            showToast("Connection Mode Disabled", "info");
        }
    });

    // Clear Canvas
    dom.btnClearCanvas.addEventListener('click', () => {
        if (confirm("Are you sure you want to clear the diagram workspace?")) {
            state.placedNodes = [];
            state.wires = [];
            dom.canvasElements.innerHTML = '';
            drawWires();
            selectNode(null);
            showToast("Workspace cleared", "info");
        }
    });

}

function applyZoom() {
    dom.canvasWorkspace.style.transform = `scale(${state.zoom})`;
    dom.zoomIndicator.textContent = `${Math.round(state.zoom * 100)}%`;
}







// ----------------------------------------------------
// 7. Custom PDF Dynamic Shape Extraction
// ----------------------------------------------------
function setupUploadEvents() {
    const zone = dom.uploadZone;
    
    // Prevent default behaviors
    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
        zone.addEventListener(eventName, (e) => e.preventDefault(), false);
    });

    ['dragenter', 'dragover'].forEach(eventName => {
        zone.addEventListener(eventName, () => zone.classList.add('dragover'), false);
    });

    ['dragleave', 'drop'].forEach(eventName => {
        zone.addEventListener(eventName, () => zone.classList.remove('dragover'), false);
    });

    // Handle Dropped Files
    zone.addEventListener('drop', (e) => {
        const dt = e.dataTransfer;
        const files = dt.files;
        if (files.length > 0) {
            handlePdfFile(files[0]);
        }
    });

    // Handle File Input Select
    dom.fileInput.addEventListener('change', (e) => {
        if (e.target.files.length > 0) {
            handlePdfFile(e.target.files[0]);
        }
    });
}

async function handlePdfFile(file) {
    if (!file.name.toLowerCase().endsWith('.pdf')) {
        dom.uploadStatus.className = 'upload-status error';
        dom.uploadStatus.textContent = "Only PDF files are supported.";
        return;
    }

    dom.uploadStatus.className = 'upload-status';
    dom.uploadStatus.textContent = "Uploading & extracting shapes...";
    
    try {
        const formData = new FormData();
        formData.append('pdfFile', file);

        const res = await fetch('/api/upload', {
            method: 'POST',
            body: formData
        });

        if (!res.ok) {
            const err = await res.json();
            throw new Error(err.error || "Failed to parse PDF file");
        }

        const customShapes = await res.json();
        
        if (customShapes.length === 0) {
            dom.uploadStatus.className = 'upload-status error';
            dom.uploadStatus.textContent = "No distinct shape regions detected.";
            return;
        }

        // Add custom shapes to the shapes registry
        customShapes.forEach(shape => {
            // Check if already exists in registry
            if (!state.shapes.find(s => s.id === shape.id)) {
                state.shapes.push(shape);
            }
        });

        // Switch to extracted/custom tab category in grid
        dom.tabButtons.forEach(btn => btn.classList.remove('active'));
        // We'll filter grid using the new custom category
        renderLibraryGrid('Extracted');
        
        dom.uploadStatus.className = 'upload-status success';
        dom.uploadStatus.textContent = `Extracted ${customShapes.length} shapes successfully!`;
        showToast(`Dynamic extraction finished: added ${customShapes.length} items`, "success");
    } catch (e) {
        dom.uploadStatus.className = 'upload-status error';
        dom.uploadStatus.textContent = e.message;
        showToast(e.message, "error");
    }
}
