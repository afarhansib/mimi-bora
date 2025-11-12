import { Dimension, MolangVariableMap, world, Vector3, system, Player } from "@minecraft/server";

// ============================================================================
// TYPES & INTERFACES
// ============================================================================

interface PolygonWallOptions {
  sides: number;
  radius: number;
  height: number;
  lifetime?: number;
  center: Vector3;
  dimension?: Dimension;
  particle?: string;
  debug?: boolean;
  baseAtCenterY?: boolean;
  viewer?: Player;
}

interface BorderPhase {
  radius: number; // target radius for this phase
  durationSeconds: number; // how long this phase lasts
  shrinking?: boolean; // if true, shrinks from previous radius to this radius
}

interface BattleRoyaleConfig {
  center: Vector3;
  height: number;
  sides: number;
  dimension?: Dimension;
  particle?: string;
  debug?: boolean;
  phases: BorderPhase[];
}

// ============================================================================
// CORE RENDERING FUNCTIONS
// ============================================================================

/**
 * Spawn a single frame of polygonal wall made of billboard particle planes.
 * Uses relative positioning from viewer to handle huge radii without chunk loading issues.
 */
export function spawnPolygonWall(options: PolygonWallOptions): void {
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
    viewer = [...world.getPlayers()][0],
  } = options;

  if (!viewer) {
    if (debug) console.warn("[PolygonWall] No viewer available");
    return;
  }
  if (sides < 3) throw new Error("Polygon must have at least 3 sides.");
  // Allow radius of 0 (border fully collapsed) - just don't spawn anything
  if (radius <= 0) {
    if (debug) console.log("[PolygonWall] Radius is 0, border fully collapsed (no spawn)");
    return;
  }

  if (height <= 0) throw new Error("Height must be positive.");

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
      console.log(
        `[Wall] Side ${i + 1}/${sides} | Offset=(${offsetX.toFixed(1)}, ${offsetY.toFixed(
          1
        )}, ${offsetZ.toFixed(1)}) | Dir=(${dirX.toFixed(2)}, ${dirZ.toFixed(2)})`
      );
    }
  }
}

/**
 * Animate a shrinking border from startRadius to endRadius over a duration.
 */
export function animateShrinkingBorder({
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
}: {
  center: Vector3;
  height: number;
  sides: number;
  startRadius: number;
  endRadius: number;
  durationTicks: number;
  viewer: Player;
  dimension?: Dimension;
  particle?: string;
  debug?: boolean;
  onComplete?: () => void;
}): number {
  let tick = 0;
  const lifetime = 1 / 5; // Particle lifetime (in seconds)
  const refreshInterval = 2; // Refresh every 2 ticks (10 times per second) [web:2]

  if (debug) {
    console.log(
      `[Shrink] Starting: ${startRadius} → ${endRadius} over ${durationTicks} ticks (${durationTicks / 20}s)`
    );
  }

  const interval = system.runInterval(() => {
    const progress = tick / (durationTicks / refreshInterval);

    if (progress >= 1) {
      // Final frame at exact endRadius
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

      system.clearRun(interval);
      if (onComplete) onComplete();
      return;
    }

    // Interpolate radius
    const radius = startRadius + (endRadius - startRadius) * progress;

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

    tick++;
  }, refreshInterval);

  return interval;
}

/**
 * Display a static border (non-shrinking) that refreshes periodically.
 */
export function displayStaticBorder({
  center,
  height,
  sides,
  radius,
  durationTicks,
  viewer,
  dimension = world.getDimension("overworld"),
  particle = "mimi-bora:wall",
  debug = false,
  onComplete,
}: {
  center: Vector3;
  height: number;
  sides: number;
  radius: number;
  durationTicks: number;
  viewer: Player;
  dimension?: Dimension;
  particle?: string;
  debug?: boolean;
  onComplete?: () => void;
}): number {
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
    if (onComplete) onComplete();
  }, durationTicks);

  return timeout;
}

// ============================================================================
// BATTLE ROYALE SYSTEM
// ============================================================================

