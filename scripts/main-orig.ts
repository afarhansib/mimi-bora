import { Dimension, MolangVariableMap, world, Vector3, system, Player } from "@minecraft/server";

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
  viewer?: any; // player to anchor particles near
}

/**
 * Spawn polygonal wall made of billboard particle planes, even if radius is huge.
 * Uses relative positioning from viewer.
 */
export function spawnPolygonWall(options: PolygonWallOptions) {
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

  if (!viewer) return;
  if (sides < 3) throw new Error("Polygon must have at least 3 sides.");
  if (radius <= 0 || height <= 0) throw new Error("Radius and height must be positive.");

  // anchor near player (always loaded)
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

    // relative offset = target - anchor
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
        `side ${i + 1}/${sides} offset=(${offsetX.toFixed(1)},${offsetY.toFixed(1)},${offsetZ.toFixed(
          1
        )}) dir=(${dirX.toFixed(2)},${dirZ.toFixed(2)})`
      );
    }
  }
}

// smoothly shrink a polygon border from startRadius → endRadius over duration (ticks)
export function animateShrinkingBorder({
  center,
  height,
  sides,
  startRadius,
  endRadius,
  durationTicks,
  viewer,
  dimension = world.getDimension("overworld"),
}: {
  center: Vector3;
  height: number;
  sides: number;
  startRadius: number;
  endRadius: number;
  durationTicks: number;
  viewer: Player;
  dimension?: Dimension;
}) {
  let tick = 0;
  const lifetime = 1 / 5; // how long each ring stays visible before respawn
  const refreshInterval = 2;

  const interval = system.runInterval(() => {
    const progress = tick / (durationTicks / refreshInterval);
    if (progress >= 1) {
      system.runTimeout(() => {
        spawnPolygonWall({
          center: { x: 0, y: 72, z: 0 },
          sides: 100,
          radius: endRadius,
          height: 384, // now correct visual total height
          lifetime: 50,
          debug: true,
          baseAtCenterY: true,
        });
      });
      system.clearRun(interval);
      return;
    }

    const radius = startRadius + (endRadius - startRadius) * progress;

    // draw current frame
    spawnPolygonWall({
      sides,
      radius,
      height,
      center,
      lifetime,
      dimension,
      viewer,
      debug: false,
      baseAtCenterY: true,
    });

    tick++;
  }, refreshInterval);
}

// quick demo: shrink from 100 → 50 radius in 10s (200 ticks)
system.runTimeout(() => {
  const player = [...world.getPlayers()][0];
  if (!player) return;

  animateShrinkingBorder({
    center: { x: 0, y: 72, z: 0 },
    height: 384,
    sides: 64,
    startRadius: 100,
    endRadius: 50,
    durationTicks: 200,
    viewer: player,
  });
}, 40);

// quick auto-test
// system.runTimeout(() => {
//   spawnPolygonWall({
//     center: { x: 0, y: 72, z: 0 },
//     sides: 100,
//     radius: 500,
//     height: 384, // now correct visual total height
//     lifetime: 50,
//     debug: true,
//     baseAtCenterY: true,
//   });
// });

world.afterEvents.playerSpawn.subscribe((e) => {
  system.runTimeout(() => {
    spawnPolygonWall({
      center: { x: 0, y: 72, z: 0 },
      sides: 100,
      radius: 10,
      height: 10, // now correct visual total height
      lifetime: 200,
      debug: true,
      baseAtCenterY: false,
    });
  }, 100);
});
