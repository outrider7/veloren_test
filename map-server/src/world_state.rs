use anyhow::Result;
use tracing::info;
use vek::Vec2;

use veloren_world::{World, IndexOwned, sim::WorldOpts};
use veloren_common::{
    terrain::{TerrainChunkSize, CoordinateConversions},
    calendar::Calendar,
    vol::RectVolSize,
};

use crate::PoiData;

/// Manages the world state and provides access to world data
pub struct WorldState {
    pub world: World,
    pub index: IndexOwned,
    poi_cache: Option<Vec<PoiData>>,
}

impl WorldState {
    /// Create a new world state
    pub async fn new(seed: u32, force_generate: bool) -> Result<Self> {
        info!("Generating world with seed {}...", seed);
        
        let opts = WorldOpts {
            seed_elements: true,
            world_file: if force_generate {
                veloren_world::sim::FileOpts::Generate(Default::default())
            } else {
                veloren_world::sim::FileOpts::LoadOrGenerate {
                    name: format!("map_server_world_{}", seed),
                    opts: Default::default(),
                    overwrite: false,
                }
            },
            calendar: Some(Calendar::default()),
        };

        // Generate world in a blocking task to avoid blocking the async runtime
        let (world, index) = tokio::task::spawn_blocking(move || {
            let thread_pool = rayon::ThreadPoolBuilder::new().build().unwrap();
            World::generate(
                seed,
                opts,
                &thread_pool,
                &|_stage| {
                    // Progress reporting could be added here
                },
            )
        }).await?;

        info!("World generation completed");

        Ok(Self {
            world,
            index,
            poi_cache: None,
        })
    }

    /// Get all points of interest, caching the result
    pub async fn get_pois(&mut self) -> Vec<PoiData> {
        if self.poi_cache.is_none() {
            info!("Building POI cache...");
            self.poi_cache = Some(self.build_poi_list());
        }

        self.poi_cache.clone().unwrap_or_default()
    }

