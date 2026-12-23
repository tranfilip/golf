/** Pictures of the golfer alone, without any ground. Only for scripts/render-images.mjs, the game itself never loads this. */
import * as THREE from "three";
import type { GolferState } from "@/game/trip";
import { headOf } from "./clubheads";
import { BONES, golferGeometry } from "./golfer/body";
import { applyPose, poseOf } from "./golfer/pose";
import { brightMaterial } from "./shapes";

/** @param look where the camera stands: turn around him, height above the horizon, middle of the picture, height it shows */
export function portrait(state: Partial<GolferState>, now: number, size: { w: number; h: number }, look: { turn: number; pitch: number; at: number; tall: number }): string {
  const golfer = { x: 0, y: 0, face: 0, act: "idle", t: 0, club: "driver", speed: 0, mood: 2, back: 0, armed: true, ...state } as GolferState;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(size.w, size.h, false);
  renderer.setClearColor(0, 0);
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight("#ffefca", 2.45);
  sun.position.set(-3, 5, 4);
  scene.add(sun, new THREE.HemisphereLight("#eaf8ff", "#f0e0b4", 1.58));
  const bones = BONES.map(() => new THREE.Bone());
  const mesh = new THREE.SkinnedMesh(golferGeometry(), brightMaterial(0.12));
  mesh.frustumCulled = false;
  mesh.bind(new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4())), new THREE.Matrix4());
  scene.add(...bones, mesh);
  applyPose(bones, poseOf(golfer, now, { steer: 0, push: 0 }), headOf(golfer.club), golfer.armed !== false, 1);
  const camera = new THREE.PerspectiveCamera(20, size.w / size.h, 0.1, 40);
  const far = look.tall / 2 / Math.tan((10 * Math.PI) / 180);
  camera.position.set(Math.sin(look.turn) * Math.cos(look.pitch) * far, look.at + Math.sin(look.pitch) * far, Math.cos(look.turn) * Math.cos(look.pitch) * far);
  camera.lookAt(0, look.at, 0);
  scene.updateMatrixWorld(true);
  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL("image/png");
  renderer.dispose();
  return url;
}
