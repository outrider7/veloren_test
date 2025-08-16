/// Additional map API functionality
/// This module can be extended with more complex map operations

use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize)]
pub struct MapRegion {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct TerrainSample {
    pub altitude: f32,
    pub biome_id: u8,
    pub temperature: f32,
    pub humidity: f32,
    pub is_underwater: bool,
}

/// Helper functions for map data processing
impl TerrainSample {
    pub fn new(altitude: f32, biome_id: u8, temperature: f32, humidity: f32, water_level: f32) -> Self {
        Self {
            altitude,
            biome_id,
            temperature,
            humidity,
            is_underwater: altitude < water_level,
        }
    }

    /// Get a color representation for this terrain sample
    pub fn get_display_color(&self) -> [u8; 3] {
        if self.is_underwater {
            // Blue tones for water
            let depth_factor = (1.0 - self.altitude.max(0.0) / 100.0).clamp(0.0, 1.0);
            return [
                (30.0 + depth_factor * 50.0) as u8,
                (60.0 + depth_factor * 100.0) as u8,
                (200.0 - depth_factor * 50.0) as u8,
            ];
        }

        // Land coloring based on biome and altitude
        match self.biome_id {
            0 => [139, 69, 19],   // Ocean -> Brown (shouldn't happen but fallback)
            1 => [34, 139, 34],   // Grassland -> Forest Green
            2 => [255, 215, 0],   // Desert -> Gold
            3 => [70, 130, 180],  // Snowy -> Steel Blue
            4 => [107, 142, 35],  // Taiga -> Olive
            5 => [160, 82, 45],   // Temperate -> Saddle Brown
            6 => [255, 140, 0],   // Tropical -> Dark Orange
            7 => [128, 128, 128], // Mountain -> Gray
            8 => [50, 50, 50],    // Swamp -> Dark Gray
            _ => [100, 100, 100], // Unknown -> Medium Gray
        }
    }
}