    /// Build the list of points of interest from world data
    fn build_poi_list(&self) -> Vec<PoiData> {
        let mut pois = Vec::new();
        let mut poi_id_counter = 0;

        // Add sites (towns, castles, etc.)
        for (site_id, site) in self.index.sites.iter() {
            let site_ref = &site;
            let world_pos = site_ref.origin.map(|e| e * 32); // Convert tile coords to world coords

            let (poi_type, description) = match &site_ref.kind {
                Some(kind) => {
                    match kind.meta() {
                        Some(veloren_common::terrain::SiteKindMeta::Settlement(settlement_meta)) => {
                            match settlement_meta {
                                veloren_common::terrain::site::SettlementKindMeta::Default => {
                                    ("town".to_string(), "A bustling town with merchants and travelers.".to_string())
                                },
                                veloren_common::terrain::site::SettlementKindMeta::CliffTown => {
                                    ("cliff_town".to_string(), "A town built into the cliffs, offering stunning views.".to_string())
                                },
                                veloren_common::terrain::site::SettlementKindMeta::DesertCity => {
                                    ("desert_city".to_string(), "A grand city rising from the desert sands.".to_string())
                                },
                                veloren_common::terrain::site::SettlementKindMeta::SavannahTown => {
                                    ("savannah_town".to_string(), "A town adapted to the savannah environment.".to_string())
                                },
                                veloren_common::terrain::site::SettlementKindMeta::CoastalTown => {
                                    ("coastal_town".to_string(), "A picturesque town by the water's edge.".to_string())
                                },
                            }
                        },
                        Some(veloren_common::terrain::SiteKindMeta::Dungeon(dungeon_meta)) => {
                            match dungeon_meta {
                                veloren_common::terrain::site::DungeonKindMeta::Gnarling => {
                                    ("gnarling_dungeon".to_string(), "A dangerous gnarling fortification.".to_string())
                                },
                                veloren_common::terrain::site::DungeonKindMeta::Adlet => {
                                    ("adlet_dungeon".to_string(), "An adlet stronghold filled with dangers.".to_string())
                                },
                                veloren_common::terrain::site::DungeonKindMeta::DwarvenMine => {
                                    ("dwarven_mine".to_string(), "An ancient dwarven mining complex.".to_string())
                                },
                                _ => ("dungeon".to_string(), "A dangerous dungeon to explore.".to_string()),
                            }
                        },
                        Some(veloren_common::terrain::SiteKindMeta::Castle) => {
                            ("castle".to_string(), "A fortified castle commanding the area.".to_string())
                        },
                        _ => ("unknown_site".to_string(), "An interesting location worth exploring.".to_string()),
                    }
                },
                None => ("settlement".to_string(), "A small settlement.".to_string()),
            };

            let mut extra_info = serde_json::Map::new();
            extra_info.insert("radius".to_string(), serde_json::Value::Number(
                serde_json::Number::from_f64(site_ref.radius() as f64).unwrap_or(serde_json::Number::from(0))
            ));
            extra_info.insert("site_id".to_string(), serde_json::Value::Number(
                serde_json::Number::from(site_id.id() as u64)
            ));

            pois.push(PoiData {
                id: format!("site_{}", poi_id_counter),
                name: site_ref.name().to_string(),
                poi_type,
                position: [world_pos.x, world_pos.y],
                description,
                extra_info: serde_json::Value::Object(extra_info),
            });

            poi_id_counter += 1;
        }

        // Add civilizations' points of interest
        let civs = self.world.civs();
        
        // Add POIs from civilization data
        for (poi_id, poi) in civs.pois.iter() {
            let world_pos = poi.loc * TerrainChunkSize::RECT_SIZE.map(|e| e as i32);
            
            let (poi_type, description) = match poi.kind {
                veloren_world::civ::PoiKind::Peak(height) => {
                    ("peak".to_string(), format!("A towering peak reaching {} meters above sea level.", height))
                },
                veloren_world::civ::PoiKind::Biome(size) => {
                    ("lake".to_string(), format!("A serene lake covering approximately {} square kilometers.", size))
                },
            };

            let mut extra_info = serde_json::Map::new();
            extra_info.insert("poi_id".to_string(), serde_json::Value::Number(
                serde_json::Number::from(poi_id.id() as u64)
            ));

            pois.push(PoiData {
                id: format!("poi_{}", poi_id_counter),
                name: poi.name.clone(),
                poi_type,
                position: [world_pos.x, world_pos.y],
                description,
                extra_info: serde_json::Value::Object(extra_info),
            });

            poi_id_counter += 1;
        }

        // Add waypoints (smaller points of interest for navigation)
        let world_size = self.world.sim().get_size();
        let waypoint_interval = 32; // Every 32 chunks

        for x in (0..world_size.x).step_by(waypoint_interval as usize) {
            for y in (0..world_size.y).step_by(waypoint_interval as usize) {
                let chunk_pos = Vec2::new(x as i32, y as i32);
                if let Some(chunk) = self.world.sim().get(chunk_pos) {
                    if chunk.contains_waypoint && !chunk.is_underwater() {
                        let world_pos = chunk_pos.cpos_to_wpos_center();
                        
                        pois.push(PoiData {
                            id: format!("waypoint_{}", poi_id_counter),
                            name: format!("Waypoint ({}, {})", world_pos.x, world_pos.y),
                            poi_type: "waypoint".to_string(),
                            position: [world_pos.x, world_pos.y],
                            description: "A navigation waypoint marking a safe location.".to_string(),
                            extra_info: serde_json::json!({
                                "altitude": chunk.alt,
                                "biome": format!("{:?}", chunk.get_biome()),
                                "temperature": chunk.temp,
                                "humidity": chunk.humidity
                            }),
                        });

                        poi_id_counter += 1;
                    }
                }
            }
        }

        info!("Found {} points of interest", pois.len());
        pois
    }
}
