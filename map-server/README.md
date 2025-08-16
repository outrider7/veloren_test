# Veloren Map Server

A web server that hosts an interactive map of Veloren game worlds, showing terrain, biomes, and points of interest with zoomable chunks and dynamic loading.

## Features

- **Interactive Zoomable Map**: Pan and zoom through the generated world with smooth controls
- **Multiple Layer Views**: Switch between terrain, biome, temperature, and humidity visualizations
- **Points of Interest**: Interactive markers for towns, dungeons, peaks, and other notable locations
- **Mouseover Tooltips**: Detailed information when hovering over POIs
- **Dynamic Chunk Loading**: Efficient loading of world data as you explore
- **Search Functionality**: Find specific POIs by name or type
- **Responsive Design**: Works on desktop and mobile devices

## Usage

### Running the Server

```bash
# From the Veloren root directory
cargo run --bin map-server

# Or with custom options
cargo run --bin map-server -- --port 3000 --seed 12345 --force-generate
```

### Command Line Options

- `--port, -p`: Port to run the server on (default: 8080)
- `--address, -a`: Address to bind to (default: 127.0.0.1) 
- `--seed, -s`: World seed for generation (default: 42)
- `--force-generate`: Generate new world instead of loading cached one

### Web Interface

Once the server is running, open your browser and navigate to:
- `http://localhost:8080` (or your custom port)

## Controls

### Mouse Controls
- **Click and drag**: Pan around the map
- **Scroll wheel**: Zoom in and out
- **Click on POI**: Select and view details
- **Hover over POI**: Show tooltip with information

### Keyboard Shortcuts
- `+` or `=`: Zoom in
- `-`: Zoom out  
- `Ctrl+G`: Toggle grid overlay
- `Ctrl+P`: Toggle POI visibility

### Interface Controls
- **Layer Selector**: Switch between terrain, biome, temperature, and humidity views
- **Toggle POIs**: Show/hide point of interest markers
- **Toggle Grid**: Show/hide chunk grid overlay
- **Zoom Controls**: Buttons for zooming in/out
- **Search Box**: Find specific POIs by name or type

## API Endpoints

The server provides a REST API for accessing map data:

### GET /api/metadata
Returns basic information about the world:
```json
{
  "world_size": [1024, 1024],
  "max_height": 1248.5,
  "sea_level": 140.0,
  "chunk_size": 32
}
```

### GET /api/chunk/{x}/{y}
Returns terrain data for a specific chunk:
- Query parameters:
  - `zoom`: Zoom level (0 = full detail)
  - `size`: Number of data points to return per chunk (default: 16)

### GET /api/pois
Returns all points of interest:
```json
[
  {
    "id": "site_0",
    "name": "Starterton",
    "poi_type": "town",
    "position": [16384, 16384],
    "description": "A bustling town with merchants and travelers.",
    "extra_info": {
      "radius": 45.0,
      "site_id": 0
    }
  }
]
```

### GET /api/poi/{id}
Returns details for a specific POI by ID.

## Architecture

The map server consists of several key components:

### Backend (Rust)
- **World State Management**: Handles world generation and caching using Veloren's world system
- **API Endpoints**: REST API for serving map data and POI information
- **Chunk System**: Efficient loading and caching of world chunks
- **Static File Serving**: Serves the web interface files

### Frontend (JavaScript/HTML/CSS)
- **MapRenderer**: Canvas-based rendering engine with zoom/pan support
- **PoiManager**: Handles point of interest display, interaction, and search
- **Main Application**: Coordinates components and handles user interaction

## Technical Details

### World Generation
The server uses Veloren's world generation system to create procedural worlds with:
- Realistic terrain with erosion simulation
- Multiple biomes (grassland, desert, mountains, etc.)
- Civilization system with towns and roads
- Points of interest like peaks, lakes, and dungeons

### Chunk Loading Strategy  
- Chunks are loaded dynamically as the user pans around the map
- A LRU cache keeps recently viewed chunks in memory
- Only chunks in the visible area (plus a small buffer) are rendered
- Different zoom levels can request different levels of detail

### Performance Optimizations
- Chunk-based rendering reduces draw calls
- Asynchronous loading prevents UI blocking
- Canvas rendering for smooth panning and zooming
- Efficient coordinate transformations between world/screen space

## File Structure

```
map-server/
├── Cargo.toml              # Rust package configuration
├── src/
│   ├── main.rs             # Main server application
│   ├── world_state.rs      # World state management
│   └── map_api.rs          # Additional map utilities
└── web/                    # Web interface files
    ├── index.html          # Main HTML page
    ├── styles.css          # CSS styles
    └── js/
        ├── map-renderer.js # Map rendering engine
        ├── poi-manager.js  # POI management
        └── main.js         # Main application logic
```

## Future Enhancements

- **Real-time Updates**: Support for dynamic world changes
- **User Annotations**: Allow users to add custom markers
- **Route Planning**: Calculate paths between locations
- **3D Visualization**: Height-based 3D rendering mode
- **Multiplayer Integration**: Show online players and their locations
- **Export Options**: Save map regions as images
- **Advanced Filtering**: Filter POIs by type, distance, etc.

## Development

### Building from Source

1. Make sure you have Rust installed
2. Clone the Veloren repository
3. Navigate to the project root
4. Run `cargo build --bin map-server`

### Adding New Features

The codebase is modular and extensible:
- Backend API endpoints can be added in `main.rs`
- Frontend rendering features go in `map-renderer.js`
- POI-related features belong in `poi-manager.js`
- UI components can be added to the HTML/CSS

### Contributing

Please follow the existing code style and add appropriate documentation for new features.
