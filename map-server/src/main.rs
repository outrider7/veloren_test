use std::sync::Arc;

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::Json,
    routing::get,
    Router,
};
use clap::Parser;
use serde::{Deserialize, Serialize};
use tokio::sync::RwLock;
use tower::ServiceBuilder;
use tower_http::{
    cors::CorsLayer,
    services::ServeDir,
};
use tracing::info;
use vek::Vec2;

use veloren_common::{
    terrain::TerrainChunkSize,
    vol::RectVolSize,
};

mod map_api;
mod world_state;

use world_state::WorldState;

#[derive(Parser, Debug)]
#[command(author, version, about)]
struct Args {
    /// Port to run the server on
    #[arg(short, long, default_value_t = 8080)]
    port: u16,

    /// Address to bind to
    #[arg(short, long, default_value = "127.0.0.1")]
    address: String,

    /// World seed
    #[arg(short, long, default_value_t = 42)]
    seed: u32,

    /// Generate new world instead of loading cached one
    #[arg(long)]
    force_generate: bool,

    /// Path to web directory
    #[arg(long, default_value = "web")]
    web_dir: String,
}

/// Configuration for chunk requests
#[derive(Debug, Deserialize)]
struct ChunkQuery {
    /// Level of detail (0 = highest detail, 5 = lowest detail)
    #[serde(default)]
    lod: u8,
    /// Size of rendered chunk image (8-32 pixels)
    #[serde(default = "default_chunk_size")]
    size: u32,
}

fn default_chunk_size() -> u32 {
    16
}

/// Level of detail configuration
#[derive(Debug, Clone, Copy)]
struct LodLevel {
    /// How many base chunks to average together (e.g., 2 means 2x2 = 4 chunks)
    pub chunk_scale: u32,
    /// Recommended zoom range for this LOD level
    pub zoom_min: f32,
    pub zoom_max: f32,
}

const LOD_LEVELS: [LodLevel; 10] = [
    LodLevel { chunk_scale: 1, zoom_min: 8.0, zoom_max: f32::INFINITY },   // LOD 0: 1:1
    LodLevel { chunk_scale: 2, zoom_min: 4.0, zoom_max: 8.0 },            // LOD 1: 2x2
    LodLevel { chunk_scale: 4, zoom_min: 2.0, zoom_max: 4.0 },            // LOD 2: 4x4
    LodLevel { chunk_scale: 8, zoom_min: 1.0, zoom_max: 2.0 },            // LOD 3: 8x8
    LodLevel { chunk_scale: 16, zoom_min: 0.5, zoom_max: 1.0 },           // LOD 4: 16x16
    LodLevel { chunk_scale: 32, zoom_min: 0.25, zoom_max: 0.5 },          // LOD 5: 32x32
    LodLevel { chunk_scale: 64, zoom_min: 0.125, zoom_max: 0.25 },        // LOD 6: 64x64
    LodLevel { chunk_scale: 128, zoom_min: 0.0625, zoom_max: 0.125 },     // LOD 7: 128x128
    LodLevel { chunk_scale: 256, zoom_min: 0.03125, zoom_max: 0.0625 },   // LOD 8: 256x256
    LodLevel { chunk_scale: 512, zoom_min: 0.0, zoom_max: 0.03125 },      // LOD 9: 512x512
];

/// Response for chunk data
#[derive(Debug, Serialize)]
struct ChunkResponse {
    x: i32,
    y: i32,
    size: u32,
    altitude_data: Vec<f32>,
    biome_data: Vec<u8>,
    temperature_data: Vec<f32>,
    humidity_data: Vec<f32>,
}

/// Point of Interest data
#[derive(Debug, Serialize, Clone)]
pub struct PoiData {
    pub id: String,
    pub name: String,
    pub poi_type: String,
    pub position: [i32; 2],
    pub description: String,
    pub extra_info: serde_json::Value,
}

/// Map metadata response
#[derive(Debug, Serialize)]
struct MapMetadata {
    world_size: [u32; 2],
    max_height: f32,
    sea_level: f32,
    chunk_size: u32,
}

