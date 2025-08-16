use crate::Server;
use common::{
    comp::{AirshipOwner, AirshipOwnerKind, Body},
    event::{
        ClaimAirshipEvent, TransferAirshipOwnerEvent, SetAirshipAccessEvent, BoardAirshipEvent,
        MountEvent,
    },
    uid::Uid,
};
use specs::WorldExt;

// Handle airship claim events
pub fn handle_claim_airship_event(server: &mut Server, event: ClaimAirshipEvent) {
    let state = server.state_mut();
    let _uid_allocator = state.ecs().read_resource::<common::uid::IdMaps>();
    
    // Get player and airship entities
    let player_uid = state.ecs().read_storage::<Uid>().get(event.player).copied();
    let airship_uid = state.ecs().read_storage::<Uid>().get(event.airship).copied();
    
    if let (Some(player_uid), Some(_airship_uid)) = (player_uid, airship_uid) {
        // Check if this is a player-controllable airship
        let bodies = state.ecs().read_storage::<Body>();
        let is_player_airship = bodies.get(event.airship)
            .map(|body| {
                if let Body::Ship(ship_body) = body {
                    ship_body.is_player_controllable()
                } else {
                    false
                }
            })
            .unwrap_or(false);
        
        if is_player_airship {
            // Check player eligibility
            let _rider_groups = state.ecs().read_storage::<common::comp::Group>();
            let _rider_alignments = state.ecs().read_storage::<common::comp::Alignment>();
            let rider_bodies = state.ecs().read_storage::<Body>();
            let rider_players = state.ecs().read_storage::<common::comp::Player>();
            
            let can_claim = AirshipOwner::default().can_claim(
                player_uid,
                rider_bodies.get(event.player),
                rider_players.get(event.player),
            );
            
            if can_claim {
                // Create or update airship owner
                let mut airship_owners = state.ecs().write_storage::<AirshipOwner>();
                let new_owner = AirshipOwner::new(
                    AirshipOwnerKind::Player(player_uid),
                    false, // Default to private access
                );
                
                let _ = airship_owners.insert(event.airship, new_owner);
                
                // TODO: Send confirmation message to player
            }
        }
    }
}

// Handle airship owner transfer events
pub fn handle_transfer_airship_owner_event(server: &mut Server, event: TransferAirshipOwnerEvent) {
    let state = server.state_mut();
    
    // Get UIDs
    let current_owner_uid = state.ecs().read_storage::<Uid>().get(event.current_owner).copied();
    let new_owner_uid = state.ecs().read_storage::<Uid>().get(event.new_owner).copied();
    
    if let (Some(current_owner_uid), Some(new_owner_uid)) = (current_owner_uid, new_owner_uid) {
        let mut airship_owners = state.ecs().write_storage::<AirshipOwner>();
        
        if let Some(mut airship_owner) = airship_owners.get_mut(event.airship) {
            // Check if current user is actually the owner
            if airship_owner.owner_uid() == Some(current_owner_uid) {
                // Transfer ownership
                airship_owner.transfer_to(AirshipOwnerKind::Player(new_owner_uid));
                
                // TODO: Send confirmation messages to both players
            }
        }
    }
}

// Handle airship access setting events
pub fn handle_set_airship_access_event(server: &mut Server, event: SetAirshipAccessEvent) {
    let state = server.state_mut();
    
    let player_uid = state.ecs().read_storage::<Uid>().get(event.player).copied();
    
    if let Some(player_uid) = player_uid {
        let mut airship_owners = state.ecs().write_storage::<AirshipOwner>();
        
        if let Some(mut airship_owner) = airship_owners.get_mut(event.airship) {
            // Check if player is the owner
            if airship_owner.owner_uid() == Some(player_uid) {
                // Update access setting
                airship_owner.set_public_access(event.public_access);
                
                // TODO: Send confirmation message to player
            }
        }
    }
}

// Handle boarding airship events
pub fn handle_board_airship_event(server: &mut Server, event: BoardAirshipEvent) {
    let _state = server.state_mut();
    
    // Check if player can board this airship (permissions are checked in mount system)
    if let Some(mount_pos) = event.mount_pos {
        // Specific position requested
        let mount_event = MountEvent::MountVolume(event.player, mount_pos);
        crate::events::mounting::handle_mount(server, mount_event);
    } else {
        // No specific position, try to find a suitable mount point
        // TODO: Implement automatic mount point selection
        // For now, we could emit a message that the player needs to specify a position
    }
    
    // TODO: Send appropriate feedback to player about boarding success/failure
}
