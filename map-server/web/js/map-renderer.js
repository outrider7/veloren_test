class MapRenderer {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.metadata = null;
        this.chunks = new Map(); // Cache for loaded chunks by LOD level
        this.viewX = 0;
        this.viewY = 0;
        this.zoom = 1;
        this.chunkSize = 32;
        this.currentLayer = 'terrain';
        this.showGrid = false;
        
        // LOD configuration matching backend
        this.lodLevels = [
            { chunkScale: 1, zoomMin: 8.0, zoomMax: Infinity },     // LOD 0: 1:1
            { chunkScale: 2, zoomMin: 4.0, zoomMax: 8.0 },         // LOD 1: 2x2
            { chunkScale: 4, zoomMin: 2.0, zoomMax: 4.0 },         // LOD 2: 4x4
            { chunkScale: 8, zoomMin: 1.0, zoomMax: 2.0 },         // LOD 3: 8x8
            { chunkScale: 16, zoomMin: 0.5, zoomMax: 1.0 },        // LOD 4: 16x16
            { chunkScale: 32, zoomMin: 0.25, zoomMax: 0.5 },       // LOD 5: 32x32
            { chunkScale: 64, zoomMin: 0.125, zoomMax: 0.25 },     // LOD 6: 64x64
            { chunkScale: 128, zoomMin: 0.0625, zoomMax: 0.125 },  // LOD 7: 128x128
            { chunkScale: 256, zoomMin: 0.03125, zoomMax: 0.0625 }, // LOD 8: 256x256
            { chunkScale: 512, zoomMin: 0.0, zoomMax: 0.03125 }    // LOD 9: 512x512
        ];
        
        this.currentLodLevel = 0;

        // Mouse interaction
        this.isDragging = false;
        this.lastMouseX = 0;
        this.lastMouseY = 0;

        this.setupEventListeners();
        this.resizeCanvas();
        window.addEventListener('resize', () => this.resizeCanvas());
    }

    setupEventListeners() {
        // Mouse events for panning
        this.canvas.addEventListener('mousedown', (e) => {
            this.isDragging = true;
            this.lastMouseX = e.clientX;
            this.lastMouseY = e.clientY;
            this.canvas.style.cursor = 'grabbing';
        });

        this.canvas.addEventListener('mousemove', (e) => {
            if (this.isDragging) {
                const deltaX = e.clientX - this.lastMouseX;
                const deltaY = e.clientY - this.lastMouseY;
                
                this.viewX -= deltaX / this.zoom;
                this.viewY -= deltaY / this.zoom;
                
                this.lastMouseX = e.clientX;
                this.lastMouseY = e.clientY;
                
                this.render();
            }

            // Update mouse position display
            const rect = this.canvas.getBoundingClientRect();
            const canvasX = e.clientX - rect.left;
            const canvasY = e.clientY - rect.top;
            const worldX = Math.floor((canvasX / this.zoom + this.viewX) / this.chunkSize);
            const worldY = Math.floor((canvasY / this.zoom + this.viewY) / this.chunkSize);
            
            document.getElementById('mousePos').textContent = `${worldX}, ${worldY}`;
        });

        this.canvas.addEventListener('mouseup', () => {
            this.isDragging = false;
            this.canvas.style.cursor = 'grab';
        });

        this.canvas.addEventListener('mouseleave', () => {
            this.isDragging = false;
            this.canvas.style.cursor = 'grab';
        });

        // Wheel event for zooming
        this.canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            
            const rect = this.canvas.getBoundingClientRect();
            const mouseX = e.clientX - rect.left;
            const mouseY = e.clientY - rect.top;
            
            const zoomFactor = e.deltaY > 0 ? 0.9 : 1.1;
            const oldZoom = this.zoom;
            this.zoom = Math.max(0.1, Math.min(10, this.zoom * zoomFactor));
            
            // Adjust view to zoom towards mouse position
            if (this.zoom !== oldZoom) {
                this.viewX += mouseX / oldZoom - mouseX / this.zoom;
                this.viewY += mouseY / oldZoom - mouseY / this.zoom;
                
                document.getElementById('zoomLevel').textContent = `Zoom: ${this.zoom.toFixed(1)}x`;
                this.render();
            }
        });
    }

    resizeCanvas() {
        const container = this.canvas.parentElement;
        this.canvas.width = container.clientWidth;
        this.canvas.height = container.clientHeight;
        this.render();
    }

    // Determine the appropriate LOD level based on current zoom
    getLodLevel() {
        for (let i = 0; i < this.lodLevels.length; i++) {
            const lod = this.lodLevels[i];
            if (this.zoom >= lod.zoomMin && this.zoom < lod.zoomMax) {
                return i;
            }
        }
        // Default to highest detail if no match
        return 0;
    }
    
    // Get LOD world size (how many LOD chunks exist for this LOD level)
    getLodWorldSize(lodLevel) {
        if (!this.metadata) return [0, 0];
        const chunkScale = this.lodLevels[lodLevel].chunkScale;
        return [
            Math.ceil(this.metadata.world_size[0] / chunkScale),
            Math.ceil(this.metadata.world_size[1] / chunkScale)
        ];
    }
    
    // Convert world coordinates to LOD chunk coordinates
    worldToLodChunk(worldX, worldY, lodLevel) {
        const chunkScale = this.lodLevels[lodLevel].chunkScale;
        return [
            Math.floor(worldX / (this.chunkSize * chunkScale)),
            Math.floor(worldY / (this.chunkSize * chunkScale))
        ];
    }
    
    // Convert LOD chunk coordinates to world coordinates
    lodChunkToWorld(lodChunkX, lodChunkY, lodLevel) {
        const chunkScale = this.lodLevels[lodLevel].chunkScale;
        return [
            lodChunkX * this.chunkSize * chunkScale,
            lodChunkY * this.chunkSize * chunkScale
        ];
    }

    async loadMetadata() {
        try {
            const response = await fetch('/api/metadata');
            this.metadata = await response.json();
            
            // Update UI
            document.getElementById('worldSize').textContent = 
                `${this.metadata.world_size[0]} × ${this.metadata.world_size[1]}`;
            document.getElementById('maxHeight').textContent = 
                `${this.metadata.max_height.toFixed(1)}m`;
            document.getElementById('seaLevel').textContent = 
                `${this.metadata.sea_level.toFixed(1)}m`;

            // Center the view on the world
            this.viewX = -(this.canvas.width / 2) + (this.metadata.world_size[0] * this.chunkSize) / 2;
            this.viewY = -(this.canvas.height / 2) + (this.metadata.world_size[1] * this.chunkSize) / 2;

            this.render();
        } catch (error) {
            console.error('Failed to load metadata:', error);
        }
    }

    async loadChunk(x, y, lodLevel) {
        const key = `${lodLevel}:${x},${y}`;
        
        if (this.chunks.has(key)) {
            return this.chunks.get(key);
        }

        try {
            const response = await fetch(`/api/chunk/${x}/${y}?size=16&lod=${lodLevel}`);
            if (response.ok) {
                const chunk = await response.json();
                chunk.lodLevel = lodLevel; // Store LOD level with chunk
                this.chunks.set(key, chunk);
                
                // Limit cache size (keep only most recent 1024 chunks across all LOD levels)
                if (this.chunks.size > 1024) {
                    const keysToDelete = Array.from(this.chunks.keys()).slice(0, this.chunks.size - 1024);
                    keysToDelete.forEach(k => this.chunks.delete(k));
                }
                
                return chunk;
            }
        } catch (error) {
            console.warn(`Failed to load LOD ${lodLevel} chunk ${x},${y}:`, error);
        }

        return null;
    }

    getColorForTerrain(altitude, biome, temperature, humidity, isUnderwater) {
        if (isUnderwater) {
            const depth = Math.max(0, this.metadata.sea_level - altitude);
            const factor = Math.min(1, depth / 50);
            return [
                Math.floor(30 + factor * 20),
                Math.floor(80 + factor * 60),
                Math.floor(200 - factor * 30)
            ];
        }

        // Height-based coloring with biome influence
        const heightFactor = Math.min(1, Math.max(0, (altitude - this.metadata.sea_level) / this.metadata.max_height));
        
        switch (this.currentLayer) {
            case 'altitude':
                return this.getAltitudeColor(altitude);
            case 'biome':
                return this.getBiomeColor(biome);
            case 'temperature':
                return this.getTemperatureColor(temperature);
            case 'humidity':
                return this.getHumidityColor(humidity);
            default: // terrain
                return this.getTerrainColor(heightFactor, biome);
        }
    }

    getBiomeColor(biome) {
        const colors = [
            [30, 80, 200],   // Ocean
            [50, 150, 50],   // Grassland
            [255, 215, 0],   // Desert
            [200, 220, 255], // Snowy
            [70, 100, 40],   // Taiga
            [100, 80, 60],   // Temperate
            [255, 140, 0],   // Tropical
            [128, 128, 128], // Mountain
            [60, 80, 40]     // Swamp
        ];
        return colors[Math.min(biome, colors.length - 1)] || [100, 100, 100];
    }

    getTemperatureColor(temperature) {
        // Temperature from cold (blue) to hot (red)
        const t = Math.max(-1, Math.min(1, temperature));
        const factor = (t + 1) / 2; // Normalize to 0-1
        
        return [
            Math.floor(factor * 255),
            Math.floor((1 - Math.abs(factor - 0.5) * 2) * 255),
            Math.floor((1 - factor) * 255)
        ];
    }

    getHumidityColor(humidity) {
        // Humidity from dry (brown) to wet (green)
        const h = Math.max(0, Math.min(1, humidity));
        
        return [
            Math.floor((1 - h) * 139 + h * 34),
            Math.floor((1 - h) * 69 + h * 139),
            Math.floor((1 - h) * 19 + h * 34)
        ];
    }
    
    getAltitudeColor(altitude) {
        if (!this.metadata) return [100, 100, 100];
        
        // Create a more dramatic altitude color scale
        const seaLevel = this.metadata.sea_level;
        const maxHeight = this.metadata.max_height;
        
        if (altitude < seaLevel) {
            // Below sea level - deep blue to shallow blue
            const depth = Math.max(0, seaLevel - altitude);
            const factor = Math.min(1, depth / 100); // Max depth factor at 100 units below sea level
            return [
                Math.floor(10 + factor * 20),    // Deep blue to lighter blue
                Math.floor(50 + factor * 100),
                Math.floor(150 + factor * 105)
            ];
        } else {
            // Above sea level - green to brown to white (elevation gradient)
            const heightAboveSea = altitude - seaLevel;
            const normalizedHeight = Math.min(1, heightAboveSea / (maxHeight - seaLevel));
            
            if (normalizedHeight < 0.3) {
                // Low elevations: green to yellow-green
                const factor = normalizedHeight / 0.3;
                return [
                    Math.floor(34 + factor * 100),   // Green to yellow-green
                    Math.floor(139 + factor * 100),
                    Math.floor(34 + factor * 30)
                ];
            } else if (normalizedHeight < 0.6) {
                // Mid elevations: yellow-green to brown
                const factor = (normalizedHeight - 0.3) / 0.3;
                return [
                    Math.floor(134 + factor * 85),   // Yellow-green to brown
                    Math.floor(139 + factor * -50),
                    Math.floor(64 + factor * -30)
                ];
            } else {
                // High elevations: brown to white (snow)
                const factor = (normalizedHeight - 0.6) / 0.4;
                return [
                    Math.floor(139 + factor * 116),  // Brown to white
                    Math.floor(89 + factor * 166),
                    Math.floor(34 + factor * 221)
                ];
            }
        }
    }

    getTerrainColor(heightFactor, biome) {
        const baseColors = {
            1: [50, 120, 50],   // Grassland
            2: [200, 180, 100], // Desert
            3: [200, 200, 255], // Snowy
            4: [40, 80, 40],    // Taiga
            5: [80, 100, 60],   // Temperate
            6: [150, 100, 50],  // Tropical
            7: [100, 100, 100], // Mountain
            8: [60, 80, 40]     // Swamp
        };

        let baseColor = baseColors[biome] || [100, 100, 100];
        
        // Adjust for height
        const heightMultiplier = 0.7 + heightFactor * 0.6;
        return baseColor.map(c => Math.floor(c * heightMultiplier));
    }

    render() {
        if (!this.metadata) return;

        this.ctx.fillStyle = '#001122';
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

        // Determine current LOD level based on zoom
        const lodLevel = this.getLodLevel();
        const chunkScale = this.lodLevels[lodLevel].chunkScale;
        const [lodWorldSizeX, lodWorldSizeY] = this.getLodWorldSize(lodLevel);
        
        // Update current LOD level for debugging and UI
        this.currentLodLevel = lodLevel;
        const lodLevelElement = document.getElementById('lodLevel');
        if (lodLevelElement) {
            lodLevelElement.textContent = `${lodLevel} (${chunkScale}x${chunkScale})`;
        }
        
        console.log(`Rendering at LOD ${lodLevel} (scale: ${chunkScale}x${chunkScale}), world size: ${lodWorldSizeX}x${lodWorldSizeY}`);

        const chunksToLoad = [];
        const lodChunkSize = this.chunkSize * chunkScale;

        // Calculate visible LOD chunk range
        const startLodChunkX = Math.max(0, Math.floor(this.viewX / lodChunkSize));
        const endLodChunkX = Math.min(lodWorldSizeX - 1, 
            Math.ceil((this.viewX + this.canvas.width / this.zoom) / lodChunkSize));
        const startLodChunkY = Math.max(0, Math.floor(this.viewY / lodChunkSize));
        const endLodChunkY = Math.min(lodWorldSizeY - 1, 
            Math.ceil((this.viewY + this.canvas.height / this.zoom) / lodChunkSize));

        // Render LOD chunks
        for (let lodChunkY = startLodChunkY; lodChunkY <= endLodChunkY; lodChunkY++) {
            for (let lodChunkX = startLodChunkX; lodChunkX <= endLodChunkX; lodChunkX++) {
                const key = `${lodLevel}:${lodChunkX},${lodChunkY}`;
                const chunk = this.chunks.get(key);
                
                if (chunk) {
                    this.renderLodChunk(chunk, lodChunkX, lodChunkY, lodLevel);
                } else {
                    chunksToLoad.push([lodChunkX, lodChunkY, lodLevel]);
                }
            }
        }

        // Draw grid if enabled (show LOD chunk boundaries)
        if (this.showGrid) {
            this.renderLodGrid(startLodChunkX, endLodChunkX, startLodChunkY, endLodChunkY, lodLevel);
        }

        // Load missing chunks asynchronously
        chunksToLoad.slice(0, 10).forEach(([x, y, lod]) => {
            this.loadChunk(x, y, lod).then(chunk => {
                if (chunk) {
                    this.render();
                }
            });
        });
    }

    renderLodChunk(chunk, lodChunkX, lodChunkY, lodLevel) {
        const chunkScale = this.lodLevels[lodLevel].chunkScale;
        const lodChunkSize = this.chunkSize * chunkScale;
        
        const screenX = Math.floor((lodChunkX * lodChunkSize - this.viewX) * this.zoom);
        const screenY = Math.floor((lodChunkY * lodChunkSize - this.viewY) * this.zoom);
        const size = Math.ceil(lodChunkSize * this.zoom);

        // Skip chunks that are completely outside the visible area
        if (screenX + size < 0 || screenY + size < 0 || 
            screenX >= this.canvas.width || screenY >= this.canvas.height) {
            return;
        }

        if (chunk.altitude_data.length > 0) {
            // Use detailed chunk data for high detail rendering at high zoom levels
            if (this.zoom >= 4 && size >= 32) {
                this.renderChunkDetailed(chunk, screenX, screenY, size);
            } else {
                // Use average values for performance at lower zoom levels
                const avgAltitude = chunk.altitude_data.reduce((a, b) => a + b, 0) / chunk.altitude_data.length;
                const avgBiome = Math.round(chunk.biome_data.reduce((a, b) => a + b, 0) / chunk.biome_data.length);
                const avgTemp = chunk.temperature_data.reduce((a, b) => a + b, 0) / chunk.temperature_data.length;
                const avgHumidity = chunk.humidity_data.reduce((a, b) => a + b, 0) / chunk.humidity_data.length;
                const isUnderwater = avgAltitude < this.metadata.sea_level;

                const [r, g, b] = this.getColorForTerrain(avgAltitude, avgBiome, avgTemp, avgHumidity, isUnderwater);
                this.ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
                this.ctx.fillRect(screenX, screenY, size, size);
            }
        }
    }
    
    renderChunkDetailed(chunk, screenX, screenY, size) {
        // Create ImageData for efficient pixel manipulation
        const chunkDataSize = Math.sqrt(chunk.altitude_data.length);
        const imageData = this.ctx.createImageData(size, size);
        const data = imageData.data;
        
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                // Map screen pixels to chunk data pixels
                const dataX = Math.floor((x / size) * chunkDataSize);
                const dataY = Math.floor((y / size) * chunkDataSize);
                const dataIndex = dataY * chunkDataSize + dataX;
                
                if (dataIndex < chunk.altitude_data.length) {
                    const altitude = chunk.altitude_data[dataIndex];
                    const biome = chunk.biome_data[dataIndex];
                    const temperature = chunk.temperature_data[dataIndex];
                    const humidity = chunk.humidity_data[dataIndex];
                    const isUnderwater = altitude < this.metadata.sea_level;
                    
                    const [r, g, b] = this.getColorForTerrain(altitude, biome, temperature, humidity, isUnderwater);
                    
                    const pixelIndex = (y * size + x) * 4;
                    data[pixelIndex] = r;     // Red
                    data[pixelIndex + 1] = g; // Green
                    data[pixelIndex + 2] = b; // Blue
                    data[pixelIndex + 3] = 255; // Alpha
                } else {
                    // Fill with background color if no data
                    const pixelIndex = (y * size + x) * 4;
                    data[pixelIndex] = 0;   // Red
                    data[pixelIndex + 1] = 17; // Green  
                    data[pixelIndex + 2] = 34; // Blue
                    data[pixelIndex + 3] = 255; // Alpha
                }
            }
        }
        
        // Put the ImageData on the canvas
        this.ctx.putImageData(imageData, screenX, screenY);
    }
    
    renderChunk(chunk, chunkX, chunkY) {
        // Legacy function kept for compatibility - redirects to LOD rendering
        this.renderLodChunk(chunk, chunkX, chunkY, 0);
    }

    renderLodGrid(startLodChunkX, endLodChunkX, startLodChunkY, endLodChunkY, lodLevel) {
        const chunkScale = this.lodLevels[lodLevel].chunkScale;
        const lodChunkSize = this.chunkSize * chunkScale;
        
        this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
        this.ctx.lineWidth = 1;
        this.ctx.beginPath();

        // Vertical lines
        for (let lodChunkX = startLodChunkX; lodChunkX <= endLodChunkX + 1; lodChunkX++) {
            const screenX = (lodChunkX * lodChunkSize - this.viewX) * this.zoom;
            this.ctx.moveTo(screenX, 0);
            this.ctx.lineTo(screenX, this.canvas.height);
        }

        // Horizontal lines
        for (let lodChunkY = startLodChunkY; lodChunkY <= endLodChunkY + 1; lodChunkY++) {
            const screenY = (lodChunkY * lodChunkSize - this.viewY) * this.zoom;
            this.ctx.moveTo(0, screenY);
            this.ctx.lineTo(this.canvas.width, screenY);
        }

        this.ctx.stroke();
    }
    
    renderGrid(startChunkX, endChunkX, startChunkY, endChunkY) {
        // Legacy function kept for compatibility - redirects to LOD grid rendering
        this.renderLodGrid(startChunkX, endChunkX, startChunkY, endChunkY, 0);
    }

    setLayer(layer) {
        this.currentLayer = layer;
        this.render();
    }

    toggleGrid() {
        this.showGrid = !this.showGrid;
        this.render();
    }

    zoomIn() {
        this.zoom = Math.min(10, this.zoom * 1.2);
        document.getElementById('zoomLevel').textContent = `Zoom: ${this.zoom.toFixed(1)}x`;
        this.render();
    }

    zoomOut() {
        this.zoom = Math.max(0.1, this.zoom / 1.2);
        document.getElementById('zoomLevel').textContent = `Zoom: ${this.zoom.toFixed(1)}x`;
        this.render();
    }

    panTo(worldX, worldY) {
        this.viewX = worldX - this.canvas.width / (2 * this.zoom);
        this.viewY = worldY - this.canvas.height / (2 * this.zoom);
        this.render();
    }

    // Convert screen coordinates to world coordinates
    screenToWorld(screenX, screenY) {
        return {
            x: screenX / this.zoom + this.viewX,
            y: screenY / this.zoom + this.viewY
        };
    }

    // Convert world coordinates to screen coordinates
    worldToScreen(worldX, worldY) {
        return {
            x: (worldX - this.viewX) * this.zoom,
            y: (worldY - this.viewY) * this.zoom
        };
    }
}