/// Application state
#[derive(Clone)]
struct AppState {
    world_state: Arc<RwLock<WorldState>>,
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    // Initialize tracing
    tracing_subscriber::fmt::init();

    let args = Args::parse();
    
    info!("Starting Veloren Map Server on {}:{}", args.address, args.port);
    info!("Using world seed: {}", args.seed);

    // Initialize world
    info!("Initializing world generation...");
    let world_state = Arc::new(RwLock::new(
        WorldState::new(args.seed, args.force_generate).await?
    ));

    let app_state = AppState { world_state };

    // Build our application with a route
    let app = Router::new()
        // API routes
        .route("/api/metadata", get(get_metadata))
        .route("/api/chunk/:x/:y", get(get_chunk))
        .route("/api/pois", get(get_pois))
        .route("/api/poi/:id", get(get_poi))
        
        // Serve static files from the web directory  
        .nest_service("/", ServeDir::new(&args.web_dir))
        
        .layer(
            ServiceBuilder::new()
                .layer(CorsLayer::permissive())
        )
        .with_state(app_state);

    let listener = tokio::net::TcpListener::bind(format!("{}:{}", args.address, args.port)).await?;
    
    info!("Server running at http://{}:{}", args.address, args.port);
    axum::serve(listener, app).await?;

    Ok(())
}


/// Get basic metadata about the world map
async fn get_metadata(State(state): State<AppState>) -> Result<Json<MapMetadata>, StatusCode> {
    let world_state = state.world_state.read().await;
    let world_size = world_state.world.sim().get_size();
    
    Ok(Json(MapMetadata {
        world_size: [world_size.x, world_size.y],
        max_height: world_state.world.sim().max_height,
        sea_level: veloren_world::CONFIG.sea_level,
        chunk_size: TerrainChunkSize::RECT_SIZE.x,
    }))
}

/// Get chunk data for a specific coordinate with LOD support
async fn get_chunk(
    State(state): State<AppState>,
    Path((x, y)): Path<(i32, i32)>,
    Query(query): Query<ChunkQuery>,
) -> Result<Json<ChunkResponse>, StatusCode> {
    let world_state = state.world_state.read().await;
    
    // Validate LOD level
    let lod_level = if query.lod >= LOD_LEVELS.len() as u8 {
        LOD_LEVELS.len() - 1
    } else {
        query.lod as usize
    };
    
    let lod_config = LOD_LEVELS[lod_level];
    let chunk_scale = lod_config.chunk_scale;
    
    // Validate coordinates - for LOD chunks, coordinates represent the LOD chunk position
    let world_size = world_state.world.sim().get_size();
    let lod_world_size_x = (world_size.x + chunk_scale - 1) / chunk_scale;  // Round up
    let lod_world_size_y = (world_size.y + chunk_scale - 1) / chunk_scale;
    
    if x < 0 || y < 0 || x >= lod_world_size_x as i32 || y >= lod_world_size_y as i32 {
        return Err(StatusCode::BAD_REQUEST);
    }
    
    let size = query.size.clamp(8, 32);
    let total_pixels = (size * size) as usize;
    
    if chunk_scale == 1 {
        // LOD 0: Single chunk, no averaging needed
        let chunk_pos = Vec2::new(x, y);
        
        if let Some(sim_chunk) = world_state.world.sim().get(chunk_pos) {
            let mut altitude_data = Vec::with_capacity(total_pixels);
            let mut biome_data = Vec::with_capacity(total_pixels);
            let mut temperature_data = Vec::with_capacity(total_pixels);
            let mut humidity_data = Vec::with_capacity(total_pixels);
            
            for _i in 0..size {
                for _j in 0..size {
                    altitude_data.push(sim_chunk.alt);
                    biome_data.push(sim_chunk.get_biome() as u8);
                    temperature_data.push(sim_chunk.temp);
                    humidity_data.push(sim_chunk.humidity);
                }
            }
            
            Ok(Json(ChunkResponse {
                x,
                y,
                size,
                altitude_data,
                biome_data,
                temperature_data,
                humidity_data,
            }))
        } else {
            Err(StatusCode::NOT_FOUND)
        }
    } else {
        // LOD 1+: Average multiple chunks together
        generate_lod_chunk(&world_state, x, y, chunk_scale, size)
    }
}

