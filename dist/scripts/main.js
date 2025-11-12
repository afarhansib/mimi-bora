// scripts/main.ts
import {
  MolangVariableMap,
  world,
  system,
  Player,
  EntityDamageCause
} from "@minecraft/server";
var BorderDamageSystem = class {
  constructor(center, initialRadius, dimension = world.getDimension("overworld"), config = {}) {
    this.damageInterval = null;
    this.isActive = false;
    this.center = center;
    this.currentRadius = initialRadius;
    this.dimension = dimension;
    this.config = {
      enabled: true,
      baseTickInterval: 20,
      // Check every second (20 ticks) [web:22]
      damagePerTick: 1,
      // 1 HP per second base damage
      scalingEnabled: true,
      maxDamage: 10,
      // Max 10 HP per second
      warningDistance: 5,
      // Warn when 5 blocks from border
      debug: false,
      ...config
    };
  }
  /**
   * Start the damage system
   */
  start() {
    if (!this.config.enabled || this.isActive) return;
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
    if (this.config.scalingEnabled) {
      const radiusScale = Math.max(1, (1e3 - this.currentRadius) / 200);
      damage *= radiusScale;
    }
    const distanceScale = 1 + distanceOutside / 50;
    damage *= distanceScale;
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
        const dx = pos.x - this.center.x;
        const dz = pos.z - this.center.z;
        const distanceFromCenter = Math.sqrt(dx * dx + dz * dz);
        const distanceOutside = distanceFromCenter - this.currentRadius;
        if (distanceOutside > 0) {
          const damage = this.calculateDamage(distanceOutside);
          player.applyDamage(damage, {
            cause: EntityDamageCause.void
            // Shows as "void" damage
          });
          if (this.config.debug) {
            console.log(
              `[BorderDamage] ${player.name} took ${damage.toFixed(1)} damage (${distanceOutside.toFixed(1)}m outside)`
            );
          }
          player.playSound("random.fizz", { volume: 0.5 });
          player.onScreenDisplay.setActionBar(
            `\xA7c\xA7l\u26A0 Outside Border! \xA7r\xA7c${distanceOutside.toFixed(0)}m | -${damage.toFixed(1)} HP/s`
          );
        } else if (distanceOutside > -this.config.warningDistance) {
          const distanceToEdge = Math.abs(distanceOutside);
          player.onScreenDisplay.setActionBar(`\xA7e\u26A0 Border Warning: ${distanceToEdge.toFixed(0)}m from edge`);
        }
      } catch (error) {
        if (this.config.debug) {
          console.warn(`[BorderDamage] Error processing player: ${error}`);
        }
      }
    }
  }
};
var SpectatorSystem = class {
  // ADD THIS
  constructor(config = {}) {
    this.eliminatedPlayers = /* @__PURE__ */ new Set();
    // Track eliminated player names
    this.eliminationCount = 0;
    this.gameActive = false;
    this.borderSystem = null;
    this.config = {
      enabled: true,
      keepInventory: false,
      announceElimination: true,
      showEliminatedCount: true,
      debug: false,
      ...config
    };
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
      if (!(deadEntity instanceof Player)) return;
      if (!this.config.enabled || !this.gameActive) return;
      const player = deadEntity;
      if (this.config.debug) {
        console.log(`[Spectator] Player died: ${player.name}`);
      }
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
    this.eliminatedPlayers.add(player.name);
    this.eliminationCount++;
    const deathLocation = player.location;
    const dimension = player.dimension;
    try {
      player.setSpawnPoint({
        dimension,
        x: deathLocation.x,
        y: deathLocation.y,
        z: deathLocation.z
      });
      if (this.config.debug) {
        console.log(
          `[Spectator] Set spawn for ${player.name} at (${deathLocation.x.toFixed(1)}, ${deathLocation.y.toFixed(1)}, ${deathLocation.z.toFixed(1)})`
        );
      }
    } catch (error) {
      console.error(`[Spectator] Failed to set spawn point: ${error}`);
    }
    system.runTimeout(() => {
      try {
        player.runCommand("gamemode spectator");
        player.runCommand(`tp @s ${deathLocation.x} ${deathLocation.y} ${deathLocation.z}`);
        if (!this.config.keepInventory) {
          player.runCommand("clear @s");
        }
        player.sendMessage("\xA7c\xA7l\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501");
        player.sendMessage("\xA7c\xA7l        \u2620 ELIMINATED! \u2620");
        player.sendMessage("\xA77You are now spectating the game");
        player.sendMessage("\xA7c\xA7l\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501");
        player.onScreenDisplay.setTitle("\xA7c\xA7l\u2620 ELIMINATED \u2620", {
          stayDuration: 40,
          fadeInDuration: 5,
          fadeOutDuration: 10,
          subtitle: "\xA77Now spectating..."
        });
        player.playSound("mob.wither.death", { volume: 0.8, pitch: 0.8 });
        if (this.config.debug) {
          console.log(`[Spectator] ${player.name} set to spectator mode`);
        }
      } catch (error) {
        console.error(`[Spectator] Failed to set spectator mode: ${error}`);
      }
    }, 2);
    if (this.config.announceElimination) {
      this.announceElimination(player, damageSource);
    }
    this.checkForWinner();
  }
  /**
   * Announce player elimination [web:75]
   */
  announceElimination(player, damageSource) {
    const killer = damageSource.damagingEntity;
    const cause = damageSource.cause;
    let eliminationMessage = "";
    if (killer instanceof Player) {
      eliminationMessage = `\xA7c\u2620 \xA77${player.name} \xA7cwas eliminated by \xA77${killer.name}\xA7c!`;
    } else if (killer) {
      const killerType = killer.typeId.replace("minecraft:", "");
      eliminationMessage = `\xA7c\u2620 \xA77${player.name} \xA7cwas eliminated by \xA77${killerType}\xA7c!`;
    } else {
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
        temperature: "died from temperature exposure"
      };
      const deathReason = causeMap[cause] || "died";
      eliminationMessage = `\xA7c\u2620 \xA77${player.name} \xA7c${deathReason}!`;
    }
    world.sendMessage(eliminationMessage);
    if (this.config.showEliminatedCount) {
      const remainingPlayers = this.getRemainingPlayerCount();
      world.sendMessage(`\xA77Players remaining: \xA7f${remainingPlayers}`);
    }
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
    } else if (alivePlayers.length === 0) {
      this.announceDraw();
    }
  }
  /**
   * Announce draw and stop game [NEW METHOD]
   */
  announceDraw() {
    world.sendMessage("\xA76\xA7l\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501");
    world.sendMessage("\xA7e\xA7l        DRAW - NO SURVIVORS!");
    world.sendMessage("\xA76\xA7l\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501");
    for (const player of world.getAllPlayers()) {
      player.playSound("mob.wither.death", { volume: 1, pitch: 0.8 });
      player.onScreenDisplay.setTitle("\xA7c\xA7lNO SURVIVORS", {
        stayDuration: 100,
        fadeInDuration: 10,
        fadeOutDuration: 20,
        subtitle: "\xA77Everyone was eliminated!"
      });
    }
    this.stopBorderSystem();
  }
  /**
   * Announce victory with full celebration [ENHANCED]
   */
  announceVictory(winner) {
    world.sendMessage(`\xA76\xA7l\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501`);
    world.sendMessage(`\xA7e\xA7l       \u{1F451} VICTORY ROYALE! \u{1F451}`);
    world.sendMessage(`\xA7a\xA7l      Winner: \xA7f\xA7l${winner.name}`);
    world.sendMessage(`\xA77Eliminations: \xA7f${this.eliminationCount}`);
    world.sendMessage(`\xA76\xA7l\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501`);
    for (const player of world.getAllPlayers()) {
      player.onScreenDisplay.setTitle(`\xA76\xA7l\u{1F451} ${winner.name} \u{1F451}`, {
        stayDuration: 100,
        fadeInDuration: 10,
        fadeOutDuration: 20,
        subtitle: "\xA7e Has been chosen as The Purger!"
      });
    }
    this.playVictoryMusic();
    this.giveWinnerEffects(winner);
    this.spawnFireworksShow(winner);
    this.spawnVictoryParticles(winner);
    this.teleportSpectatorsToWinner(winner);
    this.createVictoryPodium(winner);
    this.summonLightningCircle(winner);
    this.stop();
    this.stopBorderSystem();
  }
  /**
   * Play victory music for all players [NEW]
   */
  playVictoryMusic() {
    for (const player of world.getAllPlayers()) {
      player.playSound("ui.toast.challenge_complete", { volume: 1, pitch: 1 });
      player.playSound("random.levelup", { volume: 1, pitch: 0.8 });
      system.runTimeout(() => {
        player.playSound("mob.enderdragon.death", { volume: 0.5, pitch: 1.5 });
      }, 20);
      system.runTimeout(() => {
        player.playSound("raid.horn", { volume: 1, pitch: 1 });
      }, 40);
    }
  }
  /**
   * Spawn fireworks show around the winner [NEW]
   */
  spawnFireworksShow(winner) {
    const winnerPos = winner.location;
    const dimension = winner.dimension;
    for (let wave = 0; wave < 5; wave++) {
      system.runTimeout(() => {
        for (let i = 0; i < 8; i++) {
          const angle = i / 8 * Math.PI * 2;
          const radius = 5;
          const x = Math.floor(winnerPos.x + Math.cos(angle) * radius);
          const z = Math.floor(winnerPos.z + Math.sin(angle) * radius);
          const y = Math.floor(winnerPos.y + 2);
          dimension.runCommand(`summon fireworks_rocket ${x} ${y} ${z}`);
        }
        dimension.runCommand(
          `summon fireworks_rocket ${Math.floor(winnerPos.x)} ${Math.floor(winnerPos.y + 1)} ${Math.floor(winnerPos.z)}`
        );
      }, wave * 30);
    }
  }
  /**
   * Spawn victory particle effects [NEW]
   */
  spawnVictoryParticles(winner) {
    const winnerPos = winner.location;
    const dimension = winner.dimension;
    let particleTicks = 0;
    const particleInterval = system.runInterval(() => {
      if (particleTicks >= 100) {
        system.clearRun(particleInterval);
        return;
      }
      const currentPos = winner.location;
      for (let i = 0; i < 3; i++) {
        dimension.spawnParticle("minecraft:villager_happy", {
          x: currentPos.x + (Math.random() - 0.5) * 2,
          y: currentPos.y + Math.random() * 2,
          z: currentPos.z + (Math.random() - 0.5) * 2
        });
      }
      dimension.spawnParticle("minecraft:totem_particle", {
        x: currentPos.x,
        y: currentPos.y + 2.5,
        z: currentPos.z
      });
      const angle = particleTicks * 0.1 % (Math.PI * 2);
      dimension.spawnParticle("minecraft:critical_hit_emitter", {
        x: currentPos.x + Math.cos(angle) * 1.5,
        y: currentPos.y + 0.1,
        z: currentPos.z + Math.sin(angle) * 1.5
      });
      particleTicks++;
    }, 2);
  }
  /**
   * Give winner special effects [NEW]
   */
  giveWinnerEffects(winner) {
    try {
      winner.addEffect("regeneration", 200, { amplifier: 2, showParticles: true });
      winner.addEffect("fire_resistance", 200, { amplifier: 4, showParticles: false });
      winner.addEffect("resistance", 200, { amplifier: 4, showParticles: false });
      winner.addEffect("speed", 200, { amplifier: 1, showParticles: true });
      winner.runCommand("effect @s instant_health 1 255");
      winner.runCommand("give @s diamond 64");
      winner.runCommand("give @s golden_apple 16");
      winner.sendMessage("\xA76\xA7l\u2728 You've been blessed with victory effects!");
    } catch (error) {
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
        if (player.name === winner.name) continue;
        try {
          const playerIndex = [...world.getAllPlayers()].indexOf(player);
          const angle = playerIndex / world.getAllPlayers().length * Math.PI * 2;
          const radius = 8;
          player.teleport(
            {
              x: winnerPos.x + Math.cos(angle) * radius,
              y: winnerPos.y,
              z: winnerPos.z + Math.sin(angle) * radius
            },
            {
              dimension: winner.dimension,
              checkForBlocks: false
            }
          );
          player.sendMessage("\xA77You've been teleported to watch the winner!");
        } catch (error) {
          console.error(`[Spectator] Failed to teleport ${player.name}:`, error);
        }
      }
    }, 40);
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
      for (let x = -1; x <= 1; x++) {
        for (let z = -1; z <= 1; z++) {
          dimension.runCommand(`setblock ${baseX + x} ${baseY - 1} ${baseZ + z} gold_block`);
        }
      }
      const beaconPositions = [
        { x: -3, z: -3 },
        // Top-left
        { x: 3, z: -3 },
        // Top-right
        { x: -3, z: 3 },
        // Bottom-left
        { x: 3, z: 3 }
        // Bottom-right
      ];
      for (const pos of beaconPositions) {
        for (let x = -1; x <= 1; x++) {
          for (let z = -1; z <= 1; z++) {
            dimension.runCommand(`setblock ${baseX + pos.x + x} ${baseY - 1} ${baseZ + pos.z + z} gold_block`);
          }
        }
        dimension.runCommand(`setblock ${baseX + pos.x} ${baseY} ${baseZ + pos.z} beacon`);
      }
      for (let i = -2; i <= 2; i++) {
        dimension.runCommand(`setblock ${baseX + i} ${baseY - 1} ${baseZ} gold_block`);
        dimension.runCommand(`setblock ${baseX} ${baseY - 1} ${baseZ + i} gold_block`);
      }
    }, 60);
  }
  /**
   * BONUS: Lightning strike for dramatic effect [NEW]
   */
  summonVictoryLightning(winner) {
    const pos = winner.location;
    const dimension = winner.dimension;
    for (let i = 0; i < 3; i++) {
      system.runTimeout(() => {
        dimension.runCommand(
          `summon lightning_bolt ${pos.x + (Math.random() - 0.5) * 3} ${pos.y} ${pos.z + (Math.random() - 0.5) * 3}`
        );
      }, i * 20);
    }
  }
  /**
   * Circle of lightning around winner (safe) [EPIC VERSION]
   */
  summonLightningCircle(winner) {
    const pos = winner.location;
    const dimension = winner.dimension;
    try {
      winner.addEffect("fire_resistance", 200, { amplifier: 255, showParticles: false });
      winner.addEffect("resistance", 200, { amplifier: 255, showParticles: false });
    } catch (error) {
      console.warn("[Victory] Failed to protect winner:", error);
    }
    const numStrikes = 8;
    const radius = 8;
    for (let i = 0; i < numStrikes; i++) {
      system.runTimeout(() => {
        const angle = i / numStrikes * Math.PI * 2;
        const strikeX = Math.floor(pos.x + Math.cos(angle) * radius);
        const strikeZ = Math.floor(pos.z + Math.sin(angle) * radius);
        dimension.runCommand(`summon lightning_bolt ${strikeX} ${pos.y} ${strikeZ}`);
        dimension.spawnParticle("minecraft:totem_particle", {
          x: strikeX,
          y: pos.y + 1,
          z: strikeZ
        });
      }, i * 10);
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
    } else {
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
      eliminatedPlayers: Array.from(this.eliminatedPlayers)
    };
  }
};
var BattleRoyaleNotifications = class {
  constructor(config = {}) {
    this.config = {
      countdownEnabled: true,
      countdownSeconds: [60, 30, 10, 5, 3, 2, 1],
      playSoundOnShrink: true,
      soundOnShrink: "block.bell.hit",
      // Villager bell [web:36]
      showPhaseMessages: true,
      showPlayerCount: true,
      titleEnabled: true,
      debug: false,
      ...config
    };
  }
  /**
   * Announce phase start with chat message [web:31][web:33]
   */
  announcePhaseStart(phaseIndex, radius, durationSeconds, isShrinking) {
    if (!this.config.showPhaseMessages) return;
    const phaseNum = phaseIndex + 1;
    if (isShrinking) {
      world.sendMessage(`\xA7c\xA7l\u26A0 BORDER SHRINKING! \u26A0`);
      world.sendMessage(`\xA7eNew radius: \xA7b${radius}\xA7e blocks`);
      world.sendMessage(`\xA7eDuration: \xA7b${durationSeconds}\xA7e seconds`);
      if (this.config.playSoundOnShrink) {
        this.playGlobalSound(this.config.soundOnShrink, 1, 1);
      }
      if (this.config.titleEnabled) {
        this.showTitle("\xA7c\xA7lBORDER SHRINKING!", `\xA7eMoving to ${radius} blocks`);
      }
    } else {
      world.sendMessage(`\xA7a\xA7l\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501`);
      world.sendMessage(`\xA7e\xA7lPhase ${phaseNum}: \xA7aStatic Border`);
      world.sendMessage(`\xA7eRadius: \xA7b${radius}\xA7e blocks | Duration: \xA7b${this.formatTime(durationSeconds)}`);
      world.sendMessage(`\xA7a\xA7l\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501`);
    }
    if (this.config.showPlayerCount) {
      const alivePlayers = world.getAllPlayers().filter((p) => p.isValid).length;
      world.sendMessage(`\xA77Players remaining: \xA7f${alivePlayers}`);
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
      const delay = (durationSeconds - seconds) * 20;
      const timeout = system.runTimeout(() => {
        this.announceCountdown(seconds);
      }, delay);
      timeouts.push(timeout);
    }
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
    const color = seconds <= 5 ? "\xA7c\xA7l" : seconds <= 10 ? "\xA76\xA7l" : "\xA7e";
    world.sendMessage(`${color}\u23F0 Border shrinking in ${seconds} second${seconds !== 1 ? "s" : ""}!`);
    if (seconds <= 3) {
      this.playGlobalSound("note.pling", 1, 2);
    } else if (seconds <= 10) {
      this.playGlobalSound("note.pling", 1, 1.5);
    } else {
      this.playGlobalSound("note.bass", 0.5, 1);
    }
    if (seconds <= 5 && this.config.titleEnabled) {
      this.showTitle(`\xA7c${seconds}`, "\xA7eGet to safe zone!");
    }
  }
  /**
   * Play sound for all players in the world [web:36]
   */
  playGlobalSound(sound, volume = 1, pitch = 1) {
    for (const player of world.getAllPlayers()) {
      try {
        player.playSound(sound, { volume, pitch });
      } catch (error) {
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
          subtitle
        });
      } catch (error) {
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
    if (seconds < 60) return `${seconds}s`;
    const minutes = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return secs > 0 ? `${minutes}m ${secs}s` : `${minutes}m`;
  }
  /**
   * Announce border fully collapsed [web:31]
   */
  announceFinalCollapse() {
    world.sendMessage(`\xA74\xA7l\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501`);
    world.sendMessage(`\xA7c\xA7l\u26A0\u26A0\u26A0 BORDER FULLY COLLAPSED! \u26A0\u26A0\u26A0`);
    world.sendMessage(`\xA74\xA7l\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501`);
    this.playGlobalSound("mob.wither.spawn", 1, 0.8);
    if (this.config.titleEnabled) {
      this.showTitle("\xA74\xA7lFINAL ZONE!", "\xA7cSurvive!");
    }
  }
  /**
   * Show safe zone indicator on action bar for players
   */
  updateSafeZoneIndicator(player, distanceToCenter, currentRadius) {
    const distanceFromEdge = currentRadius - distanceToCenter;
    if (distanceFromEdge < 0) {
      player.onScreenDisplay.setActionBar(`\xA7c\xA7l\u26A0 OUTSIDE BORDER! \xA7r\xA7c${Math.abs(distanceFromEdge).toFixed(0)}m`);
    } else if (distanceFromEdge < 20) {
      const barLength = 20;
      const filled = Math.floor(distanceFromEdge / 20 * barLength);
      const empty = barLength - filled;
      const bar = "\xA7a" + "\u2588".repeat(filled) + "\xA77" + "\u2588".repeat(empty);
      player.onScreenDisplay.setActionBar(`\xA7e\u26A0 Near Edge: ${distanceFromEdge.toFixed(0)}m \xA77[${bar}\xA77]`);
    }
  }
};
var PlayerSpawnSystem = class {
  constructor(center, borderRadius, dimension = world.getDimension("overworld"), config = {}) {
    this.center = center;
    this.borderRadius = borderRadius;
    this.dimension = dimension;
    this.config = {
      minDistanceFromEdge: 10,
      maxDistanceFromEdge: 50,
      minPlayerSeparation: 20,
      spawnHeight: 150,
      // Spawn 150 blocks above ground
      groundLevel: 72,
      // Ground is at Y=72
      slowFallingDuration: 30,
      // 30 seconds of slow falling [web:51]
      slowFallingAmplifier: 0,
      // Level I slow falling [web:57]
      dropDelay: 5,
      // 0.25 second between each player drop
      showParachute: true,
      debug: false,
      ...config
    };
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
    const spawnPositions = this.generateEvenlySpacedPositions(players.length);
    players.forEach((player, index) => {
      system.runTimeout(() => {
        this.dropPlayer(player, spawnPositions[index], index);
      }, index * this.config.dropDelay);
    });
    world.sendMessage(`\xA7e\xA7l\u2708 Deploying ${players.length} players from the aircraft...`);
  }
  /**
   * Drop a single player from the sky [web:41][web:51][web:54]
   */
  dropPlayer(player, groundPosition, index) {
    try {
      const skyPosition = {
        x: groundPosition.x,
        y: this.config.groundLevel + this.config.spawnHeight,
        z: groundPosition.z
      };
      player.teleport(skyPosition, {
        dimension: this.dimension,
        rotation: this.calculateFacingToCenter(groundPosition),
        checkForBlocks: false,
        keepVelocity: false
      });
      const durationTicks = this.config.slowFallingDuration * 20;
      player.addEffect("slow_falling", durationTicks, {
        amplifier: this.config.slowFallingAmplifier,
        showParticles: true
      });
      player.playSound("mob.enderdragon.flap", { volume: 0.6, pitch: 1.5 });
      player.onScreenDisplay.setTitle("\xA7b\xA7lDEPLOYED!", {
        stayDuration: 40,
        fadeInDuration: 5,
        fadeOutDuration: 10,
        subtitle: "\xA7eGlide to safety!"
      });
      this.startAltitudeTracker(player);
      if (this.config.showParachute) {
        this.createParachuteEffect(player);
      }
      if (this.config.debug) {
        console.log(
          `[Spawn] ${player.name} dropped at (${skyPosition.x.toFixed(1)}, ${skyPosition.y.toFixed(1)}, ${skyPosition.z.toFixed(1)})`
        );
      }
    } catch (error) {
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
          const barLength = 20;
          const progress = tickCount / maxTicks;
          const filled = Math.floor((1 - progress) * barLength);
          const empty = barLength - filled;
          const bar = "\xA7b" + "\u2588".repeat(filled) + "\xA77" + "\u2588".repeat(empty);
          player.onScreenDisplay.setActionBar(`\xA7e\u2193 Altitude: \xA7f${Math.floor(altitude)}m \xA77[${bar}\xA77] \xA7bSlow Falling`);
        } else {
          player.onScreenDisplay.setActionBar("\xA7a\u2713 Landed safely!");
          system.runTimeout(() => player.removeEffect("slow_falling"), 20);
          system.clearRun(interval);
        }
        tickCount += 10;
      } catch (error) {
        system.clearRun(interval);
      }
    }, 10);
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
        if (altitude > 10) {
          this.dimension.spawnParticle("minecraft:critical_hit_emitter", {
            x: pos.x,
            y: pos.y + 3,
            z: pos.z
          });
          this.dimension.spawnParticle("minecraft:white_smoke_particle", {
            x: pos.x + (Math.random() - 0.5) * 2,
            y: pos.y + 2,
            z: pos.z + (Math.random() - 0.5) * 2
          });
        } else {
          system.clearRun(interval);
        }
        tickCount += 4;
      } catch (error) {
        system.clearRun(interval);
      }
    }, 4);
  }
  /**
   * Generate evenly spaced positions around the circle
   */
  generateEvenlySpacedPositions(count) {
    const positions = [];
    const angleStep = 2 * Math.PI / count;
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
      y: yaw
    };
  }
  /**
   * Alternative: Simulate aircraft flight path [web:58]
   */
  spawnFromAircraft() {
    const players = world.getAllPlayers();
    if (players.length === 0) return;
    world.sendMessage(`\xA76\xA7l\u2708 Transport aircraft approaching...`);
    for (const player of world.getAllPlayers()) {
      player.playSound("mob.enderdragon.flap", { volume: 1, pitch: 0.8 });
    }
    const flightAngle = Math.random() * 2 * Math.PI;
    const flightPath = {
      x: Math.cos(flightAngle),
      z: Math.sin(flightAngle)
    };
    players.forEach((player, index) => {
      system.runTimeout(() => {
        const distance = (index - players.length / 2) * 30;
        const randomOffset = (Math.random() - 0.5) * 20;
        const dropPosition = {
          x: this.center.x + flightPath.x * distance + randomOffset,
          y: this.config.groundLevel + this.config.spawnHeight,
          z: this.center.z + flightPath.z * distance + randomOffset
        };
        this.dropPlayer(player, dropPosition, index);
      }, index * 10);
    });
  }
};
var LateJoinHandler = class {
  // Track original players
  constructor(config = {}) {
    this.gameStarted = false;
    this.spawnSystem = null;
    this.initialPlayerNames = /* @__PURE__ */ new Set();
    this.config = {
      enabled: true,
      allowLateJoin: true,
      lateJoinAsSpectator: false,
      // Set to true to force spectator mode
      spawnLikeGameStart: true,
      // Drop from sky with slow falling
      announceJoin: true,
      debug: false,
      ...config
    };
    this.registerJoinListener();
  }
  /**
   * Register player join listener [web:64][web:83]
   */
  registerJoinListener() {
    world.afterEvents.playerSpawn.subscribe((event) => {
      const { player, initialSpawn } = event;
      if (!initialSpawn) return;
      if (!this.config.enabled || !this.gameStarted) return;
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
      player.sendMessage("\xA7c\xA7lGAME IN PROGRESS");
      player.sendMessage("\xA77Please wait for the next match to start.");
      system.runTimeout(() => {
        player.runCommand("gamemode spectator");
      }, 5);
      return;
    }
    if (this.config.announceJoin) {
      world.sendMessage(`\xA7e\u26A1 \xA77${player.name} \xA7ehas joined the battle!`);
      for (const p of world.getAllPlayers()) {
        p.playSound("random.levelup", { volume: 0.5, pitch: 1.2 });
      }
    }
    if (this.config.lateJoinAsSpectator) {
      this.makeSpectator(player);
    } else if (this.config.spawnLikeGameStart && this.spawnSystem) {
      this.spawnLateJoiner(player);
    } else {
      player.sendMessage("\xA7a\xA7lWelcome to the battle!");
      player.sendMessage("\xA77You joined mid-game. Good luck!");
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
    const currentRadius = this.spawnSystem["borderRadius"];
    const spawnConfig = this.spawnSystem["config"];
    const angle = Math.random() * 2 * Math.PI;
    const minRadius = currentRadius - (spawnConfig.maxDistanceFromEdge || 50);
    const maxRadius = currentRadius - (spawnConfig.minDistanceFromEdge || 10);
    const radiusRange = maxRadius - minRadius;
    const radius = minRadius + Math.sqrt(Math.random()) * radiusRange;
    const center = this.spawnSystem["center"];
    const groundPosition = {
      x: center.x + Math.cos(angle) * radius,
      y: spawnConfig.groundLevel || 72,
      z: center.z + Math.sin(angle) * radius
    };
    const skyPosition = {
      x: groundPosition.x,
      y: groundPosition.y + (spawnConfig.spawnHeight || 150),
      z: groundPosition.z
    };
    try {
      player.teleport(skyPosition, {
        dimension: player.dimension,
        rotation: this.calculateFacingToCenter(groundPosition, center),
        checkForBlocks: false,
        keepVelocity: false
      });
      const duration = (spawnConfig.slowFallingDuration || 30) * 20;
      player.addEffect("slow_falling", duration, {
        amplifier: spawnConfig.slowFallingAmplifier || 0,
        showParticles: true
      });
      player.playSound("mob.enderdragon.flap", { volume: 0.6, pitch: 1.5 });
      player.onScreenDisplay.setTitle("\xA7b\xA7lLATE DROP!", {
        stayDuration: 40,
        fadeInDuration: 5,
        fadeOutDuration: 10,
        subtitle: "\xA7eJoin the fight!"
      });
      this.startAltitudeTracker(player, spawnConfig);
      if (spawnConfig.showParachute) {
        this.createParachuteEffect(player, spawnConfig);
      }
      player.sendMessage("\xA7a\xA7lYou've been dropped into the battle zone!");
      player.sendMessage("\xA77Good luck!");
      if (this.config.debug) {
        console.log(
          `[LateJoin] Spawned ${player.name} at (${skyPosition.x.toFixed(1)}, ${skyPosition.y.toFixed(1)}, ${skyPosition.z.toFixed(1)})`
        );
      }
    } catch (error) {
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
        player.sendMessage("\xA7e\xA7lYou're spectating this match");
        player.sendMessage("\xA77You joined mid-game. You'll play in the next round!");
        player.onScreenDisplay.setTitle("\xA77\xA7lSPECTATING", {
          stayDuration: 40,
          fadeInDuration: 5,
          fadeOutDuration: 10,
          subtitle: "\xA7eNext round you can play!"
        });
      } catch (error) {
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
          const bar = "\xA7b" + "\u2588".repeat(filled) + "\xA77" + "\u2588".repeat(empty);
          player.onScreenDisplay.setActionBar(`\xA7e\u2193 Altitude: \xA7f${Math.floor(altitude)}m \xA77[${bar}\xA77] \xA7bSlow Falling`);
        } else {
          player.onScreenDisplay.setActionBar("\xA7a\u2713 Landed! Join the fight!");
          system.runTimeout(() => player.removeEffect("slow_falling"), 20);
          system.clearRun(interval);
        }
        tickCount += 10;
      } catch (error) {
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
            z: pos.z
          });
          player.dimension.spawnParticle("minecraft:white_smoke_particle", {
            x: pos.x + (Math.random() - 0.5) * 2,
            y: pos.y + 2,
            z: pos.z + (Math.random() - 0.5) * 2
          });
        } else {
          system.clearRun(interval);
        }
        tickCount += 4;
      } catch (error) {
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
};
var BattleRoyaleCommandSystem = class {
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
      if (!id.startsWith(this.commandPrefix)) return;
      const command = id.split(":")[1];
      console.log(`[Commands] Received: ${id} | Message: ${message || "none"} | Source: ${sourceType}`);
      this.executeCommand(command, message, sourceEntity);
    });
    console.log(`[Commands] Registered listener for '${this.commandPrefix}:*' commands`);
  }
  /**
   * Execute the command [web:59]
   */
  executeCommand(command, args, sourceEntity) {
    const player = sourceEntity instanceof Player ? sourceEntity : void 0;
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
        this.sendMessage(
          `\xA7cUnknown command: ${command}. Type 'scriptevent ${this.commandPrefix}:help' for help.`,
          player
        );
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
      this.sendMessage("\xA7cNo border system is currently running!", player);
      return;
    }
    this.border.stop();
    this.sendMessage("\xA7a\u2713 Border system terminated!", player);
    world.sendMessage("\xA7c\xA7l\u26A0 THE PURGE HAS BEEN TERMINATED BY AN ADMINISTRATOR!");
    for (const p of world.getAllPlayers()) {
      p.playSound("beacon.deactivate", { volume: 1 });
    }
  }
  /**
   * COMMAND: Pause the border (NYI - would need pause state in BattleRoyaleBorder)
   */
  handlePause(player) {
    this.sendMessage("\xA7e\u26A0 Pause feature not yet implemented!", player);
  }
  /**
   * COMMAND: Resume the border
   */
  handleResume(player) {
    this.sendMessage("\xA7e\u26A0 Resume feature not yet implemented!", player);
  }
  /**
   * COMMAND: Show current status [web:59]
   */
  handleStatus(player) {
    if (!this.border) {
      this.sendMessage("\xA7cNo border system is currently running!", player);
      return;
    }
    const stats = this.border.getStats();
    this.sendMessage("\xA76\xA7l\u2501\u2501\u2501\u2501 BORDER STATUS \u2501\u2501\u2501\u2501", player);
    this.sendMessage(`\xA7ePhase: \xA7b${stats.phase}\xA7e/\xA7b${stats.totalPhases}`, player);
    this.sendMessage(`\xA7eCurrent Radius: \xA7b${stats.currentRadius}\xA7e blocks`, player);
    this.sendMessage(`\xA7ePlayers Alive: \xA7b${stats.playersAlive}`, player);
    this.sendMessage("\xA76\xA7l\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501", player);
  }
  /**
   * COMMAND: Skip to next phase
   */
  handleSkipPhase(player) {
    this.sendMessage("\xA7e\u26A0 Skip phase feature not yet implemented!", player);
  }
  /**
   * COMMAND: Set radius manually [web:59]
   */
  handleSetRadius(args, player) {
    const radius = parseFloat(args);
    if (isNaN(radius) || radius < 0) {
      this.sendMessage(`\xA7cInvalid radius: ${args}. Use: scriptevent ${this.commandPrefix}:setradius <number>`, player);
      return;
    }
    this.sendMessage("\xA7e\u26A0 Set radius feature not yet implemented!", player);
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
      this.sendMessage("\xA7cNo border system is running!", player);
      return;
    }
    const stats = this.border.getStats();
    const center = this.border["config"].center;
    player.teleport(
      { x: center.x, y: center.y + 1, z: center.z },
      {
        dimension: player.dimension,
        checkForBlocks: false
      }
    );
    player.playSound("mob.endermen.portal", { volume: 0.8 });
    this.sendMessage(`\xA7a\u2713 Teleported to center!`, player);
  }
  /**
   * COMMAND: Show help [web:59]
   */
  handleHelp(player) {
    this.sendMessage("\xA76\xA7l\u2501\u2501\u2501\u2501 BATTLE ROYALE COMMANDS \u2501\u2501\u2501\u2501", player);
    this.sendMessage(`\xA7e${this.commandPrefix}:stop \xA77- Stop the border system`, player);
    this.sendMessage(`\xA7e${this.commandPrefix}:status \xA77- Show current status`, player);
    this.sendMessage(`\xA7e${this.commandPrefix}:tp \xA77- Teleport to center`, player);
    this.sendMessage(`\xA7e${this.commandPrefix}:skip \xA77- Skip to next phase`, player);
    this.sendMessage(`\xA7e${this.commandPrefix}:setradius <num> \xA77- Set radius`, player);
    this.sendMessage(`\xA7e${this.commandPrefix}:help \xA77- Show this help`, player);
    this.sendMessage("\xA76\xA7l\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501", player);
  }
  /**
   * Helper: Send message to player or console [web:32]
   */
  sendMessage(message, player) {
    if (player) {
      player.sendMessage(message);
    } else {
      console.log(`[Commands] ${message}`);
    }
  }
};
function spawnPolygonWall(options) {
  const {
    sides,
    radius,
    height,
    lifetime = 60,
    center,
    dimension = world.getDimension("overworld"),
    particle = "mimi-bora:wall",
    debug = false,
    baseAtCenterY = false,
    viewer = [...world.getPlayers()][0]
  } = options;
  if (!viewer) {
    if (debug) console.warn("[PolygonWall] No viewer available");
    return;
  }
  if (sides < 3) throw new Error("Polygon must have at least 3 sides.");
  if (radius <= 0) {
    if (debug) console.log("[PolygonWall] Radius is 0, border fully collapsed (no spawn)");
    return;
  }
  if (height <= 0) throw new Error("Height must be positive.");
  const head = viewer.getHeadLocation();
  const viewDir = viewer.getViewDirection();
  const anchor = {
    x: head.x + viewDir.x * 4,
    y: head.y,
    z: head.z + viewDir.z * 4
  };
  const angleStep = 2 * Math.PI / sides;
  const edgeWidth = 2 * radius * Math.sin(Math.PI / sides) / 2;
  for (let i = 0; i < sides; i++) {
    const angle1 = i * angleStep;
    const angle2 = (i + 1) * angleStep;
    const v1x = center.x + Math.sin(angle1) * radius;
    const v1z = center.z + Math.cos(angle1) * radius;
    const v2x = center.x + Math.sin(angle2) * radius;
    const v2z = center.z + Math.cos(angle2) * radius;
    const x = (v1x + v2x) / 2;
    const z = (v1z + v2z) / 2;
    const edgeX = v2x - v1x;
    const edgeZ = v2z - v1z;
    const normalX = -edgeZ;
    const normalZ = edgeX;
    const length = Math.sqrt(normalX * normalX + normalZ * normalZ);
    const dirX = normalX / length;
    const dirZ = normalZ / length;
    const renderHeight = height / 2;
    const spawnY = baseAtCenterY ? center.y : center.y + height / 2;
    const offsetX = x - anchor.x;
    const offsetY = spawnY - anchor.y;
    const offsetZ = z - anchor.z;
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
      console.log(
        `[Wall] Side ${i + 1}/${sides} | Offset=(${offsetX.toFixed(1)}, ${offsetY.toFixed(
          1
        )}, ${offsetZ.toFixed(1)}) | Dir=(${dirX.toFixed(2)}, ${dirZ.toFixed(2)})`
      );
    }
  }
}
function animateShrinkingBorder({
  center,
  height,
  sides,
  startRadius,
  endRadius,
  durationTicks,
  viewer,
  dimension = world.getDimension("overworld"),
  particle = "mimi-bora:wall",
  debug = false,
  onComplete,
  damageSystem
  // NEW: pass damage system to update
}) {
  let tick = 0;
  const lifetime = 1 / 5;
  const refreshInterval = 2;
  if (debug) {
    console.log(
      `[Shrink] Starting: ${startRadius} \u2192 ${endRadius} over ${durationTicks} ticks (${durationTicks / 20}s)`
    );
  }
  const interval = system.runInterval(() => {
    const progress = tick / (durationTicks / refreshInterval);
    if (progress >= 1) {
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
          baseAtCenterY: true
        });
      }
      system.clearRun(interval);
      if (onComplete) onComplete();
      return;
    }
    const radius = startRadius + (endRadius - startRadius) * progress;
    if (damageSystem) {
      damageSystem.updateRadius(radius);
    }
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
        baseAtCenterY: true
      });
    }
    tick++;
  }, refreshInterval);
  return interval;
}
function displayStaticBorder({
  center,
  height,
  sides,
  radius,
  durationTicks,
  viewer,
  dimension = world.getDimension("overworld"),
  particle = "mimi-bora:wall",
  debug = false,
  onComplete
}) {
  const lifetimeSeconds = durationTicks / 20;
  if (debug) {
    console.log(`[Static] Displaying radius ${radius} for ${lifetimeSeconds}s (single spawn)`);
  }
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
    baseAtCenterY: true
  });
  const timeout = system.runTimeout(() => {
    if (onComplete) onComplete();
  }, durationTicks);
  return timeout;
}
var BattleRoyaleBorder = class {
  // NEW
  constructor(config, notificationConfig, spectatorConfig, lateJoinConfig) {
    this.currentPhaseIndex = 0;
    this.currentInterval = null;
    this.countdownTimeouts = [];
    this.isRunning = false;
    this.viewer = null;
    this.damageSystem = null;
    this.spawnSystem = null;
    // ADD THIS
    this.spectatorSystem = null;
    // NEW
    this.lateJoinHandler = null;
    this.config = {
      dimension: world.getDimension("overworld"),
      particle: "mimi-bora:wall",
      debug: false,
      ...config
    };
    this.notifications = new BattleRoyaleNotifications(notificationConfig);
    this.spectatorSystem = new SpectatorSystem(spectatorConfig);
    this.lateJoinHandler = new LateJoinHandler(lateJoinConfig);
    if (this.spectatorSystem) {
      this.spectatorSystem.setBorderSystem(this);
    }
  }
  /**
   * Start the battle royale with skydive spawn [UPDATED]
   */
  start(damageConfig, spawnConfig) {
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
    const initialRadius = this.config.phases[0]?.radius || 1e3;
    this.spawnSystem = new PlayerSpawnSystem(this.config.center, initialRadius, this.config.dimension, spawnConfig);
    world.sendMessage(`\xA76\xA7l\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501`);
    world.sendMessage(`\xA7e\xA7l    \u2708 PREPARING DROP ZONE... \u2708`);
    world.sendMessage(`\xA76\xA7l\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501`);
    world.sendMessage(`\xA77Boarding aircraft...`);
    this.notifications.showTitle("\xA7e\xA7lBOARDING", "\xA77Prepare for deployment...");
    this.notifications.playGlobalSound("beacon.power", 0.8);
    system.runTimeout(() => {
      this.spawnSystem.spawnAllPlayers();
      const spawnDuration = (spawnConfig?.slowFallingDuration || 30) + 5;
      const startDelay = spawnDuration * 20;
      world.sendMessage(`\xA7a\xA7lPlayers deployed! Game starts when you land...`);
      system.runTimeout(() => {
        this.startBorderAndDamage(damageConfig, initialRadius);
      }, startDelay);
    }, 60);
  }
  /**
   * Start border and damage systems after players land [NEW METHOD]
   */
  startBorderAndDamage(damageConfig, initialRadius) {
    if (this.spectatorSystem) {
      this.spectatorSystem.start();
    }
    if (this.lateJoinHandler && this.spawnSystem) {
      this.lateJoinHandler.startTracking(this.spawnSystem);
    }
    this.damageSystem = new BorderDamageSystem(this.config.center, initialRadius, this.config.dimension, damageConfig);
    this.damageSystem.start();
    world.sendMessage(`\xA76\xA7l\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501`);
    world.sendMessage(`\xA7e\xA7l    \u{1F3AE} THE PURGE STARTED! \u{1F3AE}`);
    world.sendMessage(`\xA76\xA7l\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501`);
    world.sendMessage(`\xA7aStarting radius: \xA7b${initialRadius}\xA7a blocks`);
    world.sendMessage(`\xA7aTotal phases: \xA7b${this.config.phases.length}`);
    world.sendMessage(`\xA77Good luck and have fun!`);
    this.notifications.showTitle("\xA7c\xA7lTHE PURGE BEGINS!", "\xA7eEliminate all opponents!");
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
    world.sendMessage("\xA7c\xA7l\u26A0 Border system has been stopped!");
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
    const isShrinking = (phase.shrinking ?? false) && previousRadius !== phase.radius;
    if (this.damageSystem) {
      this.damageSystem.updateRadius(phase.radius);
    }
    this.notifications.announcePhaseStart(this.currentPhaseIndex, phase.radius, phase.durationSeconds, isShrinking);
    if (this.config.debug) {
      console.log(
        `[BattleRoyale] Phase ${this.currentPhaseIndex + 1}/${this.config.phases.length}: Radius=${phase.radius}, Duration=${phase.durationSeconds}s, Shrinking=${isShrinking}`
      );
    }
    if (!this.viewer) {
      console.error("[BattleRoyale] Viewer lost!");
      this.stop();
      return;
    }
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
        damageSystem: this.damageSystem
      });
    } else {
      const nextPhase = this.config.phases[this.currentPhaseIndex + 1];
      if (nextPhase && nextPhase.shrinking) {
        this.countdownTimeouts = this.notifications.scheduleCountdown(phase.durationSeconds, () => {
        });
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
        onComplete: () => this.onPhaseComplete()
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
      currentRadius: currentPhase?.radius || 0,
      playersAlive: world.getAllPlayers().filter((p) => p.isValid).length
    };
  }
};
function runBattleRoyaleBorder(config) {
  const border = new BattleRoyaleBorder(config);
  border.start();
  return border;
}
var STANDARD_BR_CONFIG = {
  center: { x: -38, y: 72, z: 20 },
  height: 384,
  sides: 80,
  debug: true,
  phases: [
    { radius: 1e3, durationSeconds: 300 },
    // 5 min at 1000
    { radius: 800, durationSeconds: 20, shrinking: true },
    // shrink to 800 in 20s
    { radius: 800, durationSeconds: 300 },
    // 5 min at 800
    { radius: 500, durationSeconds: 30, shrinking: true },
    // shrink to 500 in 30s
    { radius: 500, durationSeconds: 180 },
    // 3 min at 500
    { radius: 250, durationSeconds: 30, shrinking: true },
    // shrink to 250 in 30s
    { radius: 250, durationSeconds: 120 },
    // 2 min at 250
    { radius: 100, durationSeconds: 30, shrinking: true },
    // shrink to 100 in 30s
    { radius: 100, durationSeconds: 60 },
    // 1 min at 100
    { radius: 0, durationSeconds: 60, shrinking: true }
    // final collapse in 60s
  ]
};
var QUICK_TEST_CONFIG = {
  center: { x: 3900, y: 72, z: -1250 },
  height: 384,
  sides: 64,
  debug: true,
  phases: [
    { radius: 100, durationSeconds: 30 },
    // 10s at 100
    { radius: 50, durationSeconds: 10, shrinking: true },
    // shrink to 50 in 5s
    { radius: 50, durationSeconds: 10 },
    // 10s at 50
    { radius: 25, durationSeconds: 5, shrinking: true },
    // shrink to 25 in 5s
    { radius: 25, durationSeconds: 5 },
    // 5s at 25
    { radius: 0, durationSeconds: 10, shrinking: true }
    // collapse in 10s
  ]
};
var commandSystem = new BattleRoyaleCommandSystem("mimi-bora");
system.runTimeout(() => {
  const brBorder = new BattleRoyaleBorder(
    STANDARD_BR_CONFIG,
    {
      countdownEnabled: true,
      countdownSeconds: [60, 45, 30, 15, 10, 3, 2, 1],
      playSoundOnShrink: true,
      soundOnShrink: "block.bell.hit",
      showPhaseMessages: true,
      showPlayerCount: true,
      titleEnabled: true,
      debug: true
    },
    {
      enabled: true,
      keepInventory: false,
      // Clear inventory on elimination
      announceElimination: true,
      // Broadcast elimination messages
      showEliminatedCount: true,
      // Show remaining players
      debug: true
    },
    // Late join config [web:83][web:87]
    {
      enabled: true,
      allowLateJoin: true,
      // Allow joining mid-game
      lateJoinAsSpectator: false,
      // false = spawn them like game start
      spawnLikeGameStart: true,
      // Drop from sky with slow falling
      announceJoin: true,
      // Announce when someone joins
      debug: true
    }
  );
  commandSystem.setBorder(brBorder);
  world.getDimension("overworld").runCommand("gamerule doImmediateRespawn true");
  brBorder.start(
    // Damage config
    {
      enabled: true,
      baseTickInterval: 20,
      damagePerTick: 0.5,
      scalingEnabled: true,
      maxDamage: 8,
      warningDistance: 10,
      debug: false
    },
    // Spawn config (SKYDIVE) [web:51][web:56]
    {
      minDistanceFromEdge: 20,
      maxDistanceFromEdge: 100,
      spawnHeight: 150,
      // 150 blocks high
      groundLevel: 72,
      slowFallingDuration: 30,
      // 30 seconds to land [web:51]
      slowFallingAmplifier: 0,
      dropDelay: 5,
      // Staggered drops
      showParachute: true,
      // Parachute particles
      debug: true
    }
  );
}, 100);
export {
  BattleRoyaleBorder,
  BattleRoyaleCommandSystem,
  BattleRoyaleNotifications,
  BorderDamageSystem,
  LateJoinHandler,
  PlayerSpawnSystem,
  QUICK_TEST_CONFIG,
  STANDARD_BR_CONFIG,
  SpectatorSystem,
  animateShrinkingBorder,
  displayStaticBorder,
  runBattleRoyaleBorder,
  spawnPolygonWall
};

//# sourceMappingURL=../debug/main.js.map
