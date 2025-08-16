use crate::{
    comp::{Alignment, Body, Group, Player},
    uid::Uid,
};
use serde::{Deserialize, Serialize};
use specs::{Component, DerefFlaggedStorage};
use std::time::{Duration, Instant};

#[derive(Copy, Clone, Debug, Serialize, Deserialize)]
pub struct AirshipOwner {
    /// The owner of the airship
    owner: AirshipOwnerKind,
    /// When the airship was claimed/purchased
    #[serde(skip, default = "Instant::now")]
    acquired_at: Instant,
    /// Whether the airship allows public use (with restrictions)
    pub_access: bool,
}

impl AirshipOwner {
    pub fn new(owner: AirshipOwnerKind, pub_access: bool) -> Self {
        Self {
            owner,
            acquired_at: Instant::now(),
            pub_access,
        }
    }

    pub fn owner(&self) -> AirshipOwnerKind {
        self.owner
    }

    pub fn owner_uid(&self) -> Option<Uid> {
        match &self.owner {
            AirshipOwnerKind::Player(uid) => Some(*uid),
            AirshipOwnerKind::Group(_) => None,
        }
    }

    pub fn allows_public_access(&self) -> bool {
        self.pub_access
    }

    pub fn set_public_access(&mut self, allow: bool) {
        self.pub_access = allow;
    }

    pub fn time_since_acquired(&self) -> Duration {
        Instant::now() - self.acquired_at
    }

    /// Check if the given player can control this airship
    pub fn can_control(
        &self,
        uid: Uid,
        group: Option<&Group>,
        _alignment: Option<&Alignment>,
        body: Option<&Body>,
        player: Option<&Player>,
    ) -> bool {
        let is_player = player.is_some();
        let is_humanoid = matches!(body, Some(Body::Humanoid(_)));
        
        // Only humanoid players can control airships
        if !is_player || !is_humanoid {
            return false;
        }

        let owns_airship = match self.owner {
            AirshipOwnerKind::Player(owner_uid) => owner_uid.0 == uid.0,
            AirshipOwnerKind::Group(owner_group) => {
                matches!(group, Some(group) if owner_group == *group)
            }
        };

        // Owner always has control
        if owns_airship {
            return true;
        }

        // If public access is allowed, any player can control (with potential restrictions)
        self.pub_access
    }

    /// Check if the given player can claim ownership of this airship
    pub fn can_claim(
        &self,
        _uid: Uid,
        body: Option<&Body>,
        player: Option<&Player>,
    ) -> bool {
        let is_player = player.is_some();
        let is_humanoid = matches!(body, Some(Body::Humanoid(_)));
        
        // Only humanoid players can claim airships
        is_player && is_humanoid
    }

    /// Transfer ownership to a new owner
    pub fn transfer_to(&mut self, new_owner: AirshipOwnerKind) {
        self.owner = new_owner;
        self.acquired_at = Instant::now();
    }
}

impl Component for AirshipOwner {
    type Storage = DerefFlaggedStorage<Self, specs::DenseVecStorage<Self>>;
}

#[derive(Debug, Copy, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum AirshipOwnerKind {
    Player(Uid),
    Group(Group),
}

impl Default for AirshipOwner {
    fn default() -> Self {
        // Default to no owner (public airship)
        Self {
            owner: AirshipOwnerKind::Player(Uid(0)), // Placeholder, should be set properly
            acquired_at: Instant::now(),
            pub_access: true,
        }
    }
}