/// Generate an averaged LOD chunk from multiple base chunks
fn generate_lod_chunk(
    world_state: &WorldState,
    lod_x: i32,
    lod_y: i32,
    chunk_scale: u32,
    size: u32,
) -> Result<Json<ChunkResponse>, StatusCode> {
    let world_size = world_state.world.sim().get_size();
    let total_pixels = (size * size) as usize;
    
    // Calculate base chunk range for this LOD chunk
    let base_start_x = lod_x * chunk_scale as i32;
    let base_start_y = lod_y * chunk_scale as i32;
    let base_end_x = std::cmp::min(base_start_x + chunk_scale as i32, world_size.x as i32);
    let base_end_y = std::cmp::min(base_start_y + chunk_scale as i32, world_size.y as i32);
    
    // Collect data from all base chunks in this LOD area
    let mut chunk_data = Vec::new();
    let mut valid_chunks = 0;
    
    for base_x in base_start_x..base_end_x {
        for base_y in base_start_y..base_end_y {
            let chunk_pos = Vec2::new(base_x, base_y);
            if let Some(sim_chunk) = world_state.world.sim().get(chunk_pos) {
                chunk_data.push((sim_chunk.alt, sim_chunk.get_biome() as u8, sim_chunk.temp, sim_chunk.humidity));
                valid_chunks += 1;
            }
        }
    }
    
    if valid_chunks == 0 {
        return Err(StatusCode::NOT_FOUND);
    }
    
    // Calculate averages
    let avg_altitude = chunk_data.iter().map(|(alt, _, _, _)| *alt).sum::<f32>() / valid_chunks as f32;
    let avg_temperature = chunk_data.iter().map(|(_, _, temp, _)| *temp).sum::<f32>() / valid_chunks as f32;
    let avg_humidity = chunk_data.iter().map(|(_, _, _, hum)| *hum).sum::<f32>() / valid_chunks as f32;
    
    // For biome, use the most common biome (mode)
    let mut biome_counts = std::collections::HashMap::new();
    for (_, biome, _, _) in &chunk_data {
        *biome_counts.entry(*biome).or_insert(0) += 1;
    }
    let most_common_biome = biome_counts.into_iter()
        .max_by_key(|(_, count)| *count)
        .map(|(biome, _)| biome)
        .unwrap_or(0);
    
    // Fill pixel data with averaged values
    let mut altitude_data = Vec::with_capacity(total_pixels);
    let mut biome_data = Vec::with_capacity(total_pixels);
    let mut temperature_data = Vec::with_capacity(total_pixels);
    let mut humidity_data = Vec::with_capacity(total_pixels);
    
    for _i in 0..size {
        for _j in 0..size {
            altitude_data.push(avg_altitude);
            biome_data.push(most_common_biome);
            temperature_data.push(avg_temperature);
            humidity_data.push(avg_humidity);
        }
    }
    
    Ok(Json(ChunkResponse {
        x: lod_x,
        y: lod_y,
        size,
        altitude_data,
        biome_data,
        temperature_data,
        humidity_data,
    }))
}

/// Get all points of interest
async fn get_pois(State(state): State<AppState>) -> Result<Json<Vec<PoiData>>, StatusCode> {
    let mut world_state = state.world_state.write().await;
    let pois = world_state.get_pois().await;
    Ok(Json(pois))
}

/// Get specific point of interest by ID
async fn get_poi(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<PoiData>, StatusCode> {
    let mut world_state = state.world_state.write().await;
    let pois = world_state.get_pois().await;
    
    if let Some(poi) = pois.into_iter().find(|p| p.id == id) {
        Ok(Json(poi))
    } else {
        Err(StatusCode::NOT_FOUND)
    }
}
