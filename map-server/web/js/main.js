// Main application initialization and coordination

let mapRenderer;
let poiManager;

// Initialize the application when DOM is loaded
document.addEventListener('DOMContentLoaded', async () => {
    console.log('Initializing Veloren Map Viewer...');
    
    // Show loading overlay
    const loadingOverlay = document.getElementById('loadingOverlay');
    loadingOverlay.classList.remove('hidden');

    try {
        // Initialize map renderer
        const canvas = document.getElementById('mapCanvas');
        mapRenderer = new MapRenderer(canvas);
        
        // Initialize POI manager
        poiManager = new PoiManager(mapRenderer);
        
        // Setup event listeners for UI controls
        setupUIControls();
        
        // Load initial data
        await loadInitialData();
        
        // Setup render loop
        setupRenderLoop();
        
        console.log('Application initialized successfully');
    } catch (error) {
        console.error('Failed to initialize application:', error);
        showError('Failed to initialize map viewer. Please refresh the page.');
    } finally {
        // Hide loading overlay
        loadingOverlay.classList.add('hidden');
    }
});

async function loadInitialData() {
    console.log('Loading initial data...');
    
    // Load map metadata first
    await mapRenderer.loadMetadata();
    
    // Load POIs
    await poiManager.loadPois();
    
    console.log('Initial data loaded');
}

function setupUIControls() {
    // POI toggle button
    const togglePoisButton = document.getElementById('togglePois');
    togglePoisButton.addEventListener('click', () => {
        poiManager.toggleVisibility();
        togglePoisButton.textContent = poiManager.showPois ? 'Hide POIs' : 'Show POIs';
    });

    // Grid toggle button
    const toggleGridButton = document.getElementById('toggleGrid');
    toggleGridButton.addEventListener('click', () => {
        mapRenderer.toggleGrid();
        toggleGridButton.textContent = mapRenderer.showGrid ? 'Hide Grid' : 'Show Grid';
    });

    // Layer selection
    const layerSelect = document.getElementById('layerSelect');
    layerSelect.addEventListener('change', (e) => {
        mapRenderer.setLayer(e.target.value);
    });

    // Zoom controls
    const zoomInButton = document.getElementById('zoomIn');
    const zoomOutButton = document.getElementById('zoomOut');
    
    zoomInButton.addEventListener('click', () => {
        mapRenderer.zoomIn();
    });
    
    zoomOutButton.addEventListener('click', () => {
        mapRenderer.zoomOut();
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
        switch (e.key) {
            case '+':
            case '=':
                e.preventDefault();
                mapRenderer.zoomIn();
                break;
            case '-':
                e.preventDefault();
                mapRenderer.zoomOut();
                break;
            case 'g':
                if (e.ctrlKey) {
                    e.preventDefault();
                    mapRenderer.toggleGrid();
                    toggleGridButton.textContent = mapRenderer.showGrid ? 'Hide Grid' : 'Show Grid';
                }
                break;
            case 'p':
                if (e.ctrlKey) {
                    e.preventDefault();
                    poiManager.toggleVisibility();
                    togglePoisButton.textContent = poiManager.showPois ? 'Hide POIs' : 'Show POIs';
                }
                break;
        }
    });
}

function setupRenderLoop() {
    // Override the map renderer's render method to also render POI overlay
    const originalRender = mapRenderer.render.bind(mapRenderer);
    mapRenderer.render = function() {
        originalRender();
        // Render POIs on top
        setTimeout(() => {
            poiManager.renderOverlay();
        }, 0);
    };
    
    // Initial render
    mapRenderer.render();
}

function showError(message) {
    const errorDiv = document.createElement('div');
    errorDiv.style.cssText = `
        position: fixed;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        background: #f44336;
        color: white;
        padding: 1rem 2rem;
        border-radius: 4px;
        box-shadow: 0 4px 8px rgba(0,0,0,0.3);
        z-index: 10000;
        text-align: center;
        max-width: 400px;
    `;
    errorDiv.textContent = message;
    document.body.appendChild(errorDiv);
    
    // Auto remove after 5 seconds
    setTimeout(() => {
        if (errorDiv.parentNode) {
            errorDiv.parentNode.removeChild(errorDiv);
        }
    }, 5000);
    
    // Click to dismiss
    errorDiv.addEventListener('click', () => {
        if (errorDiv.parentNode) {
            errorDiv.parentNode.removeChild(errorDiv);
        }
    });
}

// Utility function to format coordinates
function formatCoordinates(x, y) {
    return `(${x.toFixed(0)}, ${y.toFixed(0)})`;
}

// Export for debugging
window.mapViewer = {
    mapRenderer,
    poiManager,
    showError
};