export class BattleRoyaleBorder {
  private config: BattleRoyaleConfig;
  private currentPhaseIndex: number = 0;
  private currentInterval: number | null = null;
  private isRunning: boolean = false;
  private viewer: Player | null = null;

  constructor(config: BattleRoyaleConfig) {
    this.config = {
      dimension: world.getDimension("overworld"),
      particle: "mimi-bora:wall",
      debug: false,
      ...config,
    };
  }

  /**
   * Start the battle royale border sequence.
   */
  public start(): void {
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

    if (this.config.debug) {
      console.log(`[BattleRoyale] Starting with ${this.config.phases.length} phases`);
    }

    this.executeNextPhase();
  }

  /**
   * Stop the border system immediately.
   */
  public stop(): void {
    if (this.currentInterval !== null) {
      system.clearRun(this.currentInterval);
      this.currentInterval = null;
    }
    this.isRunning = false;

    if (this.config.debug) {
      console.log("[BattleRoyale] Stopped");
    }
  }

  /**
   * Execute the next phase in the sequence.
   */
  private executeNextPhase(): void {
    if (this.currentPhaseIndex >= this.config.phases.length) {
      this.isRunning = false;
      if (this.config.debug) {
        console.log("[BattleRoyale] All phases complete!");
      }
      return;
    }

    const phase = this.config.phases[this.currentPhaseIndex];
    const previousRadius =
      this.currentPhaseIndex > 0 ? this.config.phases[this.currentPhaseIndex - 1].radius : phase.radius;

    const durationTicks = phase.durationSeconds * 20; // Convert seconds to ticks [web:2][web:3]

    if (this.config.debug) {
      console.log(
        `[BattleRoyale] Phase ${this.currentPhaseIndex + 1}/${this.config.phases.length}: ` +
          `Radius=${phase.radius}, Duration=${phase.durationSeconds}s, Shrinking=${!!phase.shrinking}`
      );
    }

    if (!this.viewer) {
      console.error("[BattleRoyale] Viewer lost!");
      this.stop();
      return;
    }

    if (phase.shrinking && previousRadius !== phase.radius) {
      // Shrinking phase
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
      });
    } else {
      // Static phase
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
   * Called when a phase completes.
   */
  private onPhaseComplete(): void {
    this.currentPhaseIndex++;
    this.executeNextPhase();
  }

  /**
   * Get the current phase information.
   */
  public getCurrentPhase(): { index: number; phase: BorderPhase | null } {
    return {
      index: this.currentPhaseIndex,
      phase: this.config.phases[this.currentPhaseIndex] || null,
    };
  }
}

// ============================================================================
// CONVENIENT RUNNER FUNCTION
// ============================================================================

/**
 * Create and start a battle royale border with the given configuration.
 */
export function runBattleRoyaleBorder(config: BattleRoyaleConfig): BattleRoyaleBorder {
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
export const STANDARD_BR_CONFIG: BattleRoyaleConfig = {
  center: { x: 0, y: 72, z: 0 },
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

/**
 * Quick Test Configuration (shorter durations for testing)
 */
export const QUICK_TEST_CONFIG: BattleRoyaleConfig = {
  center: { x: 0, y: 72, z: 0 },
  height: 384,
  sides: 64,
  debug: true,
  phases: [
    { radius: 100, durationSeconds: 10 }, // 10s at 100
    { radius: 50, durationSeconds: 5, shrinking: true }, // shrink to 50 in 5s
    { radius: 50, durationSeconds: 10 }, // 10s at 50
    { radius: 25, durationSeconds: 5, shrinking: true }, // shrink to 25 in 5s
    { radius: 25, durationSeconds: 5 }, // 5s at 25
    { radius: 0, durationSeconds: 10, shrinking: true }, // collapse in 10s
  ],
};

// ============================================================================
// DEMO / INITIALIZATION
// ============================================================================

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
system.runTimeout(() => {
  runBattleRoyaleBorder(QUICK_TEST_CONFIG);
}, 100);
