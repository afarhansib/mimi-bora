import { MolangVariableMap, world, system, Player, EntityDamageCause, } from "@minecraft/server";
export class BorderDamageSystem {
    constructor(center, initialRadius, dimension = world.getDimension("overworld"), config = {}) {
        this.damageInterval = null;
        this.isActive = false;
        this.center = center;
        this.currentRadius = initialRadius;
        this.dimension = dimension;
        this.config = Object.assign({ enabled: true, baseTickInterval: 20, damagePerTick: 1, scalingEnabled: true, maxDamage: 10, warningDistance: 5, debug: false }, config);
    }
    /**
     * Start the damage system
     */
    start() {
        if (!this.config.enabled || this.isActive)
            return;
        this.isActive = true;
        if (this.config.debug) {
            console.log(`[BorderDamage] Starting damage system at radius ${this.currentRadius}`);
        }
        this.damageInterval = system.runInterval(() => {
            this.checkAndDamagePlayers();
        }, this.config.baseTickInterval);
    }
    /**
     * Stop the damage system
     */
    stop() {
        if (this.damageInterval !== null) {
            system.clearRun(this.damageInterval);
            this.damageInterval = null;
        }
        this.isActive = false;
        if (this.config.debug) {
            console.log("[BorderDamage] Stopped damage system");
        }
    }
    /**
     * Update the current border radius (call this when border shrinks)
     */
    updateRadius(newRadius) {
        this.currentRadius = newRadius;
        if (this.config.debug) {
            console.log(`[BorderDamage] Updated radius to ${newRadius}`);
        }
    }
    /**
     * Calculate damage based on distance and radius scaling [web:29]
     */
    calculateDamage(distanceOutside) {
        let damage = this.config.damagePerTick;
        // Scale damage based on how small the border has become
        if (this.config.scalingEnabled) {
            // As radius decreases, damage increases
            // Formula: damage increases by 0.5 for every 100 radius decrease
            const radiusScale = Math.max(1, (1000 - this.currentRadius) / 200);
            damage *= radiusScale;
        }
        // Additional damage based on how far outside border
        const distanceScale = 1 + distanceOutside / 50;
        damage *= distanceScale;
        // Cap at max damage
        return Math.min(damage, this.config.maxDamage);
    }
    /**
     * Check all players and apply damage if outside border
     */
    checkAndDamagePlayers() {
        const players = this.dimension.getPlayers();
        for (const player of players) {
            try {
                const pos = player.location;
                // Calculate distance from center (2D, ignore Y axis)
                const dx = pos.x - this.center.x;
                const dz = pos.z - this.center.z;
                const distanceFromCenter = Math.sqrt(dx * dx + dz * dz);
                const distanceOutside = distanceFromCenter - this.currentRadius;
                // Player is outside border
                if (distanceOutside > 0) {
                    const damage = this.calculateDamage(distanceOutside);
                    // Apply damage [web:22][web:25][web:28]
                    player.applyDamage(damage, {
                        cause: EntityDamageCause.void, // Shows as "void" damage
                    });
                    if (this.config.debug) {
                        console.log(`[BorderDamage] ${player.name} took ${damage.toFixed(1)} damage ` +
                            `(${distanceOutside.toFixed(1)}m outside)`);
                    }
                    // Visual/audio feedback
                    player.playSound("random.fizz", { volume: 0.5 });
                    // Send warning message
                    player.onScreenDisplay.setActionBar(`§c§l⚠ Outside Border! §r§c${distanceOutside.toFixed(0)}m | -${damage.toFixed(1)} HP/s`);
                }
                // Player is near border (warning zone)
                else if (distanceOutside > -this.config.warningDistance) {
                    const distanceToEdge = Math.abs(distanceOutside);
                    player.onScreenDisplay.setActionBar(`§e⚠ Border Warning: ${distanceToEdge.toFixed(0)}m from edge`);
                }
            }
            catch (error) {
                if (this.config.debug) {
                    console.warn(`[BorderDamage] Error processing player: ${error}`);
                }
            }
        }
    }
}
export class SpectatorSystem {
    constructor(config = {}) {
        this.eliminatedPlayers = new Set(); // Track eliminated player names
        this.eliminationCount = 0;
        this.gameActive = false;
        this.borderSystem = null; // ADD THIS
        this.config = Object.assign({ enabled: true, keepInventory: false, announceElimination: true, showEliminatedCount: true, debug: false }, config);
        this.registerDeathListener();
    }
    /**
     * Set the border system reference [NEW METHOD]
     */
    setBorderSystem(borderSystem) {
        this.borderSystem = borderSystem;
        if (this.config.debug) {
            console.log("[Spectator] Border system linked");
        }
    }
    /**
     * Register entity death listener [web:64][web:75]
     */
    registerDeathListener() {
        world.afterEvents.entityDie.subscribe((event) => {
            const { deadEntity, damageSource } = event;
            // Only handle player deaths [web:75][web:77]
            if (!(deadEntity instanceof Player))
                return;
            // Only process if game is active
            if (!this.config.enabled || !this.gameActive)
                return;
            const player = deadEntity;
            if (this.config.debug) {
                console.log(`[Spectator] Player died: ${player.name}`);
            }
            // Handle elimination
            this.handlePlayerElimination(player, damageSource);
        });
        if (this.config.debug) {
            console.log("[Spectator] Death listener registered");
        }
    }
    /**
     * Handle player elimination [web:67][web:71][web:74]
     */
    handlePlayerElimination(player, damageSource) {
        // Mark as eliminated
        this.eliminatedPlayers.add(player.name);
        this.eliminationCount++;
        // Get death location [web:67]
        const deathLocation = player.location;
        const dimension = player.dimension;
        // Set spawn point to death location so they respawn there with immediate respawn [web:67]
        try {
            player.setSpawnPoint({
                dimension: dimension,
                x: deathLocation.x,
                y: deathLocation.y,
                z: deathLocation.z,
            });
            if (this.config.debug) {
                console.log(`[Spectator] Set spawn for ${player.name} at (${deathLocation.x.toFixed(1)}, ${deathLocation.y.toFixed(1)}, ${deathLocation.z.toFixed(1)})`);
            }
        }
        catch (error) {
            console.error(`[Spectator] Failed to set spawn point: ${error}`);
        }
        // Wait a tick, then set to spectator (needs to happen after respawn with immediate respawn) [web:74]
        system.runTimeout(() => {
            try {
                // Set gamemode to spectator [web:71][web:74]
                player.runCommand("gamemode spectator");
                player.runCommand(`tp @s ${deathLocation.x} ${deathLocation.y} ${deathLocation.z}`);
                // Clear effects if not keeping inventory
                if (!this.config.keepInventory) {
                    player.runCommand("clear @s");
                }
                // Send elimination message to player
                player.sendMessage("§c§l━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
                player.sendMessage("§c§l        ☠ ELIMINATED! ☠");
                player.sendMessage("§7You are now spectating the game");
                player.sendMessage("§c§l━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
                player.onScreenDisplay.setTitle("§c§l☠ ELIMINATED ☠", {
                    stayDuration: 40,
                    fadeInDuration: 5,
                    fadeOutDuration: 10,
                    subtitle: "§7Now spectating...",
                });
                player.playSound("mob.wither.death", { volume: 0.8, pitch: 0.8 });
                if (this.config.debug) {
                    console.log(`[Spectator] ${player.name} set to spectator mode`);
                }
            }
            catch (error) {
                console.error(`[Spectator] Failed to set spectator mode: ${error}`);
            }
        }, 2); // 2 tick delay for immediate respawn to trigger first
        // Announce elimination [web:75]
        if (this.config.announceElimination) {
            this.announceElimination(player, damageSource);
        }
        // Check for winner
        this.checkForWinner();
    }
    /**
     * Announce player elimination [web:75]
     */
    announceElimination(player, damageSource) {
        const killer = damageSource.damagingEntity;
        const cause = damageSource.cause;
        let eliminationMessage = "";
        // Determine elimination message based on damage source [web:75]
        if (killer instanceof Player) {
            eliminationMessage = `§c☠ §7${player.name} §cwas eliminated by §7${killer.name}§c!`;
        }
        else if (killer) {
            const killerType = killer.typeId.replace("minecraft:", "");
            eliminationMessage = `§c☠ §7${player.name} §cwas eliminated by §7${killerType}§c!`;
        }
        else {
            // Death by environment
            const causeMap = {
                fire: "burned to death",
                lava: "tried to swim in lava",
                drowning: "drowned",
                fall: "fell from a high place",
                void: "fell into the void",
                contact: "was pricked to death",
                projectile: "was shot",
                suffocation: "suffocated in a wall",
                magic: "was killed by magic",
                wither: "withered away",
                starve: "starved to death",
                anvil: "was squashed by a falling anvil",
                fallingBlock: "was squashed by a falling block",
                thorns: "was killed trying to hurt someone",
                temperature: "died from temperature exposure",
            };
            const deathReason = causeMap[cause] || "died";
            eliminationMessage = `§c☠ §7${player.name} §c${deathReason}!`;
        }
        world.sendMessage(eliminationMessage);
        // Show remaining players count
        if (this.config.showEliminatedCount) {
            const remainingPlayers = this.getRemainingPlayerCount();
            world.sendMessage(`§7Players remaining: §f${remainingPlayers}`);
        }
        // Play sound for all players
        for (const p of world.getAllPlayers()) {
            p.playSound("random.toast", { volume: 0.5, pitch: 0.8 });
        }
    }
    /**
     * Check if there's a winner (only 1 non-spectator player left)
     */
    /**
     * Check if there's a winner
     */
    checkForWinner() {
        const alivePlayers = this.getAlivePlayers();
        if (alivePlayers.length === 1) {
            const winner = alivePlayers[0];
            this.announceVictory(winner);
        }
        else if (alivePlayers.length === 0) {
            // Draw - everyone died
            this.announceDraw();
        }
    }
    /**
     * Announce draw and stop game [NEW METHOD]
     */
    announceDraw() {
        world.sendMessage("§6§l━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
        world.sendMessage("§e§l        DRAW - NO SURVIVORS!");
        world.sendMessage("§6§l━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
        for (const player of world.getAllPlayers()) {
            player.playSound("mob.wither.death", { volume: 1.0, pitch: 0.8 });
            player.onScreenDisplay.setTitle("§c§lNO SURVIVORS", {
                stayDuration: 100,
                fadeInDuration: 10,
                fadeOutDuration: 20,
                subtitle: "§7Everyone was eliminated!",
            });
        }
        // Stop the border system
        this.stopBorderSystem();
    }
    /**
     * Announce victory with full celebration [ENHANCED]
     */
    announceVictory(winner) {
        // 1. CHAT ANNOUNCEMENTS
        world.sendMessage(`§6§l━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
        world.sendMessage(`§e§l       👑 VICTORY ROYALE! 👑`);
        world.sendMessage(`§a§l      Winner: §f§l${winner.name}`);
        world.sendMessage(`§7Eliminations: §f${this.eliminationCount}`);
        world.sendMessage(`§6§l━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
        // 2. TITLE SCREENS FOR ALL PLAYERS
        for (const player of world.getAllPlayers()) {
            player.onScreenDisplay.setTitle(`§6§l👑 ${winner.name} 👑`, {
                stayDuration: 100,
                fadeInDuration: 10,
                fadeOutDuration: 20,
                subtitle: "§e Has been chosen as The Purger!",
            });
        }
        // 3. VICTORY MUSIC (plays for everyone)
        this.playVictoryMusic();
        // 6. GIVE WINNER SPECIAL EFFECTS
        this.giveWinnerEffects(winner);
        // 4. FIREWORKS SHOW
        this.spawnFireworksShow(winner);
        // 5. PARTICLE EFFECTS
        this.spawnVictoryParticles(winner);
        // 7. TELEPORT ALL SPECTATORS TO WINNER
        this.teleportSpectatorsToWinner(winner);
        this.createVictoryPodium(winner); // ✅ Build gold podium
        // this.summonVictoryLightning(winner); // ✅ Lightning strikes
        this.summonLightningCircle(winner); // ✅ Lightning strikes
        // Stop systems
        this.stop();
        this.stopBorderSystem();
    }
    /**
     * Play victory music for all players [NEW]
     */
    playVictoryMusic() {
        for (const player of world.getAllPlayers()) {
            // Victory sounds
            player.playSound("ui.toast.challenge_complete", { volume: 1.0, pitch: 1.0 });
            player.playSound("random.levelup", { volume: 1.0, pitch: 0.8 });
            // Epic dramatic sound
            system.runTimeout(() => {
                player.playSound("mob.enderdragon.death", { volume: 0.5, pitch: 1.5 });
            }, 20);
            // Triumph fanfare
            system.runTimeout(() => {
                player.playSound("raid.horn", { volume: 1.0, pitch: 1.0 });
            }, 40);
        }
    }
    /**
     * Spawn fireworks show around the winner [NEW]
     */
    spawnFireworksShow(winner) {
        const winnerPos = winner.location;
        const dimension = winner.dimension;
        // Spawn multiple waves of fireworks
        for (let wave = 0; wave < 5; wave++) {
            system.runTimeout(() => {
                // Spawn 8 fireworks in a circle around winner
                for (let i = 0; i < 8; i++) {
                    const angle = (i / 8) * Math.PI * 2;
                    const radius = 5;
                    const x = Math.floor(winnerPos.x + Math.cos(angle) * radius);
                    const z = Math.floor(winnerPos.z + Math.sin(angle) * radius);
                    const y = Math.floor(winnerPos.y + 2);
                    // Simple summon command (no rotation/facing parameters)
                    dimension.runCommand(`summon fireworks_rocket ${x} ${y} ${z}`);
                }
                // Extra firework above winner
                dimension.runCommand(`summon fireworks_rocket ${Math.floor(winnerPos.x)} ${Math.floor(winnerPos.y + 1)} ${Math.floor(winnerPos.z)}`);
            }, wave * 30); // 1.5 second delay between waves
        }
    }
    /**
     * Spawn victory particle effects [NEW]
     */
    spawnVictoryParticles(winner) {
        const winnerPos = winner.location;
        const dimension = winner.dimension;
        // Create particle effect loop
        let particleTicks = 0;
        const particleInterval = system.runInterval(() => {
            if (particleTicks >= 100) {
                // Run for 5 seconds
                system.clearRun(particleInterval);
                return;
            }
            const currentPos = winner.location;
            // Gold sparkles around winner
            for (let i = 0; i < 3; i++) {
                dimension.spawnParticle("minecraft:villager_happy", {
                    x: currentPos.x + (Math.random() - 0.5) * 2,
                    y: currentPos.y + Math.random() * 2,
                    z: currentPos.z + (Math.random() - 0.5) * 2,
                });
            }
            // Crown effect above head
            dimension.spawnParticle("minecraft:totem_particle", {
                x: currentPos.x,
                y: currentPos.y + 2.5,
                z: currentPos.z,
            });
            // Ring of particles at feet
            const angle = (particleTicks * 0.1) % (Math.PI * 2);
            dimension.spawnParticle("minecraft:critical_hit_emitter", {
                x: currentPos.x + Math.cos(angle) * 1.5,
                y: currentPos.y + 0.1,
                z: currentPos.z + Math.sin(angle) * 1.5,
            });
            particleTicks++;
        }, 2); // Every 0.1 seconds
    }
    /**
     * Give winner special effects [NEW]
     */
    giveWinnerEffects(winner) {
        try {
            // Regeneration
            winner.addEffect("regeneration", 200, { amplifier: 2, showParticles: true });
            // Resistance
            winner.addEffect("fire_resistance", 200, { amplifier: 4, showParticles: false });
            winner.addEffect("resistance", 200, { amplifier: 4, showParticles: false });
            // Speed
            winner.addEffect("speed", 200, { amplifier: 1, showParticles: true });
            // Full health
            winner.runCommand("effect @s instant_health 1 255");
            // Optional: Give winner items
            winner.runCommand("give @s diamond 64");
            winner.runCommand("give @s golden_apple 16");
            winner.sendMessage("§6§l✨ You've been blessed with victory effects!");
        }
        catch (error) {
            console.error("[Spectator] Failed to give winner effects:", error);
        }
    }
    /**
     * Teleport all spectators to watch the winner [NEW]
     */
    teleportSpectatorsToWinner(winner) {
        const winnerPos = winner.location;
        system.runTimeout(() => {
            for (const player of world.getAllPlayers()) {
                if (player.name === winner.name)
                    continue; // Skip winner
                try {
                    // Teleport in a circle around winner
                    const playerIndex = [...world.getAllPlayers()].indexOf(player);
                    const angle = (playerIndex / world.getAllPlayers().length) * Math.PI * 2;
                    const radius = 8;
                    player.teleport({
                        x: winnerPos.x + Math.cos(angle) * radius,
                        y: winnerPos.y,
                        z: winnerPos.z + Math.sin(angle) * radius,
                    }, {
                        dimension: winner.dimension,
                        checkForBlocks: false,
                    });
                    player.sendMessage("§7You've been teleported to watch the winner!");
                }
                catch (error) {
                    console.error(`[Spectator] Failed to teleport ${player.name}:`, error);
                }
            }
        }, 40); // Wait 2 seconds before teleporting
    }
    /**
     * Create victory podium with lit beacons [UPDATED]
     */
    createVictoryPodium(winner) {
        const winnerPos = winner.location;
        const dimension = winner.dimension;
        const baseX = Math.floor(winnerPos.x);
        const baseY = Math.floor(winnerPos.y);
        const baseZ = Math.floor(winnerPos.z);
        system.runTimeout(() => {
            // Build the main gold platform under winner (3x3)
            for (let x = -1; x <= 1; x++) {
                for (let z = -1; z <= 1; z++) {
                    dimension.runCommand(`setblock ${baseX + x} ${baseY - 1} ${baseZ + z} gold_block`);
                }
            }
            // Build beacon pyramids in the corners (Level 1 pyramid = 3x3 base)
            const beaconPositions = [
                { x: -3, z: -3 }, // Top-left
                { x: 3, z: -3 }, // Top-right
                { x: -3, z: 3 }, // Bottom-left
                { x: 3, z: 3 }, // Bottom-right
            ];
            for (const pos of beaconPositions) {
                // Layer 1: 3x3 gold block base (below beacon)
                for (let x = -1; x <= 1; x++) {
                    for (let z = -1; z <= 1; z++) {
                        dimension.runCommand(`setblock ${baseX + pos.x + x} ${baseY - 1} ${baseZ + pos.z + z} gold_block`);
                    }
                }
                // Layer 2: The beacon on top
                dimension.runCommand(`setblock ${baseX + pos.x} ${baseY} ${baseZ + pos.z} beacon`);
            }
            // Optional: Add more gold blocks to connect the beacons to the center
            // This creates a cross pattern
            for (let i = -2; i <= 2; i++) {
                dimension.runCommand(`setblock ${baseX + i} ${baseY - 1} ${baseZ} gold_block`);
                dimension.runCommand(`setblock ${baseX} ${baseY - 1} ${baseZ + i} gold_block`);
            }
        }, 60); // 3 second delay
    }
    /**
     * BONUS: Lightning strike for dramatic effect [NEW]
     */
    summonVictoryLightning(winner) {
        const pos = winner.location;
        const dimension = winner.dimension;
        // Summon lightning (visual only, no damage)
        for (let i = 0; i < 3; i++) {
            system.runTimeout(() => {
                dimension.runCommand(`summon lightning_bolt ${pos.x + (Math.random() - 0.5) * 3} ${pos.y} ${pos.z + (Math.random() - 0.5) * 3}`);
            }, i * 20);
        }
    }
    /**
     * Circle of lightning around winner (safe) [EPIC VERSION]
     */
    summonLightningCircle(winner) {
        const pos = winner.location;
        const dimension = winner.dimension;
        // Protect winner first
        try {
            winner.addEffect("fire_resistance", 200, { amplifier: 255, showParticles: false });
            winner.addEffect("resistance", 200, { amplifier: 255, showParticles: false });
        }
        catch (error) {
            console.warn("[Victory] Failed to protect winner:", error);
        }
        // Summon lightning in a circle around winner (safe distance)
        const numStrikes = 8;
        const radius = 8; // Far enough to not hurt winner
        for (let i = 0; i < numStrikes; i++) {
            system.runTimeout(() => {
                const angle = (i / numStrikes) * Math.PI * 2;
                const strikeX = Math.floor(pos.x + Math.cos(angle) * radius);
                const strikeZ = Math.floor(pos.z + Math.sin(angle) * radius);
                dimension.runCommand(`summon lightning_bolt ${strikeX} ${pos.y} ${strikeZ}`);
                // Add visual beam pointing to winner
                dimension.spawnParticle("minecraft:totem_particle", {
                    x: strikeX,
                    y: pos.y + 1,
                    z: strikeZ,
                });
            }, i * 10); // Quick succession
        }
    }
    /**
     * Stop the border system [NEW METHOD]
     */
    stopBorderSystem() {
        if (this.borderSystem) {
            if (this.config.debug) {
                console.log("[Spectator] Stopping border system...");
            }
            this.borderSystem.stop();
        }
        else {
            console.warn("[Spectator] No border system reference to stop!");
        }
    }
    /**
     * Start tracking eliminations (call when game starts)
     */
    start() {
        this.gameActive = true;
        this.eliminatedPlayers.clear();
        this.eliminationCount = 0;
        if (this.config.debug) {
            console.log("[Spectator] System started");
        }
    }
    /**
     * Stop tracking eliminations
     */
    stop() {
        this.gameActive = false;
        if (this.config.debug) {
            console.log("[Spectator] System stopped");
        }
    }
    /**
     * Get list of alive (non-eliminated) players
     */
    getAlivePlayers() {
        return world.getAllPlayers().filter((p) => !this.eliminatedPlayers.has(p.name));
    }
    /**
     * Get remaining player count
     */
    getRemainingPlayerCount() {
        return this.getAlivePlayers().length;
    }
    /**
     * Check if player is eliminated
     */
    isEliminated(playerName) {
        return this.eliminatedPlayers.has(playerName);
    }
    /**
     * Get elimination stats
     */
    getStats() {
        return {
            totalEliminations: this.eliminationCount,
            playersRemaining: this.getRemainingPlayerCount(),
            eliminatedPlayers: Array.from(this.eliminatedPlayers),
        };
    }
}
export class BattleRoyaleNotifications {
    constructor(config = {}) {
        this.config = Object.assign({ countdownEnabled: true, countdownSeconds: [60, 30, 10, 5, 3, 2, 1], playSoundOnShrink: true, soundOnShrink: "block.bell.hit", showPhaseMessages: true, showPlayerCount: true, titleEnabled: true, debug: false }, config);
    }
    /**
     * Announce phase start with chat message [web:31][web:33]
     */
    announcePhaseStart(phaseIndex, radius, durationSeconds, isShrinking) {
        if (!this.config.showPhaseMessages)
            return;
        const phaseNum = phaseIndex + 1;
        if (isShrinking) {
            world.sendMessage(`§c§l⚠ BORDER SHRINKING! ⚠`);
            world.sendMessage(`§eNew radius: §b${radius}§e blocks`);
            world.sendMessage(`§eDuration: §b${durationSeconds}§e seconds`);
            // Play bell sound for all players [web:36]
            if (this.config.playSoundOnShrink) {
                this.playGlobalSound(this.config.soundOnShrink, 1.0, 1.0);
            }
            // Title screen notification
            if (this.config.titleEnabled) {
                this.showTitle("§c§lBORDER SHRINKING!", `§eMoving to ${radius} blocks`);
            }
        }
        else {
            world.sendMessage(`§a§l━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
            world.sendMessage(`§e§lPhase ${phaseNum}: §aStatic Border`);
            world.sendMessage(`§eRadius: §b${radius}§e blocks | Duration: §b${this.formatTime(durationSeconds)}`);
            world.sendMessage(`§a§l━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
        }
        // Show player count if enabled
        if (this.config.showPlayerCount) {
            const alivePlayers = world.getAllPlayers().filter((p) => p.isValid).length;
            world.sendMessage(`§7Players remaining: §f${alivePlayers}`);
        }
    }
    /**
     * Countdown warning before shrinking phase [web:31]
     */
    scheduleCountdown(durationSeconds, onComplete) {
        if (!this.config.countdownEnabled) {
            return [];
        }
        const timeouts = [];
        const countdowns = this.config.countdownSeconds.filter((s) => s < durationSeconds);
        for (const seconds of countdowns) {
            const delay = (durationSeconds - seconds) * 20; // Convert to ticks
            const timeout = system.runTimeout(() => {
                this.announceCountdown(seconds);
            }, delay);
            timeouts.push(timeout);
        }
        // Final callback
        const finalTimeout = system.runTimeout(() => {
            onComplete();
        }, durationSeconds * 20);
        timeouts.push(finalTimeout);
        return timeouts;
    }
    /**
     * Show countdown message [web:31][web:33]
     */
    announceCountdown(seconds) {
        const color = seconds <= 5 ? "§c§l" : seconds <= 10 ? "§6§l" : "§e";
        world.sendMessage(`${color}⏰ Border shrinking in ${seconds} second${seconds !== 1 ? "s" : ""}!`);
        // Different sounds based on urgency
        if (seconds <= 3) {
            this.playGlobalSound("note.pling", 1.0, 2.0); // High pitch
        }
        else if (seconds <= 10) {
            this.playGlobalSound("note.pling", 1.0, 1.5);
        }
        else {
            this.playGlobalSound("note.bass", 0.5, 1.0);
        }
        // Title for last 5 seconds
        if (seconds <= 5 && this.config.titleEnabled) {
            this.showTitle(`§c${seconds}`, "§eGet to safe zone!");
        }
    }
    /**
     * Play sound for all players in the world [web:36]
     */
    playGlobalSound(sound, volume = 1.0, pitch = 1.0) {
        for (const player of world.getAllPlayers()) {
            try {
                player.playSound(sound, { volume, pitch });
            }
            catch (error) {
                if (this.config.debug) {
                    console.warn(`[Notifications] Failed to play sound for player: ${error}`);
                }
            }
        }
    }
    /**
     * Show title to all players
     */
    showTitle(title, subtitle) {
        for (const player of world.getAllPlayers()) {
            try {
                player.onScreenDisplay.setTitle(title, {
                    stayDuration: 40,
                    fadeInDuration: 5,
                    fadeOutDuration: 10,
                    subtitle: subtitle,
                });
            }
            catch (error) {
                if (this.config.debug) {
                    console.warn(`[Notifications] Failed to show title: ${error}`);
                }
            }
        }
    }
    /**
     * Format seconds to readable time
     */
    formatTime(seconds) {
        if (seconds < 60)
            return `${seconds}s`;
        const minutes = Math.floor(seconds / 60);
        const secs = seconds % 60;
        return secs > 0 ? `${minutes}m ${secs}s` : `${minutes}m`;
    }
    /**
     * Announce border fully collapsed [web:31]
     */
    announceFinalCollapse() {
        world.sendMessage(`§4§l━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
        world.sendMessage(`§c§l⚠⚠⚠ BORDER FULLY COLLAPSED! ⚠⚠⚠`);
        world.sendMessage(`§4§l━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
        this.playGlobalSound("mob.wither.spawn", 1.0, 0.8);
        if (this.config.titleEnabled) {
            this.showTitle("§4§lFINAL ZONE!", "§cSurvive!");
        }
    }
    /**
     * Show safe zone indicator on action bar for players
     */
    updateSafeZoneIndicator(player, distanceToCenter, currentRadius) {
        const distanceFromEdge = currentRadius - distanceToCenter;
        if (distanceFromEdge < 0) {
            // Outside border
            player.onScreenDisplay.setActionBar(`§c§l⚠ OUTSIDE BORDER! §r§c${Math.abs(distanceFromEdge).toFixed(0)}m`);
        }
        else if (distanceFromEdge < 20) {
            // Near edge
            const barLength = 20;
            const filled = Math.floor((distanceFromEdge / 20) * barLength);
            const empty = barLength - filled;
            const bar = "§a" + "█".repeat(filled) + "§7" + "█".repeat(empty);
            player.onScreenDisplay.setActionBar(`§e⚠ Near Edge: ${distanceFromEdge.toFixed(0)}m §7[${bar}§7]`);
        }
    }
}
export class PlayerSpawnSystem {
    constructor(center, borderRadius, dimension = world.getDimension("overworld"), config = {}) {
        this.center = center;
        this.borderRadius = borderRadius;
        this.dimension = dimension;
        this.config = Object.assign({ minDistanceFromEdge: 10, maxDistanceFromEdge: 50, minPlayerSeparation: 20, spawnHeight: 150, groundLevel: 72, slowFallingDuration: 30, slowFallingAmplifier: 0, dropDelay: 5, showParachute: true, debug: false }, config);
    }
    /**
     * Spawn all players in the sky with slow falling effect [web:41][web:51]
     */
    spawnAllPlayers() {
        const players = world.getAllPlayers();
        if (players.length === 0) {
            console.warn("[Spawn] No players to spawn!");
            return;
        }
        if (this.config.debug) {
            console.log(`[Spawn] Dropping ${players.length} players from the sky around radius ${this.borderRadius}`);
        }
        // Generate spawn positions evenly around circle
        const spawnPositions = this.generateEvenlySpacedPositions(players.length);
        // Drop each player with a slight delay for dramatic effect [web:58]
        players.forEach((player, index) => {
            system.runTimeout(() => {
                this.dropPlayer(player, spawnPositions[index], index);
            }, index * this.config.dropDelay);
        });
        // Announce total count
        world.sendMessage(`§e§l✈ Deploying ${players.length} players from the aircraft...`);
    }
    /**
     * Drop a single player from the sky [web:41][web:51][web:54]
     */
    dropPlayer(player, groundPosition, index) {
        try {
            // Calculate spawn position (high in the air)
            const skyPosition = {
                x: groundPosition.x,
                y: this.config.groundLevel + this.config.spawnHeight,
                z: groundPosition.z,
            };
            // Teleport player to sky [web:41]
            player.teleport(skyPosition, {
                dimension: this.dimension,
                rotation: this.calculateFacingToCenter(groundPosition),
                checkForBlocks: false,
                keepVelocity: false,
            });
            // Apply slow falling effect [web:22][web:51][web:54]
            const durationTicks = this.config.slowFallingDuration * 20; // Convert to ticks
            player.addEffect("slow_falling", durationTicks, {
                amplifier: this.config.slowFallingAmplifier,
                showParticles: true,
            });
            // Visual and audio feedback
            player.playSound("mob.enderdragon.flap", { volume: 0.6, pitch: 1.5 });
            player.onScreenDisplay.setTitle("§b§lDEPLOYED!", {
                stayDuration: 40,
                fadeInDuration: 5,
                fadeOutDuration: 10,
                subtitle: "§eGlide to safety!",
            });
            // Show action bar with altitude
            this.startAltitudeTracker(player);
            // Parachute particles [web:56]
            if (this.config.showParachute) {
                this.createParachuteEffect(player);
            }
            if (this.config.debug) {
                console.log(`[Spawn] ${player.name} dropped at (${skyPosition.x.toFixed(1)}, ${skyPosition.y.toFixed(1)}, ${skyPosition.z.toFixed(1)})`);
            }
        }
        catch (error) {
            console.error(`[Spawn] Failed to drop ${player.name}: ${error}`);
        }
    }
    /**
     * Track and display player altitude on action bar [web:58]
     */
    startAltitudeTracker(player) {
        let tickCount = 0;
        const maxTicks = this.config.slowFallingDuration * 20;
        const interval = system.runInterval(() => {
            try {
                if (!player.isValid || tickCount >= maxTicks) {
                    system.clearRun(interval);
                    return;
                }
                const altitude = player.location.y - this.config.groundLevel;
                if (altitude > 5) {
                    // Show altitude and slow falling status [web:51]
                    const barLength = 20;
                    const progress = tickCount / maxTicks;
                    const filled = Math.floor((1 - progress) * barLength);
                    const empty = barLength - filled;
                    const bar = "§b" + "█".repeat(filled) + "§7" + "█".repeat(empty);
                    player.onScreenDisplay.setActionBar(`§e↓ Altitude: §f${Math.floor(altitude)}m §7[${bar}§7] §bSlow Falling`);
                }
                else {
                    // Landed
                    player.onScreenDisplay.setActionBar("§a✓ Landed safely!");
                    system.runTimeout(() => player.removeEffect("slow_falling"), 20);
                    system.clearRun(interval);
                }
                tickCount += 10;
            }
            catch (error) {
                system.clearRun(interval);
            }
        }, 10); // Update every 0.5 seconds
    }
    /**
     * Create visual parachute effect [web:56]
     */
    createParachuteEffect(player) {
        let tickCount = 0;
        const maxTicks = this.config.slowFallingDuration * 20;
        const interval = system.runInterval(() => {
            try {
                if (!player.isValid || tickCount >= maxTicks) {
                    system.clearRun(interval);
                    return;
                }
                const pos = player.location;
                const altitude = pos.y - this.config.groundLevel;
                // Only show particles while high in the air
                if (altitude > 10) {
                    // Parachute above player
                    this.dimension.spawnParticle("minecraft:critical_hit_emitter", {
                        x: pos.x,
                        y: pos.y + 3,
                        z: pos.z,
                    });
                    // Trail particles
                    this.dimension.spawnParticle("minecraft:white_smoke_particle", {
                        x: pos.x + (Math.random() - 0.5) * 2,
                        y: pos.y + 2,
                        z: pos.z + (Math.random() - 0.5) * 2,
                    });
                }
                else {
                    // Player landed
                    system.clearRun(interval);
                }
                tickCount += 4;
            }
            catch (error) {
                system.clearRun(interval);
            }
        }, 4); // Update every 0.2 seconds
    }
    /**
     * Generate evenly spaced positions around the circle
     */
    generateEvenlySpacedPositions(count) {
        const positions = [];
        const angleStep = (2 * Math.PI) / count;
        for (let i = 0; i < count; i++) {
            const angle = i * angleStep + Math.random() * (angleStep * 0.3);
            const minRadius = this.borderRadius - this.config.maxDistanceFromEdge;
            const maxRadius = this.borderRadius - this.config.minDistanceFromEdge;
            const radiusRange = maxRadius - minRadius;
            const randomRadius = minRadius + Math.sqrt(Math.random()) * radiusRange;
            const x = this.center.x + Math.cos(angle) * randomRadius;
            const z = this.center.z + Math.sin(angle) * randomRadius;
            positions.push({ x, y: this.config.groundLevel, z });
        }
        return positions;
    }
    /**
     * Calculate rotation to face toward center
     */
    calculateFacingToCenter(position) {
        const dx = this.center.x - position.x;
        const dz = this.center.z - position.z;
        const yaw = Math.atan2(dz, dx) * (180 / Math.PI) - 90;
        return {
            x: 0,
            y: yaw,
        };
    }
    /**
     * Alternative: Simulate aircraft flight path [web:58]
     */
    spawnFromAircraft() {
        const players = world.getAllPlayers();
        if (players.length === 0)
            return;
        // Announce aircraft incoming
        world.sendMessage(`§6§l✈ Transport aircraft approaching...`);
        for (const player of world.getAllPlayers()) {
            player.playSound("mob.enderdragon.flap", { volume: 1.0, pitch: 0.8 });
        }
        // Drop all players along a flight path
        const flightAngle = Math.random() * 2 * Math.PI;
        const flightPath = {
            x: Math.cos(flightAngle),
            z: Math.sin(flightAngle),
        };
        players.forEach((player, index) => {
            system.runTimeout(() => {
                // Spread players along flight path
                const distance = (index - players.length / 2) * 30; // 30 blocks apart
                const randomOffset = (Math.random() - 0.5) * 20; // ±10 blocks randomness
                const dropPosition = {
                    x: this.center.x + flightPath.x * distance + randomOffset,
                    y: this.config.groundLevel + this.config.spawnHeight,
                    z: this.center.z + flightPath.z * distance + randomOffset,
                };
                this.dropPlayer(player, dropPosition, index);
            }, index * 10); // 0.5 seconds between drops
        });
    }
}
export class LateJoinHandler {
    constructor(config = {}) {
        this.gameStarted = false;
        this.spawnSystem = null;
        this.initialPlayerNames = new Set(); // Track original players
        this.config = Object.assign({ enabled: true, allowLateJoin: true, lateJoinAsSpectator: false, spawnLikeGameStart: true, announceJoin: true, debug: false }, config);
        this.registerJoinListener();
    }
    /**
     * Register player join listener [web:64][web:83]
     */
    registerJoinListener() {
        world.afterEvents.playerSpawn.subscribe((event) => {
            const { player, initialSpawn } = event;
            // Only handle initial spawns (first time joining) [web:64]
            if (!initialSpawn)
                return;
            // Only process if game has started
            if (!this.config.enabled || !this.gameStarted)
                return;
            // Check if this is a late joiner (not in original player list)
            if (!this.initialPlayerNames.has(player.name)) {
                if (this.config.debug) {
                    console.log(`[LateJoin] New player joined mid-game: ${player.name}`);
                }
                this.handleLateJoin(player);
            }
        });
        if (this.config.debug) {
            console.log("[LateJoin] Join listener registered");
        }
    }
    /**
     * Handle a player joining mid-game [web:83][web:87]
     */
    handleLateJoin(player) {
        if (!this.config.allowLateJoin) {
            player.sendMessage("§c§lGAME IN PROGRESS");
            player.sendMessage("§7Please wait for the next match to start.");
            // Kick or make spectator
            system.runTimeout(() => {
                player.runCommand("gamemode spectator");
            }, 5);
            return;
        }
        // Announce late join [web:83]
        if (this.config.announceJoin) {
            world.sendMessage(`§e⚡ §7${player.name} §ehas joined the battle!`);
            for (const p of world.getAllPlayers()) {
                p.playSound("random.levelup", { volume: 0.5, pitch: 1.2 });
            }
        }
        // Handle spawn based on config [web:87]
        if (this.config.lateJoinAsSpectator) {
            // Make them spectator immediately
            this.makeSpectator(player);
        }
        else if (this.config.spawnLikeGameStart && this.spawnSystem) {
            // Drop them from the sky like game start
            this.spawnLateJoiner(player);
        }
        else {
            // Just send a welcome message
            player.sendMessage("§a§lWelcome to the battle!");
            player.sendMessage("§7You joined mid-game. Good luck!");
        }
    }
    /**
     * Spawn a late joiner with skydive [web:41][web:51]
     */
    spawnLateJoiner(player) {
        if (!this.spawnSystem) {
            console.error("[LateJoin] No spawn system available!");
            return;
        }
        // Get current border radius (smaller than initial)
        const currentRadius = this.spawnSystem["borderRadius"];
        const spawnConfig = this.spawnSystem["config"];
        // Calculate spawn position near current border
        const angle = Math.random() * 2 * Math.PI;
        const minRadius = currentRadius - (spawnConfig.maxDistanceFromEdge || 50);
        const maxRadius = currentRadius - (spawnConfig.minDistanceFromEdge || 10);
        const radiusRange = maxRadius - minRadius;
        const radius = minRadius + Math.sqrt(Math.random()) * radiusRange;
        const center = this.spawnSystem["center"];
        const groundPosition = {
            x: center.x + Math.cos(angle) * radius,
            y: spawnConfig.groundLevel || 72,
            z: center.z + Math.sin(angle) * radius,
        };
        const skyPosition = {
            x: groundPosition.x,
            y: groundPosition.y + (spawnConfig.spawnHeight || 150),
            z: groundPosition.z,
        };
        // Teleport to sky [web:41]
        try {
            player.teleport(skyPosition, {
                dimension: player.dimension,
                rotation: this.calculateFacingToCenter(groundPosition, center),
                checkForBlocks: false,
                keepVelocity: false,
            });
            // Apply slow falling [web:51]
            const duration = (spawnConfig.slowFallingDuration || 30) * 20;
            player.addEffect("slow_falling", duration, {
                amplifier: spawnConfig.slowFallingAmplifier || 0,
                showParticles: true,
            });
            // Visual feedback
            player.playSound("mob.enderdragon.flap", { volume: 0.6, pitch: 1.5 });
            player.onScreenDisplay.setTitle("§b§lLATE DROP!", {
                stayDuration: 40,
                fadeInDuration: 5,
                fadeOutDuration: 10,
                subtitle: "§eJoin the fight!",
            });
            // Show altitude tracker
            this.startAltitudeTracker(player, spawnConfig);
            // Parachute particles
            if (spawnConfig.showParachute) {
                this.createParachuteEffect(player, spawnConfig);
            }
            player.sendMessage("§a§lYou've been dropped into the battle zone!");
            player.sendMessage("§7Good luck!");
            if (this.config.debug) {
                console.log(`[LateJoin] Spawned ${player.name} at (${skyPosition.x.toFixed(1)}, ${skyPosition.y.toFixed(1)}, ${skyPosition.z.toFixed(1)})`);
            }
        }
        catch (error) {
            console.error(`[LateJoin] Failed to spawn ${player.name}: ${error}`);
        }
    }
    /**
     * Make player a spectator [web:71][web:74]
     */
    makeSpectator(player) {
        system.runTimeout(() => {
            try {
                player.runCommand("gamemode spectator");
                player.sendMessage("§e§lYou're spectating this match");
                player.sendMessage("§7You joined mid-game. You'll play in the next round!");
                player.onScreenDisplay.setTitle("§7§lSPECTATING", {
                    stayDuration: 40,
                    fadeInDuration: 5,
                    fadeOutDuration: 10,
                    subtitle: "§eNext round you can play!",
                });
            }
            catch (error) {
                console.error(`[LateJoin] Failed to set spectator: ${error}`);
            }
        }, 5);
    }
    /**
     * Track altitude for late joiner
     */
    startAltitudeTracker(player, spawnConfig) {
        let tickCount = 0;
        const maxTicks = (spawnConfig.slowFallingDuration || 30) * 20;
        const groundLevel = spawnConfig.groundLevel || 72;
        const interval = system.runInterval(() => {
            try {
                if (!player.isValid || tickCount >= maxTicks) {
                    system.clearRun(interval);
                    return;
                }
                const altitude = player.location.y - groundLevel;
                if (altitude > 5) {
                    const barLength = 20;
                    const progress = tickCount / maxTicks;
                    const filled = Math.floor((1 - progress) * barLength);
                    const empty = barLength - filled;
                    const bar = "§b" + "█".repeat(filled) + "§7" + "█".repeat(empty);
                    player.onScreenDisplay.setActionBar(`§e↓ Altitude: §f${Math.floor(altitude)}m §7[${bar}§7] §bSlow Falling`);
                }
                else {
                    player.onScreenDisplay.setActionBar("§a✓ Landed! Join the fight!");
                    system.runTimeout(() => player.removeEffect("slow_falling"), 20);
                    system.clearRun(interval);
                }
                tickCount += 10;
            }
            catch (error) {
                system.clearRun(interval);
            }
        }, 10);
    }
    /**
     * Create parachute particle effect
     */
    createParachuteEffect(player, spawnConfig) {
        let tickCount = 0;
        const maxTicks = (spawnConfig.slowFallingDuration || 30) * 20;
        const groundLevel = spawnConfig.groundLevel || 72;
        const interval = system.runInterval(() => {
            try {
                if (!player.isValid || tickCount >= maxTicks) {
                    system.clearRun(interval);
                    return;
                }
                const pos = player.location;
                const altitude = pos.y - groundLevel;
                if (altitude > 10) {
                    player.dimension.spawnParticle("minecraft:critical_hit_emitter", {
                        x: pos.x,
                        y: pos.y + 3,
                        z: pos.z,
                    });
                    player.dimension.spawnParticle("minecraft:white_smoke_particle", {
                        x: pos.x + (Math.random() - 0.5) * 2,
                        y: pos.y + 2,
                        z: pos.z + (Math.random() - 0.5) * 2,
                    });
                }
                else {
                    system.clearRun(interval);
                }
                tickCount += 4;
            }
            catch (error) {
                system.clearRun(interval);
            }
        }, 4);
    }
    /**
     * Calculate facing to center
     */
    calculateFacingToCenter(position, center) {
        const dx = center.x - position.x;
        const dz = center.z - position.z;
        const yaw = Math.atan2(dz, dx) * (180 / Math.PI) - 90;
        return { x: 0, y: yaw };
    }
    /**
     * Initialize tracking for game start
     */
    startTracking(spawnSystem) {
        this.gameStarted = true;
        this.spawnSystem = spawnSystem;
        // Record all current players as "original players"
        for (const player of world.getAllPlayers()) {
            this.initialPlayerNames.add(player.name);
        }
        if (this.config.debug) {
            console.log(`[LateJoin] Tracking started with ${this.initialPlayerNames.size} initial players`);
        }
    }
    /**
     * Stop tracking (game ended)
     */
    stopTracking() {
        this.gameStarted = false;
        this.spawnSystem = null;
        this.initialPlayerNames.clear();
        if (this.config.debug) {
            console.log("[LateJoin] Tracking stopped");
        }
    }
}
// ============================================================================
// COMMAND SYSTEM FOR BATTLE ROYALE CONTROL
// ============================================================================
export class BattleRoyaleCommandSystem {
    constructor(commandPrefix = "mimi-bora") {
        this.border = null;
        this.commandPrefix = "mimi-bora";
        this.commandPrefix = commandPrefix;
        this.registerCommands();
    }
    /**
     * Register script event listener [web:59][web:32]
     */
    registerCommands() {
        system.afterEvents.scriptEventReceive.subscribe((event) => {
            const { id, message, sourceEntity, sourceType } = event;
            // Only respond to our namespace [web:32]
            if (!id.startsWith(this.commandPrefix))
                return;
            // Extract command from id (e.g., "mimi-bora:stop" -> "stop")
            const command = id.split(":")[1];
            // Log command execution
            console.log(`[Commands] Received: ${id} | Message: ${message || "none"} | Source: ${sourceType}`);
            // Execute command
            this.executeCommand(command, message, sourceEntity);
        });
        console.log(`[Commands] Registered listener for '${this.commandPrefix}:*' commands`);
    }
    /**
     * Execute the command [web:59]
     */
    executeCommand(command, args, sourceEntity) {
        const player = sourceEntity instanceof Player ? sourceEntity : undefined;
        switch (command) {
            case "stop":
            case "terminate":
            case "end":
                this.handleStop(player);
                break;
            case "pause":
                this.handlePause(player);
                break;
            case "resume":
                this.handleResume(player);
                break;
            case "status":
            case "info":
                this.handleStatus(player);
                break;
            case "skip":
                this.handleSkipPhase(player);
                break;
            case "setradius":
                this.handleSetRadius(args, player);
                break;
            case "tp":
            case "teleport":
                this.handleTeleportToCenter(player);
                break;
            case "help":
                this.handleHelp(player);
                break;
            default:
                this.sendMessage(`§cUnknown command: ${command}. Type 'scriptevent ${this.commandPrefix}:help' for help.`, player);
        }
    }
    /**
     * Set the border instance to control [web:59]
     */
    setBorder(border) {
        this.border = border;
        console.log("[Commands] Border instance linked to command system");
    }
    /**
     * COMMAND: Stop the border system [web:59]
     */
    handleStop(player) {
        if (!this.border) {
            this.sendMessage("§cNo border system is currently running!", player);
            return;
        }
        this.border.stop();
        this.sendMessage("§a✓ Border system terminated!", player);
        world.sendMessage("§c§l⚠ THE PURGE HAS BEEN TERMINATED BY AN ADMINISTRATOR!");
        // Play sound for all players
        for (const p of world.getAllPlayers()) {
            p.playSound("beacon.deactivate", { volume: 1.0 });
        }
    }
    /**
     * COMMAND: Pause the border (NYI - would need pause state in BattleRoyaleBorder)
     */
    handlePause(player) {
        this.sendMessage("§e⚠ Pause feature not yet implemented!", player);
        // TODO: Add pause functionality to BattleRoyaleBorder class
    }
    /**
     * COMMAND: Resume the border
     */
    handleResume(player) {
        this.sendMessage("§e⚠ Resume feature not yet implemented!", player);
        // TODO: Add resume functionality to BattleRoyaleBorder class
    }
    /**
     * COMMAND: Show current status [web:59]
     */
    handleStatus(player) {
        if (!this.border) {
            this.sendMessage("§cNo border system is currently running!", player);
            return;
        }
        const stats = this.border.getStats();
        this.sendMessage("§6§l━━━━ BORDER STATUS ━━━━", player);
        this.sendMessage(`§ePhase: §b${stats.phase}§e/§b${stats.totalPhases}`, player);
        this.sendMessage(`§eCurrent Radius: §b${stats.currentRadius}§e blocks`, player);
        this.sendMessage(`§ePlayers Alive: §b${stats.playersAlive}`, player);
        this.sendMessage("§6§l━━━━━━━━━━━━━━━━━━━━", player);
    }
    /**
     * COMMAND: Skip to next phase
     */
    handleSkipPhase(player) {
        this.sendMessage("§e⚠ Skip phase feature not yet implemented!", player);
        // TODO: Add phase skip functionality
    }
    /**
     * COMMAND: Set radius manually [web:59]
     */
    handleSetRadius(args, player) {
        const radius = parseFloat(args);
        if (isNaN(radius) || radius < 0) {
            this.sendMessage(`§cInvalid radius: ${args}. Use: scriptevent ${this.commandPrefix}:setradius <number>`, player);
            return;
        }
        this.sendMessage("§e⚠ Set radius feature not yet implemented!", player);
        // TODO: Add manual radius control
    }
    /**
     * COMMAND: Teleport player to center [web:41]
     */
    handleTeleportToCenter(player) {
        if (!player) {
            console.log("[Commands] Teleport requires a player source!");
            return;
        }
        if (!this.border) {
            this.sendMessage("§cNo border system is running!", player);
            return;
        }
        const stats = this.border.getStats();
        const center = this.border["config"].center; // Access center from config
        player.teleport({ x: center.x, y: center.y + 1, z: center.z }, {
            dimension: player.dimension,
            checkForBlocks: false,
        });
        player.playSound("mob.endermen.portal", { volume: 0.8 });
        this.sendMessage(`§a✓ Teleported to center!`, player);
    }
    /**
     * COMMAND: Show help [web:59]
     */
    handleHelp(player) {
        this.sendMessage("§6§l━━━━ BATTLE ROYALE COMMANDS ━━━━", player);
        this.sendMessage(`§e${this.commandPrefix}:stop §7- Stop the border system`, player);
        this.sendMessage(`§e${this.commandPrefix}:status §7- Show current status`, player);
        this.sendMessage(`§e${this.commandPrefix}:tp §7- Teleport to center`, player);
        this.sendMessage(`§e${this.commandPrefix}:skip §7- Skip to next phase`, player);
        this.sendMessage(`§e${this.commandPrefix}:setradius <num> §7- Set radius`, player);
        this.sendMessage(`§e${this.commandPrefix}:help §7- Show this help`, player);
        this.sendMessage("§6§l━━━━━━━━━━━━━━━━━━━━━━━━━━", player);
    }
    /**
     * Helper: Send message to player or console [web:32]
     */
    sendMessage(message, player) {
        if (player) {
            player.sendMessage(message);
        }
        else {
            console.log(`[Commands] ${message}`);
        }
    }
}
// ============================================================================
// CORE RENDERING FUNCTIONS
// ============================================================================
/**
 * Spawn a single frame of polygonal wall made of billboard particle planes.
 * Uses relative positioning from viewer to handle huge radii without chunk loading issues.
 */
export function spawnPolygonWall(options) {
    const { sides, radius, height, lifetime = 60, center, dimension = world.getDimension("overworld"), particle = "mimi-bora:wall", debug = false, baseAtCenterY = false, viewer = [...world.getPlayers()][0], } = options;
    if (!viewer) {
        if (debug)
            console.warn("[PolygonWall] No viewer available");
        return;
    }
    if (sides < 3)
        throw new Error("Polygon must have at least 3 sides.");
    // Allow radius of 0 (border fully collapsed) - just don't spawn anything
    if (radius <= 0) {
        if (debug)
            console.log("[PolygonWall] Radius is 0, border fully collapsed (no spawn)");
        return;
    }
    if (height <= 0)
        throw new Error("Height must be positive.");
    // Anchor point near player (always in loaded chunks)
    const head = viewer.getHeadLocation();
    const viewDir = viewer.getViewDirection();
    const anchor = {
        x: head.x + viewDir.x * 4,
        y: head.y,
        z: head.z + viewDir.z * 4,
    };
    const angleStep = (2 * Math.PI) / sides;
    const edgeWidth = (2 * radius * Math.sin(Math.PI / sides)) / 2;
    for (let i = 0; i < sides; i++) {
        const angle1 = i * angleStep;
        const angle2 = (i + 1) * angleStep;
        // Calculate edge vertices
        const v1x = center.x + Math.sin(angle1) * radius;
        const v1z = center.z + Math.cos(angle1) * radius;
        const v2x = center.x + Math.sin(angle2) * radius;
        const v2z = center.z + Math.cos(angle2) * radius;
        // Edge midpoint and normal direction
        const x = (v1x + v2x) / 2;
        const z = (v1z + v2z) / 2;
        const edgeX = v2x - v1x;
        const edgeZ = v2z - v1z;
        const normalX = -edgeZ;
        const normalZ = edgeX;
        const length = Math.sqrt(normalX * normalX + normalZ * normalZ);
        const dirX = normalX / length;
        const dirZ = normalZ / length;
        // Calculate spawn position
        const renderHeight = height / 2;
        const spawnY = baseAtCenterY ? center.y : center.y + height / 2;
        // Relative offset from anchor to target position
        const offsetX = x - anchor.x;
        const offsetY = spawnY - anchor.y;
        const offsetZ = z - anchor.z;
        // Set MolangVariableMap for particle
        const vars = new MolangVariableMap();
        vars.setFloat("life_time", lifetime);
        vars.setFloat("width", edgeWidth);
        vars.setFloat("height", renderHeight);
        vars.setFloat("dir_x", dirX);
        vars.setFloat("dir_y", 0);
        vars.setFloat("dir_z", dirZ);
        vars.setVector3("offset", { x: offsetX, y: offsetY, z: offsetZ });
        dimension.spawnParticle(particle, anchor, vars);
        if (debug) {
            console.log(`[Wall] Side ${i + 1}/${sides} | Offset=(${offsetX.toFixed(1)}, ${offsetY.toFixed(1)}, ${offsetZ.toFixed(1)}) | Dir=(${dirX.toFixed(2)}, ${dirZ.toFixed(2)})`);
        }
    }
}
/**
 * Animate a shrinking border from startRadius to endRadius over a duration.
 */
export function animateShrinkingBorder({ center, height, sides, startRadius, endRadius, durationTicks, viewer, dimension = world.getDimension("overworld"), particle = "mimi-bora:wall", debug = false, onComplete, damageSystem, // NEW: pass damage system to update
 }) {
    let tick = 0;
    const lifetime = 1 / 5;
    const refreshInterval = 2;
    if (debug) {
        console.log(`[Shrink] Starting: ${startRadius} → ${endRadius} over ${durationTicks} ticks (${durationTicks / 20}s)`);
    }
    const interval = system.runInterval(() => {
        const progress = tick / (durationTicks / refreshInterval);
        if (progress >= 1) {
            // Final frame
            if (endRadius > 0) {
                spawnPolygonWall({
                    center,
                    sides,
                    radius: endRadius,
                    height,
                    lifetime,
                    dimension,
                    viewer,
                    particle,
                    debug: false,
                    baseAtCenterY: true,
                });
            }
            system.clearRun(interval);
            if (onComplete)
                onComplete();
            return;
        }
        // Interpolate radius
        const radius = startRadius + (endRadius - startRadius) * progress;
        // Update damage system with current radius [web:29]
        if (damageSystem) {
            damageSystem.updateRadius(radius);
        }
        // Only spawn if radius is meaningful
        if (radius > 0.5) {
            spawnPolygonWall({
                sides,
                radius,
                height,
                center,
                lifetime,
                dimension,
                viewer,
                particle,
                debug: false,
                baseAtCenterY: true,
            });
        }
        tick++;
    }, refreshInterval);
    return interval;
}
/**
 * Display a static border (non-shrinking) that refreshes periodically.
 */
export function displayStaticBorder({ center, height, sides, radius, durationTicks, viewer, dimension = world.getDimension("overworld"), particle = "mimi-bora:wall", debug = false, onComplete, }) {
    const lifetimeSeconds = durationTicks / 20; // Convert ticks to seconds
    if (debug) {
        console.log(`[Static] Displaying radius ${radius} for ${lifetimeSeconds}s (single spawn)`);
    }
    // Spawn once with long lifetime
    spawnPolygonWall({
        sides,
        radius,
        height,
        center,
        lifetime: lifetimeSeconds,
        dimension,
        viewer,
        particle,
        debug: false,
        baseAtCenterY: true,
    });
    // Schedule completion callback
    const timeout = system.runTimeout(() => {
        if (onComplete)
            onComplete();
    }, durationTicks);
    return timeout;
}
// ============================================================================
// ENHANCED BATTLE ROYALE SYSTEM WITH NOTIFICATIONS + SPAWN SYSTEM
// ============================================================================
export class BattleRoyaleBorder {
    constructor(config, notificationConfig, spectatorConfig, lateJoinConfig) {
        this.currentPhaseIndex = 0;
        this.currentInterval = null;
        this.countdownTimeouts = [];
        this.isRunning = false;
        this.viewer = null;
        this.damageSystem = null;
        this.spawnSystem = null; // ADD THIS
        this.spectatorSystem = null; // NEW
        this.lateJoinHandler = null; // NEW
        this.config = Object.assign({ dimension: world.getDimension("overworld"), particle: "mimi-bora:wall", debug: false }, config);
        this.notifications = new BattleRoyaleNotifications(notificationConfig);
        this.spectatorSystem = new SpectatorSystem(spectatorConfig); // NEW
        this.lateJoinHandler = new LateJoinHandler(lateJoinConfig);
        // Link spectator system to border [NEW]
        if (this.spectatorSystem) {
            this.spectatorSystem.setBorderSystem(this);
        }
    }
    /**
     * Start the battle royale with skydive spawn [UPDATED]
     */
    start(damageConfig, spawnConfig) {
        var _a;
        if (this.isRunning) {
            console.warn("[BattleRoyale] Already running!");
            return;
        }
        this.viewer = [...world.getPlayers()][0];
        if (!this.viewer) {
            console.error("[BattleRoyale] No player found to anchor particles!");
            return;
        }
        this.isRunning = true;
        this.currentPhaseIndex = 0;
        // Get initial radius
        const initialRadius = ((_a = this.config.phases[0]) === null || _a === void 0 ? void 0 : _a.radius) || 1000;
        // Initialize spawn system
        this.spawnSystem = new PlayerSpawnSystem(this.config.center, initialRadius, this.config.dimension, spawnConfig);
        // Pre-game announcement
        world.sendMessage(`§6§l━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
        world.sendMessage(`§e§l    ✈ PREPARING DROP ZONE... ✈`);
        world.sendMessage(`§6§l━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
        world.sendMessage(`§7Boarding aircraft...`);
        // Countdown before spawn [web:58]
        this.notifications.showTitle("§e§lBOARDING", "§7Prepare for deployment...");
        this.notifications.playGlobalSound("beacon.power", 0.8);
        // Wait 3 seconds, then spawn players
        system.runTimeout(() => {
            this.spawnSystem.spawnAllPlayers();
            // Wait for slow falling duration + buffer, then start border
            const spawnDuration = ((spawnConfig === null || spawnConfig === void 0 ? void 0 : spawnConfig.slowFallingDuration) || 30) + 5; // +5 sec buffer
            const startDelay = spawnDuration * 20; // Convert to ticks
            world.sendMessage(`§a§lPlayers deployed! Game starts when you land...`);
            system.runTimeout(() => {
                this.startBorderAndDamage(damageConfig, initialRadius);
            }, startDelay);
        }, 60); // 3 second delay before spawn
    }
    /**
     * Start border and damage systems after players land [NEW METHOD]
     */
    startBorderAndDamage(damageConfig, initialRadius) {
        // Start spectator system
        if (this.spectatorSystem) {
            this.spectatorSystem.start();
        }
        // Start late join tracking [web:83][web:87]
        if (this.lateJoinHandler && this.spawnSystem) {
            this.lateJoinHandler.startTracking(this.spawnSystem);
        }
        // Initialize damage system
        this.damageSystem = new BorderDamageSystem(this.config.center, initialRadius, this.config.dimension, damageConfig);
        this.damageSystem.start();
        // Announce game start
        world.sendMessage(`§6§l━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
        world.sendMessage(`§e§l    🎮 THE PURGE STARTED! 🎮`);
        world.sendMessage(`§6§l━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
        world.sendMessage(`§aStarting radius: §b${initialRadius}§a blocks`);
        world.sendMessage(`§aTotal phases: §b${this.config.phases.length}`);
        world.sendMessage(`§7Good luck and have fun!`);
        this.notifications.showTitle("§c§lTHE PURGE BEGINS!", "§eEliminate all opponents!");
        this.notifications.playGlobalSound("beacon.activate", 1.5);
        if (this.config.debug) {
            console.log(`[BattleRoyale] Starting with ${this.config.phases.length} phases`);
        }
        this.executeNextPhase();
    }
    /**
     * Stop the border system immediately
     */
    stop() {
        if (!this.isRunning) {
            if (this.config.debug) {
                console.log("[BattleRoyale] Already stopped");
            }
            return;
        }
        if (this.currentInterval !== null) {
            system.clearRun(this.currentInterval);
            this.currentInterval = null;
        }
        for (const timeout of this.countdownTimeouts) {
            system.clearRun(timeout);
        }
        this.countdownTimeouts = [];
        if (this.damageSystem) {
            this.damageSystem.stop();
        }
        if (this.spectatorSystem) {
            this.spectatorSystem.stop();
        }
        if (this.lateJoinHandler) {
            this.lateJoinHandler.stopTracking();
        }
        this.isRunning = false;
        // Announce system stopped
        world.sendMessage("§c§l⚠ Border system has been stopped!");
        if (this.config.debug) {
            console.log("[BattleRoyale] Stopped");
        }
    }
    /**
     * Get center position (for teleport command)
     */
    getCenter() {
        return this.config.center;
    }
    /**
     * Execute the next phase with countdown and notifications
     */
    executeNextPhase() {
        var _a;
        if (this.currentPhaseIndex >= this.config.phases.length) {
            this.isRunning = false;
            this.notifications.announceFinalCollapse();
            if (this.config.debug) {
                console.log("[BattleRoyale] All phases complete!");
            }
            return;
        }
        const phase = this.config.phases[this.currentPhaseIndex];
        const previousRadius = this.currentPhaseIndex > 0 ? this.config.phases[this.currentPhaseIndex - 1].radius : phase.radius;
        const durationTicks = phase.durationSeconds * 20;
        const isShrinking = ((_a = phase.shrinking) !== null && _a !== void 0 ? _a : false) && previousRadius !== phase.radius;
        // Update damage system with new radius
        if (this.damageSystem) {
            this.damageSystem.updateRadius(phase.radius);
        }
        // Announce phase start immediately
        this.notifications.announcePhaseStart(this.currentPhaseIndex, phase.radius, phase.durationSeconds, isShrinking);
        if (this.config.debug) {
            console.log(`[BattleRoyale] Phase ${this.currentPhaseIndex + 1}/${this.config.phases.length}: ` +
                `Radius=${phase.radius}, Duration=${phase.durationSeconds}s, Shrinking=${isShrinking}`);
        }
        if (!this.viewer) {
            console.error("[BattleRoyale] Viewer lost!");
            this.stop();
            return;
        }
        // Start phase execution
        if (isShrinking) {
            this.currentInterval = animateShrinkingBorder({
                center: this.config.center,
                height: this.config.height,
                sides: this.config.sides,
                startRadius: previousRadius,
                endRadius: phase.radius,
                durationTicks,
                viewer: this.viewer,
                dimension: this.config.dimension,
                particle: this.config.particle,
                debug: this.config.debug,
                onComplete: () => this.onPhaseComplete(),
                damageSystem: this.damageSystem,
            });
        }
        else {
            // Static phase - schedule countdown for next shrink
            const nextPhase = this.config.phases[this.currentPhaseIndex + 1];
            if (nextPhase && nextPhase.shrinking) {
                this.countdownTimeouts = this.notifications.scheduleCountdown(phase.durationSeconds, () => { });
            }
            this.currentInterval = displayStaticBorder({
                center: this.config.center,
                height: this.config.height,
                sides: this.config.sides,
                radius: phase.radius,
                durationTicks,
                viewer: this.viewer,
                dimension: this.config.dimension,
                particle: this.config.particle,
                debug: this.config.debug,
                onComplete: () => this.onPhaseComplete(),
            });
        }
    }
    /**
     * Called when a phase completes
     */
    onPhaseComplete() {
        this.currentPhaseIndex++;
        this.executeNextPhase();
    }
    /**
     * Get current stats
     */
    getStats() {
        const currentPhase = this.config.phases[this.currentPhaseIndex];
        return {
            phase: this.currentPhaseIndex + 1,
            totalPhases: this.config.phases.length,
            currentRadius: (currentPhase === null || currentPhase === void 0 ? void 0 : currentPhase.radius) || 0,
            playersAlive: world.getAllPlayers().filter((p) => p.isValid).length,
        };
    }
}
// ============================================================================
// CONVENIENT RUNNER FUNCTION
// ============================================================================
/**
 * Create and start a battle royale border with the given configuration.
 */
export function runBattleRoyaleBorder(config) {
    const border = new BattleRoyaleBorder(config);
    border.start();
    return border;
}
// ============================================================================
// EXAMPLE CONFIGURATIONS
// ============================================================================
/**
 * Standard Battle Royale Configuration
 * - 1000 radius for 5 minutes
 * - Shrink to 800 over 20 seconds
 * - Stay at 800 for 5 minutes
 * - Shrink to 500 over 30 seconds
 * - Stay at 500 for 3 minutes
 * - Shrink to 250 over 30 seconds
 * - Stay at 250 for 2 minutes
 * - Shrink to 100 over 30 seconds
 * - Stay at 100 for 1 minute
 * - Shrink to 0 over 60 seconds (final collapse)
 */
export const STANDARD_BR_CONFIG = {
    center: { x: -38, y: 72, z: 20 },
    height: 384,
    sides: 80,
    debug: true,
    phases: [
        { radius: 1000, durationSeconds: 300 }, // 5 min at 1000
        { radius: 800, durationSeconds: 20, shrinking: true }, // shrink to 800 in 20s
        { radius: 800, durationSeconds: 300 }, // 5 min at 800
        { radius: 500, durationSeconds: 30, shrinking: true }, // shrink to 500 in 30s
        { radius: 500, durationSeconds: 180 }, // 3 min at 500
        { radius: 250, durationSeconds: 30, shrinking: true }, // shrink to 250 in 30s
        { radius: 250, durationSeconds: 120 }, // 2 min at 250
        { radius: 100, durationSeconds: 30, shrinking: true }, // shrink to 100 in 30s
        { radius: 100, durationSeconds: 60 }, // 1 min at 100
        { radius: 0, durationSeconds: 60, shrinking: true }, // final collapse in 60s
    ],
};
export const QUICK_TEST_CONFIG = {
    center: { x: 3900, y: 72, z: -1250 },
    height: 384,
    sides: 64,
    debug: true,
    phases: [
        { radius: 100, durationSeconds: 30 }, // 10s at 100
        { radius: 50, durationSeconds: 10, shrinking: true }, // shrink to 50 in 5s
        { radius: 50, durationSeconds: 10 }, // 10s at 50
        { radius: 25, durationSeconds: 5, shrinking: true }, // shrink to 25 in 5s
        { radius: 25, durationSeconds: 5 }, // 5s at 25
        { radius: 0, durationSeconds: 10, shrinking: true }, // collapse in 10s
    ],
};
/**
 * Quick Test Configuration (shorter durations for testing)
 */
// export const QUICK_TEST_CONFIG: BattleRoyaleConfig = {
//   center: { x: 0, y: 0, z: 0 },
//   height: 384,
//   sides: 64,
//   debug: true,
//   phases: [
//     { radius: 1000, durationSeconds: 10 }, // 10s at 100
//     { radius: 500, durationSeconds: 5, shrinking: true }, // shrink to 50 in 5s
//     { radius: 500, durationSeconds: 10 }, // 10s at 50
//     { radius: 250, durationSeconds: 5, shrinking: true }, // shrink to 25 in 5s
//     { radius: 250, durationSeconds: 5 }, // 5s at 25
//     { radius: 0, durationSeconds: 10, shrinking: true }, // collapse in 10s
//   ],
// };
// ============================================================================
// COMPLETE USAGE EXAMPLE WITH SKYDIVE
// ============================================================================
const commandSystem = new BattleRoyaleCommandSystem("mimi-bora");
system.runTimeout(() => {
    const brBorder = new BattleRoyaleBorder(STANDARD_BR_CONFIG, {
        countdownEnabled: true,
        countdownSeconds: [60, 45, 30, 15, 10, 3, 2, 1],
        playSoundOnShrink: true,
        soundOnShrink: "block.bell.hit",
        showPhaseMessages: true,
        showPlayerCount: true,
        titleEnabled: true,
        debug: true,
    }, {
        enabled: true,
        keepInventory: false, // Clear inventory on elimination
        announceElimination: true, // Broadcast elimination messages
        showEliminatedCount: true, // Show remaining players
        debug: true,
    }, 
    // Late join config [web:83][web:87]
    {
        enabled: true,
        allowLateJoin: true, // Allow joining mid-game
        lateJoinAsSpectator: false, // false = spawn them like game start
        spawnLikeGameStart: true, // Drop from sky with slow falling
        announceJoin: true, // Announce when someone joins
        debug: true,
    });
    // Link border to command system [web:59]
    commandSystem.setBorder(brBorder);
    // Enable immediate respawn gamerule [web:79][web:82]
    world.getDimension("overworld").runCommand("gamerule doImmediateRespawn true");
    // Start with both damage and spawn configs [web:51][web:58]
    brBorder.start(
    // Damage config
    {
        enabled: true,
        baseTickInterval: 20,
        damagePerTick: 0.5,
        scalingEnabled: true,
        maxDamage: 8,
        warningDistance: 10,
        debug: false,
    }, 
    // Spawn config (SKYDIVE) [web:51][web:56]
    {
        minDistanceFromEdge: 20,
        maxDistanceFromEdge: 100,
        spawnHeight: 150, // 150 blocks high
        groundLevel: 72,
        slowFallingDuration: 30, // 30 seconds to land [web:51]
        slowFallingAmplifier: 0,
        dropDelay: 5, // Staggered drops
        showParachute: true, // Parachute particles
        debug: true,
    });
}, 100);
// ============================================================================
// DEMO / INITIALIZATION
// ============================================================================
// system.runTimeout(() => {
//   const brBorder = new BattleRoyaleBorder(QUICK_TEST_CONFIG, {
//     countdownEnabled: true,
//     countdownSeconds: [60, 45, 30, 15, 10, 3, 2, 1],
//     playSoundOnShrink: true,
//     soundOnShrink: "block.bell.hit", // Villager bell [web:36]
//     showPhaseMessages: true,
//     showPlayerCount: true,
//     titleEnabled: true,
//     debug: true,
//   });
//   brBorder.start({
//     enabled: true,
//     baseTickInterval: 20,
//     damagePerTick: 0.5,
//     scalingEnabled: true,
//     maxDamage: 8,
//     warningDistance: 10,
//     debug: true,
//   });
// }, 100);
// Start on player spawn (for testing)
// world.afterEvents.playerSpawn.subscribe((e) => {
//   system.runTimeout(() => {
//     // Quick visual test
//     spawnPolygonWall({
//       center: { x: 0, y: 72, z: 0 },
//       sides: 100,
//       radius: 50,
//       height: 10,
//       lifetime: 200,
//       debug: true,
//       baseAtCenterY: false,
//     });
//   }, 100);
// });
// Uncomment to start the full battle royale on command or game start:
// system.runTimeout(() => {
//   runBattleRoyaleBorder(STANDARD_BR_CONFIG);
// }, 100);
// Or use the quick test:
// system.runTimeout(() => {
//   runBattleRoyaleBorder(QUICK_TEST_CONFIG);
// }, 100);
// ============================================================================
// USAGE EXAMPLE
// ============================================================================
// Start battle royale with custom damage config
// system.runTimeout(() => {
//   const brBorder = new BattleRoyaleBorder(QUICK_TEST_CONFIG);
//   // Start with custom damage settings [web:29]
//   brBorder.start({
//     enabled: true,
//     baseTickInterval: 20, // Damage every second
//     damagePerTick: 0.5, // Start at 0.5 HP/s
//     scalingEnabled: true, // Damage increases as border shrinks
//     maxDamage: 8, // Max 8 HP/s
//     warningDistance: 10, // Warn at 10 blocks
//     debug: false,
//   });
// }, 100);
// system.runTimeout(() => {
//   const brBorder = new BattleRoyaleBorder(QUICK_TEST_CONFIG, {
//     countdownEnabled: true,
//     countdownSeconds: [60, 45, 30, 15, 10, 3, 2, 1],
//     playSoundOnShrink: true,
//     soundOnShrink: "block.bell.hit", // Villager bell [web:36]
//     showPhaseMessages: true,
//     showPlayerCount: true,
//     titleEnabled: true,
//     debug: true,
//   });
//   brBorder.start({
//     enabled: true,
//     baseTickInterval: 20,
//     damagePerTick: 0.5,
//     scalingEnabled: true,
//     maxDamage: 8,
//     warningDistance: 10,
//     debug: true,
//   });
// }, 100);
//# sourceMappingURL=main.js.map