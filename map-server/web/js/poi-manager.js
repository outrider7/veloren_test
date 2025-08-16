class PoiManager {
    constructor(mapRenderer) {
        this.mapRenderer = mapRenderer;
        this.pois = [];
        this.filteredPois = [];
        this.selectedPoi = null;
        this.showPois = true;
        this.poiMarkers = [];

        this.setupEventListeners();
    }

    setupEventListeners() {
        // Search functionality
        const searchInput = document.getElementById('poiSearch');
        searchInput.addEventListener('input', (e) => {
            this.filterPois(e.target.value);
        });

        // Canvas click for POI selection
        this.mapRenderer.canvas.addEventListener('click', (e) => {
            if (!this.showPois) return;

            const rect = this.mapRenderer.canvas.getBoundingClientRect();
            const canvasX = e.clientX - rect.left;
            const canvasY = e.clientY - rect.top;
            
            const clickedPoi = this.getPoiAtPosition(canvasX, canvasY);
            if (clickedPoi) {
                this.selectPoi(clickedPoi);
            }
        });

        // Canvas mousemove for tooltips
        this.mapRenderer.canvas.addEventListener('mousemove', (e) => {
            if (!this.showPois) {
                this.hideTooltip();
                return;
            }

            const rect = this.mapRenderer.canvas.getBoundingClientRect();
            const canvasX = e.clientX - rect.left;
            const canvasY = e.clientY - rect.top;
            
            const hoveredPoi = this.getPoiAtPosition(canvasX, canvasY);
            if (hoveredPoi) {
                this.showTooltip(hoveredPoi, e.clientX, e.clientY);
            } else {
                this.hideTooltip();
            }
        });

        this.mapRenderer.canvas.addEventListener('mouseleave', () => {
            this.hideTooltip();
        });
    }

    async loadPois() {
        try {
            const response = await fetch('/api/pois');
            this.pois = await response.json();
            this.filteredPois = [...this.pois];
            this.updatePoiList();
            this.renderPois();
        } catch (error) {
            console.error('Failed to load POIs:', error);
            document.getElementById('poiList').innerHTML = 'Failed to load POIs';
        }
    }

    filterPois(searchTerm) {
        const term = searchTerm.toLowerCase();
        this.filteredPois = this.pois.filter(poi => 
            poi.name.toLowerCase().includes(term) ||
            poi.poi_type.toLowerCase().includes(term) ||
            poi.description.toLowerCase().includes(term)
        );
        this.updatePoiList();
        this.renderPois();
    }

    updatePoiList() {
        const listContainer = document.getElementById('poiList');
        
        if (this.filteredPois.length === 0) {
            listContainer.innerHTML = '<p>No POIs found</p>';
            return;
        }

        listContainer.innerHTML = '';
        
        this.filteredPois.forEach(poi => {
            const poiElement = document.createElement('div');
            poiElement.className = 'poi-item';
            poiElement.dataset.poiId = poi.id;
            
            const nameElement = document.createElement('div');
            nameElement.className = 'poi-name';
            nameElement.textContent = poi.name;
            
            const typeElement = document.createElement('div');
            typeElement.className = `poi-type poi-marker-${poi.poi_type.replace(/[^a-zA-Z]/g, '')}`;
            typeElement.textContent = poi.poi_type.replace(/_/g, ' ');
            
            const descElement = document.createElement('div');
            descElement.className = 'poi-description';
            descElement.textContent = poi.description;
            
            poiElement.appendChild(nameElement);
            poiElement.appendChild(typeElement);
            poiElement.appendChild(descElement);
            
            poiElement.addEventListener('click', () => {
                this.selectPoi(poi);
                this.panToPoiInWorld(poi);
            });
            
            listContainer.appendChild(poiElement);
        });
    }

    selectPoi(poi) {
        // Update UI selection
        const allPoiItems = document.querySelectorAll('.poi-item');
        allPoiItems.forEach(item => item.classList.remove('selected'));
        
        const selectedItem = document.querySelector(`[data-poi-id="${poi.id}"]`);
        if (selectedItem) {
            selectedItem.classList.add('selected');
            selectedItem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        
        this.selectedPoi = poi;
        this.renderPois(); // Re-render to show selection
    }

    panToPoiInWorld(poi) {
        // Convert POI world position to map coordinates
        const worldX = poi.position[0];
        const worldY = poi.position[1];
        
        // Pan to the POI location
        this.mapRenderer.panTo(worldX, worldY);
    }

    getPoiAtPosition(canvasX, canvasY) {
        if (!this.mapRenderer.metadata) return null;

        const clickRadius = 10; // pixels
        
        for (const poi of this.filteredPois) {
            const screenPos = this.worldToScreenPosition(poi.position[0], poi.position[1]);
            
            if (screenPos.x < 0 || screenPos.x > this.mapRenderer.canvas.width ||
                screenPos.y < 0 || screenPos.y > this.mapRenderer.canvas.height) {
                continue;
            }
            
            const distance = Math.sqrt(
                Math.pow(canvasX - screenPos.x, 2) + 
                Math.pow(canvasY - screenPos.y, 2)
            );
            
            if (distance <= clickRadius) {
                return poi;
            }
        }
        
        return null;
    }

    worldToScreenPosition(worldX, worldY) {
        // Convert world coordinates to screen coordinates
        const chunkX = worldX / this.mapRenderer.metadata.chunk_size;
        const chunkY = worldY / this.mapRenderer.metadata.chunk_size;
        
        return this.mapRenderer.worldToScreen(
            chunkX * this.mapRenderer.chunkSize,
            chunkY * this.mapRenderer.chunkSize
        );
    }

    renderPois() {
        if (!this.showPois || !this.mapRenderer.metadata) return;

        const ctx = this.mapRenderer.ctx;
        
        this.filteredPois.forEach(poi => {
            const screenPos = this.worldToScreenPosition(poi.position[0], poi.position[1]);
            
            // Only render if on screen
            if (screenPos.x < -20 || screenPos.x > this.mapRenderer.canvas.width + 20 ||
                screenPos.y < -20 || screenPos.y > this.mapRenderer.canvas.height + 20) {
                return;
            }
            
            this.renderPoiMarker(ctx, poi, screenPos.x, screenPos.y);
        });
    }

    renderPoiMarker(ctx, poi, x, y) {
        const isSelected = this.selectedPoi && this.selectedPoi.id === poi.id;
        const markerSize = isSelected ? 8 : 6;
        const color = this.getPoiColor(poi.poi_type);
        
        // Draw marker background
        ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.beginPath();
        ctx.arc(x, y, markerSize + 2, 0, 2 * Math.PI);
        ctx.fill();
        
        // Draw marker
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, markerSize, 0, 2 * Math.PI);
        ctx.fill();
        
        // Draw border
        ctx.strokeStyle = isSelected ? '#ffffff' : 'rgba(255, 255, 255, 0.8)';
        ctx.lineWidth = isSelected ? 2 : 1;
        ctx.beginPath();
        ctx.arc(x, y, markerSize, 0, 2 * Math.PI);
        ctx.stroke();
        
        // Draw name for important POIs or selected POI
        if (isSelected || this.shouldShowPoiLabel(poi)) {
            ctx.fillStyle = 'rgba(42, 42, 42, 0.8)';
            ctx.font = '12px Arial';
            const textWidth = ctx.measureText(poi.name).width;
            const textX = x - textWidth / 2;
            const textY = y - markerSize - 8;
            
            // Background
            ctx.fillRect(textX - 4, textY - 12, textWidth + 8, 16);
            
            // Text
            ctx.fillStyle = '#ffffff';
            ctx.fillText(poi.name, textX, textY);
        }
    }

    shouldShowPoiLabel(poi) {
        // Show labels for important POI types when zoomed in
        const importantTypes = ['town', 'city', 'castle', 'peak'];
        return this.mapRenderer.zoom > 2 && 
               importantTypes.some(type => poi.poi_type.includes(type));
    }

    getPoiColor(poiType) {
        const colorMap = {
            'town': '#4CAF50',
            'city': '#4CAF50',
            'cliff_town': '#4CAF50',
            'desert_city': '#4CAF50',
            'savannah_town': '#4CAF50',
            'coastal_town': '#4CAF50',
            'castle': '#9C27B0',
            'dungeon': '#F44336',
            'ancient_dungeon': '#D32F2F',
            'cave': '#795548',
            'peak': '#607D8B',
            'lake': '#2196F3',
            'waypoint': '#FFC107',
            'unknown_site': '#757575'
        };

        return colorMap[poiType] || '#888888';
    }

    showTooltip(poi, mouseX, mouseY) {
        const tooltip = document.getElementById('tooltip');
        
        tooltip.innerHTML = `
            <div class="tooltip-title">${poi.name}</div>
            <div class="tooltip-type">${poi.poi_type.replace(/_/g, ' ')}</div>
            <div class="tooltip-description">${poi.description}</div>
        `;
        
        tooltip.style.left = mouseX + 10 + 'px';
        tooltip.style.top = mouseY + 10 + 'px';
        tooltip.classList.add('visible');
    }

    hideTooltip() {
        const tooltip = document.getElementById('tooltip');
        tooltip.classList.remove('visible');
    }

    toggleVisibility() {
        this.showPois = !this.showPois;
        if (!this.showPois) {
            this.hideTooltip();
        }
        this.mapRenderer.render();
        // POIs will be rendered after main render
        if (this.showPois) {
            setTimeout(() => this.renderPois(), 0);
        }
    }

    // Call this after map renders to overlay POI markers
    renderOverlay() {
        if (this.showPois) {
            this.renderPois();
        }
    }
}
