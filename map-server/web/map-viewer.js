class VelorenMapViewer {
    constructor() {
        this.canvas = document.getElementById('mapCanvas');
        this.ctx = this.canvas.getContext('2d');
        
        // Map state
        this.viewX = 0;
        this.viewY = 0;
        this.zoom = 1.0; // Start at normal zoom, will be adjusted when metadata loads
        this.worldSize = { x: 1024, y: 1024 };
        this.chunkSize = 32;
        this.currentLayer = 'altitude';
        this.showPois = true;
        
        // Performance settings
        this.maxConcurrentRequests = 6;
        this.chunkCacheLimit = 1024; // Large cache for smooth exploration
        this.renderDistance = 3; // chunks around viewport
        this.lowQualityThreshold = 0.5; // zoom level for low quality rendering
        
        // Data caches
        this.chunkCache = new Map();
        this.poiCache = new Map();
        this.imageDataCache = new Map();
        this.activeRequests = new Set();
        
        // Rendering optimization
        this.lastRenderTime = 0;
        this.renderThrottleMs = 16; // ~60fps
        this.offscreenCanvas = document.createElement('canvas');
        this.offscreenCtx = this.offscreenCanvas.getContext('2d');
        
        // Event state
        this.isDragging = false;
        this.dragStart = { x: 0, y: 0 };
        this.viewStart = { x: 0, y: 0 };
        
        this.init();
    }
    
    async init() {
        try {
            console.log('Initializing Veloren Map Viewer...');
            this.setupCanvas();
            this.setupEventListeners();
            console.log('Canvas and event listeners set up');
            
            await this.loadMapMetadata();
            console.log('Metadata loaded');
            
            await this.loadPois();
            console.log('POIs loaded');
            
            this.render();
            console.log('Initial render complete');
            
            // Start background chunk loading
            this.startChunkLoader();
            console.log('Chunk loader started');
            
        } catch (error) {
            console.error('Failed to initialize map viewer:', error);
            this.setLoadingStatus('Error: Failed to initialize');
        }
    }
    
    setupCanvas() {
        this.resizeCanvas();
        window.addEventListener('resize', () => this.resizeCanvas());
    }
    
    resizeCanvas() {
        const rect = this.canvas.parentElement.getBoundingClientRect();
        this.canvas.width = rect.width;
        this.canvas.height = rect.height;
        this.render();
    }
    
    setupEventListeners() {
        // Mouse events for panning and zooming
        this.canvas.addEventListener('mousedown', (e) => this.handleMouseDown(e));
        this.canvas.addEventListener('mousemove', (e) => this.handleMouseMove(e));
        this.canvas.addEventListener('mouseup', (e) => this.handleMouseUp(e));
        this.canvas.addEventListener('wheel', (e) => this.handleWheel(e));
        
        // Touch events for mobile
        this.canvas.addEventListener('touchstart', (e) => this.handleTouchStart(e));
        this.canvas.addEventListener('touchmove', (e) => this.handleTouchMove(e));
        this.canvas.addEventListener('touchend', (e) => this.handleTouchEnd(e));
        
        // UI controls
        document.getElementById('layerSelect').addEventListener('change', (e) => {
            this.currentLayer = e.target.value;
            this.clearImageCache();
            this.render();
        });
        
        document.getElementById('showPois').addEventListener('change', (e) => {
            this.showPois = e.target.checked;
            this.render();
        });
        
        document.getElementById('resetView').addEventListener('click', () => this.resetView());
        document.getElementById('centerMap').addEventListener('click', () => this.centerMap());
        
        document.getElementById('opacitySlider').addEventListener('input', (e) => {
            const value = parseFloat(e.target.value);
            document.getElementById('opacityValue').textContent = Math.round(value * 100) + '%';
            this.ctx.globalAlpha = value;
            this.render();
        });
    }
    
    async loadMapMetadata() {
        try {
            const response = await fetch('/api/metadata');
            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }
            const metadata = await response.json();
            console.log('Loaded metadata:', metadata);
            
            // IMPORTANT: world_size from API is in chunks, not world units
            // Convert to actual world size in world units
            this.worldSizeInChunks = { x: metadata.world_size[0], y: metadata.world_size[1] };
            this.chunkSize = metadata.chunk_size;
            this.worldSize = { 
                x: this.worldSizeInChunks.x * this.chunkSize, 
                y: this.worldSizeInChunks.y * this.chunkSize 
            };
            
            console.log(`World size: ${this.worldSizeInChunks.x}x${this.worldSizeInChunks.y} chunks = ${this.worldSize.x}x${this.worldSize.y} world units`);
            
            // Set initial zoom to show entire world
            this.setZoomToFitWorld();
            
        } catch (error) {
            console.error('Failed to load map metadata:', error);
            this.setLoadingStatus('Error loading metadata');
        }
    }
    
    async loadPois() {
        try {
            this.setLoadingStatus('Loading POIs...');
            const response = await fetch('/api/pois');
            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }
            const pois = await response.json();
            console.log(`Loaded ${pois.length} POIs`);
            
            // Create spatial index for POIs
            this.poiSpatialIndex = new Map();
            pois.forEach(poi => {
                const chunkX = Math.floor(poi.position[0] / this.chunkSize);
                const chunkY = Math.floor(poi.position[1] / this.chunkSize);
                const key = `${chunkX},${chunkY}`;
                
                if (!this.poiSpatialIndex.has(key)) {
                    this.poiSpatialIndex.set(key, []);
                }
                this.poiSpatialIndex.get(key).push(poi);
            });
            
            this.setLoadingStatus('Ready');
        } catch (error) {
            console.error('Failed to load POIs:', error);
            this.setLoadingStatus('Error loading POIs');
        }
    }
    
    startChunkLoader() {
        setInterval(() => {
            if (this.activeRequests.size < this.maxConcurrentRequests) {
                this.loadVisibleChunks();
            }
        }, 500); // Slower interval for debugging
    }
    
    loadVisibleChunks() {
        const visibleChunks = this.getVisibleChunks();
        const chunksToLoad = [];
        
        console.log(`Visible chunks: ${visibleChunks.length}, Active requests: ${this.activeRequests.size}`);
        
        visibleChunks.forEach(chunk => {
            const key = `${chunk.x},${chunk.y}`;
            if (!this.chunkCache.has(key) && !this.activeRequests.has(key)) {
                chunksToLoad.push(chunk);
            }
        });
        
        console.log(`Chunks to load: ${chunksToLoad.length}`);
        
        // Sort by distance from center
        const centerX = this.viewX + this.canvas.width / (2 * this.zoom);
        const centerY = this.viewY + this.canvas.height / (2 * this.zoom);
        
        chunksToLoad.sort((a, b) => {
            const distA = Math.sqrt((a.x - centerX) ** 2 + (a.y - centerY) ** 2);
            const distB = Math.sqrt((b.x - centerX) ** 2 + (b.y - centerY) ** 2);
            return distA - distB;
        });
        
        // Load highest priority chunks
        const toLoad = chunksToLoad.slice(0, this.maxConcurrentRequests - this.activeRequests.size);
        console.log(`Loading ${toLoad.length} chunks now`);
        toLoad.forEach(chunk => this.loadChunk(chunk.x, chunk.y));
    }
    
    async loadChunk(x, y) {
        const key = `${x},${y}`;
        this.activeRequests.add(key);
        
        try {
            const chunkSize = Math.max(8, Math.min(16, Math.floor(32 / this.zoom)));
            console.log(`Loading chunk ${x},${y} with size ${chunkSize}`);
            const response = await fetch(`/api/chunk/${x}/${y}?size=${chunkSize}`);
            
            if (!response.ok) {
                throw new Error(`Failed to load chunk: ${response.status}`);
            }
            
            const chunkData = await response.json();
            console.log(`Loaded chunk ${x},${y}:`, chunkData);
            this.chunkCache.set(key, chunkData);
            
            // Create image data for this chunk
            this.createChunkImageData(chunkData);
            
            // Clean up old chunks if cache is full
            if (this.chunkCache.size > this.chunkCacheLimit) {
                this.cleanupCache();
            }
            
            this.updateChunksLoaded();
            this.render();
            
        } catch (error) {
            console.error(`Failed to load chunk ${x},${y}:`, error);
        } finally {
            this.activeRequests.delete(key);
        }
    }
    
    createChunkImageData(chunkData) {
        const key = `${chunkData.x},${chunkData.y},${this.currentLayer}`;
        
        if (this.imageDataCache.has(key)) {
            return;
        }
        
        const size = chunkData.size;
        const imageData = new ImageData(size, size);
        const data = imageData.data;
        
        let values;
        switch (this.currentLayer) {
            case 'altitude':
                values = chunkData.altitude_data;
                break;
            case 'biome':
                values = chunkData.biome_data;
                break;
            case 'temperature':
                values = chunkData.temperature_data;
                break;
            case 'humidity':
                values = chunkData.humidity_data;
                break;
            default:
                values = chunkData.altitude_data;
        }
        
        for (let i = 0; i < values.length; i++) {
            const value = values[i];
            const color = this.valueToColor(value, this.currentLayer);
            const pixelIndex = i * 4;
            
            data[pixelIndex] = color.r;
            data[pixelIndex + 1] = color.g;
            data[pixelIndex + 2] = color.b;
            data[pixelIndex + 3] = 255;
        }
        
        this.imageDataCache.set(key, imageData);
    }
    
    valueToColor(value, layer) {
        switch (layer) {
            case 'altitude':
                return this.altitudeToColor(value);
            case 'biome':
                return this.biomeToColor(value);
            case 'temperature':
                return this.temperatureToColor(value);
            case 'humidity':
                return this.humidityToColor(value);
            default:
                return { r: 128, g: 128, b: 128 };
        }
    }
    
    altitudeToColor(altitude) {
        // Convert altitude to color gradient
        const normalized = Math.max(0, Math.min(1, (altitude + 100) / 200));
        
        if (normalized < 0.2) {
            // Deep water - dark blue
            const t = normalized / 0.2;
            return {
                r: Math.floor(0 + t * 30),
                g: Math.floor(50 + t * 50),
                b: Math.floor(100 + t * 55)
            };
        } else if (normalized < 0.4) {
            // Shallow water to shore - blue to sandy
            const t = (normalized - 0.2) / 0.2;
            return {
                r: Math.floor(30 + t * 164),
                g: Math.floor(100 + t * 94),
                b: Math.floor(155 - t * 55)
            };
        } else if (normalized < 0.6) {
            // Plains - green
            const t = (normalized - 0.4) / 0.2;
            return {
                r: Math.floor(194 - t * 94),
                g: Math.floor(194 + t * 61),
                b: Math.floor(100 - t * 50)
            };
        } else if (normalized < 0.8) {
            // Hills - brown/green
            const t = (normalized - 0.6) / 0.2;
            return {
                r: Math.floor(100 + t * 55),
                g: Math.floor(155 - t * 55),
                b: Math.floor(50 + t * 25)
            };
        } else {
            // Mountains - gray/white
            const t = (normalized - 0.8) / 0.2;
            return {
                r: Math.floor(155 + t * 100),
                g: Math.floor(155 + t * 100),
                b: Math.floor(155 + t * 100)
            };
        }
    }
    
    biomeToColor(biomeId) {
        const colors = [
            { r: 34, g: 139, b: 34 },   // Forest
            { r: 255, g: 215, b: 0 },   // Desert
            { r: 176, g: 196, b: 222 }, // Tundra
            { r: 139, g: 69, b: 19 },   // Jungle
            { r: 128, g: 128, b: 128 }, // Mountains
            { r: 0, g: 191, b: 255 },   // Ocean
            { r: 124, g: 252, b: 0 },   // Grassland
            { r: 160, g: 82, b: 45 }    // Savanna
        ];
        
        return colors[biomeId % colors.length] || { r: 128, g: 128, b: 128 };
    }
    
    temperatureToColor(temperature) {
        // Temperature from cold (blue) to hot (red)
        const normalized = Math.max(0, Math.min(1, (temperature + 20) / 60));
        
        if (normalized < 0.5) {
            const t = normalized * 2;
            return {
                r: Math.floor(0 + t * 255),
                g: Math.floor(100 + t * 155),
                b: Math.floor(255 - t * 255)
            };
        } else {
            const t = (normalized - 0.5) * 2;
            return {
                r: 255,
                g: Math.floor(255 - t * 255),
                b: 0
            };
        }
    }
    
    humidityToColor(humidity) {
        // Humidity from dry (brown) to wet (blue)
        const normalized = Math.max(0, Math.min(1, humidity));
        
        return {
            r: Math.floor(139 - normalized * 139),
            g: Math.floor(69 + normalized * 186),
            b: Math.floor(19 + normalized * 236)
        };
    }
    
    getVisibleChunks() {
        const chunks = [];
        
        // Guard: Don't try to calculate chunks if metadata isn't loaded yet
        if (!this.worldSizeInChunks) {
            console.log('World metadata not loaded yet, returning empty chunk list');
            return chunks;
        }
        
        // Convert view coordinates to chunk coordinates
        // Each chunk represents chunkSize x chunkSize world units 
        const chunkWorldSize = this.chunkSize; // Each chunk is 32x32 world units
        
        const startX = Math.floor((this.viewX / this.zoom - this.renderDistance * chunkWorldSize) / chunkWorldSize);
        const endX = Math.floor((this.viewX / this.zoom + this.canvas.width / this.zoom + this.renderDistance * chunkWorldSize) / chunkWorldSize);
        const startY = Math.floor((this.viewY / this.zoom - this.renderDistance * chunkWorldSize) / chunkWorldSize);
        const endY = Math.floor((this.viewY / this.zoom + this.canvas.height / this.zoom + this.renderDistance * chunkWorldSize) / chunkWorldSize);
        
        // Maximum chunk coordinates are the world size in chunks minus 1
        const maxChunkX = this.worldSizeInChunks.x - 1;
        const maxChunkY = this.worldSizeInChunks.y - 1;
        
        console.log(`Chunk bounds: X(${startX} to ${endX}), Y(${startY} to ${endY}), Max(${maxChunkX}, ${maxChunkY})`);
        
        for (let x = Math.max(0, startX); x <= Math.min(maxChunkX, endX); x++) {
            for (let y = Math.max(0, startY); y <= Math.min(maxChunkY, endY); y++) {
                chunks.push({ x, y });
            }
        }
        
        console.log(`Generated ${chunks.length} visible chunks:`, chunks.slice(0, 5));
        return chunks;
    }
    
    render() {
        const now = Date.now();
        if (now - this.lastRenderTime < this.renderThrottleMs) {
            return;
        }
        this.lastRenderTime = now;
        
        console.log(`Rendering at zoom ${this.zoom.toFixed(2)}, position ${this.viewX.toFixed(0)},${this.viewY.toFixed(0)}`);
        
        // Clear canvas with a background color so we can see if rendering works
        this.ctx.fillStyle = '#2a2a2a';
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        
        // Render chunks
        this.renderChunks();
        
        // Render POIs
        if (this.showPois) {
            this.renderPois();
        }
        
        // Update UI
        this.updateUI();
    }
    
    renderChunks() {
        const visibleChunks = this.getVisibleChunks();
        
        visibleChunks.forEach(chunk => {
            const key = `${chunk.x},${chunk.y}`;
            const chunkData = this.chunkCache.get(key);
            
            if (chunkData) {
                this.renderChunk(chunkData);
            }
        });
    }
    
    renderChunk(chunkData) {
        const imageKey = `${chunkData.x},${chunkData.y},${this.currentLayer}`;
        const imageData = this.imageDataCache.get(imageKey);
        
        if (!imageData) {
            this.createChunkImageData(chunkData);
            return;
        }
        
        // Calculate screen position - each chunk is chunkSize world units
        const worldX = chunkData.x * this.chunkSize;
        const worldY = chunkData.y * this.chunkSize;
        const screenX = (worldX - this.viewX / this.zoom) * this.zoom;
        const screenY = (worldY - this.viewY / this.zoom) * this.zoom;
        const size = this.chunkSize * this.zoom; // Render chunk at full chunk size
        
        console.log(`Rendering chunk ${chunkData.x},${chunkData.y} at screen pos ${screenX.toFixed(1)},${screenY.toFixed(1)}, size ${size.toFixed(1)}`);
        
        // Create temporary canvas for the chunk
        if (!this.tempCanvas) {
            this.tempCanvas = document.createElement('canvas');
        }
        
        this.tempCanvas.width = chunkData.size;
        this.tempCanvas.height = chunkData.size;
        const tempCtx = this.tempCanvas.getContext('2d');
        
        tempCtx.putImageData(imageData, 0, 0);
        
        // Draw to main canvas with scaling
        this.ctx.imageSmoothingEnabled = this.zoom < this.lowQualityThreshold;
        this.ctx.drawImage(this.tempCanvas, screenX, screenY, size, size);
    }
    
    renderPois() {
        // Skip rendering POIs if spatial index is not loaded yet
        if (!this.poiSpatialIndex) {
            return;
        }
        
        const visibleChunks = this.getVisibleChunks();
        
        visibleChunks.forEach(chunk => {
            const key = `${chunk.x},${chunk.y}`;
            const pois = this.poiSpatialIndex.get(key);
            
            if (pois) {
                pois.forEach(poi => this.renderPoi(poi));
            }
        });
    }
    
    renderPoi(poi) {
        const screenX = (poi.position[0] - this.viewX) * this.zoom;
        const screenY = (poi.position[1] - this.viewY) * this.zoom;
        
        // Skip if not visible
        if (screenX < -20 || screenX > this.canvas.width + 20 || 
            screenY < -20 || screenY > this.canvas.height + 20) {
            return;
        }
        
        const color = this.getPoiColor(poi.poi_type);
        const size = Math.max(3, 6 * this.zoom);
        
        this.ctx.fillStyle = color;
        this.ctx.beginPath();
        this.ctx.arc(screenX, screenY, size, 0, 2 * Math.PI);
        this.ctx.fill();
        
        // Draw border
        this.ctx.strokeStyle = '#000';
        this.ctx.lineWidth = 1;
        this.ctx.stroke();
        
        // Draw label for larger POIs
        if (this.zoom > 0.5 && size > 4) {
            this.ctx.fillStyle = '#fff';
            this.ctx.font = `${Math.max(10, 12 * this.zoom)}px Arial`;
            this.ctx.textAlign = 'center';
            this.ctx.fillText(poi.name, screenX, screenY + size + 15);
        }
    }
    
    getPoiColor(type) {
        const colors = {
            'town': '#ffd700',
            'castle': '#8b4513',
            'dungeon': '#800080',
            'peak': '#ffffff',
            'lake': '#4169e1',
            'waypoint': '#32cd32',
            'settlement': '#daa520',
            'cliff_town': '#cd853f',
            'desert_city': '#f4a460',
            'savannah_town': '#daa520',
            'coastal_town': '#20b2aa'
        };
        
        return colors[type] || '#ffffff';
    }
    
    cleanupCache() {
        // Only cleanup when we're significantly over the limit to reduce thrashing
        if (this.chunkCache.size <= this.chunkCacheLimit * 1.2) {
            return;
        }
        
        console.log(`Cleaning up cache: ${this.chunkCache.size} chunks`);
        
        const cacheEntries = Array.from(this.chunkCache.entries());
        
        // Sort by distance from current view center
        const viewCenterX = this.viewX / this.zoom + this.canvas.width / (2 * this.zoom);
        const viewCenterY = this.viewY / this.zoom + this.canvas.height / (2 * this.zoom);
        
        cacheEntries.sort(([key, chunk]) => {
            const chunkCenterX = chunk.x * this.chunkSize + this.chunkSize / 2;
            const chunkCenterY = chunk.y * this.chunkSize + this.chunkSize / 2;
            return Math.sqrt((chunkCenterX - viewCenterX) ** 2 + (chunkCenterY - viewCenterY) ** 2);
        });
        
        // Only remove chunks to get back to the target cache size, keep closest chunks
        const targetSize = this.chunkCacheLimit * 0.9; // Leave some buffer
        const toRemove = cacheEntries.slice(targetSize);
        
        console.log(`Removing ${toRemove.length} chunks from cache`);
        
        toRemove.forEach(([key]) => {
            this.chunkCache.delete(key);
            // Also remove associated image data
            ['altitude', 'biome', 'temperature', 'humidity'].forEach(layer => {
                this.imageDataCache.delete(`${key},${layer}`);
            });
        });
    }
    
    clearImageCache() {
        this.imageDataCache.clear();
    }
    
    // Event handlers
    handleMouseDown(e) {
        this.isDragging = true;
        this.dragStart = { x: e.clientX, y: e.clientY };
        this.viewStart = { x: this.viewX, y: this.viewY };
        this.canvas.style.cursor = 'grabbing';
    }
    
    handleMouseMove(e) {
        if (this.isDragging) {
            const deltaX = (e.clientX - this.dragStart.x) / this.zoom;
            const deltaY = (e.clientY - this.dragStart.y) / this.zoom;
            
            this.viewX = this.viewStart.x - deltaX;
            this.viewY = this.viewStart.y - deltaY;
            
            this.clampView();
            this.render();
        }
    }
    
    handleMouseUp(e) {
        this.isDragging = false;
        this.canvas.style.cursor = 'grab';
    }
    
    handleWheel(e) {
        e.preventDefault();
        
        const rect = this.canvas.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;
        
        const worldX = this.viewX + mouseX / this.zoom;
        const worldY = this.viewY + mouseY / this.zoom;
        
        const zoomFactor = e.deltaY > 0 ? 0.9 : 1.1;
        const newZoom = Math.max(0.1, Math.min(10, this.zoom * zoomFactor));
        
        if (newZoom !== this.zoom) {
            this.zoom = newZoom;
            
            this.viewX = worldX - mouseX / this.zoom;
            this.viewY = worldY - mouseY / this.zoom;
            
            this.clampView();
            this.render();
        }
    }
    
    // Touch event handlers for mobile
    handleTouchStart(e) {
        e.preventDefault();
        if (e.touches.length === 1) {
            const touch = e.touches[0];
            this.handleMouseDown({ clientX: touch.clientX, clientY: touch.clientY });
        }
    }
    
    handleTouchMove(e) {
        e.preventDefault();
        if (e.touches.length === 1) {
            const touch = e.touches[0];
            this.handleMouseMove({ clientX: touch.clientX, clientY: touch.clientY });
        }
    }
    
    handleTouchEnd(e) {
        e.preventDefault();
        this.handleMouseUp(e);
    }
    
    clampView() {
        const maxX = this.worldSize.x - this.canvas.width / this.zoom;
        const maxY = this.worldSize.y - this.canvas.height / this.zoom;
        
        this.viewX = Math.max(0, Math.min(maxX, this.viewX));
        this.viewY = Math.max(0, Math.min(maxY, this.viewY));
    }
    
    resetView() {
        this.setZoomToFitWorld();
    }
    
    setZoomToFitWorld() {
        // Calculate zoom to fit entire world in viewport
        const canvasAspect = this.canvas.width / this.canvas.height;
        const worldAspect = this.worldSize.x / this.worldSize.y;
        
        if (worldAspect > canvasAspect) {
            // World is wider than canvas, fit to width
            this.zoom = this.canvas.width / this.worldSize.x;
        } else {
            // World is taller than canvas, fit to height
            this.zoom = this.canvas.height / this.worldSize.y;
        }
        
        // Set minimum zoom for better initial view - zoom in more
        this.zoom = Math.max(this.zoom * 2.0, 1.0); // At least 2x zoom or 1.0
        
        console.log(`Set initial zoom to ${this.zoom.toFixed(2)}`);
        
        this.centerMap();
    }
    
    centerMap() {
        this.viewX = this.worldSize.x / 2 - this.canvas.width / (2 * this.zoom);
        this.viewY = this.worldSize.y / 2 - this.canvas.height / (2 * this.zoom);
        this.clampView();
        this.render();
    }
    
    updateUI() {
        document.getElementById('zoomLevel').textContent = this.zoom.toFixed(1) + 'x';
        document.getElementById('position').textContent = `${Math.round(this.viewX)}, ${Math.round(this.viewY)}`;
        document.getElementById('activeRequests').textContent = this.activeRequests.size.toString();
        document.getElementById('visibleChunks').textContent = this.getVisibleChunks().length.toString();
    }
    
    updateChunksLoaded() {
        document.getElementById('chunksLoaded').textContent = this.chunkCache.size.toString();
    }
    
    setLoadingStatus(status) {
        document.getElementById('loadingStatus').textContent = status;
    }
    
    // Debug function to force load chunks around center
    forceLoadChunks() {
        if (!this.worldSizeInChunks) {
            console.log('World metadata not loaded yet, cannot force load chunks');
            return;
        }
        
        console.log('Force loading chunks around center...');
        const centerX = Math.floor(this.worldSizeInChunks.x / 2);
        const centerY = Math.floor(this.worldSizeInChunks.y / 2);
        
        console.log(`World center chunk: ${centerX}, ${centerY}`);
        
        for (let x = centerX - 2; x <= centerX + 2; x++) {
            for (let y = centerY - 2; y <= centerY + 2; y++) {
                if (x >= 0 && y >= 0 && x < this.worldSizeInChunks.x && y < this.worldSizeInChunks.y) {
                    const key = `${x},${y}`;
                    if (!this.chunkCache.has(key) && !this.activeRequests.has(key)) {
                        console.log(`Force loading chunk ${x},${y}`);
                        this.loadChunk(x, y);
                    }
                }
            }
        }
    }
}

// Global variable for debugging
let mapViewer;

// Initialize the map viewer when the DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    mapViewer = new VelorenMapViewer();
    
    // Add debug function to global scope
    window.forceLoadChunks = () => mapViewer.forceLoadChunks();
    console.log('Debug: You can call forceLoadChunks() in the console to load more chunks');
});
